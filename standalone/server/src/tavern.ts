// OSA Karczma v1 — rejestr sesji CLI/agentów server-side + akcje.
// Te same akcje działają w backendzie standalone i w embedded APK
// (client/src/embedded/runtime.ts dispatchuje Actions), więc rejestr
// żyje w tej samej bazie SQLite co receipti. Auth: dispatch standalone
// wymaga principal (owner/member), mutacje dodatkowo wymagają isOwner
// tutaj; embedded = urządzenie właściciela. Izolacja projektów logiczna
// (project_id wymagany przy mutacjach, mismatch = "nie znaleziono"),
// w embedded NIE jest to granica tenantów — patrz TAVERN_ISOLATION_NOTE.
//
// Transport zdarzeń v1: polling (tavernPollEvents z kursorem id).
// SSE to osobny etap; polling uczciwie raportuje pollAfterMs.
// STOP: prawdziwy cancel tylko gdy executor wspiera (Remote Worker:
// POST /v1/workspaces/:id/cancel|stop, token wyłącznie z env server-side).
// Inaczej stop_state=requested do potwierdzenia heartbeatem sesji —
// rejestr nigdy nie udaje zatrzymania, którego nie widział.
import { defineAction, z, type Ctx } from "@hatch/space-sdk";
import { and, asc, desc, eq, gt } from "drizzle-orm";
import * as schema from "./schema";
import {
  TAVERN_ACTIVITY_STATES,
  TAVERN_FORMAT,
  TAVERN_FORMAT_VERSION,
  TAVERN_ISOLATION_NOTE,
  TAVERN_POLL_AFTER_MS,
  acquireLease,
  canTransitionActivity,
  deriveConnection,
  deriveDisplayState,
  isActivityState,
  leaseAllowsCommand,
  redactSecrets,
  validateEvidenceRef,
  validateTavernIds,
  type TavernActivityState,
  type TavernEvent,
  type TavernEventType,
  type TavernEvidenceRef,
  type TavernExecutorKind,
  type TavernSession,
} from "../../shared/tavern-session";

export class TavernError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

// --- store -------------------------------------------------------------------

export interface TavernReceiptRef { id: number; hash: string; title: string }

export interface TavernStore {
  getSession(id: string): Promise<TavernSession | null>;
  putSession(s: TavernSession): Promise<void>;
  listSessions(projectId?: string): Promise<TavernSession[]>;
  appendEvent(
    e: Omit<TavernEvent, "id">,
  ): Promise<TavernEvent>;
  listEvents(opts: {
    afterId: number;
    projectId?: string;
    sessionId?: string;
    limit: number;
  }): Promise<TavernEvent[]>;
  latestEventId(projectId?: string): Promise<number>;
  findReceipt(idOrHash: { id?: number; hash?: string }): Promise<TavernReceiptRef | null>;
}

type SessionRow = typeof schema.tavernSessions.$inferSelect;

function rowToSession(r: SessionRow): TavernSession {
  const lease =
    r.leaseHolderId && r.leaseExpiresAt
      ? {
          holder_id: r.leaseHolderId,
          holder_kind: (r.leaseHolderKind ?? "cli") as NonNullable<TavernSession["lease"]>["holder_kind"],
          acquired_at: (r.leaseAcquiredAt ?? r.createdAt).toISOString(),
          expires_at: r.leaseExpiresAt.toISOString(),
          fencing_token: r.fencingToken,
        }
      : null;
  return {
    format: TAVERN_FORMAT,
    format_version: TAVERN_FORMAT_VERSION,
    session_id: r.id,
    agent_id: r.agentId,
    project_id: r.projectId,
    mission_id: r.missionId,
    workspace_id: r.workspaceId,
    conversation_id: r.conversationId,
    agent_name: r.agentName,
    host: r.host,
    activity: isActivityState(r.activity) ? r.activity : "UNKNOWN",
    connection: "unknown", // wyliczane przy odczycie z last_seen_at
    lifecycle: (["active", "left", "stopped"].includes(r.lifecycle)
      ? r.lifecycle
      : "active") as TavernSession["lifecycle"],
    stop_state: (["none", "requested", "confirmed", "failed"].includes(r.stopState)
      ? r.stopState
      : "none") as TavernSession["stop_state"],
    executor: {
      kind: (r.executorKind ?? "unknown") as TavernExecutorKind,
      workspace_id: r.executorWorkspaceId,
      process_id: r.executorProcessId,
      endpoint_ref: r.executorEndpointRef,
      supports_cancel: r.supportsCancel === 1,
    },
    capabilities: safeJsonArray<string>(r.capabilities),
    lease,
    evidence_refs: safeJsonArray<TavernEvidenceRef>(r.evidenceRefs),
    detail: r.detail,
    last_seen_at: r.lastSeenAt?.toISOString() ?? null,
    created_at: r.createdAt.toISOString(),
    updated_at: r.updatedAt.toISOString(),
    stopped_at: r.stoppedAt?.toISOString() ?? null,
  };
}

function safeJsonArray<T>(raw: string): T[] {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}

