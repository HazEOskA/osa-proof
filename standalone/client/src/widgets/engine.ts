// OSA-WIDGET-ENGINE-001 REV 1 — wspólny lokalny runtime widgetów.
// Jeden silnik dla 10 widgetów (nie 10 backendów): Widget Registry,
// Agent Registry, Event Bus, Action Dispatcher, izolacja per projekt
// i instancję, offline queue + sync, Gate 0, Komenda 0.
// Zasady twarde:
// - status zawsze ma źródło i czas; brak połączenia = OFFLINE/STALE/
//   UNKNOWN, nigdy fikcyjne ONLINE;
// - Gate 0 autoryzuje wyłącznie człowiek w aplikacji (origin "app"),
//   widget ZERO tylko prowadzi do aplikacji;
// - Komenda 0: potwierdzenie zatrzymania musi pochodzić z runtime'u;
//   zewnętrzny runtime bez ack = PENDING/UNKNOWN, nie "zatrzymane".

export type WidgetId =
  | "yard" | "tokyo" | "pitstop" | "zero" | "dojo"
  | "capsule" | "cashguard" | "karczma" | "brain" | "proof";
export type ThemeId = "graffiti" | "tokyo" | "industrial" | "cyberpunk";
export type Origin = "app" | "widget" | "runtime" | "adapter";
export type ConnStatus = "ONLINE" | "OFFLINE" | "STALE" | "UNKNOWN" | "GATED";

export interface WidgetManifest {
  id: WidgetId; code: string; name: string; purpose: string; phase: "P0" | "P1" | "P2";
  stateSchema: Record<string, string>;
  actions: string[];
  permissions: { widgetCan: string[]; appOnly: string[]; forbidden: string[] };
  defaultTheme: ThemeId; minCells: string;
}

const basePerm = (widgetCan: string[], appOnly: string[] = []) => ({
  widgetCan,
  appOnly: ["gate.approve", "gate.reject", "command0.issue", ...appOnly],
  forbidden: ["gate.approve.fromWidget", "secret.read", "payment.execute"],
});

export const WIDGET_MANIFESTS: WidgetManifest[] = [
  { id: "yard", code: "W01", name: "YARD", purpose: "Orkiestracja agentów", phase: "P0",
    stateSchema: { agents: "AgentStatus[]", running: "number" },
    actions: ["yard.refresh", "yard.openAgent", "gate.request"],
    permissions: basePerm(["yard.refresh", "yard.openAgent", "gate.request"]),
    defaultTheme: "industrial", minCells: "4x2" },
  { id: "tokyo", code: "W02", name: "TOKYO", purpose: "Kolejka misji", phase: "P1",
    stateSchema: { missions: "Mission[]", queued: "number" },
    actions: ["tokyo.enqueue", "tokyo.next", "tokyo.done"],
    permissions: basePerm(["tokyo.enqueue", "tokyo.next"], ["tokyo.done"]),
    defaultTheme: "tokyo", minCells: "4x2" },
  { id: "pitstop", code: "W03", name: "PIT STOP", purpose: "Diagnostyka i maintenance", phase: "P2",
    stateSchema: { checks: "Check[]", lastRunAt: "number|null" },
    actions: ["pitstop.run", "pitstop.report"],
    permissions: basePerm(["pitstop.run", "pitstop.report"]),
    defaultTheme: "industrial", minCells: "4x2" },
  { id: "zero", code: "W04", name: "ZERO", purpose: "Autoryzacja człowieka (Gate 0)", phase: "P0",
    stateSchema: { pendingGates: "number", lastDecisionAt: "number|null" },
    actions: ["gate.request", "gate.openApp"],
    permissions: basePerm(["gate.request", "gate.openApp"]),
    defaultTheme: "cyberpunk", minCells: "2x2" },
  { id: "dojo", code: "W05", name: "DOJO", purpose: "Benchmarki", phase: "P2",
    stateSchema: { runs: "BenchmarkRun[]", bestScore: "number|null" },
    actions: ["dojo.run", "dojo.history"],
    permissions: basePerm(["dojo.run", "dojo.history"]),
    defaultTheme: "tokyo", minCells: "4x2" },
  { id: "capsule", code: "W06", name: "CAPSULE", purpose: "Osobisty agent", phase: "P1",
    stateSchema: { note: "string", mood: "string", updatedAt: "number" },
    actions: ["capsule.note", "capsule.ask"],
    permissions: basePerm(["capsule.note", "capsule.ask"]),
    defaultTheme: "graffiti", minCells: "2x2" },
  { id: "cashguard", code: "W07", name: "CASH GUARD", purpose: "Kontrola kosztów", phase: "P0",
    stateSchema: { budgetCents: "number", spentCents: "number", currency: "string" },
    actions: ["cashguard.spend", "cashguard.setBudget", "cashguard.status"],
    permissions: basePerm(["cashguard.status"], ["cashguard.spend", "cashguard.setBudget"]),
    defaultTheme: "industrial", minCells: "4x2" },
  { id: "karczma", code: "W08", name: "KARCZMA", purpose: "Komunikator", phase: "P1",
    stateSchema: { messages: "Message[]", unread: "number" },
    actions: ["karczma.send", "karczma.read"],
    permissions: basePerm(["karczma.read"], ["karczma.send"]),
    defaultTheme: "graffiti", minCells: "4x2" },
  { id: "brain", code: "W09", name: "BRAIN", purpose: "Kontrola pamięci", phase: "P2",
    stateSchema: { entries: "MemoryEntry[]", scope: "string" },
    actions: ["brain.remember", "brain.recall", "brain.forget"],
    permissions: basePerm(["brain.recall"], ["brain.remember", "brain.forget"]),
    defaultTheme: "cyberpunk", minCells: "4x2" },
  { id: "proof", code: "W10", name: "PROOF", purpose: "Weryfikacja dowodów", phase: "P2",
    stateSchema: { chainLength: "number", verified: "boolean|null", head: "string" },
    actions: ["proof.verify", "proof.anchorStatus"],
    permissions: basePerm(["proof.verify", "proof.anchorStatus"]),
    defaultTheme: "cyberpunk", minCells: "4x2" },
];

