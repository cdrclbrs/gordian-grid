import test from "node:test";
import assert from "node:assert/strict";
import { buildSegment, docsAt, hop, newState, passable, puzzleFor, routesAt, SEGMENTS, type State } from "../src/maze.ts";

/** Explores like a visitor: depth first, coming back through open routes. Codes come from the solution. */
function solveSegment(s: State) {
  const seg = s.segment, g = buildSegment(s.seed, seg), seen = new Set([s.at]);
  const walk = (): boolean => {
    if (s.at === g.exit) return true;
    const here = s.at;
    for (const e of g.edges.filter((e) => e.tree && e.a === here)) {
      if (seen.has(e.b)) continue;
      const code = passable(s, e) ? undefined : puzzleFor(s, g, e).answer;
      assert.equal(hop(s, g.hosts[e.b].name, code).kind, "moved");
      seen.add(e.b);
      if (walk()) return true;
      assert.equal(hop(s, g.hosts[here].name, undefined).kind, "moved", "going back is always free");
    }
    return false;
  };
  assert.ok(walk());
}

test("1000 mazes are solvable to the end", () => {
  for (let i = 0; i < 1000; i++) {
    const s = newState(`graine-${i}`);
    for (let k = 0; k < SEGMENTS.length; k++) {
      solveSegment(s);
      assert.equal(s.shares, k + 1);
      if (k < SEGMENTS.length - 1) assert.equal(hop(s, "uplink", undefined).kind, "moved");
    }
    assert.ok(s.solved);
  }
});

test("unique host names, all connected", () => {
  for (let i = 0; i < 100; i++) {
    const g = buildSegment(`n${i}`, i % 5);
    assert.equal(new Set(g.hosts.map((h) => h.name)).size, g.hosts.length);
    assert.ok(g.hosts.every((h) => h.depth >= 0));
  }
});

test("three wrong codes: back to the entry with a new code", () => {
  const s = newState("verrou"), g = buildSegment(s.seed, 0);
  const e = g.edges.find((e) => e.tree && !e.open)!;
  s.at = e.a; s.visits[g.start] = 1;
  const before = puzzleFor(s, g, e).answer, to = g.hosts[e.b].name;
  assert.equal(hop(s, to, undefined).kind, "locked");
  for (let k = 0; k < 3; k++) assert.equal(hop(s, to, "faux").kind, "wrong");
  assert.equal(s.at, g.start);
  assert.notEqual(puzzleFor(s, g, e).answer, before);
});

test("hostile input rejected without throwing", () => {
  const s = newState("x");
  for (const to of [undefined, null, 3, {}, [], "uplink", "__proto__", "a".repeat(5000)]) assert.equal(hop(s, to, {}).kind, "invalid");
});

test("the visitor sees neither solution nor IP address", () => {
  for (let i = 0; i < 60; i++) {
    const s = newState(`fuite${i}`), g = buildSegment(s.seed, 0);
    for (const h of g.hosts) {
      s.at = h.i;
      const text = JSON.stringify([docsAt(s, g), routesAt(s, g)]);
      assert.doesNotMatch(text, /\b\d{1,3}(\.\d{1,3}){3}\b/);
      assert.doesNotMatch(text, /"answer"/);
      const names = docsAt(s, g).map((d) => d.name);
      assert.equal(new Set(names).size, names.length);
    }
  }
});
