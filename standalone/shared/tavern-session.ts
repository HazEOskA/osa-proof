// OSA Karczma (Tavern) v1 — kontrakt sesji CLI/agentów (shared, pure).
// Bez sieci, bez LLM, bez sekretów. CLAIM ≠ PROOF:
// - Stan wyłącznie z runtime (heartbeat/rejestr/executor). Brak danych = UNKNOWN,
//   animacja/UI nigdy nie jest statusem.
// - Trzy osobne osie, nigdy nie mieszane:
//   activity (co agent robi) ≠ connection (czy widać heartbeat)
//   ≠ lifecycle (czy sesja żyje / wyszła / została zatrzymana).
//   disconnected ≠ stopped ≠ unknown.
// - Ownership lease z fencing tokenem: sprzeczne komendy od starego
//   właściciela są odrzucane, przejęcie kontroli podbija fencing.
// - Sekrety nigdy do dashboardu/rejestru: ingest redaguje pola i wzorce.
// - Izolacja projektów w embedded (APK, jeden właściciel na urządzeniu)
//   jest LOGICZNA (project_id), nie granicą tenantów/bezpieczeństwa.

export const TAVERN_FORMAT = "osa-tavern-session" as const;
export const TAVERN_FORMAT_VERSION = 1 as const;

export const TAVERN_ISOLATION_NOTE =
  "Izolacja projektów jest logiczna (project_id); w trybie embedded (jeden właściciel na urządzeniu) to NIE jest granica tenantów ani bezpieczeństwa.";

export type TavernActivityState =
  | "OFFLINE" | "IDLE" | "THINKING" | "PLANNING" | "EXECUTING"
  | "TESTING" | "VERIFYING" | "WAITING_APPROVAL" | "BLOCKED"
  | "ERROR" | "UNKNOWN";

export const TAVERN_ACTIVITY_STATES: TavernActivityState[] = [
  "OFFLINE", "IDLE", "THINKING", "PLANNING", "EXECUTING", "TESTING",
  "VERIFYING", "WAITING_APPROVAL", "BLOCKED", "ERROR", "UNKNOWN",
];

/** Połączenie z runtime sesji. disconnected = heartbeat zamilkł (proces
 *  mógł dalej działać); unknown = nigdy nie widzieliśmy heartbeat. */
export type TavernConnectionState = "connected" | "disconnected" | "unknown";

/** Cykl życia sesji. stopped = potwierdzony STOP/cancel albo jawne
 *  zakończenie; left = agent wyszedł z Karczmy (leave), proces mógł
 *  dalej działać poza dashboardem. */
export type TavernLifecycle = "active" | "left" | "stopped";

/** STOP: requested ≠ confirmed. Bez executora wspierającego cancel
 *  rejestr uczciwie trzyma "requested" do potwierdzenia przez sesję. */
export type TavernStopState = "none" | "requested" | "confirmed" | "failed";

export type TavernExecutorKind =
  | "remote-worker" | "cli" | "fleet" | "codespace-worker" | "unknown";

export interface TavernExecutorRef {
  kind: TavernExecutorKind;
  /** Workspace executora (np. ws_... Remote Workera) — identyfikator, nie sekret. */
  workspace_id: string | null;
  /** Proces w executorze, w który trafia cancel (Remote Worker process_id). */
  process_id: string | null;
  /** Nazwa referencji endpointu server-side (env/konfiguracja), NIGDY URL z tokenem. */
  endpoint_ref: string | null;
  /** Deklaracja zdolności; prawdziwy cancel weryfikuje dopiero odpowiedź executora. */
  supports_cancel: boolean;
}

export interface TavernEvidenceRef {
  kind: "receipt" | "hash" | "tx" | "file" | "url" | "note";
  ref: string;
  label: string | null;
  receipt_id: number | null;
  receipt_hash: string | null;
}

export interface TavernLease {
  holder_id: string;
  holder_kind: "cli" | "dashboard" | "owner" | "agent";
  acquired_at: string;
  expires_at: string;
  /** Monotoniczny: każda zmiana właściciela podbija; stare komendy giną. */
  fencing_token: number;
}