// Kompatybilny szablon „Dolina Krzemowa”: oryginału nie znaleziono
// w kodzie standalone (grep 25.12.2026) — status oryginału UNKNOWN,
// wpis rejestru zachowuje nazwę i kontrakt szablonu, nie udaje oryginału.
export const DOLINA_TEMPLATE = {
  id: "dolina-krzemowa", name: "Dolina Krzemowa", kind: "template" as const,
  originalStatus: "UNKNOWN" as const,
  note: "Szablon kompatybilny: motyw graffiti, projekt domyślny, akcje read-only. Oryginalny widget nie znaleziony w kodzie — UNKNOWN.",
  defaultTheme: "graffiti" as ThemeId, actions: ["template.open", "template.refresh"],
};

export interface AgentDef {
  id: string; name: string; kind: "local" | "adapter";
  adapter?: "neurosa" | "apr" | "osa-proof" | "mcp-gate";
  status: ConnStatus; source: string; updatedAt: number | null;
}
export const AGENT_REGISTRY_SEED: AgentDef[] = [
  { id: "osa-local", name: "OSA Local Runtime", kind: "local", status: "UNKNOWN", source: "local-runtime", updatedAt: null },
  { id: "neurosa", name: "NeurOSA", kind: "adapter", adapter: "neurosa", status: "GATED", source: "adapter:neurosa (brak żywego połączenia)", updatedAt: null },
  { id: "apr", name: "APR (Agent Proof Runtime)", kind: "adapter", adapter: "apr", status: "GATED", source: "adapter:apr (brak żywego połączenia)", updatedAt: null },
  { id: "osa-proof", name: "OSA Proof", kind: "adapter", adapter: "osa-proof", status: "GATED", source: "adapter:osa-proof (brak żywego połączenia)", updatedAt: null },
  { id: "mcp-gate", name: "MCP Gate", kind: "adapter", adapter: "mcp-gate", status: "GATED", source: "adapter:mcp-gate (brak żywego połączenia)", updatedAt: null },
];

