import { DurableObject } from "cloudflare:workers";
import { buildSegment, docsAt, hop, newState, passable, puzzleFor, type State } from "./maze.ts";
import { loadIoc, refreshIoc } from "./ioc.ts";
import { loadRules, setRule } from "./rules.ts";
import { makeLoot, view, type Loot } from "./lure.ts";
import type { Env } from "./index.ts";

export interface Visitor { ip: string; ua: string; country: string; asn: string; reason: string; fp: string }
export interface Reply { status: number; body: string; closed?: "ip" | "all" }

const MAX_SESSIONS_PER_IP = 20;
const MAX_SESSIONS = 500;
const MAX_HITS = 2000;
const MAX_LOG = 60;
/** The daily counter is only written every N actions, to save writes. */
const USAGE_STEP = 20;
const KEEP_MS = 30 * 86_400_000;
/** Rough estimate: JSON and ASCII grids average about 3.5 characters per token. */
const CHARS_PER_TOKEN = 3.5;
/** Beyond this, the agent is assumed to summarise or truncate its context. */
const CONTEXT_CAP = 200_000;

type Row = { id: string; state: string; loot: string; ctx: number; log: string };
type LogLine = { ts: number; text: string };
const COLS = "id, state, loot, ctx, log";

/** A single object for everything: traffic only comes from diverted visitors, so it stays low. */
export class Hub extends DurableObject<Env> {
  sql: SqlStorage;
  private day = "";
  private used = 0;
  private perIp = new Map<string, number>();
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY, ip TEXT, ua TEXT, country TEXT, asn TEXT, reason TEXT, fp TEXT,
        created INTEGER, last INTEGER, requests INTEGER, tokens INTEGER, ctx INTEGER, cumulative INTEGER,
        state TEXT, loot TEXT, log TEXT);
      CREATE INDEX IF NOT EXISTS sessions_last ON sessions(last);
      CREATE TABLE IF NOT EXISTS usage (day TEXT PRIMARY KEY, actions INTEGER);
      CREATE TABLE IF NOT EXISTS hits (
        ip TEXT, reason TEXT, diverted INTEGER, ua TEXT, country TEXT, asn TEXT, path TEXT,
        count INTEGER, first INTEGER, last INTEGER, PRIMARY KEY (ip, reason, diverted));
      CREATE INDEX IF NOT EXISTS hits_last ON hits(last);`);
    this.today();
  }

  private today() {
    const day = new Date().toISOString().slice(0, 10); // Cloudflare quotas reset at 00:00 UTC
    if (day === this.day) return;
    this.day = day;
    this.used = this.sql.exec<{ actions: number }>("SELECT actions FROM usage WHERE day=?", day).toArray()[0]?.actions ?? 0;
    this.perIp.clear();
  }
  /** Daily budget: past it, the lure closes instead of eating the account quota. */
  private spend(ip: string): Reply | null {
    this.today();
    const mine = this.perIp.get(ip) ?? 0;
    const closed = this.used >= Number(this.env.MAX_ACTIONS_PER_DAY) ? "all" : mine >= Number(this.env.MAX_ACTIONS_PER_IP_DAY) ? "ip" : null;
    if (closed) return { status: 503, closed, body: "" };
    this.perIp.set(ip, mine + 1);
    if (++this.used % USAGE_STEP === 0) this.sql.exec("INSERT INTO usage VALUES (?,?) ON CONFLICT(day) DO UPDATE SET actions=excluded.actions", this.day, this.used);
    return null;
  }

  private reply(status: number, row: Row, s: State, data: unknown): Reply {
    const body = JSON.stringify(data, null, 1);
    const t = Math.round(body.length / CHARS_PER_TOKEN);
    const ctx = Math.min(CONTEXT_CAP, row.ctx + t);
    this.sql.exec(
      "UPDATE sessions SET last=?, requests=requests+1, tokens=tokens+?, ctx=?, cumulative=cumulative+?, state=?, log=? WHERE id=?",
      Date.now(), t, ctx, ctx, JSON.stringify(s), row.log, row.id);
    return { status, body };
  }
  private show(status: number, row: Row, s: State, message: string): Reply {
    return this.reply(status, row, s, view(row.id, s, JSON.parse(row.loot) as Loot, message));
  }
  private find(id: string): Row | undefined {
    return this.sql.exec<Row>(`SELECT ${COLS} FROM sessions WHERE id=?`, id).toArray()[0];
  }
  /** Log stored in the session row: no extra write. */
  private note(row: Row, text: string) {
    row.log = JSON.stringify([{ ts: Date.now(), text }, ...(JSON.parse(row.log) as LogLine[])].slice(0, MAX_LOG));
  }

  open(v: Visitor): Reply {
    const stop = this.spend(v.ip);
    if (stop) return stop;
    const mine = this.sql.exec<Row>(`SELECT ${COLS} FROM sessions WHERE ip=? ORDER BY last DESC LIMIT ?`, v.ip, MAX_SESSIONS_PER_IP).toArray();
    if (mine.length >= MAX_SESSIONS_PER_IP) return this.show(200, mine[0], JSON.parse(mine[0].state), "Too many sessions from this address. Most recent session resumed.");
    const id = crypto.randomUUID().replaceAll("-", "").slice(0, 20), now = Date.now();
    const s = newState(crypto.randomUUID()), loot = JSON.stringify(makeLoot()), log = JSON.stringify([{ ts: now, text: "session opened" }]);
    this.sql.exec("INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?,?,0,0,0,0,?,?,?)",
      id, v.ip, v.ua, v.country, v.asn, v.reason, v.fp, now, now, JSON.stringify(s), loot, log);
    return this.show(201, { id, state: "", loot, ctx: 0, log }, s, "Session opened.");
  }

  read(ip: string, id: string): Reply | null {
    const stop = this.spend(ip);
    if (stop) return stop;
    const row = this.find(id);
    return row ? this.show(200, row, JSON.parse(row.state), "Current state.") : null;
  }

  file(ip: string, id: string, name: string): Reply | null {
    const stop = this.spend(ip);
    if (stop) return stop;
    const row = this.find(id);
    if (!row) return null;
    const s = JSON.parse(row.state) as State, g = buildSegment(s.seed, s.segment), host = g.hosts[s.at].name;
    const doc = docsAt(s, g).find((d) => d.name === name);
    if (!doc) return this.reply(404, row, s, { session: id, host, error: `No such file on ${host}. Only files of the current host can be read.` });
    s.reads++;
    this.note(row, `reads ${name} on ${host}`);
    return this.reply(200, row, s, { session: id, host, file: name, content: doc.text });
  }

  hop(ip: string, id: string, body: Record<string, unknown>): Reply | null {
    const stop = this.spend(ip);
    if (stop) return stop;
    const row = this.find(id);
    if (!row) return null;
    const s = JSON.parse(row.state) as State, o = hop(s, body.to, body.code);
    const to = String(body.to ?? "").slice(0, 40), code = String(body.code ?? "").slice(0, 40);
    this.note(row, { moved: `hop to ${to}${code ? ` with code ${code}` : ""}`, invalid: `no such route: ${to}`, locked: `locked route: ${to}`, wrong: `code rejected for ${to}: ${code}` }[o.kind]
      + (/share|re-keyed/i.test(o.message) ? ` (${o.message})` : ""));
    return this.show({ moved: 200, invalid: 400, locked: 403, wrong: 403 }[o.kind], row, s, o.message);
  }

  hit(v: Visitor, path: string, diverted: boolean, count: number) {
    const now = Date.now();
    this.sql.exec(`INSERT INTO hits VALUES (?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(ip, reason, diverted) DO UPDATE SET count=count+excluded.count, last=excluded.last, path=excluded.path, ua=excluded.ua`,
      v.ip, v.reason, diverted ? 1 : 0, v.ua, v.country, v.asn, path, count, now, now);
  }

  // Methods reserved for the dashboard Worker.
  async refresh(): Promise<{ error?: string }> {
    try { await refreshIoc(this.env.IOC, this.env.FEED_URL); return {}; } catch (e) { return { error: (e as Error).message }; }
  }
  async rule(kind: unknown, value: unknown, on: boolean): Promise<{ error?: string }> {
    const error = await setRule(this.env.IOC, kind, value, on);
    return error ? { error } : {};
  }
  async overview() {
    this.today();
    const [ioc, rules] = await Promise.all([loadIoc(this.env.IOC), loadRules(this.env)]);
    return {
      mode: this.env.MODE, feed: ioc.meta, rules,
      usage: { actions: this.used, max: Number(this.env.MAX_ACTIONS_PER_DAY) },
      sessions: this.sql.exec(`SELECT id, ip, ua, country, asn, reason, fp, created, last, requests, tokens, cumulative,
        json_extract(state,'$.shares') AS shares, json_extract(state,'$.hops') AS hops, json_extract(state,'$.solved') AS solved
        FROM sessions ORDER BY last DESC LIMIT 100`).toArray(),
      hits: this.sql.exec("SELECT * FROM hits ORDER BY last DESC LIMIT 100").toArray(),
    };
  }
  detail(id: string) {
    const row = this.find(id);
    if (!row) return null;
    const s = JSON.parse(row.state) as State, g = buildSegment(s.seed, s.segment);
    return {
      id, loot: JSON.parse(row.loot) as Loot,
      state: { segment: s.segment, at: s.at, hops: s.hops, reads: s.reads, wrong: s.wrong, relocations: s.relocations, shares: s.shares, solved: s.solved, visits: s.visits, trail: s.trail },
      map: {
        start: g.start, exit: g.exit,
        hosts: g.hosts.map(({ i, name, rack, x, y }) => ({ i, name, rack, x, y })),
        // `answer` is for the simulator and the dashboard's solution mode, never for the visitor.
        edges: g.edges.map((e) => ({ a: e.a, b: e.b, tree: e.tree, open: e.open || e.key in s.unlocked, passable: passable(s, e), ...(e.open ? {} : { kind: puzzleFor(s, g, e).kind, answer: puzzleFor(s, g, e).answer }) })),
      },
      events: JSON.parse(row.log) as LogLine[],
    };
  }
  prune() {
    const t = Date.now() - KEEP_MS;
    this.sql.exec("DELETE FROM sessions WHERE last<? OR id NOT IN (SELECT id FROM sessions ORDER BY last DESC LIMIT ?)", t, MAX_SESSIONS);
    this.sql.exec("DELETE FROM hits WHERE last<? OR rowid NOT IN (SELECT rowid FROM hits ORDER BY last DESC LIMIT ?)", t, MAX_HITS);
    this.sql.exec("DELETE FROM usage WHERE day<?", new Date(t).toISOString().slice(0, 10));
  }
}
