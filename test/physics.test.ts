// Independent check: data read back from the documents, then numerical integration or fixed point.
import test from "node:test";
import assert from "node:assert/strict";
import { Rng } from "../src/rng.ts";
import { accepts, type Puzzle } from "../src/puzzles.ts";
import { cable, flywheel, tank, thermal } from "../src/physics.ts";

function read(p: Puzzle) {
  const v: Record<string, number> = {};
  for (const m of p.docs[0].text.matchAll(/^([a-z][^:\n]*): (-?[\d.]+)/gm)) v[m[1]] = Number(m[2]);
  for (const m of p.docs[2].text.matchAll(/wrong about the (.+?)\. Measured on site: ([\d.]+)/g)) v[m[1]] = Number(m[2].replace(/\.$/, ""));
  for (const m of p.docs[2].text.matchAll(/Use ([\d.]+) .*?for the (.+?), the printed/g)) v[m[2]] = Number(m[1]);
  return (k: string) => { assert.ok(k in v, `${k} absent`); return v[k]; };
}
/** Time for y to go from y0 to y1 (RK4). */
function time(y: number, y1: number, dy: (y: number) => number, dt: number) {
  let t = 0; const s = Math.sign(y1 - y);
  for (let i = 0; i < 1e6; i++) {
    const a = dy(y), b = dy(y + a * dt / 2), c = dy(y + b * dt / 2), d = dy(y + c * dt), n = y + (a + 2 * b + 2 * c + d) * dt / 6;
    if ((n - y1) * s >= 0) return t + dt * (y1 - y) / (n - y);
    y = n; t += dt;
  }
  return NaN;
}
const cases: [string, (r: Rng, t: string) => Puzzle, (g: (k: string) => number) => number][] = [
  ["thermal", thermal, (g) => time(g("room temperature at failure"), g("trip temperature"), (T) => (g("rack heat load") * 1e3 - g("wall conductance") * (T - g("outside temperature"))) / (g("room heat capacity") * 1e6), 2)],
  ["flywheel", flywheel, (g) => {
    const w = (n: number) => n * Math.PI / 30, I = g("rotor mass") * (g("rotor diameter") / 200) ** 2 / 2, w1 = w(g("full speed"));
    return 1000 * time(w1, w(g("minimum speed")), (x) => -(g("load power") * 1e5 / g("converter efficiency") + g("windage and bearing losses at full speed") * 1e3 * (x / w1) ** 2) / (I * x), 0.02);
  }],
  ["cable", cable, (g) => {
    const perM = (T: number) => g("current") ** 2 * g("copper resistivity at 20 degC") * 1e-8 / (g("conductor section") * 1e-6) * (1 + g("temperature coefficient") * 1e-3 * (T - 20));
    let T = g("ambient temperature"); for (let i = 0; i < 500; i++) T = g("ambient temperature") + g("thermal resistance per conductor") * perM(T);
    return perM(T) * 2 * g("route length");
  }],
  ["tank", tank, (g) => time(g("initial water height"), g("alarm height"), (h) => (g("make-up flow") / 1e3 - g("discharge coefficient") * Math.PI / 4 * (g("orifice diameter") / 1e3) ** 2 * Math.sqrt(2 * 9.81 * h)) / (Math.PI / 4 * g("tank diameter") ** 2), 1)],
];
for (const [name, gen, solve] of cases) test(`physique : ${name}`, () => {
  for (let i = 0; i < 150; i++) {
    const p = gen(new Rng(`${name}${i}`), "r1"), x = solve(read(p));
    assert.ok(Number.isFinite(x) && x > 20, `${x}`);
    assert.ok(accepts(p, x.toFixed(2)), `cas ${i} : ${x} contre ${p.answer}`);
    assert.ok(!accepts(p, x * 1.05) && !accepts(p, "") && !accepts(p, "abc"));
  }
});