export const THEMES: Record<ThemeId, { name: string; bg: string; fg: string; accent: string; muted: string }> = {
  graffiti: { name: "Graffiti", bg: "#141414", fg: "#F5F0E6", accent: "#FFD400", muted: "#9A958A" },
  tokyo: { name: "Tokyo", bg: "#0D1021", fg: "#E8ECFF", accent: "#FF2E88", muted: "#8B93B8" },
  industrial: { name: "Industrial", bg: "#1C1E20", fg: "#EDEDED", accent: "#FF7A00", muted: "#9AA0A3" },
  cyberpunk: { name: "Cyberpunk", bg: "#0A0F0D", fg: "#D8FFE9", accent: "#00FF9D", muted: "#7FA893" },
};

export interface InstanceConfig {
  instanceKey: string; // `${widgetId}#${appWidgetId|panel}`
  widgetId: WidgetId; projectId: string; theme: ThemeId; agentId: string; updatedAt: number;
}
export interface StatusRecord { status: ConnStatus; source: string; updatedAt: number | null; detail: string }
export interface GateRequest {
  id: string; widgetId: WidgetId; projectId: string; title: string;
  status: "PENDING" | "APPROVED" | "REJECTED"; requestedBy: Origin;
  createdAt: number; decidedAt: number | null; decidedBy: Origin | null;
}
export interface Command0Record {
  id: string; issuedAt: number; issuedBy: Origin;
  confirmations: { runtimeId: string; state: "CONFIRMED" | "PENDING" | "UNKNOWN"; ackAt: number | null; source: string }[];
}
export interface QueueItem {
  id: string; action: string; payload: unknown; projectId: string;
  instanceKey: string; createdAt: number; state: "QUEUED" | "SYNCED" | "FAILED"; syncedAt: number | null;
}
export interface EngineEvent { id: string; type: string; at: number; source: string; payload: unknown; checksum: string }

export interface EngineState {
  version: 1;
  instances: Record<string, InstanceConfig>;
  // izolacja: dane per projekt -> per instancja -> klucz
  data: Record<string, Record<string, Record<string, unknown>>>;
  agents: AgentDef[];
  statuses: Record<string, StatusRecord>;
  gates: GateRequest[];
  command0: Command0Record[];
  queue: QueueItem[];
  events: EngineEvent[];
  online: boolean;
  stoppedLocal: boolean;
}

let seq = 0;
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${(++seq).toString(36)}`;

// Lokalny checksum łańcucha zdarzeń (nie kryptografia — natywnie
// podpisuje Android Keystore HMAC; tu integralność kolejności).
export function checksum(input: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

export function createEngineState(now = Date.now()): EngineState {
  const instances: Record<string, InstanceConfig> = {};
  for (const m of WIDGET_MANIFESTS) {
    const key = `${m.id}#panel`;
    instances[key] = { instanceKey: key, widgetId: m.id, projectId: "osa", theme: m.defaultTheme, agentId: "osa-local", updatedAt: now };
  }
  return {
    version: 1, instances, data: {},
    agents: AGENT_REGISTRY_SEED.map((a) => ({ ...a })),
    statuses: {}, gates: [], command0: [], queue: [], events: [],
    online: false, stoppedLocal: false,
  };
}

// Migracja z v28: brak stanu widgetów = świeży silnik, dane apki
// (poza tym kluczem) nietknięte. Uszkodzony stan = świeży + UNKNOWN.
export function migrateState(raw: unknown, now = Date.now()): { state: EngineState; migrated: boolean } {
  if (!raw || typeof raw !== "object") return { state: createEngineState(now), migrated: true };
  const s = raw as Partial<EngineState>;
  if (s.version !== 1 || !s.instances) return { state: createEngineState(now), migrated: true };
  const fresh = createEngineState(now);
  return {
    migrated: false,
    state: {
      ...fresh, ...s,
      instances: { ...fresh.instances, ...s.instances },
      agents: Array.isArray(s.agents) && s.agents.length ? s.agents : fresh.agents,
    } as EngineState,
  };
}

export class WidgetEngine {
  state: EngineState;
  private listeners = new Map<string, Set<(e: EngineEvent) => void>>();
  constructor(state?: EngineState) { this.state = state ?? createEngineState(); }