function sessionToRow(s: TavernSession) {
  return {
    id: s.session_id,
    agentId: s.agent_id,
    projectId: s.project_id,
    missionId: s.mission_id,
    workspaceId: s.workspace_id,
    conversationId: s.conversation_id,
    agentName: s.agent_name,
    host: s.host,
    activity: s.activity,
    lifecycle: s.lifecycle,
    stopState: s.stop_state,
    executorKind: s.executor.kind,
    executorWorkspaceId: s.executor.workspace_id,
    executorProcessId: s.executor.process_id,
    executorEndpointRef: s.executor.endpoint_ref,
    supportsCancel: s.executor.supports_cancel ? 1 : 0,
    capabilities: JSON.stringify(s.capabilities),
    leaseHolderId: s.lease?.holder_id ?? null,
    leaseHolderKind: s.lease?.holder_kind ?? null,
    leaseAcquiredAt: s.lease ? new Date(s.lease.acquired_at) : null,
    leaseExpiresAt: s.lease ? new Date(s.lease.expires_at) : null,
    fencingToken: s.lease?.fencing_token ?? 0,
    evidenceRefs: JSON.stringify(s.evidence_refs),
    detail: s.detail,
    lastSeenAt: s.last_seen_at ? new Date(s.last_seen_at) : null,
    stoppedAt: s.stopped_at ? new Date(s.stopped_at) : null,
    createdAt: new Date(s.created_at),
    updatedAt: new Date(s.updated_at),
  };
}

export function drizzleTavernStore(ctx: Ctx): TavernStore {
  const db = ctx.db<typeof schema>();
  return {
    async getSession(id) {
      const rows = await db
        .select()
        .from(schema.tavernSessions)
        .where(eq(schema.tavernSessions.id, id));
      return rows[0] ? rowToSession(rows[0]) : null;
    },
    async putSession(s) {
      const row = sessionToRow(s);
      await db
        .insert(schema.tavernSessions)
        .values(row)
        .onConflictDoUpdate({ target: schema.tavernSessions.id, set: row });
    },
    async listSessions(projectId) {
      const rows = projectId
        ? await db
            .select()
            .from(schema.tavernSessions)
            .where(eq(schema.tavernSessions.projectId, projectId))
            .orderBy(desc(schema.tavernSessions.updatedAt))
        : await db
            .select()
            .from(schema.tavernSessions)
            .orderBy(desc(schema.tavernSessions.updatedAt));
      return rows.map(rowToSession);
    },
    async appendEvent(e) {
      const [row] = await db
        .insert(schema.tavernEvents)
        .values({
          sessionId: e.session_id,
          projectId: e.project_id,
          type: e.type,
          payload: JSON.stringify(e.payload),
          createdAt: new Date(e.created_at),
        })
        .returning();
      return { ...e, id: row?.id ?? 0 };
    },
    async listEvents({ afterId, projectId, sessionId, limit }) {
      const conds = [gt(schema.tavernEvents.id, afterId)];
      if (projectId) conds.push(eq(schema.tavernEvents.projectId, projectId));
      if (sessionId) conds.push(eq(schema.tavernEvents.sessionId, sessionId));
      const rows = await db
        .select()
        .from(schema.tavernEvents)
        .where(and(...conds))
        .orderBy(asc(schema.tavernEvents.id))
        .limit(limit);
      return rows.map((r) => ({
        id: r.id,
        session_id: r.sessionId,
        project_id: r.projectId,
        type: r.type as TavernEventType,
        payload: safeJsonObject(r.payload),
        created_at: r.createdAt.toISOString(),
      }));
    },
    async latestEventId(projectId) {
      const rows = projectId
        ? await db
            .select({ id: schema.tavernEvents.id })
            .from(schema.tavernEvents)
            .where(eq(schema.tavernEvents.projectId, projectId))
            .orderBy(desc(schema.tavernEvents.id))
            .limit(1)
        : await db
            .select({ id: schema.tavernEvents.id })
            .from(schema.tavernEvents)
            .orderBy(desc(schema.tavernEvents.id))
            .limit(1);
      return rows[0]?.id ?? 0;
    },
    async findReceipt({ id, hash }) {
      const rows =
        id != null
          ? await db.select().from(schema.receipts).where(eq(schema.receipts.id, id))
          : hash
            ? await db
                .select()
                .from(schema.receipts)
                .where(eq(schema.receipts.receiptHash, hash))
            : [];
      const r = rows[0];
      return r ? { id: r.id, hash: r.receiptHash, title: r.title } : null;
    },
  };
}

