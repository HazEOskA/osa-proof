// Docker Sandbox / Cloud Sandboxes (v33+v34 widok 1:1) — karta w Podpinkach +
// CodeSpace live. Rozkaz Osy 25.12.2026 15:20 CET + screen
// sandboxes.docker.com: agenci opencode/claude/
// codex/copilot/antigravity/hermes-agent/openclaw/shell, micro
// compute, stop po 1h, sekcje Sandboxes/Schedules/Triggers/Kits/
// MCP/Secrets/Policies.
//
// API wg oficjalnych docs Docker (sprawdzone 25.12.2026):
// - PAT (scope sandbox:use) -> POST hub.docker.com/v2/auth/token
//   {identifier, secret} -> access_token (bearer, krótkotrwały)
// - baza https://public-api.docker.com, GET /v0/sandboxes,
//   POST /v0/sandboxes {kits:[{ref}], timeout_seconds:3600},
//   POST /v0/sandboxes/{id}/exec {cmd:[...]} -> exit_code,
//   stdout/stderr base64, POST /v0/sandboxes/{id}/stop,
//   DELETE /v0/sandboxes/{id}?force=true, GET /v0/policies
// - 202 = poll Location do statusu succeeded
// CLAIM ≠ PROOF: POŁĄCZONE tylko po prawdziwym 2xx z API.
// Bez tokenu fail-closed GATED z powodem. Token/PAT, GitHub token
// i signing key wkleja tylko Osa w apce; żyją wyłącznie w settings
// server-side (poza eksportem — eksport jest allowlistą pól),
// nigdy nie wracają do klienta, logów ani receiptów (redakcja).
// Kredyt i zużycie: UNKNOWN bez dowodu API (docs nie pokazują
// endpointu kredytu/zużycia) — kwoty nie pokazujemy (v49).
import { defineAction, z, type Ctx } from "@hatch/space-sdk";
import { eq } from "drizzle-orm";
import * as schema from "./schema";
import { getSettingOrEmpty as getSetting, setSetting } from "./settings";

export const DOCKER_AGENTS = [
  "shell", "opencode", "claude", "codex", "copilot",
  "antigravity", "hermes-agent", "openclaw",
] as const;
export type DockerAgent = (typeof DOCKER_AGENTS)[number];
const agentEnum = z.enum(DOCKER_AGENTS);
export const DOCKER_SESSION_SECONDS = 3600;
const API_BASE = "https://public-api.docker.com";
const HUB_TOKEN_URL = "https://hub.docker.com/v2/auth/token";
const STATE_KEY = "docker_sandbox_v1";
const SECRET_KEYS = {
  pat: "docker_sandbox_pat",
  "github-token": "docker_sandbox_github_token",
  "signing-key": "docker_sandbox_signing_key",
} as const;

// --- transport (APK: CapacitorHttp natywnie, Node/testy: fetch/mock)
export type DockerTransport = (
  method: string, url: string,
  headers: Record<string, string>, body: unknown, timeoutMs: number,
) => Promise<{ status: number; body: unknown; location?: string }>;
let transportOverride: DockerTransport | null = null;
export function setDockerTransport(t: DockerTransport | null): void {
  transportOverride = t;
}
async function fetchTransport(
  method: string, url: string, headers: Record<string, string>,
  body: unknown, timeoutMs: number,
): Promise<{ status: number; body: unknown; location?: string }> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text().catch(() => "");
  let parsed: unknown = text;
  try { parsed = JSON.parse(text) as unknown; } catch { /* surowe */ }
  return { status: res.status, body: parsed, location: res.headers.get("location") ?? undefined };
}
const transport = (): DockerTransport => transportOverride ?? fetchTransport;

// --- stan
type Receipt = { id: string; action: string; result: string; at: string; hash: string };
type ExecLog = {
  id: string; command: string; exitCode: number | null;
  stdout: string; stderr: string; durationMs: number; at: string; hash: string;
};
type Session = {
  id: string; agent: string; kitRef: string; status: string;
  startedAt: string; expiresAt: string; source: string;
} | null;
export type SandboxDetail = {
  id: string; name: string; statusRaw: string;
  statusLabel: "Running" | "Paused" | "Stopped" | "UNKNOWN";
  agentLabel: string; vcpu: number | null; ramGb: number | null;
  arch: string | null; costPerHourUsd: number | null;
  stopsAt: string | null; source: string; updatedAt: string;
  sshStatus: string; sshDetail: string; sshCommand: string;
  ports: { port: number; url: string; status: string }[];
  portsDetail: string;
};
type DockerState = {
  username: string; agent: DockerAgent;
  detailSandbox: SandboxDetail | null;
  status: "CONNECTED" | "NOT_CONNECTED" | "GATED" | "UNKNOWN";
  detail: string; source: string; updatedAt: string;
  sandboxCount: number | null; policiesDetail: string;
  session: Session; receipts: Receipt[]; execs: ExecLog[];
};
const freshState = (): DockerState => ({
  username: "", agent: "shell", status: "NOT_CONNECTED",
  detail: "Niepodpięte — kliknij Podłącz i wklej PAT z Docker Hub (scope sandbox:use)",
  source: "brak sygnału API", updatedAt: new Date().toISOString(),
  sandboxCount: null, policiesDetail: "UNKNOWN — brak testu API /v0/policies",
  session: null, receipts: [], execs: [], detailSandbox: null,
});
/** v49: stary zapisany detail mógł nieść kwotę kredytu sprzed usunięcia
 *  powiadomienia — scrub przy odczycie, żeby nie wracała po upgrade. */
export function scrubCreditAmount(text: string): string {
  return text
    .replace(/Kredyt \d+(?:[.,]\d+)? USD \(screen Osy\), zużycie UNKNOWN\.?/g,
      "Kredyt i zużycie UNKNOWN (brak dowodu API).")
    .replace(/\bkredyt(?:u|em)? \d+(?:[.,]\d+)? USD\b/gi, "kredyt UNKNOWN")
    .replace(/\bKredyt: \d+(?:[.,]\d+)? USD\b/g, "Kredyt: UNKNOWN");
}
async function loadState(ctx: Ctx): Promise<DockerState> {
  try {
    const p = JSON.parse((await getSetting(ctx, STATE_KEY)) || "{}");
    const s = { ...freshState(), ...p, receipts: p.receipts ?? [], execs: p.execs ?? [] };
    s.detail = scrubCreditAmount(String(s.detail ?? ""));
    s.policiesDetail = scrubCreditAmount(String(s.policiesDetail ?? ""));
    return s;
  } catch { return freshState(); }
}
/** Jedyny właściciel odczytu statusu/PAT Docker Sandbox (v49):
 *  connectGate i workspaceLoops nie czytają kluczy wprost. Zwraca
 *  wyłącznie metadane statusu i boolean obecności PAT — nigdy wartości. */