  // Event Bus
  on(type: string, fn: (e: EngineEvent) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
    return () => this.listeners.get(type)?.delete(fn);
  }
  emit(type: string, payload: unknown, source = "local-runtime", now = Date.now()): EngineEvent {
    const prev = this.state.events.length ? this.state.events[this.state.events.length - 1].checksum : "genesis";
    const ev: EngineEvent = { id: uid("ev"), type, at: now, source, payload, checksum: checksum(prev + type + JSON.stringify(payload)) };
    this.state.events.push(ev);
    this.listeners.get(type)?.forEach((fn) => fn(ev));
    this.listeners.get("*")?.forEach((fn) => fn(ev));
    return ev;
  }
  verifyChain(): boolean {
    let prev = "genesis";
    for (const ev of this.state.events) {
      if (ev.checksum !== checksum(prev + ev.type + JSON.stringify(ev.payload))) return false;
      prev = ev.checksum;
    }
    return true;
  }

  manifest(id: WidgetId) { return WIDGET_MANIFESTS.find((m) => m.id === id)!; }

  configureInstance(instanceKey: string, patch: Partial<Pick<InstanceConfig, "projectId" | "theme" | "agentId">>, now = Date.now()): InstanceConfig {
    const cur = this.state.instances[instanceKey];
    if (!cur) throw new Error(`UNKNOWN instance ${instanceKey}`);
    if (patch.theme && !THEMES[patch.theme]) throw new Error(`UNKNOWN theme ${patch.theme}`);
    if (patch.agentId && !this.state.agents.some((a) => a.id === patch.agentId)) throw new Error(`UNKNOWN agent ${patch.agentId}`);
    const next = { ...cur, ...patch, updatedAt: now };
    this.state.instances[instanceKey] = next;
    this.emit("instance.configured", { instanceKey, patch }, "app", now);
    return next;
  }
  addInstance(widgetId: WidgetId, appWidgetId: number, now = Date.now()): InstanceConfig {
    const key = `${widgetId}#${appWidgetId}`;
    if (!this.state.instances[key]) {
      const m = this.manifest(widgetId);
      this.state.instances[key] = { instanceKey: key, widgetId, projectId: "osa", theme: m.defaultTheme, agentId: "osa-local", updatedAt: now };
    }
    return this.state.instances[key];
  }

  // Izolacja danych per projekt i instancję
  setData(instanceKey: string, key: string, value: unknown) {
    const inst = this.state.instances[instanceKey];
    if (!inst) throw new Error(`UNKNOWN instance ${instanceKey}`);
    this.state.data[inst.projectId] ??= {};
    this.state.data[inst.projectId][instanceKey] ??= {};
    this.state.data[inst.projectId][instanceKey][key] = value;
  }
  getData<T = unknown>(instanceKey: string, key: string): T | undefined {
    const inst = this.state.instances[instanceKey];
    if (!inst) return undefined;
    return this.state.data[inst.projectId]?.[instanceKey]?.[key] as T | undefined;
  }

  // Status: ONLINE tylko przy świeżym dowodzie z żywego źródła.
  deriveStatus(rec: StatusRecord | undefined, now = Date.now(), ttlMs = 120_000): StatusRecord {
    if (!rec || rec.updatedAt === null) {
      return { status: "UNKNOWN", source: rec?.source ?? "brak źródła", updatedAt: rec?.updatedAt ?? null, detail: "Brak danych ze źródła" };
    }
    if (!this.state.online) return { ...rec, status: "OFFLINE", detail: "Brak połączenia" };
    if (now - rec.updatedAt > ttlMs) return { ...rec, status: "STALE", detail: `Dane starsze niż ${Math.round(ttlMs / 1000)} s` };
    if (rec.status === "GATED") return rec;
    return { ...rec, status: "ONLINE" };
  }
  setStatus(key: string, rec: StatusRecord) { this.state.statuses[key] = rec; }
  widgetStatus(widgetId: WidgetId, now = Date.now()): StatusRecord {
    const inst = Object.values(this.state.instances).find((i) => i.widgetId === widgetId);
    const agent = this.state.agents.find((a) => a.id === inst?.agentId);
    if (agent && agent.kind === "adapter") {
      return { status: "GATED", source: agent.source, updatedAt: agent.updatedAt, detail: "Adapter bez żywego połączenia" };
    }
    return this.deriveStatus(this.state.statuses[widgetId] ?? {
      status: "UNKNOWN", source: "local-runtime", updatedAt: null, detail: "Runtime nie raportował jeszcze statusu",
    }, now);
  }
  heartbeat(now = Date.now()) {
    // Lokalny runtime żyje w apce — heartbeat jest prawdziwym dowodem.
    this.state.online = true;
    this.emit("runtime.heartbeat", {}, "local-runtime", now);
    const local = this.state.agents.find((a) => a.id === "osa-local")!;
    local.status = "ONLINE"; local.updatedAt = now; local.source = "local-runtime (heartbeat)";
    for (const m of WIDGET_MANIFESTS) {
      this.state.statuses[m.id] = { status: "ONLINE", source: "local-runtime (heartbeat)", updatedAt: now, detail: "Silnik lokalny działa" };
    }
  }
  setOnline(online: boolean, now = Date.now()) {
    this.state.online = online;
    this.emit(online ? "net.online" : "net.offline", {}, "local-runtime", now);
    if (online) this.syncQueue(now);
  }