function safeJsonObject(raw: string): Record<string, unknown> {
  try {
    const v = JSON.parse(raw);
    return v !== null && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** Store w pamięci — testy jednostkowe rejestru bez bazy. */
export class MemoryTavernStore implements TavernStore {
  sessions = new Map<string, TavernSession>();
  events: TavernEvent[] = [];
  receipts = new Map<number, TavernReceiptRef>();
  private nextEventId = 1;
  async getSession(id: string) {
    const s = this.sessions.get(id);
    return s ? structuredClone(s) : null;
  }
  async putSession(s: TavernSession) {
    this.sessions.set(s.session_id, structuredClone(s));
  }
  async listSessions(projectId?: string) {
    return [...this.sessions.values()]
      .filter((s) => !projectId || s.project_id === projectId)
      .map((s) => structuredClone(s));
  }
  async appendEvent(e: Omit<TavernEvent, "id">) {
    const ev = { ...e, id: this.nextEventId++ };
    this.events.push(structuredClone(ev));
    return ev;
  }
  async listEvents(opts: { afterId: number; projectId?: string; sessionId?: string; limit: number }) {
    return this.events
      .filter(
        (e) =>
          e.id > opts.afterId &&
          (!opts.projectId || e.project_id === opts.projectId) &&
          (!opts.sessionId || e.session_id === opts.sessionId),
      )
      .slice(0, opts.limit)
      .map((e) => structuredClone(e));
  }
  async latestEventId(projectId?: string) {
    const scoped = this.events.filter((e) => !projectId || e.project_id === projectId);
    return scoped.length ? scoped[scoped.length - 1]!.id : 0;
  }
  async findReceipt({ id, hash }: { id?: number; hash?: string }) {
    if (id != null) return this.receipts.get(id) ?? null;
    if (hash) return [...this.receipts.values()].find((r) => r.hash === hash) ?? null;
    return null;
  }
}

// --- cancel executora ----------------------------------------------------------

export interface CancelResult {
  ok: boolean;
  /** Executor potwierdził, że proces/workspace nie działa. */
  confirmedStopped: boolean;
  detail: string;
}
export type CancelExecutor = (s: TavernSession) => Promise<CancelResult>;

function serverEnv(): Record<string, string | undefined> {
  return (
    (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
      ?.env ?? {}
  );
}

/**
 * Prawdziwy cancel Remote Workera (server/sandbox/remote-worker-server.ts):
 * process_id → POST /v1/workspaces/:id/cancel, bez niego → /stop workspace.
 * URL/token wyłącznie z env server-side (OSA_REMOTE_WORKER_URL/TOKEN albo
 * OSA_TAVERN_WORKER_<REF>_URL/TOKEN dla endpoint_ref). W embedded APK env
 * nie istnieje → uczciwy BLOCKED, sesja NIE jest oznaczana jako stopped.
 */
export const remoteWorkerCancel: CancelExecutor = async (s) => {
  const env = serverEnv();
  const ref = (s.executor.endpoint_ref ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "_");
  const base =
    (ref && env[`OSA_TAVERN_WORKER_${ref}_URL`]) ||
    env.OSA_REMOTE_WORKER_URL ||
    "http://127.0.0.1:8790";
  const token =
    (ref && env[`OSA_TAVERN_WORKER_${ref}_TOKEN`]) || env.OSA_REMOTE_WORKER_TOKEN || "";
  if (!token) {
    return {
      ok: false,
      confirmedStopped: false,
      detail:
        "BLOCKED: brak tokenu Remote Workera po stronie serwera (OSA_REMOTE_WORKER_TOKEN); w embedded APK cancel jest GATED. Sesja NIE oznaczona jako stopped.",
    };
  }
  if (!s.executor.workspace_id) {
    return {
      ok: false,
      confirmedStopped: false,
      detail: "BLOCKED: sesja nie ma executor.workspace_id — cancel nie ma w co trafić.",
    };
  }
  const op = s.executor.process_id ? "cancel" : "stop";
  try {
    const res = await fetch(
      `${base.replace(/\/+$/, "")}/v1/workspaces/${encodeURIComponent(s.executor.workspace_id)}/${op}`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(
          s.executor.process_id ? { process_id: s.executor.process_id } : {},
        ),
        signal: AbortSignal.timeout(5000),
      },
    );
    const body = (await res.json().catch(() => ({}))) as {
      status?: string;
      reason?: string;
    };
    if (res.ok && body.status === "OK") {
      return {
        ok: true,
        confirmedStopped: true,
        detail: `Remote Worker ${op} OK (workspace ${s.executor.workspace_id}${s.executor.process_id ? `, process ${s.executor.process_id}` : ""}).`,
      };
    }
    if (op === "cancel" && /not running/i.test(body.reason ?? "")) {
      return {
        ok: true,
        confirmedStopped: true,
        detail: `Remote Worker: proces ${s.executor.process_id} już nie działa — stopped potwierdzone przez executora.`,
      };
    }
    return {
      ok: false,
      confirmedStopped: false,
      detail: `BLOCKED: Remote Worker ${op} HTTP ${res.status} ${redactSecrets(body.reason ?? "").value}. Sesja NIE oznaczona jako stopped.`,
    };
  } catch (e) {
    return {
      ok: false,
      confirmedStopped: false,
      detail: `BLOCKED: Remote Worker nieosiągalny (${redactSecrets(e instanceof Error ? e.message : String(e)).value}). Sesja NIE oznaczona jako stopped.`,
    };
  }
};

// --- rejestr -------------------------------------------------------------------

export interface TavernJoinInput {
  session_id?: string | null;
  agent_id: string;
  project_id: string;
  mission_id?: string | null;
  workspace_id?: string | null;
  conversation_id?: string | null;
  agent_name?: string;
  host?: string | null;
  activity?: TavernActivityState;
  executor?: Partial<TavernSession["executor"]>;
  capabilities?: string[];
  evidence_refs?: TavernEvidenceRef[];
  detail?: string | null;
  holder_id?: string;
  holder_kind?: NonNullable<TavernSession["lease"]>["holder_kind"];
  force?: boolean;
}

export interface TavernRegistryDeps {
  store: TavernStore;
  now?: () => number;
  newId?: () => string;
  cancelExecutor?: CancelExecutor;
}

const MAX_DETAIL = 1000;
const MAX_EVENT_PAYLOAD = 4096;

export class TavernRegistry {
  private now: () => number;
  private newId: () => string;
  private cancelExecutor: CancelExecutor;
  constructor(private deps: TavernRegistryDeps) {
    this.now = deps.now ?? (() => Date.now());
    this.newId =
      deps.newId ??
      (() =>
        `tav_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`);
    this.cancelExecutor = deps.cancelExecutor ?? remoteWorkerCancel;
  }

  private iso(ms = this.now()) {
    return new Date(ms).toISOString();
  }

  /** Widok odczytu: connection/display wyliczone, sekrety już zredagowane na ingest. */
  view(s: TavernSession): TavernSession & { display: string } {
    const d = deriveDisplayState(s, this.now());
    return { ...s, connection: d.connection, display: d.label };
  }

  private async event(
    s: TavernSession,
    type: TavernEventType,
    payload: Record<string, unknown> = {},
  ): Promise<TavernEvent> {
    const { value, redacted } = redactSecrets(payload);
    return this.deps.store.appendEvent({
      session_id: s.session_id,
      project_id: s.project_id,
      type,
      payload: redacted ? { ...value, _redacted: true } : value,
      created_at: this.iso(),
    });
  }

  private async requireSession(
    sessionId: string,
    projectId: string,
  ): Promise<TavernSession> {
    const s = await this.deps.store.getSession(sessionId);
    // Izolacja logiczna: cudzy projekt wygląda jak brak sesji (bez wycieku).
    if (!s || s.project_id !== projectId) {
      throw new TavernError("not_found", `sesja ${sessionId} nie znaleziona w projekcie ${projectId}`);
    }
    return s;
  }

  async join(input: TavernJoinInput) {
    const v = validateTavernIds(input);
    if (!v.ok) throw new TavernError("validation", v.errors.join("; "));
    for (const ref of input.evidence_refs ?? []) {
      const ev = validateEvidenceRef(ref);
      if (!ev.ok) throw new TavernError("validation", ev.errors.join("; "));
    }
    const now = this.now();
    const holderId = input.holder_id ?? `cli:${input.agent_id}`;
    const holderKind = input.holder_kind ?? "cli";
    const existing = input.session_id
      ? await this.deps.store.getSession(input.session_id)
      : null;
    if (existing) {
      if (existing.project_id !== input.project_id || existing.agent_id !== input.agent_id) {
        throw new TavernError(
          "not_found",
          `sesja ${input.session_id} nie znaleziona w projekcie ${input.project_id} dla agenta ${input.agent_id}`,
        );
      }
      if (existing.lifecycle === "stopped") {
        throw new TavernError(
          "stopped",
          "sesja stopped jest terminalna — join wymaga nowego session_id (stopped ≠ disconnected)",
        );
      }
    }
    const leaseDecision = acquireLease(
      existing?.lease ?? null,
      { holder_id: holderId, holder_kind: holderKind },
      now,
      { force: input.force },
    );
    if (!leaseDecision.ok) throw new TavernError("lease_conflict", (leaseDecision as { reason: string }).reason);

    const { value: clean } = redactSecrets({
      agent_name: input.agent_name ?? existing?.agent_name ?? input.agent_id,
      host: input.host ?? existing?.host ?? null,
      detail: (input.detail ?? existing?.detail ?? null)?.slice(0, MAX_DETAIL) ?? null,
      capabilities: (input.capabilities ?? existing?.capabilities ?? []).slice(0, 32),
    });
    const executorKind = input.executor?.kind ?? existing?.executor.kind ?? "cli";
    const session: TavernSession = {
      format: TAVERN_FORMAT,
      format_version: TAVERN_FORMAT_VERSION,
      session_id: existing?.session_id ?? input.session_id ?? this.newId(),
      agent_id: input.agent_id,
      project_id: input.project_id,
      mission_id: input.mission_id ?? existing?.mission_id ?? null,
      workspace_id: input.workspace_id ?? existing?.workspace_id ?? null,
      conversation_id: input.conversation_id ?? existing?.conversation_id ?? null,
      agent_name: clean.agent_name,
      host: clean.host,
      activity: input.activity ?? (existing?.lifecycle === "left" ? "IDLE" : existing?.activity ?? "IDLE"),
      connection: "connected",
      lifecycle: "active",
      stop_state: existing?.stop_state === "requested" ? "requested" : "none",
      executor: {
        kind: executorKind,
        workspace_id: input.executor?.workspace_id ?? existing?.executor.workspace_id ?? null,
        process_id: input.executor?.process_id ?? existing?.executor.process_id ?? null,
        endpoint_ref: input.executor?.endpoint_ref ?? existing?.executor.endpoint_ref ?? null,
        supports_cancel:
          input.executor?.supports_cancel ??
          existing?.executor.supports_cancel ??
          executorKind === "remote-worker",
      },
      capabilities: clean.capabilities,
      lease: leaseDecision.lease,
      evidence_refs: mergeEvidence(existing?.evidence_refs ?? [], input.evidence_refs ?? []),
      detail: clean.detail,
      last_seen_at: this.iso(now),
      created_at: existing?.created_at ?? this.iso(now),
      updated_at: this.iso(now),
      stopped_at: null,
    };
    await this.deps.store.putSession(session);
    const ev = await this.event(session, "session.joined", {
      agent_id: session.agent_id,
      host: session.host,
      rejoined: Boolean(existing),
      fencing_token: session.lease?.fencing_token,
    });
    return { session: this.view(session), event_id: ev.id };
  }

  async heartbeat(input: {
    session_id: string;
    project_id: string;
    activity?: TavernActivityState;
    detail?: string | null;
    stop_ack?: boolean;
    evidence_refs?: TavernEvidenceRef[];
  }) {
    const s = await this.requireSession(input.session_id, input.project_id);
    if (s.lifecycle === "stopped") {
      throw new TavernError("stopped", "sesja stopped jest terminalna — heartbeat odrzucony");
    }
    if (s.lifecycle === "left") {
      throw new TavernError("left", "sesja wyszła z Karczmy (left) — wymagany ponowny join");
    }
    for (const ref of input.evidence_refs ?? []) {
      const ev = validateEvidenceRef(ref);
      if (!ev.ok) throw new TavernError("validation", ev.errors.join("; "));
    }
    const wasDisconnected = deriveConnection(s, this.now()) === "disconnected";
    const prevActivity = s.activity;
    if (input.activity && !canTransitionActivity(s.activity, input.activity)) {
      throw new TavernError(
        "transition",
        `przejście ${s.activity} -> ${input.activity} niedozwolone w kontrakcie`,
      );
    }
    s.activity = input.activity ?? s.activity;
    if (input.detail !== undefined) {
      s.detail = input.detail
        ? redactSecrets(input.detail.slice(0, MAX_DETAIL)).value
        : null;
    }
    s.evidence_refs = mergeEvidence(s.evidence_refs, input.evidence_refs ?? []);
    s.last_seen_at = this.iso();
    s.updated_at = this.iso();
    let stoppedNow = false;
    if (input.stop_ack && s.stop_state === "requested") {
      s.lifecycle = "stopped";
      s.stop_state = "confirmed";
      s.activity = "OFFLINE";
      s.stopped_at = this.iso();
      s.lease = null;
      stoppedNow = true;
    }
    await this.deps.store.putSession(s);
    if (stoppedNow) {
      await this.event(s, "stop.confirmed", { via: "heartbeat stop_ack" });
    } else if (wasDisconnected) {
      await this.event(s, "session.reconnected", { activity: s.activity });
    } else if (input.activity && input.activity !== prevActivity) {
      await this.event(s, "session.state", { from: prevActivity, to: s.activity });
    }
    return { session: this.view(s) };
  }

  async leave(input: { session_id: string; project_id: string; detail?: string }) {
    const s = await this.requireSession(input.session_id, input.project_id);
    if (s.lifecycle === "stopped") {
      throw new TavernError("stopped", "sesja już stopped — leave nie zmienia terminalnego stanu");
    }
    if (s.lifecycle === "left") return { session: this.view(s), already_left: true };
    s.lifecycle = "left";
    s.activity = "OFFLINE";
    s.lease = null;
    s.updated_at = this.iso();
    if (input.detail) s.detail = redactSecrets(input.detail.slice(0, MAX_DETAIL)).value;
    await this.deps.store.putSession(s);
    await this.event(s, "session.left", {
      note: "leave ≠ stop: proces poza Karczmą mógł dalej działać",
    });
    return { session: this.view(s), already_left: false };
  }

  async attach(input: {
    session_id: string;
    project_id: string;
    holder_id: string;
    holder_kind?: NonNullable<TavernSession["lease"]>["holder_kind"];
    force?: boolean;
    gate_approved?: boolean;
  }) {
    const s = await this.requireSession(input.session_id, input.project_id);
    if (s.lifecycle !== "active") {
      throw new TavernError(s.lifecycle, `attach niemożliwy: sesja ${s.lifecycle}`);
    }
    if (input.force && !input.gate_approved) {
      throw new TavernError("gate", "przejęcie kontroli (force) wymaga gate człowieka");
    }
    const decision = acquireLease(
      s.lease,
      { holder_id: input.holder_id, holder_kind: input.holder_kind ?? "dashboard" },
      this.now(),
      { force: input.force },
    );
    if (!decision.ok) throw new TavernError("lease_conflict", (decision as { reason: string }).reason);
    s.lease = decision.lease;
    s.updated_at = this.iso();
    await this.deps.store.putSession(s);
    await this.event(s, decision.takenOver ? "lease.taken_over" : "lease.acquired", {
      holder_id: input.holder_id,
      fencing_token: decision.lease.fencing_token,
      renewed: decision.renewed,
    });
    return { session: this.view(s), lease: decision.lease };
  }

  async detach(input: {
    session_id: string;
    project_id: string;
    holder_id: string;
    fencing_token?: number;
  }) {
    const s = await this.requireSession(input.session_id, input.project_id);
    const allowed = leaseAllowsCommand(s.lease, input.holder_id, input.fencing_token, this.now());
    if (!allowed.ok) throw new TavernError("lease_conflict", allowed.reason);
    s.lease = null;
    s.updated_at = this.iso();
    await this.deps.store.putSession(s);
    await this.event(s, "lease.released", { holder_id: input.holder_id });
    return { session: this.view(s) };
  }

  async stop(input: {
    session_id: string;
    project_id: string;
    holder_id?: string;
    fencing_token?: number;
    force?: boolean;
    gate_approved?: boolean;
  }) {
    if (!input.gate_approved) {
      throw new TavernError("gate", "STOP wymaga gate człowieka (gate_approved)");
    }
    const s = await this.requireSession(input.session_id, input.project_id);
    if (s.lifecycle === "stopped") {
      return {
        session: this.view(s),
        confirmed: true,
        detail: "sesja już stopped (idempotentnie)",
      };
    }
    if (s.lifecycle === "left") {
      throw new TavernError(
        "left",
        "sesja left: rejestr nie ma kanału STOP do procesu poza Karczmą (left ≠ stopped)",
      );
    }
    if (!input.force) {
      const allowed = leaseAllowsCommand(
        s.lease,
        input.holder_id,
        input.fencing_token,
        this.now(),
      );
      if (!allowed.ok) throw new TavernError("lease_conflict", allowed.reason);
    }
    if (s.executor.supports_cancel && s.executor.kind === "remote-worker") {
      const result = await this.cancelExecutor(s);
      if (result.ok && result.confirmedStopped) {
        s.lifecycle = "stopped";
        s.stop_state = "confirmed";
        s.activity = "OFFLINE";
        s.stopped_at = this.iso();
        s.lease = null;
        s.detail = redactSecrets(result.detail.slice(0, MAX_DETAIL)).value;
        s.updated_at = this.iso();
        await this.deps.store.putSession(s);
        await this.event(s, "stop.confirmed", { via: "remote-worker cancel", detail: result.detail });
        return { session: this.view(s), confirmed: true, detail: result.detail };
      }
      s.stop_state = "failed";
      s.detail = redactSecrets(result.detail.slice(0, MAX_DETAIL)).value;
      s.updated_at = this.iso();
      await this.deps.store.putSession(s);
      await this.event(s, "stop.failed", { detail: result.detail });
      throw new TavernError("stop_failed", result.detail);
    }
    s.stop_state = "requested";
    s.updated_at = this.iso();
    await this.deps.store.putSession(s);
    await this.event(s, "stop.requested", {
      executor_kind: s.executor.kind,
      note: "executor bez cancel: STOP czeka na stop_ack sesji, nie jest confirmed",
    });
    return {
      session: this.view(s),
      confirmed: false,
      detail:
        "STOP requested: executor nie wspiera cancel — sesja musi potwierdzić heartbeat stop_ack albo leave; rejestr nie udaje stopped.",
    };
  }

  async appendEvent(input: {
    session_id: string;
    project_id: string;
    type: "agent.log" | "session.note";
    payload: Record<string, unknown>;
  }) {
    const s = await this.requireSession(input.session_id, input.project_id);
    if (JSON.stringify(input.payload).length > MAX_EVENT_PAYLOAD) {
      throw new TavernError("validation", `payload zdarzenia maks. ${MAX_EVENT_PAYLOAD} bajtów`);
    }
    if (s.lifecycle === "active") {
      s.last_seen_at = this.iso();
      s.updated_at = this.iso();
      await this.deps.store.putSession(s);
    }
    const ev = await this.event(s, input.type, input.payload);
    return { event: ev, session: this.view(s) };
  }

  async linkReceipt(input: {
    session_id: string;
    project_id: string;
    receipt_id?: number;
    receipt_hash?: string;
    label?: string;
  }) {
    const s = await this.requireSession(input.session_id, input.project_id);
    const receipt = await this.deps.store.findReceipt({
      id: input.receipt_id,
      hash: input.receipt_hash,
    });
    if (!receipt) {
      throw new TavernError(
        "not_found",
        "receipt nie istnieje w łańcuchu — linkage odrzucony (CLAIM ≠ PROOF)",
      );
    }
    const ref: TavernEvidenceRef = {
      kind: "receipt",
      ref: `receipt:${receipt.id}`,
      label: input.label ? redactSecrets(input.label.slice(0, 200)).value : receipt.title,
      receipt_id: receipt.id,
      receipt_hash: receipt.hash,
    };
    s.evidence_refs = mergeEvidence(s.evidence_refs, [ref]);
    s.updated_at = this.iso();
    await this.deps.store.putSession(s);
    await this.event(s, "evidence.linked", {
      receipt_id: receipt.id,
      receipt_hash: receipt.hash,
    });
    return { session: this.view(s), evidence: ref };
  }

  async get(sessionId: string, projectId: string) {
    return { session: this.view(await this.requireSession(sessionId, projectId)) };
  }

  async list(projectId?: string) {
    const sessions = await this.deps.store.listSessions(projectId);
    return {
      sessions: sessions.map((s) => this.view(s)),
      cursor: await this.deps.store.latestEventId(projectId),
      server_time: this.iso(),
      poll_after_ms: TAVERN_POLL_AFTER_MS,
      isolation_note: TAVERN_ISOLATION_NOTE,
    };
  }

  async poll(input: {
    after_id: number;
    project_id?: string;
    session_id?: string;
    limit?: number;
  }) {
    const limit = Math.min(Math.max(input.limit ?? 100, 1), 500);
    const events = await this.deps.store.listEvents({
      afterId: input.after_id,
      projectId: input.project_id,
      sessionId: input.session_id,
      limit: limit + 1,
    });
    const hasMore = events.length > limit;
    const page = hasMore ? events.slice(0, limit) : events;
    return {
      events: page,
      next_cursor: page.length ? page[page.length - 1]!.id : input.after_id,
      has_more: hasMore,
      server_time: this.iso(),
      poll_after_ms: TAVERN_POLL_AFTER_MS,
    };
  }
}

function mergeEvidence(
  existing: TavernEvidenceRef[],
  incoming: TavernEvidenceRef[],
): TavernEvidenceRef[] {
  const out = [...existing];
  for (const ref of incoming) {
    const dup = out.some(
      (e) =>
        e.kind === ref.kind &&
        e.ref === ref.ref &&
        e.receipt_id === ref.receipt_id,
    );
    if (!dup) out.push(ref);
  }
  return out.slice(-64);
}

// --- akcje (spread do Actions; embedded dziedziczy) -----------------------------

const activityEnum = z.enum(TAVERN_ACTIVITY_STATES as [TavernActivityState, ...TavernActivityState[]]);
const evidenceRefOut = z.object({
  kind: z.enum(["receipt", "hash", "tx", "file", "url", "note"]),
  ref: z.string(),
  label: z.string().nullable(),
  receipt_id: z.number().nullable(),
  receipt_hash: z.string().nullable(),
});
const evidenceRefIn = evidenceRefOut.extend({
  label: z.string().max(200).nullable().optional(),
  receipt_id: z.number().int().positive().nullable().optional(),
  receipt_hash: z.string().max(128).nullable().optional(),
});
const leaseOut = z.object({
  holder_id: z.string(),
  holder_kind: z.enum(["cli", "dashboard", "owner", "agent"]),
  acquired_at: z.string(),
  expires_at: z.string(),
  fencing_token: z.number(),
});
const sessionOut = z.object({
  format: z.literal(TAVERN_FORMAT),
  format_version: z.literal(TAVERN_FORMAT_VERSION),
  session_id: z.string(),
  agent_id: z.string(),
  project_id: z.string(),
  mission_id: z.string().nullable(),
  workspace_id: z.string().nullable(),
  conversation_id: z.string().nullable(),
  agent_name: z.string(),
  host: z.string().nullable(),
  activity: activityEnum,
  connection: z.enum(["connected", "disconnected", "unknown"]),
  lifecycle: z.enum(["active", "left", "stopped"]),
  stop_state: z.enum(["none", "requested", "confirmed", "failed"]),
  display: z.string(),
  executor: z.object({
    kind: z.enum(["remote-worker", "cli", "fleet", "codespace-worker", "unknown"]),
    workspace_id: z.string().nullable(),
    process_id: z.string().nullable(),
    endpoint_ref: z.string().nullable(),
    supports_cancel: z.boolean(),
  }),
  capabilities: z.array(z.string()),
  lease: leaseOut.nullable(),
  evidence_refs: z.array(evidenceRefOut),
  detail: z.string().nullable(),
  last_seen_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  stopped_at: z.string().nullable(),
});
const eventOut = z.object({
  id: z.number(),
  session_id: z.string(),
  project_id: z.string(),
  type: z.string(),
  payload: z.record(z.string(), z.unknown()),
  created_at: z.string(),
});
const resultOut = z.object({
  ok: z.boolean(),
  error: z.string().nullable(),
  code: z.string().nullable(),
  session: sessionOut.nullable(),
  detail: z.string().nullable(),
  confirmed: z.boolean().nullable(),
});

function registry(ctx: Ctx): TavernRegistry {
  return new TavernRegistry({ store: drizzleTavernStore(ctx) });
}

function requireOwner(ctx: Ctx): void {
  if (ctx.viewer?.isOwner !== true) {
    throw new TavernError("forbidden", "mutacje Karczmy wymagają właściciela (member = read-only)");
  }
}

async function run<T extends { session: TavernSession & { display: string } }>(
  fn: () => Promise<T>,
  extra?: (r: T) => Partial<z.infer<typeof resultOut>>,
): Promise<z.infer<typeof resultOut>> {
  try {
    const r = await fn();
    return {
      ok: true,
      error: null,
      code: null,
      session: r.session,
      detail: null,
      confirmed: null,
      ...(extra ? extra(r) : {}),
    };
  } catch (e) {
    return {
      ok: false,
      error: redactSecrets(e instanceof Error ? e.message : String(e)).value,
      code: e instanceof TavernError ? e.code : "error",
      session: null,
      detail: null,
      confirmed: null,
    };
  }
}

const idIn = z.string().trim().min(1).max(128);

export const tavernActions = {
  tavernJoin: defineAction({
    description:
      "Karczma: rejestruje/odnawia sesję CLI/agenta (agent/project/mission/workspace/conversation id, lease, evidence_refs; sekrety redagowane). Wymaga właściciela.",
    request: z.object({
      session_id: idIn.nullable().optional(),
      agent_id: idIn,
      project_id: idIn,
      mission_id: idIn.nullable().optional(),
      workspace_id: idIn.nullable().optional(),
      conversation_id: idIn.nullable().optional(),
      agent_name: z.string().trim().max(80).optional(),
      host: z.string().trim().max(120).nullable().optional(),
      activity: activityEnum.optional(),
      executor: z
        .object({
          kind: z.enum(["remote-worker", "cli", "fleet", "codespace-worker", "unknown"]).optional(),
          workspace_id: idIn.nullable().optional(),
          process_id: idIn.nullable().optional(),
          endpoint_ref: z.string().trim().max(64).nullable().optional(),
          supports_cancel: z.boolean().optional(),
        })
        .optional(),
      capabilities: z.array(z.string().max(64)).max(32).optional(),
      evidence_refs: z.array(evidenceRefIn).max(16).optional(),
      detail: z.string().max(1000).nullable().optional(),
      holder_id: idIn.optional(),
      holder_kind: z.enum(["cli", "dashboard", "owner", "agent"]).optional(),
      force: z.boolean().optional(),
    }),
    response: resultOut,
    async handler(ctx, args) {
      return run(async () => {
        requireOwner(ctx);
        return registry(ctx).join({
          ...args,
          evidence_refs: args.evidence_refs?.map(normalizeEvidence),
        });
      });
    },
  }),

  tavernHeartbeat: defineAction({
    description:
      "Karczma: heartbeat sesji (aktywność wg kontraktu przejść, stop_ack potwierdza STOP requested). Wymaga właściciela.",
    request: z.object({
      session_id: idIn,
      project_id: idIn,
      activity: activityEnum.optional(),
      detail: z.string().max(1000).nullable().optional(),
      stop_ack: z.boolean().optional(),
      evidence_refs: z.array(evidenceRefIn).max(16).optional(),
    }),
    response: resultOut,
    async handler(ctx, args) {
      return run(async () => {
        requireOwner(ctx);
        return registry(ctx).heartbeat({
          ...args,
          evidence_refs: args.evidence_refs?.map(normalizeEvidence),
        });
      });
    },
  }),

  tavernLeave: defineAction({
    description:
      "Karczma: agent wychodzi (lifecycle=left, lease zwolniona). Leave ≠ stop — proces poza Karczmą mógł dalej działać.",
    request: z.object({
      session_id: idIn,
      project_id: idIn,
      detail: z.string().max(1000).optional(),
    }),
    response: resultOut,
    async handler(ctx, args) {
      return run(async () => {
        requireOwner(ctx);
        return registry(ctx).leave(args);
      });
    },
  }),

  tavernAttach: defineAction({
    description:
      "Karczma: przejęcie/odnowienie ownership lease sesji (fencing token); force = przejęcie kontroli, wymaga gate człowieka.",
    request: z.object({
      session_id: idIn,
      project_id: idIn,
      holder_id: idIn,
      holder_kind: z.enum(["cli", "dashboard", "owner", "agent"]).optional(),
      force: z.boolean().optional(),
      gate_approved: z.boolean().optional(),
    }),
    response: resultOut,
    async handler(ctx, args) {
      return run(async () => {
        requireOwner(ctx);
        return registry(ctx).attach(args);
      });
    },
  }),

  tavernDetach: defineAction({
    description: "Karczma: zwolnienie lease przez bieżącego holdera (fencing sprawdzany).",
    request: z.object({
      session_id: idIn,
      project_id: idIn,
      holder_id: idIn,
      fencing_token: z.number().int().nonnegative().optional(),
    }),
    response: resultOut,
    async handler(ctx, args) {
      return run(async () => {
        requireOwner(ctx);
        return registry(ctx).detach(args);
      });
    },
  }),

  tavernStop: defineAction({
    description:
      "Karczma STOP (gate człowieka + lease holdera): prawdziwy cancel Remote Workera gdzie executor wspiera; inaczej stop_state=requested do stop_ack sesji — nigdy udawane stopped.",
    request: z.object({
      session_id: idIn,
      project_id: idIn,
      holder_id: idIn.optional(),
      fencing_token: z.number().int().nonnegative().optional(),
      force: z.boolean().optional(),
      gate_approved: z.literal(true),
    }),
    response: resultOut,
    async handler(ctx, args) {
      return run(
        async () => {
          requireOwner(ctx);
          return registry(ctx).stop(args);
        },
        (r) => ({ confirmed: r.confirmed, detail: r.detail }),
      );
    },
  }),

  tavernAppendEvent: defineAction({
    description:
      "Karczma: zdarzenie agenta do strumienia pollingu (agent.log/session.note, payload redagowany z sekretów, maks. 4 KB).",
    request: z.object({
      session_id: idIn,
      project_id: idIn,
      type: z.enum(["agent.log", "session.note"]),
      payload: z.record(z.string(), z.unknown()),
    }),
    response: resultOut.extend({ event: eventOut.nullable() }),
    async handler(ctx, args) {
      try {
        requireOwner(ctx);
        const r = await registry(ctx).appendEvent(args);
        return {
          ok: true, error: null, code: null, session: r.session,
          detail: null, confirmed: null, event: r.event,
        };
      } catch (e) {
        return {
          ok: false,
          error: redactSecrets(e instanceof Error ? e.message : String(e)).value,
          code: e instanceof TavernError ? e.code : "error",
          session: null, detail: null, confirmed: null, event: null,
        };
      }
    },
  }),

  tavernLinkReceipt: defineAction({
    description:
      "Karczma: linkage sesji z istniejącym receiptem łańcucha (id albo hash; nieistniejący receipt = odrzucenie).",
    request: z.object({
      session_id: idIn,
      project_id: idIn,
      receipt_id: z.number().int().positive().optional(),
      receipt_hash: z.string().trim().min(8).max(128).optional(),
      label: z.string().trim().max(200).optional(),
    }),
    response: resultOut,
    async handler(ctx, args) {
      return run(async () => {
        requireOwner(ctx);
        return registry(ctx).linkReceipt(args);
      });
    },
  }),

  tavernGetSession: defineAction({
    description:
      "Karczma: jedna sesja z wyliczonym connection/display (disconnected ≠ stopped ≠ unknown). Read-only.",
    request: z.object({ session_id: idIn, project_id: idIn }),
    response: resultOut,
    async handler(ctx, args) {
      return run(async () => registry(ctx).get(args.session_id, args.project_id));
    },
  }),

  tavernListSessions: defineAction({
    description:
      "Karczma: lista sesji (opcjonalnie projekt) + kursor zdarzeń do pollingu; izolacja projektów logiczna, w embedded nie granica tenantów. Read-only.",
    request: z.object({ project_id: idIn.optional() }),
    response: z.object({
      sessions: z.array(sessionOut),
      cursor: z.number(),
      server_time: z.string(),
      poll_after_ms: z.number(),
      isolation_note: z.string(),
    }),
    async handler(ctx, args) {
      return registry(ctx).list(args.project_id);
    },
  }),

  tavernPollEvents: defineAction({
    description:
      "Karczma: transport zdarzeń v1 = polling po kursorze id (next_cursor, has_more, poll_after_ms). SSE osobny etap. Read-only.",
    request: z.object({
      after_id: z.number().int().nonnegative(),
      project_id: idIn.optional(),
      session_id: idIn.optional(),
      limit: z.number().int().min(1).max(500).optional(),
    }),
    response: z.object({
      events: z.array(eventOut),
      next_cursor: z.number(),
      has_more: z.boolean(),
      server_time: z.string(),
      poll_after_ms: z.number(),
    }),
    async handler(ctx, args) {
      return registry(ctx).poll(args);
    },
  }),
};

function normalizeEvidence(
  r: z.infer<typeof evidenceRefIn>,
): TavernEvidenceRef {
  return {
    kind: r.kind,
    ref: r.ref,
    label: r.label ?? null,
    receipt_id: r.receipt_id ?? null,
    receipt_hash: r.receipt_hash ?? null,
  };
}