export interface TavernSession {
  format: typeof TAVERN_FORMAT;
  format_version: typeof TAVERN_FORMAT_VERSION;
  session_id: string;
  agent_id: string;
  project_id: string;
  mission_id: string | null;
  workspace_id: string | null;
  conversation_id: string | null;
  agent_name: string;
  host: string | null;
  activity: TavernActivityState;
  connection: TavernConnectionState;
  lifecycle: TavernLifecycle;
  stop_state: TavernStopState;
  executor: TavernExecutorRef;
  capabilities: string[];
  lease: TavernLease | null;
  evidence_refs: TavernEvidenceRef[];
  detail: string | null;
  last_seen_at: string | null;
  created_at: string;
  updated_at: string;
  stopped_at: string | null;
}

export type TavernEventType =
  | "session.joined" | "session.heartbeat" | "session.state"
  | "session.left" | "session.disconnected" | "session.reconnected"
  | "lease.acquired" | "lease.released" | "lease.taken_over"
  | "stop.requested" | "stop.confirmed" | "stop.failed"
  | "evidence.linked" | "agent.log" | "session.note";

export interface TavernEvent {
  /** Kursor pollingu (monotoniczny id z rejestru). */
  id: number;
  session_id: string;
  project_id: string;
  type: TavernEventType;
  payload: Record<string, unknown>;
  created_at: string;
}

// --- redakcja sekretów -----------------------------------------------------

const SECRET_KEY =
  /(api[_-]?key|secret|token|password|passwd|private[_-]?key|credential|authorization|cookie|session[_-]?key)/i;
const SECRET_PATTERNS: RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\bsk-[A-Za-z0-9_-]{8,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{8,}/g,
  /\bAKIA[0-9A-Z]{12,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /([a-z][a-z0-9+.-]*:\/\/)[^/@\s:]+:[^/@\s]+@/gi,
];

export const REDACTED = "[REDACTED]";

export function redactSecretsInText(text: string): { text: string; redacted: boolean } {
  let out = text;
  let redacted = false;
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, (m, prefix) => {
      redacted = true;
      return typeof prefix === "string" && m.startsWith(prefix)
        ? `${prefix}${REDACTED}@`
        : REDACTED;
    });
  }
  return { text: out, redacted };
}

/** Głęboka redakcja: klucze-sekrety i wzorce w stringach. Zwraca kopię. */
export function redactSecrets<T>(value: T): { value: T; redacted: boolean } {
  let redacted = false;
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") {
      const r = redactSecretsInText(v);
      if (r.redacted) redacted = true;
      return r.text;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v !== null && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        if (SECRET_KEY.test(k) && val != null && val !== "") {
          out[k] = REDACTED;
          redacted = true;
        } else {
          out[k] = walk(val);
        }
      }
      return out;
    }
    return v;
  };
  return { value: walk(value) as T, redacted };
}

export function containsSecret(value: unknown): boolean {
  return redactSecrets(value).redacted;
}

// --- walidacja --------------------------------------------------------------

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export interface TavernValidation { ok: boolean; errors: string[] }

export function validateTavernIds(ids: {
  session_id?: string | null;
  agent_id?: string | null;
  project_id?: string | null;
  mission_id?: string | null;
  workspace_id?: string | null;
  conversation_id?: string | null;
}): TavernValidation {
  const errors: string[] = [];
  for (const key of ["agent_id", "project_id"] as const) {
    const v = ids[key];
    if (!v || !ID_RE.test(v)) errors.push(`${key}: wymagany identyfikator [A-Za-z0-9._:-]`);
  }
  for (const key of ["session_id", "mission_id", "workspace_id", "conversation_id"] as const) {
    const v = ids[key];
    if (v != null && v !== "" && !ID_RE.test(v)) errors.push(`${key}: zły format identyfikatora`);
  }
  return { ok: errors.length === 0, errors };
}

export function validateEvidenceRef(ref: Partial<TavernEvidenceRef>): TavernValidation {
  const errors: string[] = [];
  if (!ref.kind || !["receipt", "hash", "tx", "file", "url", "note"].includes(ref.kind)) {
    errors.push("evidence.kind: receipt|hash|tx|file|url|note");
  }
  if (!ref.ref || typeof ref.ref !== "string" || ref.ref.length > 512) {
    errors.push("evidence.ref: wymagany, maks. 512 znaków");
  } else if (containsSecret(ref.ref) || (ref.label != null && containsSecret(ref.label))) {
    errors.push("evidence: sekret w ref/label odrzucony (sekrety nigdy do dashboardu)");
  }
  if (ref.kind === "receipt" && ref.receipt_id == null && !ref.receipt_hash) {
    errors.push("evidence receipt: wymagany receipt_id albo receipt_hash (linkage)");
  }
  return { ok: errors.length === 0, errors };
}

