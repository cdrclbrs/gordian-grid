import { inList, normIp, splitList } from "./detect.ts";

/** Test rules: who is diverted no matter what. Set from the dashboard or the configuration. */
export interface Rules { ips: string[]; fps: string[] }
interface RulesEnv { IOC: KVNamespace; TEST_IPS: string; TEST_FINGERPRINTS: string }
const KEY = "rules:test";
let cache: { rules: Rules; at: number } | null = null;

async function stored(kv: KVNamespace): Promise<Rules> {
  if (!cache || Date.now() - cache.at > 120_000) cache = { rules: (await kv.get<Rules>(KEY, { type: "json", cacheTtl: 60 })) ?? { ips: [], fps: [] }, at: Date.now() };
  return cache.rules;
}
export async function loadRules(env: RulesEnv): Promise<Rules> {
  const { ips, fps } = await stored(env.IOC);
  return { ips: [...ips, ...splitList(env.TEST_IPS)], fps: [...fps, ...splitList(env.TEST_FINGERPRINTS)] };
}
export async function setRule(kv: KVNamespace, kind: unknown, value: unknown, on: boolean): Promise<string | null> {
  if (typeof value !== "string" || (kind === "ip" ? !normIp(value) : kind !== "fp" || !/^[0-9a-f]{20}$/.test(value))) return "invalid value";
  const old = await stored(kv), key = kind === "ip" ? "ips" : "fps", list = old[key].filter((x) => x !== value);
  const rules = { ...old, [key]: on ? [...list, value] : list };
  await kv.put(KEY, JSON.stringify(rules));
  cache = { rules, at: Date.now() };
  return null;
}

export interface SimEnv { SIM_IPS?: string; SIM_URL?: string; SIM_TARGET?: string }
/** Simulated access: for SIM_IPS only, SIM_URL redirects to SIM_TARGET, which then serves the lure. The rest of the sites is unchanged. */
export function simulation(url: string, ip: string, env: SimEnv): "redirect" | "lure" | null {
  if (!env.SIM_URL || !env.SIM_TARGET || !inList(ip, splitList(env.SIM_IPS))) return null;
  const { hostname, pathname } = new URL(url);
  if (hostname + pathname.replace(/\/$/, "") === env.SIM_URL) return "redirect";
  return hostname === new URL(env.SIM_TARGET).hostname ? "lure" : null;
}