export async function dockerSandboxSignal(ctx: Ctx): Promise<{
  status: string; detail: string; source: string; updatedAt: string; patSet: boolean;
} | null> {
  const patSet = (await getSetting(ctx, SECRET_KEYS.pat)).length > 0;
  try {
    const d = JSON.parse((await getSetting(ctx, STATE_KEY)) || "{}");
    if (!d.status || !d.updatedAt) return null;
    return {
      status: String(d.status),
      detail: scrubCreditAmount(String(d.detail ?? "")),
      source: String(d.source ?? STATE_KEY),
      updatedAt: String(d.updatedAt),
      patSet,
    };
  } catch { return null; }
}
export async function dockerPatSet(ctx: Ctx): Promise<boolean> {
  return (await getSetting(ctx, SECRET_KEYS.pat)).length > 0;
}
async function saveState(ctx: Ctx, s: DockerState): Promise<void> {
  await setSetting(ctx, STATE_KEY, JSON.stringify(s));
}
function requireOwner(ctx: Ctx): void {
  if (ctx.viewer?.isOwner !== true)
    throw new Error("GATED: Docker Sandbox — mutacje wymagają właściciela; viewer read-only.");
}
async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function addReceipt(s: DockerState, action: string, result: string): Promise<Receipt> {
  const at = new Date().toISOString();
  const prev = s.receipts[s.receipts.length - 1]?.hash ?? "genesis";
  const hash = await sha256Hex(`${prev}|docker-sandbox|${action}|${result}|${at}`);
  const r: Receipt = { id: `docker-${s.receipts.length + 1}`, action, result, at, hash };
  s.receipts.push(r);
  return r;
}