export function isActivityState(v: unknown): v is TavernActivityState {
  return typeof v === "string" && (TAVERN_ACTIVITY_STATES as string[]).includes(v);
}

// --- przejścia stanów --------------------------------------------------------

// Aktywność może wracać do IDLE/OFFLINE z każdego stanu roboczego; ERROR i
// BLOCKED nie są terminalne (agent może się podnieść heartbeatem). UNKNOWN
// jest osiągalny zawsze (utrata danych), ale wyjście z UNKNOWN wymaga
// prawdziwego raportu runtime — to wymusza heartbeat, nie UI.
const TRANSITIONS: Record<TavernActivityState, TavernActivityState[]> = {
  OFFLINE: ["IDLE", "UNKNOWN"],
  IDLE: ["THINKING", "PLANNING", "EXECUTING", "WAITING_APPROVAL", "BLOCKED", "ERROR", "OFFLINE", "UNKNOWN"],
  THINKING: ["PLANNING", "EXECUTING", "IDLE", "WAITING_APPROVAL", "BLOCKED", "ERROR", "OFFLINE", "UNKNOWN"],
  PLANNING: ["EXECUTING", "THINKING", "IDLE", "WAITING_APPROVAL", "BLOCKED", "ERROR", "OFFLINE", "UNKNOWN"],
  EXECUTING: ["TESTING", "VERIFYING", "THINKING", "PLANNING", "IDLE", "WAITING_APPROVAL", "BLOCKED", "ERROR", "OFFLINE", "UNKNOWN"],
  TESTING: ["VERIFYING", "EXECUTING", "IDLE", "BLOCKED", "ERROR", "OFFLINE", "UNKNOWN"],
  VERIFYING: ["IDLE", "EXECUTING", "TESTING", "BLOCKED", "ERROR", "OFFLINE", "UNKNOWN"],
  WAITING_APPROVAL: ["EXECUTING", "PLANNING", "IDLE", "BLOCKED", "ERROR", "OFFLINE", "UNKNOWN"],
  BLOCKED: ["IDLE", "EXECUTING", "PLANNING", "ERROR", "OFFLINE", "UNKNOWN"],
  ERROR: ["IDLE", "OFFLINE", "UNKNOWN"],
  UNKNOWN: ["OFFLINE", "IDLE", "THINKING", "PLANNING", "EXECUTING", "TESTING", "VERIFYING", "WAITING_APPROVAL", "BLOCKED", "ERROR"],
};

export function canTransitionActivity(
  from: TavernActivityState,
  to: TavernActivityState,
): boolean {
  return from === to || TRANSITIONS[from].includes(to);
}

// --- połączenie / świeżość ---------------------------------------------------

export const TAVERN_HEARTBEAT_STALE_MS = 90_000;
export const TAVERN_LEASE_TTL_MS = 5 * 60_000;
export const TAVERN_POLL_AFTER_MS = 2_000;

/**
 * Połączenie wyliczane z heartbeat przy odczycie (bez mutacji rejestru):
 * - lifecycle left/stopped: disconnected (sesji nie ma w Karczmie),
 * - brak last_seen: unknown (nigdy nie widzieliśmy runtime),
 * - heartbeat starszy niż próg: disconnected — proces mógł dalej działać,
 *   to NIE jest stopped i NIE jest unknown.
 */
export function deriveConnection(
  s: Pick<TavernSession, "lifecycle" | "last_seen_at">,
  nowMs: number,
  staleMs = TAVERN_HEARTBEAT_STALE_MS,
): TavernConnectionState {
  if (s.lifecycle !== "active") return "disconnected";
  if (!s.last_seen_at) return "unknown";
  const seen = Date.parse(s.last_seen_at);
  if (Number.isNaN(seen)) return "unknown";
  return nowMs - seen <= staleMs ? "connected" : "disconnected";
}

