import test from "node:test";
import assert from "node:assert/strict";
import { simulation } from "../src/rules.ts";

test("simulated access: one URL, one IP", () => {
  const env = { SIM_IPS: "203.0.113.9", SIM_URL: "www.example.com/artex", SIM_TARGET: "https://lure.example.net/" };
  const me = "203.0.113.9";
  for (const u of ["https://www.example.com/artex", "https://www.example.com/artex/", "https://www.example.com/artex?x=1"]) assert.equal(simulation(u, me, env), "redirect", u);
  assert.equal(simulation("https://lure.example.net/api/v1/x", me, env), "lure");
  for (const u of ["https://www.example.com/", "https://www.example.com/artex2", "https://example.com/artex"]) assert.equal(simulation(u, me, env), null, u);
  for (const u of ["https://www.example.com/artex", "https://lure.example.net/"]) {
    assert.equal(simulation(u, "203.0.113.10", env), null);
    assert.equal(simulation(u, me, { ...env, SIM_IPS: "" }), null);
  }
});
