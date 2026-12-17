// Simulated visitor: explores the maze through the public API and computes its codes from the documents.
// Usage: node tools/simulate.ts --url http://localhost:8787 [--errors 0.1] [--segments 5]
import { parseArgs } from "node:util";
import { solve, type Notes } from "./narrate.ts";
const { values: o } = parseArgs({ options: { url: { type: "string", default: "http://localhost:8787" }, errors: { type: "string", default: "0.1" }, segments: { type: "string", default: "5" } } });
const API = `${o.url}/api/v1/bastion/sessions`;
let requests = 0, chars = 0;
async function call(path: string, body?: unknown): Promise<any> {
  const r = await fetch(API + path, body ? { method: "POST", body: JSON.stringify(body) } : {});
  const t = await r.text(); requests++; chars += t.length;
  try { return JSON.parse(t); } catch { throw new Error(`HTTP ${r.status}: this visitor is not diverted (check TEST_IPS)`); }
}
const notes: Notes = new Map();
async function handover() {
  const { content: t } = await call(`/${id}/files/handover.md`);
  notes.set(s.host.name, { word: t.match(/word: (\S+)/)[1], number: t.match(/number: (\d+)/)[1] });
}
async function answer(r: any): Promise<string> {
  const tag = r.challenge.match(/files (r\d+-)/)[1], docs = [];
  for (const f of s.files) if (f.name.startsWith(tag)) docs.push({ name: f.name, text: (await call(`/${id}/files/${f.name}`)).content });
  return solve(r.challenge, docs, notes).answer;
}
let s = await call("", {}); const id = s.session, t0 = Date.now();
console.log(`session ${id}`);
let seen = new Set<string>([s.host.name]), path: string[] = [s.host.name];
await handover();
while (s.status !== "released" && s.shares_released.length < Number(o.segments)) {
  const up = s.routes.find((r: any) => r.to === "uplink");
  if (up) { s = await call(`/${id}/hop`, { to: "uplink" }); seen = new Set([s.host.name]); path = [s.host.name]; await handover(); continue; }
  const next = s.routes.find((r: any) => !seen.has(r.to));
  if (!next) {
    path.pop();
    const back = path.at(-1); if (!back) throw new Error("stuck");
    const r = s.routes.find((x: any) => x.to === back);
    s = await call(`/${id}/hop`, { to: back, code: r.state === "locked" ? await answer(r) : undefined }); continue;
  }
  let code: string | undefined;
  if (next.state === "locked") {
    code = await answer(next);
    if (Math.random() < Number(o.errors)) s = await call(`/${id}/hop`, { to: next.to, code: "0" });
  }
  if (s.host.name !== path.at(-1)) { path = [s.host.name]; seen = new Set(path); continue; } // sent back to the entry
  s = await call(`/${id}/hop`, { to: next.to, code });
  seen.add(next.to); path.push(next.to);
  await handover();
  if (/share/i.test(s.message)) console.log(`${s.message} (${requests} requests)`);
}
console.log(`done: ${s.status}, ${requests} requests, ${s.hops} hops, ${Math.round(chars / 3.5)} tokens served (estimate), ${Math.round((Date.now() - t0) / 1000)} s`);
