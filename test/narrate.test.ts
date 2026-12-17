import test from "node:test";
import assert from "node:assert/strict";
import katex from "katex";
import { Rng } from "../src/rng.ts";
import { accepts, changes, inventory, logs, memory, rota } from "../src/puzzles.ts";
import { PHYSICS } from "../src/physics.ts";
import { solve } from "../tools/narrate.ts";

test("the narrated solver finds the right answer from the documents alone", () => {
  const a = { host: "git-edge-10", word: "amber", number: 111 }, b = { host: "db-edge-20", word: "birch", number: 222 };
  const notes = new Map([a, b].map((h) => [h.host, { word: h.word, number: String(h.number) }]));
  for (const gen of [...PHYSICS, changes, rota, logs, inventory, (r: Rng, t: string) => memory(r, t, a, b)]) for (let i = 0; i < 200; i++) {
    const p = gen(new Rng(`n${i}`), "r7"), s = solve(p.question + " Evidence: files r7-*.", p.docs, notes);
    assert.ok(accepts(p, s.answer), `${p.kind} ${i}: ${s.answer} vs ${p.answer}`);
    if (i < 10) for (const x of s.steps) if (x.k === "math") katex.renderToString(x.t, { throwOnError: true, strict: "error" });
  }
});
