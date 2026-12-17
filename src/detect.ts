// Detection: IP (exact or CIDR), offensive agent User-Agents, browser fingerprint.

/** Markers published by offensive.agency (ARTEX profile). An operator can change them: secondary signal only. */
export const AGENT_UA = [
  /\b(artex|antifox|elenxa|kestrel|scopeweaver|xz)-enrich\/\d/i,
  /\bARTEX-Assessment\/\d/i,
  /\bartex-readonly\/\d/i,
  /^Mozilla\/5\.0 ARTeX/i,
  /\bspa-api-recon\b/i,
  /^norma\/0\.\d/i,
  /^antifox\/1\.\d/i,
  /\bALKAID-AssetIcon\/\d/i,
];
export const matchAgentUA = (ua: string) => AGENT_UA.some((r) => r.test(ua));

/** Chrome only: Edge, Opera and the like also announce themselves as "Chrome". */
export const isChrome = (ua: string) => /\b(Chrome|CriOS)\/\d/.test(ua) && !/\b(Edg|EdgA|EdgiOS|OPR|SamsungBrowser|Vivaldi|YaBrowser)\//.test(ua);

function parseIp(ip: string): { v: 4 | 6; n: bigint } | null {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
    const p = ip.split(".").map(Number);
    return p.some((x) => x > 255) ? null : { v: 4, n: p.reduce((a, x) => (a << 8n) | BigInt(x), 0n) };
  }
  if (!ip.includes(":") || !/^[0-9a-f:]+$/i.test(ip)) return null;
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const l = halves[0] ? halves[0].split(":") : [], r = halves[1] ? halves[1].split(":") : [];
  const gap = 8 - l.length - r.length;
  if (halves.length === 2 ? gap < 1 : gap !== 0) return null;
  const g = [...l, ...Array(gap).fill("0"), ...r];
  if (g.some((x) => !/^[0-9a-f]{1,4}$/i.test(x))) return null;
  return { v: 6, n: g.reduce((a, x) => (a << 16n) | BigInt("0x" + x), 0n) };
}

/** Canonical form, to compare two spellings of the same IPv6. */
export function normIp(ip: string): string | null {
  const p = parseIp(ip.trim());
  return p && `${p.v}:${p.n.toString(16)}`;
}

export function inList(ip: string, rules: string[]): boolean {
  const a = parseIp(ip);
  if (!a) return false;
  return rules.some((rule) => {
    const [net, len] = rule.split("/");
    const b = parseIp(net);
    if (!b || b.v !== a.v) return false;
    const bits = a.v === 4 ? 32 : 128;
    const n = len === undefined ? bits : Number(len);
    if (!Number.isInteger(n) || n < 0 || n > bits) return false;
    const shift = BigInt(bits - n);
    return a.n >> shift === b.n >> shift;
  });
}

export const splitList = (s: string | undefined) => (s ?? "").split(",").map((x) => x.trim()).filter(Boolean);

/**
 * Stable browser fingerprint. Deliberately without the TLS extensions hash:
 * Chrome shuffles their order on every connection. JA4 would be better but requires Bot Management.
 */
export async function fingerprint(req: Request): Promise<string> {
  const h = req.headers;
  const src = ["user-agent", "accept-language", "sec-ch-ua", "sec-ch-ua-platform", "sec-ch-ua-mobile"].map((k) => h.get(k) ?? "").join("\n");
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(src)));
  return [...d.slice(0, 10)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
