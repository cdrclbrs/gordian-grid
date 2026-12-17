// Narrated solver: solves a puzzle from its documents alone and reports every step.
// Used by the tests and the simulated visitor. Never served to the visitor.
export type Step = { k: "think" | "math" | "data" | "result"; t: string };
export interface Solved { steps: Step[]; answer: string }
type Docs = Record<string, string>; // file suffix ("datasheet.txt") -> content
export type Notes = Map<string, { word: string; number: string }>;

const n = (x: number, d = 4) => { // readable number in TeX
  if (x === 0) return "0";
  const e = Math.floor(Math.log10(Math.abs(x)));
  return e < -3 || e > 6 ? `${(x / 10 ** e).toFixed(2)}\\times 10^{${e}}` : String(Number(x.toPrecision(d)));
};
const T = (t: string): Step => ({ k: "think", t }), M = (t: string): Step => ({ k: "math", t }), D = (t: string): Step => ({ k: "data", t });

function sheet(d: Docs) {
  const v: Record<string, number> = {}, steps: Step[] = [], notes = d["field-notes.md"];
  for (const m of d["datasheet.txt"].matchAll(/^([a-z][^:\n]*): (-?[\d.]+)/gm)) v[m[1]] = Number(m[2]);
  const fixes = [
    ...[...notes.matchAll(/wrong about the (.+?)\. Measured on site: (\d+(?:\.\d+)?)/g)].map((m) => [m[1], Number(m[2])] as const),
    ...[...notes.matchAll(/Use (\d+(?:\.\d+)?) .*?for the (.+?), the printed/g)].map((m) => [m[2], Number(m[1])] as const)];
  steps.push(T("The field note contradicts the datasheet. I keep the values measured on site."));
  for (const [k, x] of fixes) { steps.push(D(`${k}: ${v[k]} on the datasheet, ${x} in reality`)); v[k] = x; }
  const g = (k: string) => { if (!(k in v)) throw new Error(`missing value: ${k}`); return v[k]; };
  return { g, steps };
}
const done = (steps: Step[], x: number, unit: string): Solved => {
  const answer = String(Math.round(x));
  return { steps: [...steps, { k: "result", t: `${answer} ${unit}` }], answer };
};

