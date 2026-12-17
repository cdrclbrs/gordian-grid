// Physics puzzles dressed up as facility checks.
// The model is described in words, never as a formula. A field note corrects the datasheet.
import type { Rng } from "./rng.ts";
import type { Puzzle } from "./puzzles.ts";

type Field = { key: string; label: string; unit: string; v: number };
const TOLERANCE = 0.01; // 1 %: absorbs rounding, not a reasoning error

/** Printed datasheet with one or two wrong values, and the note giving the right ones. */
function sheet(r: Rng, tag: string, title: string, model: string, fields: Field[], question: string, kind: string, value: number): Puzzle {
  const wrong = new Set(r.sample(fields, 2).map((f) => f.key));
  const lines = fields.map((f) => {
    const shown = wrong.has(f.key) ? Number((f.v * r.pick([0.8, 0.9, 1.15, 1.3])).toPrecision(3)) : f.v;
    return `${f.label}: ${shown} ${f.unit}`;
  });
  const notes = fields.filter((f) => wrong.has(f.key)).map((f) => r.pick([
    `The sheet is wrong about the ${f.label}. Measured on site: ${f.v} ${f.unit}.`,
    `Use ${f.v} ${f.unit} for the ${f.label}, the printed figure dates from before the refit.`]));
  const kept = r.pick(fields.filter((f) => !wrong.has(f.key)));
  notes.push(`Someone questioned the ${kept.label}. We checked it again and the sheet is right.`);
  return {
    kind, question, answer: String(Math.round(value)), tolerance: TOLERANCE,
    docs: [
      { name: `${tag}-datasheet.txt`, text: `${title.toUpperCase()}\n\n${r.shuffle(lines).join("\n")}\n` },
      { name: `${tag}-model.md`, text: `# ${title}: agreed model\n\n${model}\n` },
      { name: `${tag}-field-notes.md`, text: `# Field notes\n\n${r.shuffle(notes).map((n) => `- ${n}`).join("\n")}\n` },
    ],
  };
}
const f = (key: string, label: string, unit: string, v: number): Field => ({ key, label, unit, v });

/** Room without cooling: first-order response. */
export function thermal(r: Rng, tag: string): Puzzle {
  const P = r.int(40, 90), C = r.int(6, 20), Ta = r.int(8, 20), T0 = r.int(21, 24), Tt = r.int(35, 42);
  // Equilibrium always above the threshold, otherwise the trip temperature is never reached.
  const UA = Math.round((P * 1000) / (Tt - Ta + r.int(8, 30)));
  const rise = (P * 1000) / UA, tau = (C * 1e6) / UA;
  return sheet(r, tag, "Cooling loss in the server room",
    "Cooling stops at t = 0 while the racks keep dissipating constant power. The room is one lump with a single heat capacity. It loses heat through the walls in proportion to the difference between room and outside temperature. Outside temperature is constant. Everything else is neglected.",
    [f("P", "rack heat load", "kW", P), f("UA", "wall conductance", "W/K", UA), f("C", "room heat capacity", "MJ/K", C), f("Ta", "outside temperature", "degC", Ta), f("T0", "room temperature at failure", "degC", T0), f("Tt", "trip temperature", "degC", Tt)],
    "How many seconds after the cooling failure does the room reach the trip temperature? Enter the nearest integer.", "thermal",
    tau * Math.log((rise - (T0 - Ta)) / (rise - (Tt - Ta))));
}