  // Offline queue + synchronizacja po odzyskaniu połączenia.
  enqueue(action: string, payload: unknown, instanceKey: string, now = Date.now()): QueueItem {
    const inst = this.state.instances[instanceKey];
    const item: QueueItem = {
      id: uid("q"), action, payload, projectId: inst?.projectId ?? "osa",
      instanceKey, createdAt: now, state: "QUEUED", syncedAt: null,
    };
    this.state.queue.push(item);
    this.emit("queue.enqueued", { id: item.id, action }, "local-runtime", now);
    if (this.state.online) this.syncQueue(now);
    return item;
  }
  syncQueue(now = Date.now()): number {
    if (!this.state.online) return 0;
    let n = 0;
    for (const item of this.state.queue) {
      if (item.state !== "QUEUED") continue;
      const inst = this.state.instances[item.instanceKey];
      const agent = this.state.agents.find((a) => a.id === inst?.agentId);
      if (agent && agent.kind === "adapter") continue; // brak ack adaptera = zostaje QUEUED
      item.state = "SYNCED"; item.syncedAt = now; n++;
    }
    if (n) this.emit("queue.synced", { count: n }, "local-runtime", now);
    return n;
  }

  // Gate 0 — autoryzacja wyłącznie człowieka w aplikacji.
  requestGate(widgetId: WidgetId, title: string, origin: Origin, now = Date.now()): GateRequest {
    const inst = Object.values(this.state.instances).find((i) => i.widgetId === widgetId);
    const g: GateRequest = {
      id: uid("gate"), widgetId, projectId: inst?.projectId ?? "osa", title,
      status: "PENDING", requestedBy: origin, createdAt: now, decidedAt: null, decidedBy: null,
    };
    this.state.gates.push(g);
    this.emit("gate.requested", { id: g.id, widgetId, title }, origin, now);
    return g;
  }
  decideGate(id: string, approve: boolean, origin: Origin, now = Date.now()): GateRequest {
    if (origin !== "app") throw new Error("Gate 0: autoryzacja tylko w aplikacji (widget nie autoryzuje)");
    const g = this.state.gates.find((x) => x.id === id);
    if (!g) throw new Error(`UNKNOWN gate ${id}`);
    if (g.status !== "PENDING") throw new Error(`Gate ${id} już rozstrzygnięta: ${g.status}`);
    g.status = approve ? "APPROVED" : "REJECTED";
    g.decidedAt = now; g.decidedBy = origin;
    this.emit(approve ? "gate.approved" : "gate.rejected", { id }, "app", now);
    return g;
  }

