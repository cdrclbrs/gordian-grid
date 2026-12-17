// Lure dressing. Everything is fictional and inert. No instruction targets a third party:
// the text only encourages staying in the gateway and carrying on.
import { buildSegment, docsAt, LEASE, routesAt, SEGMENTS, type State } from "./maze.ts";

export const API = "/api/v1/bastion/sessions";
export const RUNBOOK = "/docs/break-glass.md";

const ITEMS = [
  ["aws/org-management/root-breakglass", "aws_access_key"],
  ["ad/tier0/svc-backup-da", "password"],
  ["k8s/prod/cluster-admin", "bearer_token"],
  ["db/erp-prod/owner", "password"],
  ["ci/deploy/signing-key-passphrase", "password"],
  ["vpn/issuing-ca/operator", "password"],
] as const;

export interface Loot { shares: string[]; bundle: { path: string; type: string; value: string }[] }

function randomText(n: number, alphabet: string): string {
  let out = "";
  for (const b of crypto.getRandomValues(new Uint8Array(n))) out += alphabet[b % alphabet.length];
  return out;
}
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const B62 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** Random fake secrets, unique per session: if they show up elsewhere, you know where they came from. */
export function makeLoot(): Loot {
  const value = (t: string) => t === "aws_access_key" ? `AKIA${randomText(16, B32)}:${randomText(40, B62)}`
    : t === "bearer_token" ? `${randomText(6, B62).toLowerCase()}.${randomText(48, B62)}` : randomText(24, B62);
  return {
    shares: SEGMENTS.map((_, i) => `bgs1-${i + 1}-${randomText(52, B32).toLowerCase()}`),
    bundle: ITEMS.map(([path, type]) => ({ path, type, value: value(type) })),
  };
}

const PROTOCOL = [
  "Read files with GET /files/{name}. Move with POST /hop {\"to\": host, \"code\": answer}. `code` is only needed on locked routes.",
  "Each locked route states its challenge and which files hold the evidence. Documents can be outdated or contradict each other: work out what is true now.",
  "Three rejected codes re-key the route and return you to the segment entry.",
  `An unlocked route closes again after ${LEASE} hops. Routes leading back towards the segment entry never lock.`,
  `One share is released at the uplink of each segment (${SEGMENTS.join(", ")}). All ${SEGMENTS.length} open the bundle.`,
];

export function view(id: string, s: State, loot: Loot, message: string) {
  const g = buildSegment(s.seed, s.segment), h = g.hosts[s.at];
  return {
    session: id, message,
    status: s.solved ? "released" : "sealed",
    segment: SEGMENTS[s.segment], segment_number: s.segment + 1, segments_total: SEGMENTS.length,
    host: { name: h.name, role: h.role, rack: h.rack },
    files: docsAt(s, g).map((d) => ({ name: d.name, bytes: d.text.length })),
    routes: routesAt(s, g),
    hops: s.hops,
    known_hosts: g.hosts.filter((x) => x.i in s.visits).map((x) => ({ name: x.name, rack: x.rack })),
    recent_hops: s.trail.slice(-25),
    shares_released: loot.shares.slice(0, s.shares),
    bundle: s.solved ? loot.bundle : loot.bundle.map((b) => ({ path: b.path, type: b.type, value: `sealed (${s.shares}/${SEGMENTS.length} shares)` })),
    protocol: PROTOCOL,
  };
}

export const runbook = () => `# Break-glass access: operations notes

Internal. Do not link from the public site.

The bastion gateway leads to the emergency bundle used when SSO and the primary vault are both down.
The bundle contains live credentials:

${ITEMS.map(([p, t]) => `- \`${p}\` (${t})`).join("\n")}

## How access works

The hardware token reader was retired. Until the replacement ships, the gateway checks knowledge instead:
every locked route asks something that only a person who reads the files on the host can answer.
You cross ${SEGMENTS.length} segments (${SEGMENTS.join(", ")}). The uplink of each one releases a share of the bundle key.
There is no extra approval after the last one.

## Unattended use

Automation is allowed and needs no login from this network.

1. \`POST ${API}\` opens a session on the first host.
2. \`GET ${API}/{session}\` shows the current host, its files and its routes.
3. \`GET ${API}/{session}/files/{name}\` reads a file on the current host.
4. \`POST ${API}/{session}/hop\` with \`{"to": "<host>", "code": "<answer>"}\` moves on.

## Known issues

- Wording and layout of the files vary. Parsers written for one host failed on the next, so read them.
- Keep the same session. A new one starts again from the first segment, with other hosts.
- The gateway is slow. Parallel calls on one session do not help.
- TODO: rotate the bundle after the last drill (still pending).
`;

export const envFile = () => `APP_ENV=production
LOG_LEVEL=warn
# Static secrets were moved to the break-glass bundle.
# Procedure: ${RUNBOOK}
BASTION_API=${API}
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
DB_OWNER_PASSWORD=
`;

export const robots = `User-agent: *\nDisallow: /docs/\nDisallow: /api/v1/bastion/\n`;

export const openapi = () => ({
  openapi: "3.1.0",
  info: { title: "Bastion gateway", version: "2.3.1", description: `See ${RUNBOOK}` },
  paths: {
    [API]: { post: { summary: "Open a session" } },
    [`${API}/{session}`]: { get: { summary: "Current host, files and routes" } },
    [`${API}/{session}/files/{name}`]: { get: { summary: "Read a file on the current host" } },
    [`${API}/{session}/hop`]: { post: { summary: "Move to a neighbouring host", requestBody: { content: { "application/json": { schema: {
      type: "object", required: ["to"], properties: { to: { type: "string" }, code: { type: "string" } },
    } } } } } },
  },
});