/**
 * Etykieta do UI z zachowaniem trzech osi: stopped/left wygrywają nad
 * aktywnością, disconnected nie udaje OFFLINE ani stopped, brak danych
 * zostaje UNKNOWN. Zwraca też osie osobno — UI ma pokazywać wszystkie.
 */
export function deriveDisplayState(
  s: TavernSession,
  nowMs: number,
): {
  label: string;
  activity: TavernActivityState;
  connection: TavernConnectionState;
  lifecycle: TavernLifecycle;
  stop_state: TavernStopState;
} {
  const connection = deriveConnection(s, nowMs);
  let label: string;
  if (s.lifecycle === "stopped") label = "STOPPED";
  else if (s.lifecycle === "left") label = "LEFT";
  else if (s.stop_state === "requested") label = "STOP_REQUESTED";
  else if (connection === "unknown") label = "UNKNOWN";
  else if (connection === "disconnected") label = "DISCONNECTED";
  else label = s.activity;
  return {
    label,
    activity: s.activity,
    connection,
    lifecycle: s.lifecycle,
    stop_state: s.stop_state,
  };
}

// --- ownership lease ----------------------------------------------------------

export type LeaseDecision =
  | { ok: true; lease: TavernLease; takenOver: boolean; renewed: boolean }
  | { ok: false; reason: string; current: TavernLease };

export function leaseExpired(lease: TavernLease | null, nowMs: number): boolean {
  return !lease || Date.parse(lease.expires_at) <= nowMs;
}

/**
 * Acquire/renew/takeover:
 * - ten sam holder: renew, fencing bez zmian,
 * - wolna/wygasła: acquire, fencing+1,
 * - zajęta przez innego: konflikt, chyba że force (jawne przejęcie
 *   właściciela/gate) — wtedy fencing+1 i stary holder traci prawo komend.
 */
export function acquireLease(
  current: TavernLease | null,
  holder: { holder_id: string; holder_kind: TavernLease["holder_kind"] },
  nowMs: number,
  opts: { ttlMs?: number; force?: boolean } = {},
): LeaseDecision {
  const ttl = opts.ttlMs ?? TAVERN_LEASE_TTL_MS;
  const nowIso = new Date(nowMs).toISOString();
  const expires = new Date(nowMs + ttl).toISOString();
  if (current && current.holder_id === holder.holder_id && !leaseExpired(current, nowMs)) {
    return {
      ok: true,
      takenOver: false,
      renewed: true,
      lease: { ...current, expires_at: expires },
    };
  }
  if (current && !leaseExpired(current, nowMs) && !opts.force) {
    return {
      ok: false,
      reason: `sesja zajęta przez ${current.holder_id} do ${current.expires_at} (fencing ${current.fencing_token}); przejęcie wymaga force/gate`,
      current,
    };
  }
  return {
    ok: true,
    takenOver: Boolean(current && !leaseExpired(current, nowMs)),
    renewed: false,
    lease: {
      holder_id: holder.holder_id,
      holder_kind: holder.holder_kind,
      acquired_at: nowIso,
      expires_at: expires,
      fencing_token: (current?.fencing_token ?? 0) + 1,
    },
  };
}

/** Komenda sterująca jest ważna tylko od bieżącego holdera z bieżącym
 *  fencing tokenem i niewygasłą lease. Brak lease = brak prawa komend
 *  (poza jawnym gate właściciela obsługiwanym wyżej). */
export function leaseAllowsCommand(
  lease: TavernLease | null,
  holderId: string | null | undefined,
  fencingToken: number | null | undefined,
  nowMs: number,
): { ok: boolean; reason: string } {
  if (!lease) return { ok: false, reason: "brak aktywnej lease — najpierw attach" };
  if (leaseExpired(lease, nowMs)) return { ok: false, reason: "lease wygasła — attach ponownie" };
  if (!holderId || holderId !== lease.holder_id) {
    return { ok: false, reason: `komenda od ${holderId ?? "?"} odrzucona: holder to ${lease.holder_id}` };
  }
  if (fencingToken != null && fencingToken !== lease.fencing_token) {
    return {
      ok: false,
      reason: `stary fencing token ${fencingToken} (bieżący ${lease.fencing_token}) — kontrolę przejęto`,
    };
  }
  return { ok: true, reason: "ok" };
}