/** Redakcja sekretów w wyjściach/logach/błędach — zawsze. */
export function redactSecrets(text: string, secrets: string[] = []): string {
  let out = text;
  for (const secret of secrets) {
    if (secret && secret.length >= 4) out = out.split(secret).join("[REDACTED]");
  }
  return out
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g, "[REDACTED-KEY]")
    .replace(/\bBearer\s+[A-Za-z0-9._\-+/=]{8,}/gi, "Bearer [REDACTED]")
    .replace(/\bdckr_pat_[A-Za-z0-9_\-]+/g, "[REDACTED]")
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{8,}/g, "[REDACTED]")
    .replace(/\bgithub_pat_[A-Za-z0-9_]{8,}/g, "[REDACTED]")
    .replace(/("(?:secret|access_token|token|pat|password)"\s*:\s*")[^"]*(")/gi, "$1[REDACTED]$2");
}
async function allSecrets(ctx: Ctx): Promise<string[]> {
  const vals = await Promise.all(Object.values(SECRET_KEYS).map((k) => getSetting(ctx, k)));
  return vals.filter(Boolean);
}
function apiErrorDetail(body: unknown, secrets: string[]): string {
  const b = (body ?? {}) as Record<string, any>;
  const msg = b?.error?.message ?? b?.message ?? b?._info ?? "";
  return redactSecrets(String(msg).slice(0, 300), secrets);
}
function decodeB64(value: unknown): string {
  if (typeof value !== "string" || !value) return "";
  try {
    const bin = atob(value.replace(/\s/g, ""));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch { return value; }
}

/** PAT -> bearer (hub.docker.com) albo gotowy bearer bez username. */
async function bearerToken(ctx: Ctx, s: DockerState): Promise<string> {
  const pat = await getSetting(ctx, SECRET_KEYS.pat);
  if (!pat) throw new Error("GATED: brak tokenu Docker — wklej PAT w apce (Podpinki → Docker Sandbox → Podłącz). Nic nie wysłano.");
  if (!s.username) return pat; // wklejony gotowy bearer
  const res = await transport()("POST", HUB_TOKEN_URL, {},
    { identifier: s.username, secret: pat }, 20_000);
  const token = (res.body as any)?.access_token;
  if (res.status < 200 || res.status >= 300 || typeof token !== "string" || !token) {
    throw new Error(`Docker Hub auth HTTP ${res.status}${apiErrorDetail(res.body, [pat]) ? `: ${apiErrorDetail(res.body, [pat])}` : ""} — sprawdź username i PAT (scope sandbox:use)`);
  }
  return token;
}
async function api(
  ctx: Ctx, s: DockerState, method: string, path: string, body?: unknown,
  timeoutMs = 30_000,
): Promise<{ status: number; body: any; location?: string }> {
  const token = await bearerToken(ctx, s);
  const url = path.startsWith("http") ? path : `${API_BASE}${path}`;
  return transport()(method, url, { Authorization: `Bearer ${token}` }, body, timeoutMs);
}
/** 202 -> poll Location aż succeeded/failed (bounded). */
async function pollOperation(
  ctx: Ctx, s: DockerState, location: string | undefined,
): Promise<{ ok: boolean; detail: string }> {
  if (!location) return { ok: false, detail: "202 bez nagłówka Location — status UNKNOWN" };
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const res = await api(ctx, s, "GET", location, undefined, 20_000);
    const status = String((res.body as any)?.status ?? "");
    if (status === "succeeded") return { ok: true, detail: "operacja succeeded" };
    if (status === "failed" || status === "error")
      return { ok: false, detail: `operacja ${status}: ${apiErrorDetail(res.body, await allSecrets(ctx))}` };
    if (res.status >= 400) return { ok: false, detail: `poll HTTP ${res.status}` };
    await new Promise((r) => setTimeout(r, 2000));
  }
  return { ok: false, detail: "poll timeout 60 s — status UNKNOWN, sprawdź Testuj" };
}


const AGENT_LABELS: Record<string,string> = {
  claude: "Claude Code", codex: "Codex", opencode: "OpenCode",
  copilot: "Copilot", antigravity: "Antigravity",
  "hermes-agent": "Hermes Agent", openclaw: "OpenClaw", shell: "Shell",
};
export function sandboxStatusLabel(raw: string): SandboxDetail["statusLabel"] {
  const v = raw.toLowerCase();
  if (["running","started","active","ready"].includes(v)) return "Running";
  if (["paused","hibernated","suspended"].includes(v)) return "Paused";
  if (["stopped","stop","exited","terminated","deleted"].includes(v)) return "Stopped";
  return "UNKNOWN";
}
const numOrNull = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v
  : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null;
const strOrNull = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : null;
/** Parsuje obiekt sandboxa z API. Brak pola = null/UNKNOWN, nigdy
 *  wymyślone 1 vCPU / 2 GB / $0.07 — te wartości tylko z API. */
export function parseSandboxDetail(raw: unknown, source: string, fallbackAgent = ""): SandboxDetail | null {
  const b = (raw ?? {}) as Record<string, any>;
  const id = strOrNull(b.id ?? b.sandbox_id ?? b.sandboxId);
  if (!id) return null;
  const statusRaw = String(b.status ?? b.state ?? "UNKNOWN");
  const kitRef = strOrNull(b.kits?.[0]?.ref ?? b.kit?.ref ?? b.kit_ref);
  const kitAgent = kitRef?.match(/sbx\/([^:/]+)/)?.[1] ?? "";
  const agentRaw = String(b.agent ?? b.agent_name ?? kitAgent ?? fallbackAgent ?? "");
  const memRaw = numOrNull(b.ram_gb ?? b.memory_gb ?? b.ramGb ?? b.memoryGb);
  const memMb = numOrNull(b.memory_mb ?? b.ram_mb);
  const memBytes = numOrNull(b.memory_bytes ?? b.ram_bytes);
  const ramGb = memRaw ?? (memMb ? memMb / 1024 : memBytes ? memBytes / 1073741824 : null);
  const ssh = (b.ssh ?? {}) as Record<string, any>;
  const sshHost = strOrNull(b.ssh_host ?? ssh.host ?? ssh.hostname);
  const sshUser = strOrNull(b.ssh_user ?? ssh.user ?? ssh.username);
  const sshPort = numOrNull(b.ssh_port ?? ssh.port);
  const sshCommand = strOrNull(b.ssh_command ?? ssh.command)
    ?? (sshHost && sshUser ? `ssh ${sshPort && sshPort !== 22 ? `-p ${sshPort} ` : ""}${sshUser}@${sshHost}` : "");
  const rawPorts = Array.isArray(b.ports) ? b.ports
    : Array.isArray(b.exposed_ports) ? b.exposed_ports
    : Array.isArray(b.port_mappings) ? b.port_mappings : [];
  const ports = rawPorts.flatMap((x: any) => {
    const port = numOrNull(typeof x === "object" ? (x.port ?? x.container_port ?? x.internal) : x);
    return port ? [{ port, url: String(x?.url ?? x?.public_url ?? ""), status: String(x?.status ?? "UNKNOWN") }] : [];
  });
  const stopsAtRaw = strOrNull(b.stops_at ?? b.expires_at ?? b.stop_at ?? b.timeout_at);
  return {
    id,
    name: strOrNull(b.display_name ?? b.name) ?? id,
    statusRaw, statusLabel: sandboxStatusLabel(statusRaw),
    agentLabel: AGENT_LABELS[agentRaw.toLowerCase()] ?? (agentRaw || "UNKNOWN"),
    vcpu: numOrNull(b.vcpu ?? b.vcpus ?? b.cpu ?? b.cpus ?? b.cpu_count),
    ramGb: ramGb ? Math.round(ramGb * 100) / 100 : null,
    arch: strOrNull(b.arch ?? b.architecture ?? b.platform),
    costPerHourUsd: numOrNull(b.cost_per_hour_usd ?? b.hourly_cost_usd ?? b.price_per_hour_usd ?? b.cost_per_hour ?? b.hourly_rate),
    stopsAt: stopsAtRaw && !Number.isNaN(Date.parse(stopsAtRaw)) ? new Date(stopsAtRaw).toISOString() : null,
    source, updatedAt: new Date().toISOString(),
    sshStatus: sshCommand ? "CONNECTED" : "GATED",
    sshDetail: sshCommand ? "SSH z odpowiedzi API Docker" : "GATED — odpowiedź API nie zawiera danych SSH; użyj panelu Docker albo terminala agenta",
    sshCommand,
    ports,
    portsDetail: ports.length ? `${ports.length} port(ów) z odpowiedzi API Docker` : "GATED — odpowiedź API nie zawiera portów; brak dowodu, nie zgaduję",
  };
}
function pickSandbox(list: any[], s: DockerState): any | null {
  if (!list.length) return null;
  const wanted = s.session?.id ?? s.detailSandbox?.id;
  return list.find((x) => String(x?.id ?? "") === wanted) ?? list[0];
}

/** Prawdziwy test: wymiana PAT + GET /v0/sandboxes (+ policies). */
async function runTest(ctx: Ctx, s: DockerState): Promise<DockerState> {
  const now = new Date().toISOString();
  const pat = await getSetting(ctx, SECRET_KEYS.pat);
  if (!pat) {
    s.status = "GATED";
    s.detail = "Brak tokenu — fail-closed. Wklej PAT (scope sandbox:use) tylko w apce, nigdy w czacie.";
    s.source = "test lokalny (zero wywołań API bez tokenu)";
    s.updatedAt = now; s.sandboxCount = null;
    return s;
  }
  try {
    const res = await api(ctx, s, "GET", "/v0/sandboxes");
    if (res.status >= 200 && res.status < 300) {
      const list = Array.isArray(res.body) ? res.body
        : Array.isArray(res.body?.sandboxes) ? res.body.sandboxes
        : Array.isArray(res.body?.items) ? res.body.items : null;
      s.status = "CONNECTED";
      s.sandboxCount = list ? list.length : null;
      s.detail = `API odpowiada (HTTP ${res.status})${list ? `, sandboxów na koncie: ${list.length}` : ", liczba sandboxów UNKNOWN (nieznany kształt odpowiedzi)"}. Kredyt i zużycie UNKNOWN (brak dowodu API).`;
      s.source = "GET public-api.docker.com/v0/sandboxes";
      if (list) {
        const picked = pickSandbox(list, s);
        s.detailSandbox = picked
          ? parseSandboxDetail(picked, "GET public-api.docker.com/v0/sandboxes", s.agent)
          : null;
      }
      // Policies drugiego rzędu — prawdziwy odczyt, błąd = UNKNOWN.
      try {
        const pol = await api(ctx, s, "GET", "/v0/policies");
        if (pol.status >= 200 && pol.status < 300) {
          const arr = Array.isArray(pol.body) ? pol.body
            : Array.isArray(pol.body?.policies) ? pol.body.policies : null;
          s.policiesDetail = arr
            ? `${arr.length} polityk z API (panel: sandbox open access)`
            : "API policies odpowiada, liczba UNKNOWN";
        } else {
          s.policiesDetail = `UNKNOWN — GET /v0/policies HTTP ${pol.status} (panel: open access)`;
        }
      } catch { s.policiesDetail = "UNKNOWN — błąd sieci przy /v0/policies"; }
    } else {
      s.status = res.status === 401 || res.status === 403 ? "GATED" : "UNKNOWN";
      s.detail = `API HTTP ${res.status}${apiErrorDetail(res.body, [pat]) ? `: ${apiErrorDetail(res.body, [pat])}` : ""} — nie POŁĄCZONE`;
      s.source = "GET public-api.docker.com/v0/sandboxes";
      s.sandboxCount = null;
    }
  } catch (e) {
    s.status = "UNKNOWN";
    s.detail = redactSecrets(e instanceof Error ? e.message : String(e), [pat]);
    s.source = "test API Docker (błąd sieci/auth)";
    s.sandboxCount = null;
  }
  s.updatedAt = now;
  return s;
}

const statusPl = (s: string) =>
  ({ CONNECTED: "POŁĄCZONE", NOT_CONNECTED: "NIE", GATED: "GATED", UNKNOWN: "UNKNOWN" } as Record<string, string>)[s] ?? s;

async function buildStateOut(ctx: Ctx) {
  const s = await loadState(ctx);
  const [pat, gh, sign] = await Promise.all([
    getSetting(ctx, SECRET_KEYS.pat),
    getSetting(ctx, SECRET_KEYS["github-token"]),
    getSetting(ctx, SECRET_KEYS["signing-key"]),
  ]);
  const now = new Date().toISOString();
  const session = s.session
    ? { ...s.session, remainingSeconds: Math.max(0, Math.floor((Date.parse(s.session.expiresAt) - Date.now()) / 1000)) }
    : null;
  return {
    status: s.status, statusPl: statusPl(s.status), detail: s.detail,
    source: s.source, updatedAt: s.updatedAt,
    username: s.username, tokenSet: Boolean(pat),
    agent: s.agent, agents: [...DOCKER_AGENTS],
    kitRef: `oci://docker.io/sbx/${s.agent}:latest`,
    creditUsd: null as number | null, usedUsd: null as number | null,
    creditDetail: "Kredyt i zużycie UNKNOWN — brak dowodu API (kwoty nie pokazujemy). Micro compute, sesja stop po 1 h.",
    sandboxCount: s.sandboxCount,
    session,
    sections: [
      { id: "sandboxes", name: "Sandboxes", status: s.session ? "CONNECTED" : s.status, detail: s.session ? `Sesja ${s.session.id} (${s.session.agent}) do ${s.session.expiresAt}` : "Brak aktywnej sesji — Start w CodeSpace albo poniżej", source: s.session?.source ?? s.source, updatedAt: s.updatedAt },
      { id: "schedules", name: "Schedules", status: "UNKNOWN", detail: "Harmonogramy panelu Docker — brak dowodu API w apce, nie zgaduję", source: "panel sandboxes.docker.com (screen Osy)", updatedAt: now },
      { id: "triggers", name: "Triggers", status: "UNKNOWN", detail: "Triggery panelu Docker — brak dowodu API w apce", source: "panel sandboxes.docker.com (screen Osy)", updatedAt: now },
      { id: "kits", name: "Kits", status: "UNKNOWN", detail: `Wybrany kit: oci://docker.io/sbx/${s.agent}:latest — prawdziwość potwierdzi dopiero create (400 = uczciwy FAIL z powodem)`, source: "docs Docker SandboxCreateRequest", updatedAt: now },
      { id: "mcp", name: "MCP", status: "UNKNOWN", detail: "MCP gateway sandboxa — status z karty MCP NeurOSA/Gate w Podpinkach, tu bez dowodu API", source: "brak wywołania API MCP", updatedAt: now },
      { id: "secrets", name: "Secrets", status: gh || sign ? "CONNECTED" : "NOT_CONNECTED", detail: `GitHub token: ${gh ? "ustawiony (wartość ukryta)" : "brak"} · Signing key: ${sign ? "ustawiony (wartość ukryta)" : "brak"} · wkleja tylko Osa w apce`, source: "settings server-side (poza eksportem)", updatedAt: now },
      { id: "policies", name: "Policies", status: s.policiesDetail.startsWith("UNKNOWN") ? "UNKNOWN" : "CONNECTED", detail: s.policiesDetail, source: "GET /v0/policies albo panel (open access)", updatedAt: s.updatedAt },
    ],
    secrets: {
      githubTokenSet: Boolean(gh), signingKeySet: Boolean(sign),
      githubFingerprint: gh ? (await sha256Hex(gh)).slice(0, 8) : "",
      signingFingerprint: sign ? (await sha256Hex(sign)).slice(0, 8) : "",
    },
    view: {
      gated: !pat,
      gateReason: pat ? "" : "Brak PAT — widok GATED, zero fikcyjnego statusu. Kliknij Podłącz i wklej PAT tylko w apce.",
      connected: Boolean(pat) && s.status === "CONNECTED" && s.detailSandbox?.statusLabel === "Running",
      connectionLabel: !pat ? "OFFLINE (GATED)"
        : s.status === "CONNECTED" && s.detailSandbox?.statusLabel === "Running" ? "Connected"
        : s.detailSandbox ? `OFFLINE (${s.detailSandbox.statusLabel})` : "OFFLINE (brak sandboxa z API)",
      sandbox: s.detailSandbox,
      creditUsd: null as number | null, usedUsd: null as number | null,
    },
    receipts: s.receipts.slice(-20).reverse(),
    execs: s.execs.slice(-20).reverse(),
    generatedAt: now,
  };
}
const stateOut = z.object({
  status: z.string(), statusPl: z.string(), detail: z.string(),
  source: z.string(), updatedAt: z.string(), username: z.string(),
  tokenSet: z.boolean(), agent: z.string(), agents: z.array(z.string()),
  kitRef: z.string(), creditUsd: z.number().nullable(), usedUsd: z.number().nullable(),
  creditDetail: z.string(), sandboxCount: z.number().nullable(),
  session: z.object({
    id: z.string(), agent: z.string(), kitRef: z.string(), status: z.string(),
    startedAt: z.string(), expiresAt: z.string(), source: z.string(),
    remainingSeconds: z.number(),
  }).nullable(),
  sections: z.array(z.object({
    id: z.string(), name: z.string(), status: z.string(), detail: z.string(),
    source: z.string(), updatedAt: z.string(),
  })),
  secrets: z.object({
    githubTokenSet: z.boolean(), signingKeySet: z.boolean(),
    githubFingerprint: z.string(), signingFingerprint: z.string(),
  }),
  view: z.object({
    gated: z.boolean(), gateReason: z.string(),
    connected: z.boolean(), connectionLabel: z.string(),
    creditUsd: z.number().nullable(), usedUsd: z.number().nullable(),
    sandbox: z.object({
      id: z.string(), name: z.string(), statusRaw: z.string(),
      statusLabel: z.string(), agentLabel: z.string(),
      vcpu: z.number().nullable(), ramGb: z.number().nullable(),
      arch: z.string().nullable(), costPerHourUsd: z.number().nullable(),
      stopsAt: z.string().nullable(), source: z.string(), updatedAt: z.string(),
      sshStatus: z.string(), sshDetail: z.string(), sshCommand: z.string(),
      ports: z.array(z.object({ port: z.number(), url: z.string(), status: z.string() })),
      portsDetail: z.string(),
    }).nullable(),
  }),
  receipts: z.array(z.object({
    id: z.string(), action: z.string(), result: z.string(), at: z.string(), hash: z.string(),
  })),
  execs: z.array(z.object({
    id: z.string(), command: z.string(), exitCode: z.number().nullable(),
    stdout: z.string(), stderr: z.string(), durationMs: z.number(),
    at: z.string(), hash: z.string(),
  })),
  generatedAt: z.string(),
});
const resultOut = z.object({
  status: z.string(), statusPl: z.string(), detail: z.string(),
  source: z.string(), at: z.string(), receiptHash: z.string(),
});


type LifecycleKind = "pause" | "start" | "delete" | "refresh";
/** v34: Pause/Delete/Start/Refresh prawdziwym API za bramką.
 *  Pause: POST /pause, odpowiednik /stop (hibernacja wg docs v33)
 *  tylko gdy /pause zwraca 404/405. Start: POST /start, odpowiednik
 *  /resume. Delete: DELETE ?force=true. Refresh: GET /{id}, fallback
 *  lista. Brak PAT / brak sandboxa = GATED, zero wywołań. Status w
 *  widoku zmienia się tylko po 2xx/poll succeeded. */
async function lifecycle(ctx: Ctx, kind: LifecycleKind) {
  requireOwner(ctx);
  const s = await loadState(ctx);
  const pat = await getSetting(ctx, SECRET_KEYS.pat);
  const id = s.detailSandbox?.id ?? s.session?.id ?? "";
  const done = async (status: string, detail: string, source: string) => {
    const receipt = await addReceipt(s, `sandbox-${kind}`, `${status}${id ? `:${id}` : ""}`);
    await saveState(ctx, s);
    return { status, statusPl: statusPl(status), detail, source,
      at: new Date().toISOString(), receiptHash: receipt.hash, sandboxId: id };
  };
  if (!pat) {
    s.status = "GATED";
    return done("GATED", "Brak PAT — akcja nie wysłana. Podłącz Docker Sandbox w widoku Sandbox/Podpinkach.", "fail-closed lokalnie (zero wywołań API)");
  }
  if (!id && kind !== "refresh") {
    return done("GATED", "Brak sandboxa z API — najpierw Odśwież z API albo Start sesji. Nic nie wysłano.", "docker_sandbox_v1");
  }
  try {
    if (kind === "refresh") {
      let res = id
        ? await api(ctx, s, "GET", `/v0/sandboxes/${encodeURIComponent(id)}`)
        : await api(ctx, s, "GET", "/v0/sandboxes");
      let source = id ? "GET public-api.docker.com/v0/sandboxes/{id}" : "GET public-api.docker.com/v0/sandboxes";
      if (id && (res.status === 404 || res.status === 405)) {
        res = await api(ctx, s, "GET", "/v0/sandboxes");
        source = "GET public-api.docker.com/v0/sandboxes (fallback po 404/405 na /{id})";
      }
      if (res.status < 200 || res.status >= 300) {
        s.status = res.status === 401 || res.status === 403 ? "GATED" : "UNKNOWN";
        s.detail = `Refresh HTTP ${res.status} — status widoku bez zmian, nie zgaduję.`;
        s.source = source; s.updatedAt = new Date().toISOString();
        return done(s.status, s.detail, source);
      }
      const list = Array.isArray(res.body) ? res.body
        : Array.isArray(res.body?.sandboxes) ? res.body.sandboxes
        : Array.isArray(res.body?.items) ? res.body.items : null;
      if (list) {
        s.sandboxCount = list.length;
        const picked = pickSandbox(list, s);
        s.detailSandbox = picked ? parseSandboxDetail(picked, source, s.agent) : null;
      } else {
        s.detailSandbox = parseSandboxDetail(res.body?.sandbox ?? res.body, source, s.agent);
      }
      s.status = "CONNECTED"; s.source = source; s.updatedAt = new Date().toISOString();
      s.detail = s.detailSandbox
        ? `Sandbox ${s.detailSandbox.name} (${s.detailSandbox.id}): ${s.detailSandbox.statusLabel} z API.`
        : "API odpowiada, brak sandboxów na koncie — Start utworzy sesję.";
      const r = await done("CONNECTED", s.detail, source);
      return { ...r, sandboxId: s.detailSandbox?.id ?? "" };
    }
    const attempts: { method: string; path: string }[] =
      kind === "pause" ? [
        { method: "POST", path: `/v0/sandboxes/${encodeURIComponent(id)}/pause` },
        { method: "POST", path: `/v0/sandboxes/${encodeURIComponent(id)}/stop` },
      ] : kind === "start" ? [
        { method: "POST", path: `/v0/sandboxes/${encodeURIComponent(id)}/start` },
        { method: "POST", path: `/v0/sandboxes/${encodeURIComponent(id)}/resume` },
      ] : [{ method: "DELETE", path: `/v0/sandboxes/${encodeURIComponent(id)}?force=true` }];
    let lastStatus = 0; let used = attempts[0]; let ok = false; let pollDetail = "";
    for (const a of attempts) {
      const res = await api(ctx, s, a.method, a.path, a.method === "POST" ? {} : undefined, 60_000);
      lastStatus = res.status; used = a;
      ok = res.status >= 200 && res.status < 300;
      if (res.status === 202) {
        const poll = await pollOperation(ctx, s, res.location);
        ok = poll.ok; pollDetail = poll.detail;
      }
      if (ok) {
        const parsed = parseSandboxDetail(res.body?.sandbox ?? res.body,
          `${a.method} public-api.docker.com${a.path.split("?")[0]}`, s.agent);
        if (parsed && parsed.id === id) s.detailSandbox = parsed;
        break;
      }
      if (res.status !== 404 && res.status !== 405) break; // odpowiednik tylko przy braku endpointu
    }
    const source = `${used.method} public-api.docker.com${used.path.split("?")[0]}`;
    if (!ok) {
      return done("UNKNOWN",
        `${kind} HTTP ${lastStatus}${pollDetail ? ` (${pollDetail})` : ""} — status widoku bez zmian, sprawdź Odśwież z API.`,
        source);
    }
    const now = new Date().toISOString();
    if (kind === "delete") {
      if (s.session?.id === id) s.session = null;
      s.detailSandbox = null;
      s.detail = `Sandbox ${id} usunięty (Delete).`;
    } else if (kind === "pause") {
      if (s.detailSandbox?.id === id)
        s.detailSandbox = { ...s.detailSandbox, statusRaw: "paused", statusLabel: "Paused", source, updatedAt: now };
      if (s.session?.id === id) s.session = { ...s.session, status: "paused" };
      s.detail = `Sandbox ${id} zapauzowany (Pause${used.path.endsWith("/stop") ? ", odpowiednik /stop = hibernacja" : ""}). Start wznowi.`;
    } else {
      if (s.detailSandbox?.id === id)
        s.detailSandbox = { ...s.detailSandbox, statusRaw: "running", statusLabel: "Running", source, updatedAt: now };
      if (s.session?.id === id) s.session = { ...s.session, status: "running" };
      s.detail = `Sandbox ${id} uruchomiony (Start${used.path.endsWith("/resume") ? ", odpowiednik /resume" : ""}).`;
    }
    s.status = "CONNECTED"; s.source = source; s.updatedAt = now;
    return done("CONNECTED", s.detail, source);
  } catch (e) {
    return done("UNKNOWN",
      redactSecrets(e instanceof Error ? e.message : String(e), await allSecrets(ctx)),
      `sandbox-${kind} (błąd sieci/auth)`);
  }
}

export function dockerSandboxActions() {
  return {
    dockerSandboxState: defineAction({
      description: "Docker Sandbox (v33): status ze źródłem+czasem, kredyt i zużycie UNKNOWN bez dowodu API, wybór agenta, sesja 1h z licznikiem, sekcje Sandboxes/Schedules/Triggers/Kits/MCP/Secrets/Policies uczciwie, receipty i log exec z redakcją sekretów. Token nigdy nie wraca do klienta.",
      request: z.object({}),
      response: stateOut,
      async handler(ctx: Ctx) { return buildStateOut(ctx); },
    }),
    dockerSandboxConnect: defineAction({
      description: "Podłącz Docker Sandbox za bramką: Osa wkleja username + PAT (scope sandbox:use) tylko w apce; sekret idzie wyłącznie do settings server-side, potem prawdziwy test API (wymiana PAT na bearer + GET /v0/sandboxes). POŁĄCZONE tylko po 2xx. Receipt podpinki bez sekretu.",
      request: z.object({
        username: z.string().max(128), secret: z.string().min(8).max(4096),
        agent: agentEnum, gateApproved: z.literal(true),
      }),
      response: resultOut,
      async handler(ctx: Ctx, args: { username: string; secret: string; agent: DockerAgent }) {
        requireOwner(ctx);
        const s = await loadState(ctx);
        s.username = args.username.trim();
        s.agent = args.agent;
        await setSetting(ctx, SECRET_KEYS.pat, args.secret.trim());
        await runTest(ctx, s);
        if (s.status === "GATED" && /HTTP 40[13]/.test(s.detail)) {
          await setSetting(ctx, SECRET_KEYS.pat, ""); // odrzucony sekret nie zostaje
          s.detail += " Odrzucony token usunięty z apki.";
        }
        const receipt = await addReceipt(s, "connect", s.status);
        await saveState(ctx, s);
        return { status: s.status, statusPl: statusPl(s.status), detail: s.detail, source: s.source, at: s.updatedAt, receiptHash: receipt.hash };
      },
    }),
    dockerSandboxTest: defineAction({
      description: "Test Docker Sandbox prawdziwym wywołaniem API (GET /v0/sandboxes + /v0/policies). Bez tokenu fail-closed GATED z powodem, zero wywołań. Receipt testu.",
      request: z.object({ gateApproved: z.literal(true) }),
      response: resultOut,
      async handler(ctx: Ctx) {
        requireOwner(ctx);
        const s = await loadState(ctx);
        await runTest(ctx, s);
        const receipt = await addReceipt(s, "test", s.status);
        await saveState(ctx, s);
        return { status: s.status, statusPl: statusPl(s.status), detail: s.detail, source: s.source, at: s.updatedAt, receiptHash: receipt.hash };
      },
    }),
    dockerSandboxDisconnect: defineAction({
      description: "Odłącz Docker Sandbox za bramką: najpierw próba stopu aktywnej sesji (ochrona kredytu), potem kasuje PAT z apki. GitHub token/signing key kasowane osobno w Secrets. Receipt.",
      request: z.object({ gateApproved: z.literal(true) }),
      response: resultOut,
      async handler(ctx: Ctx) {
        requireOwner(ctx);
        const s = await loadState(ctx);
        let note = "";
        if (s.session) {
          try {
            const res = await api(ctx, s, "POST", `/v0/sandboxes/${encodeURIComponent(s.session.id)}/stop`, {});
            note = res.status >= 200 && res.status < 300
              ? " Sesja zatrzymana przed odłączeniem."
              : ` Stop sesji HTTP ${res.status} — sesja może żyć do limitu 1h, sprawdź panel Docker.`;
            if (res.status >= 200 && res.status < 300) s.session = null;
          } catch { note = " Stop sesji nieudany (sieć) — sesja może żyć do limitu 1h."; }
        }
        await setSetting(ctx, SECRET_KEYS.pat, "");
        s.status = "NOT_CONNECTED";
        s.detail = `Odłączone przez Osę, PAT usunięty z apki.${note}`;
        s.source = "docker_sandbox_v1"; s.updatedAt = new Date().toISOString();
        s.sandboxCount = null; s.detailSandbox = null;
        const receipt = await addReceipt(s, "disconnect", s.status);
        await saveState(ctx, s);
        return { status: s.status, statusPl: statusPl(s.status), detail: s.detail, source: s.source, at: s.updatedAt, receiptHash: receipt.hash };
      },
    }),
    dockerSandboxSetAgent: defineAction({
      description: "Wybór agenta sandboxa (shell/opencode/claude/codex/copilot/antigravity/hermes-agent/openclaw) za bramką. Kit oci://docker.io/sbx/<agent>:latest; prawdziwość potwierdzi create.",
      request: z.object({ agent: agentEnum, gateApproved: z.literal(true) }),
      response: resultOut,
      async handler(ctx: Ctx, args: { agent: DockerAgent }) {
        requireOwner(ctx);
        const s = await loadState(ctx);
        s.agent = args.agent;
        const receipt = await addReceipt(s, "set-agent", args.agent);
        await saveState(ctx, s);
        return { status: s.status, statusPl: statusPl(s.status), detail: `Agent: ${args.agent} (kit oci://docker.io/sbx/${args.agent}:latest)`, source: "docker_sandbox_v1", at: new Date().toISOString(), receiptHash: receipt.hash };
      },
    }),
    dockerSandboxSetSecret: defineAction({
      description: "Secrets drugiego rzędu: GitHub token / signing key wkleja tylko Osa w apce, za bramką. Wartość wyłącznie settings server-side, zwracany tylko status+fingerprint, receipt bez wartości. Pusta wartość = usuń.",
      request: z.object({
        kind: z.enum(["github-token", "signing-key"]),
        value: z.string().max(8192), gateApproved: z.literal(true),
      }),
      response: z.object({
        kind: z.string(), set: z.boolean(), fingerprint: z.string(), receiptHash: z.string(),
      }),
      async handler(ctx: Ctx, args: { kind: "github-token" | "signing-key"; value: string }) {
        requireOwner(ctx);
        const s = await loadState(ctx);
        const value = args.value.trim();
        await setSetting(ctx, SECRET_KEYS[args.kind], value);
        const receipt = await addReceipt(s, `secret-${args.kind}`, value ? "set" : "cleared");
        await saveState(ctx, s);
        return {
          kind: args.kind, set: Boolean(value),
          fingerprint: value ? (await sha256Hex(value)).slice(0, 8) : "",
          receiptHash: receipt.hash,
        };
      },
    }),
    dockerSandboxSessionStart: defineAction({
      description: "CodeSpace live: start sesji Docker Sandbox za bramką (POST /v0/sandboxes, kit wybranego agenta, timeout 3600 s = stop po 1h, micro). Aktywna sesja zwracana bez tworzenia drugiej (ochrona przed dublem sesji). Bez tokenu GATED fail-closed. Receipt.",
      request: z.object({ agent: agentEnum.optional(), gateApproved: z.literal(true) }),
      response: resultOut.extend({ sessionId: z.string(), expiresAt: z.string() }),
      async handler(ctx: Ctx, args: { agent?: DockerAgent }) {
        requireOwner(ctx);
        const s = await loadState(ctx);
        if (args.agent) s.agent = args.agent;
        const pat = await getSetting(ctx, SECRET_KEYS.pat);
        if (!pat) {
          s.status = "GATED";
          s.detail = "Brak tokenu — sesja nie wystartowała, nic nie wysłano. Podłącz Docker Sandbox w Podpinkach.";
          s.source = "fail-closed lokalnie"; s.updatedAt = new Date().toISOString();
          const receipt = await addReceipt(s, "session-start", "GATED");
          await saveState(ctx, s);
          return { status: s.status, statusPl: statusPl(s.status), detail: s.detail, source: s.source, at: s.updatedAt, receiptHash: receipt.hash, sessionId: "", expiresAt: "" };
        }
        if (s.session && Date.parse(s.session.expiresAt) > Date.now()) {
          const receipt = await addReceipt(s, "session-start", "already-running");
          await saveState(ctx, s);
          return { status: "CONNECTED", statusPl: "POŁĄCZONE", detail: `Sesja już działa: ${s.session.id} (${s.session.agent}), nie tworzę drugiej.`, source: s.session.source, at: new Date().toISOString(), receiptHash: receipt.hash, sessionId: s.session.id, expiresAt: s.session.expiresAt };
        }
        const kitRef = `oci://docker.io/sbx/${s.agent}:latest`;
        try {
          const res = await api(ctx, s, "POST", "/v0/sandboxes", {
            display_name: `osa-codespace-${s.agent}`.slice(0, 64),
            kits: [{ ref: kitRef }],
            labels: { app: "osa-proof", agent: s.agent },
            timeout_seconds: DOCKER_SESSION_SECONDS,
          }, 60_000);
          let ok = res.status >= 200 && res.status < 300;
          let pollDetail = "";
          if (res.status === 202) {
            const poll = await pollOperation(ctx, s, res.location);
            ok = poll.ok; pollDetail = poll.detail;
          }
          const id = String((res.body as any)?.id ?? "");
          if (!ok || !id) {
            s.status = "UNKNOWN";
            s.detail = `Create sandboxa niepotwierdzony: HTTP ${res.status}${pollDetail ? ` (${pollDetail})` : ""}${apiErrorDetail(res.body, await allSecrets(ctx)) ? `: ${apiErrorDetail(res.body, await allSecrets(ctx))}` : ""} — kit ${kitRef} może nie istnieć pod tą nazwą, sprawdź panel Kits.`;
            s.source = "POST public-api.docker.com/v0/sandboxes";
            s.updatedAt = new Date().toISOString();
            const receipt = await addReceipt(s, "session-start", "UNKNOWN");
            await saveState(ctx, s);
            return { status: s.status, statusPl: statusPl(s.status), detail: s.detail, source: s.source, at: s.updatedAt, receiptHash: receipt.hash, sessionId: "", expiresAt: "" };
          }
          const startedAt = new Date();
          s.session = {
            id, agent: s.agent, kitRef,
            status: String((res.body as any)?.status ?? "running"),
            startedAt: startedAt.toISOString(),
            expiresAt: new Date(startedAt.getTime() + DOCKER_SESSION_SECONDS * 1000).toISOString(),
            source: "POST public-api.docker.com/v0/sandboxes",
          };
          s.detailSandbox = parseSandboxDetail(
            { ...(res.body as any), id, status: (res.body as any)?.status ?? "running",
              display_name: (res.body as any)?.display_name ?? `osa-codespace-${s.agent}`,
              stops_at: (res.body as any)?.stops_at ?? s.session.expiresAt },
            "POST public-api.docker.com/v0/sandboxes", s.agent);
          s.status = "CONNECTED";
          s.detail = `Sesja ${id} (${s.agent}, micro) działa, stop po 1h (${s.session.expiresAt}).`;
          s.source = s.session.source; s.updatedAt = startedAt.toISOString();
          const receipt = await addReceipt(s, "session-start", `CONNECTED:${id}`);
          await saveState(ctx, s);
          return { status: s.status, statusPl: statusPl(s.status), detail: s.detail, source: s.source, at: s.updatedAt, receiptHash: receipt.hash, sessionId: id, expiresAt: s.session.expiresAt };
        } catch (e) {
          s.status = "UNKNOWN";
          s.detail = redactSecrets(e instanceof Error ? e.message : String(e), await allSecrets(ctx));
          s.source = "POST /v0/sandboxes (błąd)"; s.updatedAt = new Date().toISOString();
          const receipt = await addReceipt(s, "session-start", "UNKNOWN");
          await saveState(ctx, s);
          return { status: s.status, statusPl: statusPl(s.status), detail: s.detail, source: s.source, at: s.updatedAt, receiptHash: receipt.hash, sessionId: "", expiresAt: "" };
        }
      },
    }),
    dockerSandboxExec: defineAction({
      description: "CodeSpace live exec za bramką: komenda przez sh -lc w izolowanym sandboxie (POST /v0/sandboxes/{id}/exec), wynik z exit code, czasem i receiptem (hash komendy+wyjścia). Wyjście z redakcją sekretów. Bez sesji/tokenu GATED, zero mocka w produkcji.",
      request: z.object({
        command: z.string().min(1).max(2000), gateApproved: z.literal(true),
      }),
      response: z.object({
        status: z.string(), exitCode: z.number().nullable(),
        stdout: z.string(), stderr: z.string(), durationMs: z.number(),
        at: z.string(), receiptHash: z.string(), detail: z.string(),
      }),
      async handler(ctx: Ctx, args: { command: string }) {
        requireOwner(ctx);
        const s = await loadState(ctx);
        const secrets = await allSecrets(ctx);
        const started = Date.now();
        const finish = async (
          status: string, exitCode: number | null,
          stdout: string, stderr: string, detail: string,
        ) => {
          const at = new Date().toISOString();
          const durationMs = Date.now() - started;
          const hash = await sha256Hex(
            `${s.session?.id ?? "none"}|${await sha256Hex(args.command)}|${exitCode}|${await sha256Hex(stdout + stderr)}|${at}`,
          );
          s.execs.push({
            id: `exec-${s.execs.length + 1}`,
            command: redactSecrets(args.command, secrets).slice(0, 500),
            exitCode, stdout: stdout.slice(0, 4000), stderr: stderr.slice(0, 2000),
            durationMs, at, hash,
          });
          await addReceipt(s, "exec", `${status}:${exitCode ?? "null"}`);
          await saveState(ctx, s);
          return { status, exitCode, stdout, stderr, durationMs, at, receiptHash: hash, detail };
        };
        const pausedOrStopped = s.detailSandbox
          && (s.detailSandbox.statusLabel === "Paused" || s.detailSandbox.statusLabel === "Stopped");
        const targetId = pausedOrStopped ? null
          : s.session?.id
          ?? (s.detailSandbox?.statusLabel === "Running" ? s.detailSandbox.id : null);
        if (!targetId) {
          return finish("GATED", null, "", "",
            s.detailSandbox
              ? `Sandbox ${s.detailSandbox.id} ma status ${s.detailSandbox.statusLabel} — najpierw Start. Komenda nie wykonana.`
              : "Brak aktywnej sesji — najpierw Start sesji (albo Podłącz token w Podpinkach). Komenda nie wykonana.");
        }
        if (s.session && Date.parse(s.session.expiresAt) <= Date.now()) {
          const id = s.session.id; s.session = null;
          return finish("UNKNOWN", null, "", "",
            `Sesja ${id} przekroczyła limit 1h — status UNKNOWN, wystartuj nową. Komenda nie wykonana.`);
        }
        try {
          const res = await api(ctx, s, "POST",
            `/v0/sandboxes/${encodeURIComponent(targetId)}/exec`,
            { cmd: ["sh", "-lc", args.command] }, 120_000);
          if (res.status < 200 || res.status >= 300) {
            return finish("UNKNOWN", null, "",
              redactSecrets(apiErrorDetail(res.body, secrets), secrets),
              `Exec HTTP ${res.status} — wynik UNKNOWN, nie PASS.`);
          }
          const exitCode = typeof res.body?.exit_code === "number" ? res.body.exit_code
            : typeof res.body?.exitCode === "number" ? res.body.exitCode : null;
          const stdout = redactSecrets(decodeB64(res.body?.stdout), secrets);
          const stderr = redactSecrets(decodeB64(res.body?.stderr), secrets);
          return finish(exitCode === 0 ? "PASS" : "FAIL", exitCode, stdout, stderr,
            `Wykonano w sandboxie ${targetId} (izolacja microVM, agent ${s.session?.agent ?? s.detailSandbox?.agentLabel ?? "UNKNOWN"}).`);
        } catch (e) {
          return finish("UNKNOWN", null, "",
            redactSecrets(e instanceof Error ? e.message : String(e), secrets),
            "Błąd sieci exec — wynik UNKNOWN.");
        }
      },
    }),
    dockerSandboxSessionStop: defineAction({
      description: "Stop sesji / Komenda 0 za bramką: POST /v0/sandboxes/{id}/stop (Cloud hibernuje: procesy+pamięć+pliki zachowane wg docs). Receipt. Bez sesji uczciwe UNKNOWN.",
      request: z.object({ gateApproved: z.literal(true) }),
      response: resultOut,
      async handler(ctx: Ctx) {
        requireOwner(ctx);
        const s = await loadState(ctx);
        if (!s.session) {
          const receipt = await addReceipt(s, "session-stop", "UNKNOWN-no-session");
          await saveState(ctx, s);
          return { status: "UNKNOWN", statusPl: "UNKNOWN", detail: "Brak aktywnej sesji do zatrzymania.", source: "docker_sandbox_v1", at: new Date().toISOString(), receiptHash: receipt.hash };
        }
        const id = s.session.id;
        try {
          const res = await api(ctx, s, "POST", `/v0/sandboxes/${encodeURIComponent(id)}/stop`, {});
          let ok = res.status >= 200 && res.status < 300;
          let pollDetail = "";
          if (res.status === 202) {
            const poll = await pollOperation(ctx, s, res.location);
            ok = poll.ok; pollDetail = poll.detail;
          }
          if (ok) { s.session = null;
            if (s.detailSandbox?.id === id) s.detailSandbox = { ...s.detailSandbox, statusRaw: "stopped", statusLabel: "Stopped", updatedAt: new Date().toISOString(), source: "POST /v0/sandboxes/{id}/stop" };
          }
          const receipt = await addReceipt(s, "session-stop", ok ? `STOPPED:${id}` : "UNKNOWN");
          await saveState(ctx, s);
          return {
            status: ok ? "CONNECTED" : "UNKNOWN",
            statusPl: ok ? "POŁĄCZONE" : "UNKNOWN",
            detail: ok
              ? `Sesja ${id} zatrzymana (Komenda 0). Kredyt chroniony.`
              : `Stop HTTP ${res.status}${pollDetail ? ` (${pollDetail})` : ""} — sesja może żyć do limitu 1h.`,
            source: "POST /v0/sandboxes/{id}/stop",
            at: new Date().toISOString(), receiptHash: receipt.hash,
          };
        } catch (e) {
          const receipt = await addReceipt(s, "session-stop", "UNKNOWN");
          await saveState(ctx, s);
          return { status: "UNKNOWN", statusPl: "UNKNOWN", detail: redactSecrets(e instanceof Error ? e.message : String(e), await allSecrets(ctx)), source: "POST stop (błąd)", at: new Date().toISOString(), receiptHash: receipt.hash };
        }
      },
    }),
    dockerSandboxPause: defineAction({
      description: "v34 Pause sandboxa za bramką: POST /v0/sandboxes/{id}/pause, odpowiednik /stop (hibernacja) tylko przy 404/405. Brak PAT/sandboxa GATED zero wywołań. Status Paused tylko po 2xx. Receipt.",
      request: z.object({ gateApproved: z.literal(true) }),
      response: resultOut.extend({ sandboxId: z.string() }),
      async handler(ctx: Ctx) { return lifecycle(ctx, "pause"); },
    }),
    dockerSandboxStart: defineAction({
      description: "v34 Start/wznowienie sandboxa za bramką: POST /v0/sandboxes/{id}/start, odpowiednik /resume tylko przy 404/405. Brak PAT/sandboxa GATED. Status Running tylko po 2xx. Receipt.",
      request: z.object({ gateApproved: z.literal(true) }),
      response: resultOut.extend({ sandboxId: z.string() }),
      async handler(ctx: Ctx) { return lifecycle(ctx, "start"); },
    }),
    dockerSandboxDelete: defineAction({
      description: "v34 Delete sandboxa za bramką: DELETE /v0/sandboxes/{id}?force=true. Brak PAT/sandboxa GATED zero wywołań. Po 2xx widok/sesja czyszczone. Receipt.",
      request: z.object({ gateApproved: z.literal(true) }),
      response: resultOut.extend({ sandboxId: z.string() }),
      async handler(ctx: Ctx) { return lifecycle(ctx, "delete"); },
    }),
    dockerSandboxRefresh: defineAction({
      description: "v34 Odśwież widok Sandbox z API za bramką: GET /v0/sandboxes/{id} (fallback lista) albo lista; nazwa/status/spec/koszt/SSH/ports tylko z odpowiedzi API, brak pola = UNKNOWN/GATED. Brak PAT GATED zero wywołań. Receipt.",
      request: z.object({ gateApproved: z.literal(true) }),
      response: resultOut.extend({ sandboxId: z.string() }),
      async handler(ctx: Ctx) { return lifecycle(ctx, "refresh"); },
    }),

  };
}