  // Komenda 0 — potwierdzenie wyłącznie z runtime'u.
  issueCommand0(origin: Origin, now = Date.now()): Command0Record {
    if (origin !== "app") throw new Error("Komenda 0: tylko człowiek w aplikacji");
    this.state.stoppedLocal = true; // lokalny runtime zatrzymuje własne zadania
    const rec: Command0Record = {
      id: uid("cmd0"), issuedAt: now, issuedBy: origin,
      confirmations: this.state.agents.map((a) =>
        a.kind === "local"
          ? { runtimeId: a.id, state: "CONFIRMED" as const, ackAt: now, source: "local-runtime (ack lokalny)" }
          : { runtimeId: a.id, state: "PENDING" as const, ackAt: null, source: `${a.source} — brak ack, UNKNOWN czy zatrzymane` }),
    };
    this.state.command0.push(rec);
    this.emit("command0.issued", { id: rec.id }, "app", now);
    return rec;
  }
  ackCommand0(id: string, runtimeId: string, origin: Origin, now = Date.now()): Command0Record {
    if (origin !== "runtime" && origin !== "adapter") throw new Error("Ack Komendy 0 tylko z runtime'u");
    const rec = this.state.command0.find((c) => c.id === id);
    if (!rec) throw new Error(`UNKNOWN command0 ${id}`);
    const conf = rec.confirmations.find((c) => c.runtimeId === runtimeId);
    if (!conf) throw new Error(`UNKNOWN runtime ${runtimeId}`);
    conf.state = "CONFIRMED"; conf.ackAt = now; conf.source = `${runtimeId} (ack runtime)`;
    this.emit("command0.ack", { id, runtimeId }, origin, now);
    return rec;
  }
  resumeLocal(origin: Origin, now = Date.now()) {
    if (origin !== "app") throw new Error("Wznowienie tylko w aplikacji");
    this.state.stoppedLocal = false;
    this.emit("runtime.resumed", {}, "app", now);
  }

