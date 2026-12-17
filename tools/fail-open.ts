// Sets every lure route to "Fail open": once the quota is exhausted, sites answer without it.
// Wrangler cannot set this option. Usage: CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... node tools/fail-open.ts
const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
if (!account || !token) throw new Error("CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required");

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, { ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" } });
  const body = await res.json() as { success: boolean; result: T; errors: unknown };
  if (!body.success) throw new Error(`${path}: ${JSON.stringify(body.errors)}`);
  return body.result;
}
interface Route { id: string; pattern: string; script?: string; request_limit_fail_open?: boolean }

for (const zone of await api<{ id: string }[]>(`/zones?account.id=${account}&per_page=50`)) {
  const path = `/zones/${zone.id}/workers/routes`;
  for (const r of await api<Route[]>(path)) {
    if (r.script !== "bastion-gateway") continue;
    if (!r.request_limit_fail_open) await api(`${path}/${r.id}`, { method: "PUT", body: JSON.stringify({ pattern: r.pattern, script: r.script, request_limit_fail_open: true }) });
    const now = await api<Route>(`${path}/${r.id}`);
    console.log(now.pattern, now.request_limit_fail_open ? "fail open" : "FAIL CLOSED");
    if (!now.request_limit_fail_open) process.exitCode = 1;
  }
}