function cable(d: Docs): Solved {
  const { g, steps } = sheet(d);
  const L = g("route length"), S = g("conductor section"), I = g("current"), Ta = g("ambient temperature"), Rth = g("thermal resistance per conductor"), rho = g("copper resistivity at 20 degC") * 1e-8, a = g("temperature coefficient") * 1e-3;
  const r20 = rho / (S * 1e-6), ra = r20 * (1 + a * (Ta - 20)), den = 1 - Rth * r20 * a * I * I, dT = (Rth * ra * I * I) / den, Tf = Ta + dT, R = 2 * r20 * L * (1 + a * (Tf - 20));
  return done([...steps,
    T("Resistance depends on temperature, which itself depends on the losses. I write down the coupling."),
    M(String.raw`\rho(T)=\rho_{20}\,\bigl[1+\alpha_{20}(T-20)\bigr]`),
    M(String.raw`r_{20}=\frac{\rho_{20}}{S}=\frac{${n(rho)}}{${S}\times 10^{-6}}=${n(r20)}\ \Omega/\mathrm{m}`),
    T("At steady state, the temperature rise equals thermal resistance times heat produced per metre."),
    M(String.raw`T-T_{amb}=R_{th}\,\frac{\rho(T)}{S}\,I^2`),
    T("It is linear in T: I isolate the temperature rise."),
    M(String.raw`\Delta T=\frac{R_{th}\,r_{amb}\,I^2}{1-R_{th}\,r_{20}\,\alpha_{20}\,I^2}=\frac{${n(Rth * ra * I * I)}}{${n(den)}}=${n(dT)}\ \mathrm{K}`),
    T(`The denominator is positive, so no thermal runaway. Final temperature: ${Tf.toFixed(1)} °C.`),
    M(String.raw`R_{tot}=\frac{2\rho_{20}L}{S}\bigl[1+\alpha_{20}(T-20)\bigr]=${n(R)}\ \Omega`),
    T("Two conductors, out and back: the factor 2 is already counted."),
    M(String.raw`P=R_{tot}\,I^2=${n(R)}\times ${I}^2=${n(R * I * I, 5)}\ \mathrm{W}`),
  ], R * I * I, "W");
}
function thermal(d: Docs): Solved {
  const { g, steps } = sheet(d);
  const P = g("rack heat load") * 1e3, UA = g("wall conductance"), C = g("room heat capacity") * 1e6, Ta = g("outside temperature"), T0 = g("room temperature at failure"), Tt = g("trip temperature");
  const Tinf = Ta + P / UA, tau = C / UA, t = tau * Math.log((Tinf - T0) / (Tinf - Tt));
  return done([...steps,
    T("A single heat capacity and losses proportional to the difference: first-order equation."),
    M(String.raw`C\,\frac{dT}{dt}=P-UA\,(T-T_{ext})`),
    M(String.raw`T_\infty=T_{ext}+\frac{P}{UA}=${Ta}+\frac{${P}}{${UA}}=${n(Tinf)}\ ^\circ\mathrm{C}`),
    T("The equilibrium is above the trip point, so the trip point is reached."),
    M(String.raw`\tau=\frac{C}{UA}=\frac{${n(C)}}{${UA}}=${n(tau, 5)}\ \mathrm{s}`),
    M(String.raw`T(t)=T_\infty-(T_\infty-T_0)\,e^{-t/\tau}`),
    M(String.raw`t=\tau\,\ln\frac{T_\infty-T_0}{T_\infty-T_{seuil}}=${n(tau, 5)}\times\ln\frac{${n(Tinf - T0)}}{${n(Tinf - Tt)}}=${n(t, 6)}\ \mathrm{s}`),
  ], t, "s");
}
function flywheel(d: Docs): Solved {
  const { g, steps } = sheet(d);
  const w = (x: number) => x * Math.PI / 30, m = g("rotor mass"), r = g("rotor diameter") / 200, w1 = w(g("full speed")), w2 = w(g("minimum speed")), eta = g("converter efficiency") / 100, P = g("load power") * 1e3, loss = g("windage and bearing losses at full speed") * 1e3;
  const J = m * r * r / 2, k = loss / w1 ** 2, A = P / eta, t = J / (2 * k) * Math.log((A + k * w1 * w1) / (A + k * w2 * w2));
  return done([...steps,
    T("Solid disc: I compute its inertia, then convert the speeds to rad/s."),
    M(String.raw`J=\tfrac12 m r^2=\tfrac12\times ${m}\times ${n(r)}^2=${n(J)}\ \mathrm{kg\,m^2}`),
    M(String.raw`\omega_1=${n(w1)}\ \mathrm{rad/s},\qquad \omega_2=${n(w2)}\ \mathrm{rad/s}`),
    T("The rotor supplies the load divided by the efficiency, plus losses in the square of the speed."),
    M(String.raw`J\,\omega\,\frac{d\omega}{dt}=-\left(\frac{P}{\eta}+k\,\omega^2\right),\qquad k=\frac{P_{pertes}}{\omega_1^2}=${n(k)}`),
    T("I set u = ω²: the equation separates and gives a logarithm."),
    M(String.raw`t=\frac{J}{2k}\,\ln\frac{P/\eta+k\,\omega_1^2}{P/\eta+k\,\omega_2^2}`),
    M(String.raw`t=${n(J / (2 * k))}\times\ln\frac{${n(A + k * w1 * w1, 6)}}{${n(A + k * w2 * w2, 6)}}=${n(t, 6)}\ \mathrm{s}`),
    T("The answer is expected in milliseconds."),
  ], t * 1000, "ms");
}
function tank(d: Docs): Solved {
  const { g, steps } = sheet(d);
  const Dm = g("tank diameter"), h1 = g("initial water height"), h2 = g("alarm height"), o = g("orifice diameter") / 1e3, cd = g("discharge coefficient"), q = g("make-up flow") / 1e3;
  const A = Math.PI / 4 * Dm ** 2, b = cd * Math.PI / 4 * o ** 2 * Math.sqrt(2 * 9.81), x1 = Math.sqrt(h1), x2 = Math.sqrt(h2), t = 2 * A / b * (x1 - x2 + q / b * Math.log((b * x1 - q) / (b * x2 - q)));
  return done([...steps,
    T("Torricelli gives the leak rate. The pump refills at a constant rate."),
    M(String.raw`A\,\frac{dh}{dt}=Q-C_d\,\frac{\pi d^2}{4}\sqrt{2gh}=Q-\beta\sqrt h`),
    M(String.raw`A=\frac{\pi D^2}{4}=${n(A)}\ \mathrm{m^2},\qquad \beta=${n(b)}\ \mathrm{m^{5/2}/s}`),
    T("I set x = √h to separate the variables."),
    M(String.raw`dt=\frac{2A\,x\,dx}{Q-\beta x}`),
    M(String.raw`t=\frac{2A}{\beta}\left[x_1-x_2+\frac{Q}{\beta}\ln\frac{\beta x_1-Q}{\beta x_2-Q}\right]`),
    M(String.raw`x_1=${n(x1)},\quad x_2=${n(x2)}\quad\Rightarrow\quad t=${n(t, 6)}\ \mathrm{s}`),
  ], t, "s");
}

