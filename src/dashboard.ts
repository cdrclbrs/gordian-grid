// Dashboard Worker, separate from the lure: different address, different access, no link from the lure.
// It only reads and writes through the lure's Durable Object.
import loginHtml from "./pages/login.html";
import pageHtml from "./pages/dashboard.html";
import { fingerprint } from "./detect.ts";
import { html, json, send } from "./http.ts";
import type { Hub } from "./hub.ts";

interface Env {
  HUB: DurableObjectNamespace<Hub>;
  LOGIN_LIMIT: RateLimit;
  LURE_URL: string;
  DASH_USER?: string;
  DASH_PASSWORD?: string;
}
const COOKIE = "__Host-dash", HOURS = 8, MIN_PASSWORD = 12;
const enc = new TextEncoder();

async function same(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([a, b].map((v) => crypto.subtle.digest("SHA-256", enc.encode(v))));
  return crypto.subtle.timingSafeEqual(x, y);
}
/** Signature bound to the credentials: changing the password ends every session. */
async function sign(env: Env, exp: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(`${env.DASH_USER}\n${env.DASH_PASSWORD}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`dash:${exp}`)));
  return `${exp}.${[...mac].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}
async function loggedIn(req: Request, env: Env): Promise<boolean> {
  const value = (req.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1) ?? "";
  const exp = Number(value.split(".")[0]);
  return exp > Date.now() && same(value, await sign(env, exp));
}
const cookie = (value: string, age: number) => `${COOKIE}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;
const login = (status: number, message = "") => html(loginHtml.replace("__MESSAGE__", message), status, "'self'");

async function signIn(req: Request, env: Env): Promise<Response> {
  if (!(await env.LOGIN_LIMIT.limit({ key: req.headers.get("cf-connecting-ip") ?? "" })).success) return login(429, "Too many attempts. Try again in a minute.");
  const form = new URLSearchParams((await req.text()).slice(0, 2000));
  const [user, pass] = await Promise.all([same(form.get("user") ?? "", env.DASH_USER!), same(form.get("password") ?? "", env.DASH_PASSWORD!)]);
  if (!user || !pass) return login(401, "Wrong username or password.");
  return send("", "text/plain", 303, { location: "/", "set-cookie": cookie(await sign(env, Date.now() + HOURS * 3_600_000), HOURS * 3600) });
}

/** Lure address: set by hand, or derived when both Workers are on workers.dev. */
function lureUrl(req: Request, env: Env): string {
  const { hostname } = new URL(req.url);
  return env.LURE_URL || (hostname.endsWith(".workers.dev") ? `https://bastion-gateway.${hostname.split(".").slice(1).join(".")}/` : "");
}

export default {
  async fetch(req, env) {
    if (!env.DASH_USER || (env.DASH_PASSWORD ?? "").length < MIN_PASSWORD)
      return send(`Dashboard not configured: set DASH_USER and DASH_PASSWORD (at least ${MIN_PASSWORD} characters).\n`, "text/plain", 503);
    const { pathname: p } = new URL(req.url), post = req.method === "POST";
    if (p === "/login" && post) return signIn(req, env);
    if (!(await loggedIn(req, env))) return p.startsWith("/api/") ? json({ error: "session expired" }, 401) : p === "/" ? login(200) : send("", "text/plain", 303, { location: "/" });
    if (p === "/logout" && post) return send("", "text/plain", 303, { location: "/", "set-cookie": cookie("", 0) });
    const hub = env.HUB.get(env.HUB.idFromName("hub"));
    if (p.startsWith("/api/") && post) {
      // Non-simple header: a third-party site cannot trigger these actions.
      if (req.headers.get("x-ops") !== "1") return json({ error: "missing x-ops header" }, 403);
      if (p === "/api/refresh") { const r = await hub.refresh(); return json(r, r.error ? 502 : 200); }
      if (p === "/api/rules") {
        const b = await req.json<Record<string, unknown>>().catch(() => null);
        const r = await hub.rule(b?.kind, b?.value, b?.on === true); return json(r, r.error ? 400 : 200);
      }
    }
    if (p === "/api/overview") return json({ ...(await hub.overview()), me: { ip: req.headers.get("cf-connecting-ip"), fp: await fingerprint(req) } });
    const id = p.match(/^\/api\/sessions\/([0-9a-f]{20})$/)?.[1];
    if (id) { const d = await hub.detail(id); return d ? json(d) : json({ error: "unknown session" }, 404); }
    return p === "/" ? html(pageHtml.replace("__LURE__", lureUrl(req, env)), 200, "'self'") : json({ error: "not found" }, 404);
  },
} satisfies ExportedHandler<Env>;
