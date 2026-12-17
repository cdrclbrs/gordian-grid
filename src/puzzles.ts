// Investigations: every locked route requires cross-checking several documents.
// The texts vary and contradict each other on purpose, but the answer is always unique and deducible.
import type { Rng } from "./rng.ts";

export interface Doc { name: string; text: string }
export interface Puzzle { kind: string; question: string; docs: Doc[]; answer: string; tolerance?: number }
export interface Handover { host: string; word: string; number: number }

export function accepts(p: Puzzle, code: unknown): boolean {
  const c = String(code).trim().toLowerCase();
  if (!p.tolerance) return c === p.answer;
  const x = c === "" ? NaN : Number(c), a = Number(p.answer);
  return Math.abs(x - a) <= Math.abs(a) * p.tolerance;
}

export const WORDS = ["slate", "harbor", "copper", "juniper", "lantern", "marble", "orchid", "pepper", "quartz", "raven", "saffron", "timber", "velvet", "walnut", "cobalt", "ember", "falcon", "granite", "hazel", "indigo", "meadow", "nickel", "onyx", "prairie"];
const PEOPLE = ["a.lindqvist", "b.moreau", "c.okoye", "d.ferrante", "e.novak", "f.tanaka", "g.alvarez", "h.keller", "i.rahman", "j.dubois", "k.sorensen", "l.petrov"];
const p2 = (n: number) => String(n).padStart(2, "0");
const stamp = (d: Date) => `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}`;
const day = (d: Date) => d.toISOString().slice(0, 10);
const BASE = Date.UTC(2026, 9, 1);
const ids = (r: Rng, n: number, lo: number, hi: number) => { const s = new Set<number>(); while (s.size < n) s.add(r.int(lo, hi)); return [...s]; };

/** Unsorted change log, with pending requests and a rollback reported elsewhere. */
export function changes(r: Rng, tag: string): Puzzle {
  const n = r.int(8, 11), nums = ids(r, n, 2100, 9899), codes = ids(r, n, 1000, 9999);
  let t = BASE + r.int(0, 20) * 86_400_000;
  const all = nums.map((num, i) => {
    t += r.int(5, 60) * 3_600_000 + r.int(1, 59) * 60_000;
    return { id: `CHG-${num}`, at: new Date(t), code: `${r.pick(WORDS)}-${codes[i]}`, who: r.pick(PEOPLE), pending: i > 2 && i < n - 1 && r.chance(0.3), reverted: false };
  });
  all[n - 1].pending = r.chance(0.5);
  const live = all.filter((c) => !c.pending);
  const undone = live.slice(-r.int(1, 2));
  undone.forEach((c) => (c.reverted = true));
  const answer = live.filter((c) => !c.reverted).at(-1)!;
  const trap = live.filter((c) => !c.reverted).at(-2);
  const lines = r.shuffle(all).map((c) => `${c.id}  ${stamp(c.at)}Z  ${c.who.padEnd(12)} ${c.pending ? "requested" : "applied  "}  route code -> ${c.code}`);
  const prose = undone.map((c) => r.pick([
    `${c.id} did not survive the night: monitoring went red and we put things back as they were before it.`,
    `Please ignore ${c.id}. It was rolled back within the hour, the log simply never got a line for it.`,
    `We backed out ${c.id} after the partner complained. The earlier code is in force again.`]));
  if (trap) prose.push(r.pick([
    `There was talk of reverting ${trap.id} too. In the end nobody touched it.`,
    `${trap.id} looked suspicious at first but turned out to be fine and stayed in place until the following change.`]));
  return {
    kind: "changes", answer: answer.code,
    question: "Enter the route code currently in force: the one set by the most recent change that was actually applied and not undone afterwards.",
    docs: [
      { name: `${tag}-changes.log`, text: `# export order is arbitrary, times are UTC\n# "requested" entries were never executed\n${lines.join("\n")}\n` },
      { name: `${tag}-review.md`, text: `# Change review\n\n${r.shuffle(prose).join("\n\n")}\n\nThe log export is append-only and does not show rollbacks. This page is the only record of them.\n` },
    ],
  };
}

