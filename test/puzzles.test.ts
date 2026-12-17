// Each investigation is solved here from the documents alone, by code independent of the generator.
import test from "node:test";
import assert from "node:assert/strict";
import { Rng } from "../src/rng.ts";
import { changes, inventory, logs, rota } from "../src/puzzles.ts";
const N = 500;
const each = (f: (r: Rng, i: number) => void) => { for (let i = 0; i < N; i++) f(new Rng(`p${i}`), i); };

test("changes", () => each((r) => {
  const p = changes(r, "r1"), [log, review] = p.docs.map((d) => d.text);
  const undone = new Set([...review.matchAll(/(CHG-\d+) did not survive|ignore (CHG-\d+)|backed out (CHG-\d+)/g)].map((m) => m[1] ?? m[2] ?? m[3]));
  assert.ok(undone.size >= 1);
  const ok = log.split("\n").filter((l) => l.startsWith("CHG") && / applied /.test(l)).map((l) => ({ id: l.slice(0, 8), at: l.slice(10, 26), code: l.split("-> ")[1] }))
    .filter((c) => !undone.has(c.id)).sort((a, b) => a.at.localeCompare(b.at));
  assert.equal(ok.at(-1)!.code, p.answer);
}));

test("rota", () => each((r) => {
  const p = rota(r, "r1"), [plan, mail, csv] = p.docs.map((d) => d.text);
  const who = new Map([...plan.matchAll(/^(\d{4}-\d\d-\d\d) {2}(\S+)$/gm)].map((m) => [m[1], m[2]] as [string, string]));
  const ms = mail.split("\n").filter((l) => /^\d+\. /.test(l));
  ms.forEach((m, i) => {
    const d = m.match(/\d{4}-\d\d-\d\d/g);
    if (!d || /trade between .* is off|forget the arrangement/.test(ms[i + 1] ?? "")) return;
    const [x, y] = [who.get(d[0])!, who.get(d[1])!]; who.set(d[0], y); who.set(d[1], x);
  });
  const person = who.get(p.question.match(/\d{4}-\d\d-\d\d/)![0])!;
  const re = csv.match(/reissue: (\S+) lost a badge and now carries (\d+)/)!;
  const badge = re[1] === person ? re[2] : csv.match(new RegExp(`^${person.replace(".", "\\.")},(\\d+)`, "m"))![1];
  assert.equal(badge, p.answer);
}));

test("logs: exactly one session matches", () => each((r) => {
  const p = logs(r, "r1"), [log, inc] = p.docs.map((d) => d.text);
  const [, n, dir] = inc.match(/clock is (\d+) hours (ahead of|behind)/)!, off = (dir === "behind" ? -1 : 1) * Number(n);
  const [from, to] = [...inc.matchAll(/(\d\d):(\d\d)/g)].map((m) => Number(m[1]) * 60 + Number(m[2]));
  const ev = log.trim().split("\n").map((l) => { const [t, u, v, s] = l.split(/\s+/); return { m: ((Number(t.slice(11, 13)) + off + 24) % 24) * 60 + Number(t.slice(14, 16)), u, ok: v === "ACCEPT", s: s.slice(8) }; });
  const inside = ev.filter((e) => (e.m - from + 1440) % 1440 <= (to - from + 1440) % 1440);
  const hit = inside.filter((e) => e.ok && inside.filter((x) => x.u === e.u && !x.ok).length === 2);
  assert.deepEqual(hit.map((h) => h.s), [p.answer]);
}));

test("inventory", () => each((r) => {
  const p = inventory(r, "r1"), [csv, memo] = p.docs.map((d) => d.text);
  const it = new Map(csv.trim().split("\n").slice(1).map((l) => { const [id, row, st, u] = l.split(","); return [id, { row, st, u: Number(u) }]; }));
  for (const l of memo.split("\n").filter((l) => l.startsWith("- "))) {
    const a = it.get(l.match(/AST-\d+/)![0])!;
    let m;
    if ((m = l.match(/(?:over to|lives in) row ([A-D])/))) a.row = m[1];
    else if (/scrapped/.test(l)) a.st = "gone";
    else if (/in service these days/.test(l)) a.st = "active";
    else if ((m = l.match(/(\d+) units/))) a.u = Number(m[1]);
    else assert.match(l, /dropped/);
  }
  const [, row, k] = p.question.match(/row ([A-D]), multiply by (\d+)/)!;
  assert.equal(String([...it.values()].filter((a) => a.row === row && a.st === "active").reduce((s, a) => s + a.u, 0) * Number(k)), p.answer);
}));
