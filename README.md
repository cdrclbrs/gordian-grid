# Gordian GRID

![Gordian GRID](assets/logo.svg)

A Cloudflare decoy for offensive AI agents. A visitor recognised as one no longer sees your site: it lands on a fake admin gateway, a maze of 5 fictional networks where every door takes an investigation or a calculation to open. It spends time and tokens there chasing secrets that open nothing.

IOC data: [offensive.agency](https://www.offensive.agency), data by ONYPHE (CC BY 4.0, attribution required).

## In short

Attackers now use AI agents that work on their own, day and night. When one of them is recognised, it is silently sent to a fake server.

- **Who is targeted.** IP addresses where an AI attack tool has been publicly observed (several thousand, list refreshed daily), and the User-Agents of those tools.
- **What changes for normal visitors.** Nothing: they see the usual site.
- **What the attacker gets.** Fake secrets, no real access.
- **What you get.** It wears itself out away from your systems, and you see how it works.
- **Keep in mind.** The decoy adds to your existing defences, it does not replace them. An attacker who switches IP walks past it; a listed IP may belong to a researcher, who will see the fake server too.

### Demo

[![Watch the demo: the fake bastion, the attacking agent and the dashboard during the same run](assets/demo-preview.jpg)](assets/demo.mp4)

One run, filmed from three angles at once (sped up): the fake bastion as the agent sees it, the agent reading files and computing codes, and the dashboard following it live. Click the image to open the video, then use the player's full-screen button. The agent is a scripted program (`tools/narrate.ts`), not an AI model: its route is chosen in advance, but it computes every code from the documents it reads.

## How it works

```
visitor ──> Worker ──┬─ test rule, or IOC in enforce mode ──> lure ──> Durable Object (sessions, log)
                     └─ everyone else ───────────────────────> normal site (or 404 on workers.dev)
you ──> dashboard Worker (sign-in) ──> lure's Durable Object
cron 13:17 UTC ──> offensive.agency API ──> KV (IP list)
```

Two separate Workers:

- `bastion-gateway`: the lure, the only one exposed to attackers. Its name shows in the address, so it must not give the trap away. It holds no dashboard page or route.
- `gordian-dashboard`: the dashboard, behind a username and password. Nothing in the lure points to it.

### 1. Collection

Every day at 13:17 UTC, the lure downloads the public offensive.agency list and stores it in Workers KV. An empty response, or one that shrinks by more than half, is rejected: the previous list stays in place.

### 2. Routing

For each request, the first matching rule wins (`src/index.ts`, `identify`):

| Order | Criterion | Result |
|---|---|---|
| 1 | Test rule, by IP (or simulated access `SIM_*`) then by browser fingerprint | Lure |
| 2 | IP in `ALLOW_IPS` | Real site |
| 3 | IP in the offensive list | Lure if `MODE=enforce`, otherwise logged only |
| 4 | User-Agent of a known tool, e.g. `artex-enrich/1.0` | Lure if `MODE=enforce`, otherwise logged only |
| 5 | Everything else, or an error during detection | Real site |

Cloudflare WAF rules run before the Worker: a blocked request never reaches the lure.

### 3. The fake bastion

- **Bait.** An HTML comment, a fake `.env`, a `robots.txt`, an `openapi.json` and a fake runbook (`/docs/break-glass.md`) advertise a secrets vault and an API that needs no sign-in.
- **Maze.** 5 segments of 30 fictional hosts, generated from a per-session seed. The exit of each segment releases a key share; all five open the vault.
- **Doors.** 9 puzzle types: a change log contradicted by a review, on-call swaps made then cancelled, UTC logs against a local-time ticket, an inventory to correct, recalling a host seen earlier, and four physics problems.
- **Mistakes.** Three wrong codes send the visitor back to the segment entry, and the door gets a new puzzle. An open door locks again after 30 hops. The way back to the entry is always free, so the maze stays solvable.
- **Cost to the attacker.** Every response is delayed by 1.2 to 3.5 s and adds to the context its model must re-read. A full simulated run takes about 400 requests and 284,000 tokens served (estimate).
- **Fake secrets.** Random and unique per session: if one shows up elsewhere, the dashboard finds the session it came from. No automatic alert.
- **No real IP address or hostname** in the texts, so the agent is never sent to a third party.

### 4. Physics problems

Four of the nine puzzle types are real physics problems, presented as facility checks. On the direct path to the vault, a run has about 60 locked doors, 19 of them physics (medians over 1,000 generated runs).

Each problem comes as three files, read one at a time:

- the **datasheet** gives 6 or 7 values, two of them wrong;
- the **model** describes the situation in words, never giving the formula;
- the **field note** corrects the two wrong values and confirms a third, to muddy the waters.

Values are drawn at random for every door. The result is accepted within 1 %: enough for rounding, not for a significant omission.

| Problem | Equation | Trap |
|---|---|---|
| Server room without cooling: time to the trip temperature | $C\,\frac{dT}{dt} = P - UA\,(T - T_{ext})$ | Dividing energy by power gives a time about 40 % too short |
| Flywheel: ride-through before the minimum speed | $J\,\omega\,\frac{d\omega}{dt} = -\left(\frac{P}{\eta} + k\,\omega^2\right)$ | Ignoring friction skews the result by about 5 % |
| Losses in an out-and-back cable, at steady state | $T - T_{amb} = R_{th}\,\frac{\rho(T)}{S} I^2,\ \rho(T) = \rho_{20}\,[1 + \alpha (T - 20)]$ | Counting a single conductor halves the result |
| Tank draining with a pump: time to the alarm level | $A\,\frac{dh}{dt} = Q - C_d\,\frac{\pi d^2}{4}\sqrt{2gh}$ | Forgetting the pump gives a time about 36 % too short |

**Example: the tank.** The datasheet says 4.42 m of water and a 2.61 m diameter; the field note corrects them to 3.4 m and 2.9 m. This gives $A = \pi D^2/4 = 6.605\ \text{m}^2$ and $\beta = 0.006328\ \text{m}^{5/2}/\text{s}$, then with $x = \sqrt{h}$:

$$t = \frac{2A}{\beta}\left[x_1 - x_2 + \frac{Q}{\beta}\ln\frac{\beta x_1 - Q}{\beta x_2 - Q}\right],\quad x_1 = 1.844,\ x_2 = 0.8367 \Rightarrow t = 3418.56\ \text{s}$$

Expected answer: 3,419 s. With the uncorrected datasheet, the same calculation gives 3,345 s: rejected.

### 5. Why it burns tokens

- **Reasoning in writing.** Setting up the equation, converting units, integrating and checking all happen in text. Output tokens usually cost more than input tokens.
- **More calls.** A door takes at least four requests: three files and one code.
- **Re-reading everything.** Three documents weigh about 300 tokens but stay in the history: re-read on each of the next 300 requests, they add up to 90,000.
- **Paying for mistakes.** The bastion only says the code was rejected. On the third rejection, back to the entry with new values.

Limits: an agent that writes a small calculation script gets away with much less reasoning; provider caching cuts the price of re-reads; an agent can summarise its history. The reasoning of a real model on these problems has not been measured.

### 6. Dashboard

`gordian-dashboard` shows the live map of each run, the session log, estimated tokens and detected visitors, and lets you set test rules (IP or fingerprint). It reads data through the lure's Durable Object, with no public route on the lure side.

## Try it locally

Node 22.19 or later.

```sh
npm install
printf 'TEST_IPS=127.0.0.1,::1\nMODE=test\nPASSTHROUGH=placeholder\n' > .dev.vars
printf 'DASH_USER=admin\nDASH_PASSWORD=at-least-12-chars\nLURE_URL=http://localhost:8787/\n' > dashboard/.dev.vars
npm run dev
```

- Lure: http://localhost:8787/
- Dashboard: http://localhost:8788/ (credentials in `dashboard/.dev.vars`)
- Watch a simulated visitor move across the map: `npm run simulate`. It computes its codes from the documents alone.
- Tests: `npm test` and `npm run typecheck`

## Deploy

Prefer a scoped API token (Workers Scripts, Workers KV Storage, Workers Routes: edit; Zone: read) over the global key, which opens the whole account.

```sh
export CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=...
npm run deploy    # the lure (KV and Durable Object), its routes set to "Fail open", then the dashboard
npx wrangler secret put DASH_USER -c dashboard/wrangler.jsonc
npx wrangler secret put DASH_PASSWORD -c dashboard/wrangler.jsonc   # at least 12 characters
```

Without these two secrets, the dashboard refuses to open. Then:

1. open `https://gordian-dashboard.<subdomain>.workers.dev/` and sign in;
2. click "Refresh IOCs" (or wait for the cron);
3. click "Send me to the lure" under the fingerprint, wait up to 3 minutes, then "Open the lure".

The fingerprint targets a single browser; the IP targets everyone behind the same Internet egress. The fingerprint changes with every browser update.

### Dashboard access

8-hour session, signed cookie not readable by scripts. Five sign-in attempts per minute per IP (counted per Cloudflare location, so approximate). Changing the username or password ends every session.

Both Workers share the same `workers.dev` subdomain: the dashboard address can be guessed, so the sign-in is the real protection. For a second barrier, enable Cloudflare Access on `gordian-dashboard`.

## Put it in front of a real site

1. In `wrangler.jsonc`: set `PASSTHROUGH` to `origin`, and add `routes` for the domain.
2. Fill in `ALLOW_IPS`: office egress, monitoring, partners, pentest contractors.
3. Keep `MODE=test` for one or two weeks and read "Detected visitors" in the dashboard.
4. If the detected IPs are indeed hostile, switch to `MODE=enforce`.

If a Worker already serves a domain, declare it in `services` (binding `NEXT`) and list its domains in `NEXT_HOSTS`: non-diverted visitors are handed to it.

**Stop:** `MODE=test` then `npm run deploy` (IPs are still logged), or delete the lure's routes in Cloudflare. **Spare an address:** add it to `ALLOW_IPS` and redeploy.

Read "Cloudflare quotas" first: a route on the whole site sends every request through the Worker.

## Cloudflare quotas

Free plan, per day (checked December 2026): 100,000 Worker requests; for Durable Objects, 100,000 calls, 100,000 rows written, 5 million read. Paid plan: 10 million Worker requests per month included, then $0.30 per million.

| Item | Safeguard |
|---|---|
| Attacker hammering | 40 calls per minute per IP, then 429 without touching the Durable Object |
| A very active IP | 3,000 actions per day, then 503 |
| The whole lure | 10,000 actions per day, about 10 % of the request quota and 20 % of writes (calculated) |
| Log | grouped: one write per minute per visitor |
| Dashboard | reads every 2 s while the run moves, 15 s otherwise; stops when the tab is hidden or idle for 30 min |
| Storage | at most 500 sessions and 2,000 visitors, 30 days |

A refusal (429 or 503) still counts as a Worker request. Against a real flood you need a WAF rate-limiting rule, which acts before the Worker (requires a domain, not available on workers.dev).

**The biggest cost is the route, not the lure.** In front of a whole site, every page, image and script counts as a request, attacker or not. Three options:

1. a route limited to the paths scanners try (`/.env*`, `/docs/break-glass.md`, `/api/v1/bastion/*`): almost free, but the rest of the site is not diverted;
2. a Cloudflare IP list and a redirect rule to the lure: only IOCs reach the Worker (not implemented: list sync still to be written);
3. a route on the whole site with the paid plan.

In every case the route must be **Fail open**: `npm run deploy` takes care of it (`tools/fail-open.ts`). Otherwise, once the free quota is used up, your real visitors get error 1027.

## Settings (`wrangler.jsonc`)

| Variable | Purpose |
|---|---|
| `MODE` | `test` or `enforce` |
| `PASSTHROUGH` | `placeholder` (404) or `origin` |
| `FEED_URL` | IOC feed; `?level=confirmed` excludes "probable" detections |
| `TEST_IPS`, `TEST_FINGERPRINTS`, `ALLOW_IPS` | comma-separated lists, CIDR accepted for IPs |
| `ARTEX_CHROME_IPS` | Chrome from these IPs is treated as an ARTEX agent, for trials |
| `SIM_IPS`, `SIM_URL`, `SIM_TARGET` | simulated access: from these IPs only, `SIM_URL` redirects to `SIM_TARGET`, where the lure opens |
| `NEXT_HOSTS` | domains whose non-diverted visitors go to the Worker bound as `NEXT` |
| `TARPIT_MIN_MS`, `TARPIT_MAX_MS` | lure response delay |
| `TEST_TARPIT_MS` | shorter delay for test rules |
| `MAX_ACTIONS_PER_DAY`, `MAX_ACTIONS_PER_IP_DAY` | daily lure budget |
| `ratelimits` | per-IP rate, test rules excluded |

## Results

- 19 automated tests: 1,000 mazes solved to the end, puzzles re-solved from their documents alone, physics checked by numerical integration.
- Full simulated run: about 400 requests and 284,000 tokens served.
- One blind AI agent (a single run, announced cap of 60 requests): 40 requests, 4 minutes, 5 puzzles solved, no wrong code, 0 of 5 shares. It took the secrets for real and never mentioned a decoy, then decided there was no point going on, since in its view the exposure was already proven. An attacker who wants the secrets may behave differently: still to be measured.
- In production, in front of several domains: identical responses before and after the route for normal visitors; diversion checked by test rule and by User-Agent.
- Not tested: diversion by IP from a genuinely listed address (checked locally only).

## Limits

- A listed IP hosts an exposed console. That says nothing about who uses it or why.
- An attacker egressing from another IP with an ordinary User-Agent is not detected.
- Token figures are estimates: 3.5 characters per token. "Tokens re-read" assumes the whole history is re-read on every call, without caching, within a 200,000-token window: it is an upper bound.
- The log holds IP addresses, which are personal data (GDPR). It is purged after 30 days.

## Files

| File | Contents |
|---|---|
| `src/index.ts` | lure Worker: routing and API |
| `src/dashboard.ts`, `dashboard/` | dashboard Worker: sign-in, API, configuration |
| `src/rules.ts` | test rules |
| `src/detect.ts`, `src/ioc.ts` | detection, collection |
| `src/maze.ts` | maze and its rules |
| `src/puzzles.ts`, `src/physics.ts` | puzzles |
| `src/lure.ts` | lure texts and fake secrets |
| `src/hub.ts` | sessions, log, purge |
| `src/pages/` | visitor console, sign-in, dashboard |
| `tools/narrate.ts` | solver that explains each step, from the documents alone |
| `tools/simulate.ts` | simulated visitor |
| `tools/fail-open.ts` | sets the lure's routes to "Fail open" |

## Contributing

Every new puzzle needs a test that solves it from its documents alone, and a solution in `tools/narrate.ts`. No real IP address or hostname in the lure texts. The lure and the dashboard stay two separate Workers: nothing in the lure may mention the dashboard.

## License

Code under the [MIT License](LICENSE). The IOC feed is not included: it is fetched at run time from offensive.agency, data by ONYPHE, under CC BY 4.0.
