import test from "node:test";
import assert from "node:assert/strict";
import { inList, isChrome, matchAgentUA, normIp } from "../src/detect.ts";
import { loadIoc, refreshIoc } from "../src/ioc.ts";

test("IP and CIDR, v4 and v6", () => {
  assert.ok(inList("203.0.113.9", ["203.0.113.0/24"]));
  assert.ok(!inList("203.0.114.9", ["203.0.113.0/24"]));
  assert.ok(inList("2001:db8::1", ["2001:db8::/32"]));
  assert.equal(normIp("2001:DB8:0:0:0:0:0:1"), normIp("2001:db8::1"));
  for (const bad of ["", "1.2.3", "999.1.1.1", "x", "1::2::3"]) assert.equal(normIp(bad), null);
  assert.ok(!inList("1.2.3.4", ["", "nimporte", "1.2.3.4/99"]));
});

test("known User-Agents match, browsers are spared", () => {
  for (const ua of ["artex-enrich/1.0", "ARTEX-Assessment/1.0 (engagement=x)", "norma/0.4", "Mozilla/5.0 (spa-api-recon spider)"]) assert.ok(matchAgentUA(ua), ua);
  assert.ok(!matchAgentUA("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36"));
});

test("Chrome, but not its derivatives", () => {
  const c = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
  assert.ok(isChrome(c));
  for (const ua of [c + " Edg/143.0.0.0", c + " OPR/120.0.0.0", "Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0", "curl/8"]) assert.ok(!isChrome(ua), ua);
});

test("collection: 304, empty list and sudden drop keep the good list", async () => {
  let value: string | null = null, metadata: unknown = null, next: Response, sent: Headers;
  const kv = { getWithMetadata: async () => ({ value, metadata }), put: async (_: string, v: string, o: { metadata: unknown }) => { value = v; metadata = o.metadata; } } as never;
  globalThis.fetch = (async (_: string, i: RequestInit) => { sent = new Headers(i.headers); return next; }) as never;
  next = new Response("# c\n192.0.2.1\n192.0.2.2\n192.0.2.3\n2001:db8::5\nrebut\n", { headers: { etag: '"a"' } });
  assert.equal((await refreshIoc(kv, "u")).count, 4);
  assert.ok((await loadIoc(kv)).set.has(normIp("2001:db8:0::5")!));
  next = new Response(null, { status: 304 });
  assert.equal((await refreshIoc(kv, "u")).count, 4);
  assert.equal(sent!.get("if-none-match"), '"a"');
  for (const bad of ["", "<html>panne</html>", "192.0.2.1\n"]) { next = new Response(bad); await assert.rejects(refreshIoc(kv, "u")); }
  next = new Response("x", { status: 500 }); await assert.rejects(refreshIoc(kv, "u"));
  assert.equal((await loadIoc(kv)).set.size, 4);
});
