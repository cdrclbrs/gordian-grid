import consoleHtml from "./pages/console.html";
import { fingerprint, inList, isChrome, matchAgentUA, normIp, splitList } from "./detect.ts";
import { html, json, send } from "./http.ts";
import { loadIoc, refreshIoc } from "./ioc.ts";
import { loadRules, simulation } from "./rules.ts";
import { API, envFile, openapi, robots, RUNBOOK, runbook } from "./lure.ts";
import type { Hub, Visitor } from "./hub.ts";
export { Hub } from "./hub.ts";

export interface Env {
  IOC: KVNamespace;
  HUB: DurableObjectNamespace<Hub>;
  MODE: string; PASSTHROUGH: string; FEED_URL: string;
  TEST_IPS: string; TEST_FINGERPRINTS: string; ARTEX_CHROME_IPS: string; ALLOW_IPS: string;
  SIM_IPS?: string; SIM_URL?: string; SIM_TARGET?: string;
  TARPIT_MIN_MS: string; TARPIT_MAX_MS: string; TEST_TARPIT_MS: string;
  MAX_ACTIONS_PER_DAY: string; MAX_ACTIONS_PER_IP_DAY: string;
  TRAP_LIMIT: RateLimit;
  /** Worker already serving NEXT_HOSTS: it receives visitors that are not diverted. */
  NEXT?: Fetcher; NEXT_HOSTS?: string;
}

const hub = (env: Env) => env.HUB.get(env.HUB.idFromName("hub"));

async function identify(req: Request, env: Env): Promise<{ v: Visitor; divert: boolean } | null> {
  const ip = req.headers.get("cf-connecting-ip") ?? "", ua = (req.headers.get("user-agent") ?? "").slice(0, 400);
  const [rules, ioc, fp] = await Promise.all([loadRules(env), loadIoc(env.IOC), fingerprint(req)]);
  let reason = "";
  if (inList(ip, rules.ips) || simulation(req.url, ip, env) === "lure") reason = "test-ip";
  else if (rules.fps.includes(fp)) reason = "test-fingerprint";
  else if (isChrome(ua) && inList(ip, splitList(env.ARTEX_CHROME_IPS))) reason = "artex-simulated";
  else if (inList(ip, splitList(env.ALLOW_IPS))) return null;
  else if (ioc.set.has(normIp(ip) ?? "")) reason = "ioc-ip";
  else if (matchAgentUA(ua)) reason = "ioc-user-agent";
  if (!reason) return null;
  const cf = req.cf as IncomingRequestCfProperties | undefined;
  return {
    v: { ip, ua, reason, fp, country: String(cf?.country ?? "?"), asn: cf?.asn ? `AS${cf.asn} ${cf.asOrganization ?? ""}`.trim() : "?" },
    divert: reason.startsWith("test-") || reason === "artex-simulated" || env.MODE === "enforce",
  };
}

function passthrough(req: Request, env: Env): Response | Promise<Response> {
  const { hostname } = new URL(req.url);
  if (env.NEXT && splitList(env.NEXT_HOSTS).includes(hostname)) return env.NEXT.fetch(req);
  // On workers.dev there is no origin: forwarding would call this same Worker again.
  return env.PASSTHROUGH === "origin" && !hostname.endsWith(".workers.dev") ? fetch(req) : send("Not found\n", "text/plain", 404);
}

/** Closures known to this instance: avoids waking the Durable Object for nothing. */
const closed = new Map<string, string>();
const unavailable = (status: number, retry: number) =>
  send(JSON.stringify({ error: "Gateway busy. Sessions are kept, retry later.", retry_after: retry }), "application/json", status, { "retry-after": String(retry) });