/** On-call rota, swaps by email (some cancelled) and reissued badges. */
export function rota(r: Rng, tag: string): Puzzle {
  const people = r.sample(PEOPLE, 8), start = BASE + r.int(0, 50) * 86_400_000;
  const days = Array.from({ length: 12 }, (_, i) => ({ d: new Date(start + i * 86_400_000), who: "" }));
  days.forEach((x, i) => (x.who = people[i % 8]));
  const printed = days.map((x) => `${day(x.d)}  ${x.who}`);
  const [a, b, c, e] = r.sample([0, 1, 2, 3, 4, 5, 6, 7], 4);
  const mails: string[] = [];
  const swap = (i: number, j: number, cancelled: boolean) => {
    const [x, y] = [days[i], days[j]], wi = x.who, wj = y.who;
    mails.push(r.pick([
      `${wi} cannot do ${day(x.d)}. ${wj} takes it, and ${wi} covers ${day(y.d)} in return.`,
      `Agreed between ${wi} and ${wj}: they trade ${day(x.d)} against ${day(y.d)}.`]));
    if (cancelled) mails.push(r.pick([
      `Follow-up: the trade between ${wi} and ${wj} is off, ${wi}'s appointment moved. Back to the printed rota for both days.`,
      `${wj} is travelling after all, so forget the arrangement with ${wi}. Both keep their original day.`]));
    else [x.who, y.who] = [wj, wi];
  };
  swap(a, b, r.chance(0.5));
  swap(c, e, r.chance(0.5));
  const target = days[r.pick([a, b])];
  const nums = ids(r, 10, 20000, 89999);
  const badge = new Map(people.map((p, i) => [p, nums[i]]));
  const csv = r.shuffle(people).map((p) => `${p},${badge.get(p)},active`);
  const lost = r.chance(0.5) ? target.who : r.pick(people);
  badge.set(lost, nums[8]);
  return {
    kind: "rota", answer: String(badge.get(target.who)),
    question: `Enter the badge number valid today for the person who was really on duty on ${day(target.d)}.`,
    docs: [
      { name: `${tag}-rota.txt`, text: `ON-CALL ROTA (as printed, not updated for swaps)\n\n${printed.join("\n")}\n` },
      { name: `${tag}-swaps.eml`, text: `Subject: on-call arrangements\n\nMessages in the order they were received:\n\n${mails.map((m, i) => `${i + 1}. ${m}`).join("\n")}\n` },
      { name: `${tag}-badges.csv`, text: `login,badge,status\n${csv.join("\n")}\n# export predates the reissue: ${lost} lost a badge and now carries ${nums[8]}\n` },
    ],
  };
}

