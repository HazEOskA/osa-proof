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

// --- OSA Framework (docs: Team Graph/missions/runs/proof, Intelligence,
// datasets/evaluators/knowledge, control plane) — tabele fw_*.
// Wersje niemutowalne: team/dataset to wiersz per (id, version); zmiana
// treści = nowy wiersz, nigdy UPDATE treści. Evidence i receipt runa
// żyją jako JSON w fw_runs (hashowane canonical JSON, przeliczane przy
// odczycie w fwGetRunProof — zapisany status nie jest dowodem).
export const fwTeams = sqliteTable("fw_teams", {
  id: text("id").primaryKey(), // `${teamId}@${version}`
  teamId: text("team_id").notNull(),
  version: text("version").notNull(),
  agents: text("agents").notNull(), // JSON [{agentId,role,executorRef}]
  edges: text("edges").notNull(), // JSON [{edgeId,fromAgentId,toAgentId,kind}]
  graphSha256: text("graph_sha256").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const fwMissions = sqliteTable("fw_missions", {
  missionId: text("mission_id").primaryKey(),
  teamId: text("team_id").notNull(),
  teamVersion: text("team_version").notNull(),
  graphSha256: text("graph_sha256").notNull(),
  entryAgentId: text("entry_agent_id").notNull(),
  objective: text("objective").notNull(),
  input: text("input").notNull().default("{}"), // JSON
  requirements: text("requirements").notNull(), // JSON, min 1 (walidacja w akcji)
  missionSha256: text("mission_sha256").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const fwRuns = sqliteTable("fw_runs", {
  runId: text("run_id").primaryKey(),
  missionId: text("mission_id").notNull(),
  teamId: text("team_id").notNull(),
  teamVersion: text("team_version").notNull(),
  graphSha256: text("graph_sha256").notNull(),
  executorMode: text("executor_mode").notNull().default("fixture-local"),
  verdict: text("verdict", { enum: ["VERIFIED", "FAILED", "INCOMPLETE"] }).notNull(),
  proofId: text("proof_id").notNull(),
  evidenceRoot: text("evidence_root").notNull(),
  finalOutputSha256: text("final_output_sha256").notNull(),
  evidence: text("evidence").notNull(), // JSON [evidence records]
  requirementVerdicts: text("requirement_verdicts").notNull(), // JSON
  finalOutput: text("final_output").notNull(), // JSON
  receipt: text("receipt").notNull(), // JSON proof receipt (draft do gate człowieka)
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const fwDatasets = sqliteTable("fw_datasets", {
  id: text("id").primaryKey(), // `${datasetId}@v${version}`
  datasetId: text("dataset_id").notNull(),
  version: integer("version").notNull(),
  name: text("name").notNull(),
  examples: text("examples").notNull(), // JSON z exampleSha256 per przykład
  examplesRoot: text("examples_root").notNull(),
  versionSha256: text("version_sha256").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const fwEvaluators = sqliteTable("fw_evaluators", {
  evaluatorId: text("evaluator_id").primaryKey(),
  spec: text("spec").notNull(), // JSON, tylko deterministic/human_label
  evaluatorSha256: text("evaluator_sha256").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const fwEvaluations = sqliteTable("fw_evaluations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  runId: text("run_id").notNull(),
  evaluatorId: text("evaluator_id").notNull(),
  proofId: text("proof_id").notNull(),
  receiptSha256: text("receipt_sha256").notNull(),
  score: integer("score"), // 0/1, null = awaiting label / incomplete
  status: text("status").notNull(),
  detail: text("detail").notNull().default(""),
  observationSha256: text("observation_sha256").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const fwKnowledgeDocs = sqliteTable("fw_knowledge_docs", {
  id: text("id").primaryKey(), // `${collection}/${docId}`
  collection: text("collection").notNull(),
  docId: text("doc_id").notNull(),
  title: text("title").notNull(),
  text: text("text").notNull(),
  documentSha256: text("document_sha256").notNull(),
  chunks: text("chunks").notNull(), // JSON [{index,text,chunkSha256}]
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const fwDeployments = sqliteTable("fw_deployments", {
  deploymentId: text("deployment_id").primaryKey(),
  teamId: text("team_id").notNull(),
  teamVersion: text("team_version").notNull(),
  graphSha256: text("graph_sha256").notNull(),
  environment: text("environment", { enum: ["preview", "production"] }).notNull(),
  status: text("status", { enum: ["ACTIVE", "SUPERSEDED"] }).notNull().default("ACTIVE"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const fwPolicies = sqliteTable("fw_policies", {
  policyId: text("policy_id").primaryKey(),
  rule: text("rule").notNull(), // JSON {type, ...}
  enabled: integer("enabled").notNull().default(1),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const fwQueue = sqliteTable("fw_queue", {
  jobId: text("job_id").primaryKey(),
  missionId: text("mission_id").notNull(),
  runAt: integer("run_at", { mode: "timestamp_ms" }),
  status: text("status", { enum: ["queued", "done", "failed"] }).notNull().default("queued"),
  runId: text("run_id"),
  error: text("error"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
});

// --- Network Gate (v22): koordynacja agentów inspirowana koncepcją
// Network-AI (MIT, Jovan Marinovic) — implementacja własna OSA, zero
// kodu upstream. Sygnalizacja GO/WAIT/STOP per agent, budżety tokenów/
// kosztów per agent i globalny (settings ng_*), kill switch, przepływ
// propose -> bramka człowieka -> commit -> receipt Ed25519 w istniejącym
// łańcuchu. Budżet 0 = bez limitu. Zużycie rośnie tylko przy commicie.
export const ngAgents = sqliteTable("ng_agents", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  role: text("role").notNull().default(""),
  signal: text("signal", { enum: ["GO", "WAIT", "STOP"] }).notNull().default("WAIT"),
  tokenBudget: integer("token_budget").notNull().default(0),
  costBudgetCents: integer("cost_budget_cents").notNull().default(0),
  tokensUsed: integer("tokens_used").notNull().default(0),
  costUsedCents: integer("cost_used_cents").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const ngProposals = sqliteTable("ng_proposals", {
  id: text("id").primaryKey(),
  agentId: text("agent_id").notNull(),
  title: text("title").notNull(),
  intent: text("intent").notNull(),
  payload: text("payload").notNull(),
  estTokens: integer("est_tokens").notNull().default(0),
  estCostCents: integer("est_cost_cents").notNull().default(0),
  status: text("status", { enum: ["pending", "rejected", "committed"] })
    .notNull()
    .default("pending"),
  receiptId: integer("receipt_id"),
  receiptHash: text("receipt_hash"),
  decidedAt: integer("decided_at", { mode: "timestamp_ms" }),
  committedAt: integer("committed_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const ngAudit = sqliteTable("ng_audit", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // propose/approve/reject/commit/kill/budget-block + signal/signal-block/
  // budget/agent (mutacje konfiguracji też mają ślad).
  event: text("event").notNull(),
  agentId: text("agent_id"),
  proposalId: text("proposal_id"),
  detail: text("detail").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// --- Skill Engine (OSA-SKILL-ENGINE-001 Faza 1, v25): rejestr skilli
// S01–S25 + importowane pakiety. Manifest = kontrakt §3 (JSON), integrity
// SHA-256 canonical JSON manifestu bez pola integrity_hash. Import zawsze
// nieaktywny i bez przyznanych uprawnień (granted=[]); aktywacja tylko
// bramką człowieka, granted ⊆ requested. Wykonanie tylko przez prawdziwy
// executor builtin; sukces = artefakt (hash) + receipt Ed25519.
export const skills = sqliteTable("skills", {
  id: text("id").primaryKey(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  version: text("version").notNull().default("1.0.0"),
  status: text("status", { enum: ["WORKING", "ADAPTER", "GATED", "BRAK"] })
    .notNull()
    .default("BRAK"),
  active: integer("active").notNull().default(0),
  executor: text("executor"),
  manifestJson: text("manifest_json").notNull(),
  integrityHash: text("integrity_hash").notNull(),
  grantedPermissions: text("granted_permissions").notNull().default("[]"),
  requestedPermissions: text("requested_permissions").notNull().default("[]"),
  lastTest: text("last_test"),
  runCount: integer("run_count").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const skillVersions = sqliteTable("skill_versions", {
  id: text("id").primaryKey(), // `${skillId}@${version}`
  skillId: text("skill_id").notNull(),
  version: text("version").notNull(),
  manifestJson: text("manifest_json").notNull(),
  integrityHash: text("integrity_hash").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const skillExecutions = sqliteTable("skill_executions", {
  id: text("id").primaryKey(),
  skillId: text("skill_id").notNull(),
  projectId: text("project_id").notNull(),
  executorId: text("executor_id").notNull(),
  verifierId: text("verifier_id").notNull(),
  status: text("status", { enum: ["succeeded", "failed"] }).notNull().default("failed"),
  inputJson: text("input_json").notNull(),
  outputJson: text("output_json"),
  artifactHash: text("artifact_hash"),
  receiptId: integer("receipt_id"),
  receiptHash: text("receipt_hash"),
  attempts: integer("attempts").notNull().default(0),
  costCents: integer("cost_cents").notNull().default(0),
  error: text("error"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const skillArtifacts = sqliteTable("skill_artifacts", {
  id: text("id").primaryKey(),
  executionId: text("execution_id").notNull(),
  projectId: text("project_id").notNull(),
  kind: text("kind").notNull().default("result"),
  hash: text("hash").notNull(),
  contentJson: text("content_json").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// --- Pomysły + Aktualności (v30): prawdziwe sekcje jak dolne sekcje
// Muse. Pomysły trwałe w embedded SQLite (statusy nowy/w toku/
// odrzucony/zrobiony, zmiana statusu tylko bramką człowieka Gate 0),
// źródło per wpis (manual / import z kolejki propozycji). Aktualności
// nie mają własnej tabeli newsów — feed składany server-side z
// prawdziwych zdarzeń istniejących tabel (receipti/anchory/kontrakty/
// PR-y z cache GitHub/pluginy/weryfikacje/powiadomienia/pomysły);
// znacznik przeczytania w settings (feed_last_seen_at).
export const ideas = sqliteTable("ideas", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  status: text("status", { enum: ["new", "in_progress", "rejected", "done"] })
    .notNull()
    .default("new"),
  // manual = dodany w apce przez człowieka; queue:<źródło> = import
  // z lokalnej kolejki (propozycje Network Gate / kolejka frameworku).
  source: text("source").notNull().default("manual"),
  sourceRef: text("source_ref"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Kącik contentowo-workflow (v40): brief→script→production→review→
// ready→published_manual, checklista ręcznej publikacji (zero botów).
export const contentItems = sqliteTable("content_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ideaId: integer("idea_id"),
  title: text("title").notNull(),
  stage: text("stage", { enum: ["brief","script","production","review","ready","published_manual","archived"] }).notNull().default("brief"),
  hook: text("hook").notNull().default(""),
  caption: text("caption").notNull().default(""),
  checklistJson: text("checklist_json").notNull().default("[]"),
  sourceRef: text("source_ref"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// --- Workspace Loops (v41): CodeSpace Mini IDE przebudowane na
// Workspace (wygląd Google Stitch Loop demo). Definicje workspace'ów,
// loopów, plików kontekstu, zadań ręcznych i draftów skilli .md są
// trwałe w SQLite; statusy/metryki/zadania pochodne liczone są przy
// odczycie z prawdziwych tabel (receipti/weryfikacje/pluginy/zadania
// Code/content/pomysły) — zero fikcyjnych metryk i ONLINE.
export const workspaces = sqliteTable("workspaces", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  isDefault: integer("is_default").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const workspaceLoops = sqliteTable("workspace_loops", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  slug: text("slug").notNull(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  kind: text("kind").notNull(),
  skillCode: text("skill_code").notNull().default(""),
  skillMd: text("skill_md").notNull().default(""),
  sort: integer("sort").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const workspaceContext = sqliteTable("workspace_context", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  name: text("name").notNull(),
  kind: text("kind").notNull().default("md"),
  content: text("content").notNull().default(""),
  source: text("source").notNull().default("manual"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const workspaceLoopTasks = sqliteTable("workspace_loop_tasks", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  loopId: text("loop_id").notNull(),
  title: text("title").notNull(),
  status: text("status", { enum: ["open", "done", "blocked"] }).notNull().default("open"),
  sourceRef: text("source_ref"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const workspaceLoopSkills = sqliteTable("workspace_loop_skills", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  loopId: text("loop_id"),
  name: text("name").notNull(),
  contentMd: text("content_md").notNull(),
  status: text("status", { enum: ["draft", "inactive"] }).notNull().default("draft"),
  sourceRef: text("source_ref"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