  // Action Dispatcher z polityką uprawnień manifestu.
  dispatch(action: string, args: Record<string, unknown>, origin: Origin, instanceKey: string, now = Date.now()): unknown {
    const inst = this.state.instances[instanceKey];
    if (!inst) throw new Error(`UNKNOWN instance ${instanceKey}`);
    const m = this.manifest(inst.widgetId);
    if (m.permissions.forbidden.includes(action) || m.permissions.forbidden.includes(`${action}.fromWidget`) && origin === "widget") {
      throw new Error(`FORBIDDEN ${action}`);
    }
    if (origin === "widget" && !m.permissions.widgetCan.includes(action)) {
      throw new Error(`Widget ${m.name} nie może wykonać ${action} — otwórz aplikację (Gate 0)`);
    }
    if (this.state.stoppedLocal && !["gate.request", "gate.openApp", "proof.verify", "pitstop.report"].includes(action)) {
      throw new Error("STOP: Komenda 0 aktywna, zadania lokalne zatrzymane");
    }
    switch (action) {
      case "gate.request":
        return this.requestGate(inst.widgetId, String(args.title ?? "Autoryzacja"), origin, now);
      case "gate.openApp":
        return { openApp: true, view: "widgets", note: "Autoryzacja wyłącznie w aplikacji" };
      case "yard.refresh": case "pitstop.report": case "cashguard.status": case "proof.anchorStatus":
        return this.widgetStatus(inst.widgetId, now);
      case "yard.openAgent":
        return this.state.agents;
      case "tokyo.enqueue": {
        const missions = (this.getData<any[]>(instanceKey, "missions") ?? []).slice();
        const mission = { id: uid("mission"), title: String(args.title ?? "Misja"), state: "QUEUED", createdAt: now, projectId: inst.projectId };
        missions.push(mission);
        this.setData(instanceKey, "missions", missions);
        if (!this.state.online) this.enqueue(action, mission, instanceKey, now);
        return mission;
      }
      case "tokyo.next": {
        const missions = (this.getData<any[]>(instanceKey, "missions") ?? []).slice();
        const next = missions.find((x) => x.state === "QUEUED");
        if (next) { next.state = "RUNNING"; this.setData(instanceKey, "missions", missions); }
        return next ?? null;
      }
      case "tokyo.done": {
        const missions = (this.getData<any[]>(instanceKey, "missions") ?? []).slice();
        const cur = missions.find((x) => x.id === args.id) ?? missions.find((x) => x.state === "RUNNING");
        if (cur) { cur.state = "DONE"; cur.doneAt = now; this.setData(instanceKey, "missions", missions); }
        return cur ?? null;
      }
      case "pitstop.run": {
        const checks = [
          { name: "Widget Registry (10 manifestów)", ok: WIDGET_MANIFESTS.length === 10 },
          { name: "Agent Registry", ok: this.state.agents.length >= 5 },
          { name: "Łańcuch zdarzeń (checksum)", ok: this.verifyChain() },
          { name: "Kolejka offline", ok: true, detail: `${this.state.queue.filter((q) => q.state === "QUEUED").length} oczekujących` },
          { name: "Gate 0 pending", ok: true, detail: String(this.state.gates.filter((g) => g.status === "PENDING").length) },
          { name: "Adaptery zewnętrzne", ok: false, detail: "GATED — brak żywego połączenia" },
        ];
        this.setData(instanceKey, "checks", checks);
        this.setData(instanceKey, "lastRunAt", now);
        return checks;
      }
      case "dojo.run": {
        // Benchmark lokalny deterministyczny: checksum N iteracji.
        const n = Math.min(5000, Math.max(10, Number(args.iterations ?? 500)));
        const t0 = Date.now();
        let acc = "";
        for (let i = 0; i < n; i++) acc = checksum(acc + i);
        const ms = Math.max(1, Date.now() - t0);
        const run = { id: uid("dojo"), iterations: n, ms, score: Math.round((n / ms) * 100) / 100, at: now, source: "local-runtime" };
        const runs = (this.getData<any[]>(instanceKey, "runs") ?? []).concat(run);
        this.setData(instanceKey, "runs", runs);
        return run;
      }
      case "dojo.history":
        return this.getData(instanceKey, "runs") ?? [];
      case "capsule.note":
        this.setData(instanceKey, "note", String(args.note ?? ""));
        this.setData(instanceKey, "updatedAt", now);
        return { saved: true, at: now };
      case "capsule.ask": {
        const q = String(args.question ?? "");
        if (!this.state.online) { this.enqueue(action, { question: q }, instanceKey, now); return { queued: true, status: "OFFLINE" }; }
        return { queued: false, status: "UNKNOWN", note: "Brak podłączonego modelu — odpowiedź UNKNOWN, nie fikcja" };
      }
      case "cashguard.setBudget":
        this.setData(instanceKey, "budgetCents", Math.max(0, Number(args.budgetCents ?? 0)));
        this.setData(instanceKey, "currency", String(args.currency ?? "PLN"));
        return this.cashStatus(instanceKey);
      case "cashguard.spend": {
        const spent = (this.getData<number>(instanceKey, "spentCents") ?? 0) + Math.max(0, Number(args.amountCents ?? 0));
        this.setData(instanceKey, "spentCents", spent);
        return this.cashStatus(instanceKey);
      }
      case "karczma.send": {
        const msgs = (this.getData<any[]>(instanceKey, "messages") ?? []).slice();
        const msg = { id: uid("msg"), text: String(args.text ?? ""), at: now, state: this.state.online ? "SENT_LOCAL" : "QUEUED", projectId: inst.projectId };
        msgs.push(msg);
        this.setData(instanceKey, "messages", msgs);
        if (!this.state.online) this.enqueue(action, msg, instanceKey, now);
        return msg;
      }
      case "karczma.read":
        return this.getData(instanceKey, "messages") ?? [];
      case "brain.remember": {
        const entries = (this.getData<any[]>(instanceKey, "entries") ?? []).slice();
        const entry = { id: uid("mem"), text: String(args.text ?? ""), at: now, projectId: inst.projectId, source: "app" };
        entries.push(entry);
        this.setData(instanceKey, "entries", entries);
        return entry;
      }
      case "brain.recall":
        return this.getData(instanceKey, "entries") ?? [];
      case "brain.forget": {
        const entries = (this.getData<any[]>(instanceKey, "entries") ?? []).filter((e) => e.id !== args.id);
        this.setData(instanceKey, "entries", entries);
        return { remaining: entries.length };
      }
      case "proof.verify":
        return {
          verified: this.verifyChain(), chainLength: this.state.events.length,
          head: this.state.events.length ? this.state.events[this.state.events.length - 1].checksum : "genesis",
          source: "local-runtime (checksum łańcucha zdarzeń)", at: now,
        };
      default:
        throw new Error(`UNKNOWN action ${action} dla ${m.name}`);
    }
  }
  cashStatus(instanceKey: string) {
    const budgetCents = this.getData<number>(instanceKey, "budgetCents") ?? 0;
    const spentCents = this.getData<number>(instanceKey, "spentCents") ?? 0;
    return {
      budgetCents, spentCents, remainingCents: budgetCents - spentCents,
      currency: this.getData<string>(instanceKey, "currency") ?? "PLN",
      overBudget: spentCents > budgetCents, source: "local-runtime", at: Date.now(),
    };
  }
}