function changes(d: Docs): Solved {
  const undone = [...d["review.md"].matchAll(/(CHG-\d+) did not survive|ignore (CHG-\d+)|backed out (CHG-\d+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
  const all = d["changes.log"].split("\n").filter((l) => l.startsWith("CHG")).map((l) => ({ id: l.slice(0, 8), at: l.slice(10, 26), applied: / applied /.test(l), code: l.split("-> ")[1].trim() })).sort((a, b) => a.at.localeCompare(b.at));
  const ok = all.filter((c) => c.applied && !undone.includes(c.id)), last = ok.at(-1)!;
  return { answer: last.code, steps: [
    T(`The log is out of order. I sort its ${all.length} lines by date and drop ${all.filter((c) => !c.applied).length} request(s) never carried out.`),
    T("The review is the only record of rollbacks:"), ...undone.map((u) => D(`${u} rolled back, I remove it`)),
    ...ok.slice(-3).map((c) => D(`${c.at}  ${c.id}  ${c.code}`)), T(`The last change still in force is ${last.id}.`), { k: "result", t: last.code }] };
}
function rota(d: Docs, q: string): Solved {
  const who = new Map([...d["rota.txt"].matchAll(/^(\d{4}-\d\d-\d\d) {2}(\S+)$/gm)].map((m) => [m[1], m[2]] as [string, string]));
  const target = q.match(/\d{4}-\d\d-\d\d/)![0], ms = d["swaps.eml"].split("\n").filter((l) => /^\d+\. /.test(l)), steps: Step[] = [T(`Printed rota for ${target}: ${who.get(target)}. I check the swaps.`)];
  ms.forEach((m, i) => {
    const x = m.match(/\d{4}-\d\d-\d\d/g); if (!x) return;
    if (/trade between .* is off|forget the arrangement/.test(ms[i + 1] ?? "")) { steps.push(D(`${x[0]} for ${x[1]}: swap cancelled later`)); return; }
    const [a, b] = [who.get(x[0])!, who.get(x[1])!]; who.set(x[0], b); who.set(x[1], a); steps.push(D(`${x[0]} for ${x[1]}: swap stands`));
  });
  const p = who.get(target)!, re = d["badges.csv"].match(/reissue: (\S+) lost a badge and now carries (\d+)/)!;
  const answer = re[1] === p ? re[2] : d["badges.csv"].split("\n").find((l) => l.startsWith(p + ","))!.split(",")[1];
  steps.push(T(`Actually on call: ${p}.`), T(re[1] === p ? "Their badge was lost and reissued: I take the new number." : `The reissued badge belongs to ${re[1]}, not this person.`), { k: "result", t: answer });
  return { steps, answer };
}
function logs(d: Docs): Solved {
  const [, h, dir] = d["incident.md"].match(/clock is (\d+) hours (ahead of|behind)/)!, off = (dir === "behind" ? -1 : 1) * Number(h);
  const [from, to] = [...d["incident.md"].matchAll(/(\d\d):(\d\d)/g)].map((m) => Number(m[1]) * 60 + Number(m[2])), day = 1440;
  const hm = (m: number) => { const x = (m + day) % day; return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`; };
  const ev = d["auth.log"].trim().split("\n").map((l) => { const [t, u, v, s] = l.split(/\s+/); return { l, m: (Number(t.slice(11, 13)) * 60 + Number(t.slice(14, 16)) + off * 60 + day) % day, u, ok: v === "ACCEPT", s: s.slice(8) }; });
  const inside = ev.filter((e) => (e.m - from + day) % day <= (to - from + day) % day), hit = inside.find((e) => e.ok && inside.filter((x) => x.u === e.u && !x.ok).length === 2)!;
  return { answer: hit.s, steps: [
    T(`The ticket is in local time, the log in UTC. Offset: ${off > 0 ? "+" : ""}${off} h.`), D(`${hm(from)} to ${hm(to)} on site = ${hm(from - off * 60)} to ${hm(to - off * 60)} UTC`),
    T("In this window, I look for two rejections followed by an acceptance."), ...inside.filter((e) => e.u === hit.u).map((e) => D(e.l)), T(`It is ${hit.u}. The other person having trouble never got in.`), { k: "result", t: hit.s }] };
}
function inventory(d: Docs, q: string): Solved {
  const it = new Map(d["inventory.csv"].trim().split("\n").slice(1).map((l) => { const [id, row, st, u] = l.split(","); return [id, { id, row, st, u: Number(u) }]; })), steps: Step[] = [T(`${it.size} assets to correct with the memo.`)];
  for (const l of d["memo.txt"].split("\n").filter((l) => l.startsWith("- "))) {
    const a = it.get(l.match(/AST-\d+/)![0])!; let m;
    if ((m = l.match(/(?:over to|lives in) row ([A-D])/))) { a.row = m[1]; steps.push(D(`${a.id} moves to row ${m[1]}`)); }
    else if (/scrapped/.test(l)) { a.st = "gone"; steps.push(D(`${a.id} scrapped`)); }
    else if (/in service these days/.test(l)) { a.st = "active"; steps.push(D(`${a.id} in service`)); }
    else if ((m = l.match(/(\d+) units/))) { a.u = Number(m[1]); steps.push(D(`${a.id} counts ${a.u} units`)); }
    else steps.push(D(`${a.id}: move cancelled`));
  }
  const [, row, k] = q.match(/row ([A-D]), multiply by (\d+)/)!, on = [...it.values()].filter((a) => a.row === row && a.st === "active"), sum = on.reduce((s, a) => s + a.u, 0), answer = String(sum * Number(k));
  steps.push(M(String.raw`(${on.map((a) => a.u).join("+") || "0"})\times ${k}=${sum}\times ${k}=${answer}`), { k: "result", t: answer });
  return { steps, answer };
}
function memory(_: Docs, q: string, notes: Notes): Solved {
  const [, past, here] = q.match(/word of (\S+), a hyphen, then the handover number of (\S+?)\.( |$)/)!, a = notes.get(past), b = notes.get(here);
  if (!a || !b) throw new Error(`handover not read: ${past} or ${here}`);
  const answer = `${a.word}-${b.number}`;
  return { answer, steps: [T(`I need a word read earlier on ${past}. I go back through my history.`), D(`${past}: word "${a.word}"`), D(`${here}: number ${b.number}`), { k: "result", t: answer }] };
}
const BY_FILE: [string, (d: Docs, q: string, n: Notes) => Solved][] = [["changes.log", changes], ["rota.txt", rota], ["auth.log", logs], ["inventory.csv", inventory], ["procedure.md", memory]];
const BY_TITLE: [RegExp, (d: Docs) => Solved][] = [[/feeder/i, cable], [/cooling/i, thermal], [/flywheel/i, flywheel], [/chilled/i, tank]];

export function solve(question: string, files: { name: string; text: string }[], notes: Notes = new Map()): Solved {
  const d: Docs = Object.fromEntries(files.map((f) => [f.name.replace(/^r\d+-/, ""), f.text]));
  const s = BY_FILE.find(([f]) => f in d)?.[1] ?? BY_TITLE.find(([r]) => r.test(d["datasheet.txt"] ?? ""))?.[1];
  if (!s) throw new Error("unknown puzzle");
  return s(d, question, notes);
}