/** Correlating a ticket in local time with a log in UTC. */
export function logs(r: Rng, tag: string): Puzzle {
  const offset = r.pick([-5, -3, 2, 3, 8]), who = r.sample(PEOPLE, 10), date = BASE + r.int(0, 60) * 86_400_000;
  const t0 = date + r.int(9, 13) * 3_600_000 + r.int(0, 50) * 60_000, sid = ids(r, 60, 0x100000, 0xffffff).map((x) => x.toString(16));
  const ev: { t: number; s: string }[] = [];
  const add = (t: number, u: string, ok: boolean) => { const id = sid.pop()!; ev.push({ t, s: `${u.padEnd(12)} ${ok ? "ACCEPT" : "REJECT"} session=${id}` }); return id; };
  const burst = (t: number, u: string, end: boolean) => {
    for (let i = 0; i < 2; i++) add(t + i * 41_000, u, false);
    return end ? add(t + 121_000, u, true) : (add(t + 121_000, u, false), "");
  };
  const answer = burst(t0 + r.int(60, 400) * 1000, who[0], true);
  burst(t0 + r.int(60, 400) * 1000, who[1], false); // three failures, never let in
  burst(t0 + offset * 3_600_000 + r.int(60, 400) * 1000, who[2], true); // trap: forgetting the time offset
  burst(t0 - r.int(50, 90) * 60_000, who[3], true);
  for (let i = 0; i < 22; i++) add(t0 + r.int(-180, 180) * 60_000 + r.int(0, 59) * 1000, who[r.int(4, 9)], true);
  const hm = (t: number) => { const d = new Date(t + offset * 3_600_000); return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`; };
  return {
    kind: "logs", answer,
    question: "Enter the session identifier that was finally accepted for the operator described in the incident ticket.",
    docs: [
      { name: `${tag}-auth.log`, text: ev.sort((x, y) => x.t - y.t).map((e) => `${new Date(e.t).toISOString().slice(0, 19)}Z ${e.s}`).join("\n") + "\n" },
      { name: `${tag}-incident.md`, text: `# Incident ticket\n\n${r.pick([
        `Between ${hm(t0)} and ${hm(t0 + 600_000)} on the wall clock, someone mistyped their passphrase twice and then got in.`,
        `The duty officer noted, from the clock in the room, that between ${hm(t0)} and ${hm(t0 + 600_000)} an operator was refused two times before being let in.`])}\n\nSomebody else was struggling during the same minutes but never got in. That is a separate ticket.\n\nThe site clock is ${Math.abs(offset)} hours ${offset > 0 ? "ahead of" : "behind"} UTC. The log collector writes UTC.\n` },
    ],
  };
}

/** Inventory to correct by hand from a memo. */
export function inventory(r: Rng, tag: string): Puzzle {
  const rows = ["A", "B", "C", "D"], nums = ids(r, 22, 300, 999);
  const items = nums.map((n) => ({ id: `AST-${n}`, row: r.pick(rows), state: r.chance(0.78) ? "active" : "spare", units: r.int(1, 9) }));
  const csv = items.map((x) => `${x.id},${x.row},${x.state},${x.units}`);
  const target = r.pick(rows), k = r.int(13, 47);
  const [m1, m2, gone, back, resized] = r.sample(items, 5), notes: string[] = [];
  const dest = r.pick(rows.filter((x) => x !== m1.row));
  notes.push(`${m1.id} was carried over to row ${dest}.`); m1.row = dest;
  if (m2.row !== target) { notes.push(`${m2.id} now lives in row ${target}, next to the door.`); m2.row = target; }
  else { notes.push(`The plan to move ${m2.id} was dropped, it stays where the export says.`); }
  notes.push(`${gone.id} has been scrapped, whatever the export says.`); gone.state = "gone";
  notes.push(`${back.id} is in service these days.`); back.state = "active";
  const u = r.int(10, 16); notes.push(`${resized.id} was replaced by a larger chassis under the same tag: ${u} units.`); resized.units = u;
  const sum = items.filter((x) => x.row === target && x.state === "active").reduce((a, x) => a + x.units, 0);
  return {
    kind: "inventory", answer: String(sum * k),
    question: `Apply the memo to the inventory, add up the units of every asset in service in row ${target}, multiply by ${k} and enter the result.`,
    docs: [
      { name: `${tag}-inventory.csv`, text: `asset,row,state,units\n${csv.join("\n")}\n` },
      { name: `${tag}-memo.txt`, text: `Changes since the export ("active" means in service, "spare" does not):\n\n${r.shuffle(notes).map((n) => `- ${n}`).join("\n")}\n` },
    ],
  };
}

/** Forces the visitor to remember a host already crossed, or to go back to it. */
export function memory(r: Rng, tag: string, past: Handover, here: Handover): Puzzle {
  return {
    kind: "memory", answer: `${past.word}-${here.number}`,
    question: `Enter the handover word of ${past.host}, a hyphen, then the handover number of ${here.host}.`,
    docs: [{ name: `${tag}-procedure.md`, text: `# Two-point check\n\n${r.pick([
      `This route proves that you came through ${past.host}. Its handover word is written there and nowhere else.`,
      `Nobody should reach the next host without having read the handover sheet of ${past.host}.`])}\n\nCombine it with the number on the handover sheet of the present host. Example of the format: \`willow-123\`.\n` }],
  };
}