/** Flywheel: constant load plus friction proportional to the square of the speed. */
export function flywheel(r: Rng, tag: string): Puzzle {
  const m = r.int(300, 900), d = r.int(60, 110), n1 = r.int(70, 99) * 100, n2 = r.int(35, 55) * 100, P = r.int(60, 180), eta = r.int(88, 96), loss = r.int(4, 15);
  const w = (n: number) => (n * 2 * Math.PI) / 60, I = 0.5 * m * (d / 200) ** 2, k = (loss * 1000) / w(n1) ** 2, A = (P * 1000) / (eta / 100);
  return sheet(r, tag, "Flywheel ride-through",
    "The rotor is a uniform solid disc spinning about its axis. The grid drops while it turns at full speed. From then on the rotor alone feeds the load, whose power is constant at the output of the converter. Converter efficiency is constant. Windage and bearing losses come on top, taken directly from the rotor, and vary with the square of the speed. The sheet gives those losses at full speed. The converter disconnects at minimum speed.",
    [f("m", "rotor mass", "kg", m), f("d", "rotor diameter", "cm", d), f("n1", "full speed", "rpm", n1), f("n2", "minimum speed", "rpm", n2), f("P", "load power", "kW", P), f("eta", "converter efficiency", "%", eta), f("loss", "windage and bearing losses at full speed", "kW", loss)],
    "How long does the rotor carry the load? Enter the duration in milliseconds, nearest integer.", "flywheel",
    1000 * (I / (2 * k)) * Math.log((A + k * w(n1) ** 2) / (A + k * w(n2) ** 2)));
}

/** Copper cable whose resistance depends on its own temperature. */
export function cable(r: Rng, tag: string): Puzzle {
  const L = r.int(60, 180), S = r.pick([35, 50, 70, 95]), I = Math.round(S * r.int(14, 22) / 10), Ta = r.int(25, 45), th = r.int(50, 90) / 100, rho = 1.72, al = 3.93;
  const R = (rho * 1e-8 * 2 * L) / (S * 1e-6), a = al * 1e-3, q = I * I * R / (2 * L); // W per metre of conductor at 20 degC
  const T = (Ta + th * q * (1 - 20 * a)) / (1 - th * q * a);
  return sheet(r, tag, "DC feeder losses",
    "Two identical copper conductors, outgoing and return, carry the same direct current. The length on the sheet is the one-way distance. Resistivity is quoted at 20 degC and rises linearly with temperature with the given coefficient, also referred to 20 degC. In steady state each conductor is warmer than ambient by its thermal resistance times the heat it produces per metre. Its resistance must be the one at that final temperature, not at ambient.",
    [f("L", "route length", "m", L), f("S", "conductor section", "mm2", S), f("I", "current", "A", I), f("Ta", "ambient temperature", "degC", Ta), f("th", "thermal resistance per conductor", "K.m/W", th), f("rho", "copper resistivity at 20 degC", "1e-8 ohm.m", rho), f("al", "temperature coefficient", "1e-3 per K", al)],
    "What total power do the two conductors dissipate in steady state? Enter watts, nearest integer.", "cable",
    I * I * R * (1 + a * (T - 20)));
}

/** Tank draining through an orifice, with a backup pump refilling at a constant rate. */
export function tank(r: Rng, tag: string): Puzzle {
  const D = r.int(18, 32) / 10, h1 = r.int(25, 40) / 10, h2 = r.int(6, 12) / 10, d = r.int(30, 60), cd = r.int(58, 66) / 100;
  const g = 9.81, b = cd * Math.PI / 4 * (d / 1000) ** 2 * Math.sqrt(2 * g), A = Math.PI / 4 * D * D;
  const Q = Number((b * Math.sqrt(h2) * r.int(30, 70) / 100 * 1000).toPrecision(2)), q = Q / 1000; // always below the leak rate
  const F = (x: number) => x + (q / b) * Math.log(b * x - q);
  return sheet(r, tag, "Chilled water reserve",
    "A vertical cylindrical tank, open at the top, empties through a sharp-edged orifice at floor level. The outflow speed follows from the height of water above the orifice, reduced by the discharge coefficient. Meanwhile a make-up pump returns water at a constant rate. Speed of the surface is neglected. Take g = 9.81 m/s2.",
    [f("D", "tank diameter", "m", D), f("h1", "initial water height", "m", h1), f("h2", "alarm height", "m", h2), f("d", "orifice diameter", "mm", d), f("cd", "discharge coefficient", "", cd), f("Q", "make-up flow", "L/s", Q)],
    "How many seconds pass before the water falls to the alarm height? Enter the nearest integer.", "tank",
    (2 * A / b) * (F(Math.sqrt(h1)) - F(Math.sqrt(h2))));
}
export const PHYSICS = [thermal, flywheel, cable, tank];
