import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Append-only łańcuch dowodowy: receiptów nie edytujemy ani nie kasujemy.
export const receipts = sqliteTable("receipts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  intent: text("intent").notNull(),
  payload: text("payload").notNull(),
  payloadHash: text("payload_hash").notNull(),
  prevHash: text("prev_hash").notNull(),
  receiptHash: text("receipt_hash").notNull(),
  signature: text("signature").notNull(),
  merkleRoot: text("merkle_root").notNull(),
  anchorStatus: text("anchor_status", { enum: ["none", "queued", "anchored"] })
    .notNull()
    .default("none"),
  anchorTx: text("anchor_tx"),
  anchoredAt: integer("anchored_at", { mode: "timestamp_ms" }),
  // Agent-autor (fleet): nazwa agenta, którego odpowiedź/wynik zapieczętowano.
  agentName: text("agent_name"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const verifications = sqliteTable("verifications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  receiptId: integer("receipt_id"),
  receiptHash: text("receipt_hash").notNull(),
  result: text("result", { enum: ["pass", "fail"] }).notNull(),
  checks: text("checks").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Klucz podpisujący Ed25519 żyje wyłącznie tutaj, po stronie serwera.
// Klient widzi tylko klucz publiczny i jego fingerprint.
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

// Czat z agentem OSA — ta sama baza co łańcuch dowodowy.
// Odpowiedź z czatu można zapieczętować jako receipt (gate człowieka).
export const conversations = sqliteTable("conversations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  // Wątek przypisany do agenta z fleet (id + nazwa z chwili utworzenia).
  agentId: integer("agent_id"),
  agentName: text("agent_name"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const messages = sqliteTable("messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  role: text("role", { enum: ["user", "assistant"] }).notNull(),
  content: text("content").notNull(),
  thought: text("thought"),
  durationMs: integer("duration_ms"),
  contextCount: integer("context_count"),
  agentName: text("agent_name"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Model-mesh / fleet: wielu agentów użytkownika obok siebie. Główny agent
// migruje tu z ustawień przy pierwszym odczycie; klucze API wyłącznie
// server-side, klient widzi tylko "klucz zapisany: tak/nie".
export const fleetAgents = sqliteTable("fleet_agents", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  persona: text("persona").notNull().default(""),
  connection: text("connection", { enum: ["builtin", "openai", "webhook"] })
    .notNull()
    .default("builtin"),
  baseUrl: text("base_url").notNull().default(""),
  model: text("model").notNull().default(""),
  apiKey: text("api_key").notNull().default(""),
  webhookUrl: text("webhook_url").notNull().default(""),
  status: text("status", { enum: ["unverified", "working", "fail"] })
    .notNull()
    .default("unverified"),
  statusDetail: text("status_detail").notNull().default(""),
  statusCheckedAt: integer("status_checked_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Plugins: kontrakt webhookowy OSA Proof. Manifest (nazwa, opis, URL,
// zdarzenia) definiuje użytkownik; zdarzenia wysyła serwer po
// zapieczętowaniu / zakotwiczeniu / weryfikacji, każda dostawa w logu.
export const plugins = sqliteTable("plugins", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  url: text("url").notNull(),
  events: text("events").notNull().default("[]"),
  enabled: integer("enabled").notNull().default(0),
  isExample: integer("is_example").notNull().default(0),
  status: text("status", { enum: ["unverified", "working", "fail"] })
    .notNull()
    .default("unverified"),
  statusDetail: text("status_detail").notNull().default(""),
  statusCheckedAt: integer("status_checked_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const pluginDeliveries = sqliteTable("plugin_deliveries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  pluginId: integer("plugin_id").notNull(),
  pluginName: text("plugin_name").notNull(),
  event: text("event").notNull(),
  ok: integer("ok").notNull().default(0),
  httpStatus: integer("http_status"),
  detail: text("detail").notNull().default(""),
  durationMs: integer("duration_ms").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Push notifications: inbox w aplikacji (licznik nieprzeczytanych) na
// zdarzenia proof-core/czatu/pluginów + opcjonalny kanał zewnętrzny
// webhook/ntfy z logiem dostaw, jak pluginy. Konfiguracja kanałów
// w tabeli settings (notifications/notify_*), URL tylko server-side.
export const notifications = sqliteTable("notifications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  event: text("event").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  receiptId: integer("receipt_id"),
  conversationId: integer("conversation_id"),
  readAt: integer("read_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Kolejka zadań sekcji Code (frontend jak ze screenshotów Osy): zadanie
// zapisuje tytuł, repo i wybrany model/trasę. Wykonawca kodujący nie jest
// podpięty w tej przestrzeni, więc status zmienia tylko człowiek (gate),
// a wynik można zapieczętować jako receipt. Żadnego udawanego wykonania.
export const codeTasks = sqliteTable("code_tasks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  repo: text("repo").notNull(),
  model: text("model").notNull(),
  // Harness wykonawczy zadania (OSA Auto / opencode / DeepSeek Harness /
  // Cloud / Auto); pusty = stare zadania sprzed wyboru harnessu.
  harness: text("harness").notNull().default(""),
  status: text("status", { enum: ["queued", "blocked", "done"] })
    .notNull()
    .default("queued"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Maskotka użytkownika: startowa (grafiki Osy, wbudowana w klienta) albo
// własna — wgrane zdjęcie lub grafika wygenerowana przez AI. Bajty obrazu
// żyją w ctx.blobs, tu tylko klucz; aktywna maskotka w settings
// (mascot_active_id, brak/puste = startowa). Galeria = historia postaci:
// imię, opowieść właściciela i źródło każdej wersji.
export const mascots = sqliteTable("mascots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  story: text("story").notNull().default(""),
  source: text("source", { enum: ["upload", "ai"] }).notNull(),
  blobKey: text("blob_key").notNull(),
  prompt: text("prompt"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const notificationDeliveries = sqliteTable("notification_deliveries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  channel: text("channel", { enum: ["in_app", "webhook", "ntfy"] }).notNull(),
  event: text("event").notNull(),
  ok: integer("ok").notNull().default(0),
  httpStatus: integer("http_status"),
  detail: text("detail").notNull().default(""),
  durationMs: integer("duration_ms").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Karczma v1: rejestr sesji CLI/agentów + zdarzenia do pollingu.
// Trzy osie osobno: activity / connection (wyliczane z last_seen_at) /
// lifecycle — disconnected ≠ stopped ≠ unknown (shared/tavern-session.ts).
// Izolacja projektów logiczna (project_id); embedded = jeden właściciel,
// to nie granica tenantów. Sekrety nie trafiają tu (redakcja na ingest).
export const tavernSessions = sqliteTable("tavern_sessions", {
  id: text("id").primaryKey(),
  agentId: text("agent_id").notNull(),
  projectId: text("project_id").notNull(),
  missionId: text("mission_id"),
  workspaceId: text("workspace_id"),
  conversationId: text("conversation_id"),
  agentName: text("agent_name").notNull().default(""),
  host: text("host"),
  activity: text("activity").notNull().default("UNKNOWN"),
  lifecycle: text("lifecycle").notNull().default("active"),
  stopState: text("stop_state").notNull().default("none"),
  executorKind: text("executor_kind").notNull().default("unknown"),
  executorWorkspaceId: text("executor_workspace_id"),
  executorProcessId: text("executor_process_id"),
  executorEndpointRef: text("executor_endpoint_ref"),
  supportsCancel: integer("supports_cancel").notNull().default(0),
  capabilities: text("capabilities").notNull().default("[]"),
  leaseHolderId: text("lease_holder_id"),
  leaseHolderKind: text("lease_holder_kind"),
  leaseAcquiredAt: integer("lease_acquired_at", { mode: "timestamp_ms" }),
  leaseExpiresAt: integer("lease_expires_at", { mode: "timestamp_ms" }),
  fencingToken: integer("fencing_token").notNull().default(0),
  evidenceRefs: text("evidence_refs").notNull().default("[]"),
  detail: text("detail"),
  lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }),
  stoppedAt: integer("stopped_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const tavernEvents = sqliteTable("tavern_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sessionId: text("session_id").notNull(),
  projectId: text("project_id").notNull(),
  type: text("type").notNull(),
  payload: text("payload").notNull().default("{}"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