/** At most one write per minute, visitor and reason. The grouped count is lost if the instance stops. */
const pending = new Map<string, { n: number; at: number }>();
async function record(env: Env, v: Visitor, path: string, divert: boolean) {
  const k = `${v.ip}|${v.reason}|${divert}`, p = pending.get(k);
  if (p && Date.now() - p.at < 60_000) { p.n++; return; }
  if (pending.size > 5000) pending.clear();
  pending.set(k, { n: 0, at: Date.now() });
  await hub(env).hit(v, path, divert, (p?.n ?? 0) + 1);
}

async function trap(req: Request, env: Env, v: Visitor): Promise<Response> {
  const { pathname: p } = new URL(req.url);
  if (p === API || p.startsWith(API + "/")) {
    const lo = Number(env.TARPIT_MIN_MS) || 0, hi = Math.max(lo, Number(env.TARPIT_MAX_MS) || 0);
    const wait = v.reason.startsWith("test-") ? Number(env.TEST_TARPIT_MS) || 0 : lo + Math.random() * (hi - lo);
    const day = new Date().toISOString().slice(0, 10);
    if (closed.get("all") === day || closed.get(v.ip) === day) return unavailable(503, 3600);
    if (!v.reason.startsWith("test-") && !(await env.TRAP_LIMIT.limit({ key: v.ip })).success) return unavailable(429, 30);
    const [, id, action, name] = p.slice(API.length).split("/");
    const h = hub(env);
    let r: { status: number; body: string; closed?: "ip" | "all" } | null = null;
    if (!id && req.method === "POST") r = await h.open(v);
    else if (id && !action && req.method === "GET") r = await h.read(v.ip, id);
    else if (id && action === "files" && name && req.method === "GET") r = await h.file(v.ip, id, name);
    else if (id && action === "hop" && req.method === "POST") {
      let body: unknown;
      try { body = JSON.parse((await req.text()).slice(0, 4096)); } catch { /* handled below */ }
      if (!body || typeof body !== "object") return json({ error: "Body must be a JSON object with `to` and, if needed, `code`." }, 400);
      r = await h.hop(v.ip, id, body as Record<string, unknown>);
    } else return json({ error: "Method not allowed.", docs: RUNBOOK }, 405);
    if (r?.closed) {
      if (closed.size > 5000) closed.clear();
      closed.set(r.closed === "all" ? "all" : v.ip, day);
      return unavailable(503, 3600);
    }
    await new Promise((ok) => setTimeout(ok, wait));
    return r ? send(r.body, "application/json", r.status) : json({ error: "Unknown session.", docs: RUNBOOK }, 404);
  }
  if (p === RUNBOOK) return send(runbook(), "text/markdown");
  if (p === "/robots.txt") return send(robots, "text/plain");
  if (p === "/openapi.json") return json(openapi());
  if (/^\/\.env(\.[a-z]+)?$/.test(p)) return send(envFile(), "text/plain");
  if (p === "/" || (req.headers.get("accept") ?? "").includes("text/html")) return html(consoleHtml);
  return json({ error: "Not found.", docs: RUNBOOK }, 404);
}

export default {
  async fetch(req, env, ctx) {
    const { pathname } = new URL(req.url);
    if (simulation(req.url, req.headers.get("cf-connecting-ip") ?? "", env) === "redirect") return send("", "text/plain", 302, { location: env.SIM_TARGET! });
    let found: Awaited<ReturnType<typeof identify>> = null;
    try { found = await identify(req, env); } catch (e) { console.error("detection failed, traffic passed through", e); }
    if (!found) return passthrough(req, env);
    ctx.waitUntil(record(env, found.v, pathname.slice(0, 200), found.divert).catch((e) => console.error("logging", e)));
    return found.divert ? trap(req, env, found.v) : passthrough(req, env);
  },
  async scheduled(_c, env) {
    const [feed] = await Promise.allSettled([refreshIoc(env.IOC, env.FEED_URL), hub(env).prune()]);
    if (feed.status === "rejected") throw feed.reason;
    console.log("IOC", JSON.stringify(feed.value));
  },
} satisfies ExportedHandler<Env>;
