import { normIp } from "./detect.ts";

export interface IocMeta { etag: string | null; count: number; updated: string; checked: string; note?: string }
const KEY = "ioc:ips";

/** Daily collection. Never replaces a good list with a dubious response. */
export async function refreshIoc(kv: KVNamespace, url: string): Promise<IocMeta> {
  const now = new Date().toISOString();
  const prev = (await kv.getWithMetadata<IocMeta>(KEY)).metadata;
  const res = await fetch(url, {
    headers: { "user-agent": "ioc-collector/1.0", ...(prev?.etag ? { "if-none-match": prev.etag } : {}) },
  });
  if (res.status === 304 && prev) return prev;
  if (!res.ok) throw new Error(`IOC feed: HTTP ${res.status}`);
  const ips = new Set<string>();
  for (const line of (await res.text()).split("\n")) {
    const n = line.startsWith("#") ? null : normIp(line);
    if (n) ips.add(n);
  }
  if (ips.size === 0) throw new Error("IOC feed empty or unreadable: previous list kept");
  if (prev && ips.size < prev.count / 2) throw new Error(`IOC feed suspicious (${ips.size} IPs vs ${prev.count}): previous list kept`);
  const meta: IocMeta = { etag: res.headers.get("etag"), count: ips.size, updated: now, checked: now };
  await kv.put(KEY, [...ips].join("\n"), { metadata: meta });
  cache = null;
  return meta;
}

let cache: { set: Set<string>; meta: IocMeta | null; at: number } | null = null;

export async function loadIoc(kv: KVNamespace) {
  if (cache && Date.now() - cache.at < 300_000) return cache;
  const r = await kv.getWithMetadata<IocMeta>(KEY, { cacheTtl: 300 });
  cache = { set: new Set(r.value ? r.value.split("\n") : []), meta: r.metadata, at: Date.now() };
  return cache;
}
