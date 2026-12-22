// OSA CodeSpace REV 2 etap B — Provider Registry + kontrakt sandboxa (shared).
// Pure, dependency-free, no network, no LLM. CLAIM ≠ PROOF:
// - Deklaracja adaptera NIE jest dowodem integracji. Sam zapis klucza != CONNECTED.
// - VERIFIED tylko po rzeczywistym teście; mock nigdy nie daje VERIFIED LIVE.
// - Sekrety wyłącznie server-side; eksport/import odrzuca pola sekretów.
// - Operacja niedostępna u dostawcy = UNSUPPORTED, nigdy symulowany PASS.
// - Budżet dodatkowy domyślnie 0 EUR; pricing unknown = blokada operacji płatnej.

export const PROVIDER_REGISTRY_FORMAT = "osa-provider-registry" as const;
export const PROVIDER_REGISTRY_FORMAT_VERSION = 1 as const;

export type ProviderType =
  | "MODEL" | "SANDBOX" | "EXECUTOR" | "WORKER" | "MEMORY" | "BROWSER"
  | "REPOSITORY" | "STORAGE" | "DEPLOYMENT" | "TOOL" | "MCP";

export const PROVIDER_TYPES: ProviderType[] = [
  "MODEL", "SANDBOX", "EXECUTOR", "WORKER", "MEMORY", "BROWSER",
  "REPOSITORY", "STORAGE", "DEPLOYMENT", "TOOL", "MCP",
];

export type ProviderStatus =
  | "CONFIGURED" | "CONNECTED" | "VERIFIED" | "DEGRADED"
  | "BLOCKED" | "UNKNOWN" | "DISABLED";

export type IsolationLevel = "none" | "process" | "container" | "microvm" | "host" | "unknown";
export type PricingPolicy = "free" | "paid" | "unknown";

export interface ResourceLimits {
  cpu?: number; memory_mb?: number; disk_mb?: number;
  pids?: number; ttl_seconds?: number; max_cost_eur?: number;
}

export interface ProviderAdapter {
  provider_id: string;
  provider_type: ProviderType;
  version: string;
  capabilities: string[];
  /** Referencja do sekretu w magazynie server-side, nigdy sam sekret. */
  authentication_ref: string | null;
  supported_runtimes: string[];
  resource_limits: ResourceLimits;
  isolation_level: IsolationLevel;
  supported_regions: string[];
  data_policy: string;
  pricing_policy: PricingPolicy;
  health_status: ProviderStatus;
  verification_status: "unverified" | "mock-tested" | "verified-live";
  enabled: boolean;
  priority: number;
}

const SECRET_KEY = /(api[_-]?key|secret|token|password|private[_-]?key|credential)/i;

export function findSecretFields(value: unknown, path = ""): string[] {
  if (value === null || typeof value !== "object") return [];
  const hits: string[] = [];
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const p = path ? `${path}.${k}` : k;
    if (SECRET_KEY.test(k) && k !== "authentication_ref" && v != null && v !== "") hits.push(p);
    hits.push(...findSecretFields(v, p));
  }
  return hits;
}

export interface ValidationResult { ok: boolean; errors: string[] }

export function validateProviderAdapter(a: Partial<ProviderAdapter>): ValidationResult {
  const errors: string[] = [];
  if (!a.provider_id || !/^[a-z0-9][a-z0-9-_]*$/.test(a.provider_id)) errors.push("provider_id: wymagany slug");
  if (!a.provider_type || !PROVIDER_TYPES.includes(a.provider_type)) errors.push("provider_type: spoza 11 typów REV2");
  if (!a.version) errors.push("version: wymagana");
  if (!Array.isArray(a.capabilities)) errors.push("capabilities: wymagana tablica");
  if (a.authentication_ref != null && typeof a.authentication_ref !== "string") errors.push("authentication_ref: tylko referencja");
  if (a.pricing_policy && !["free", "paid", "unknown"].includes(a.pricing_policy)) errors.push("pricing_policy: free|paid|unknown");
  const secrets = findSecretFields(a);
  if (secrets.length) errors.push(`sekrety w deklaracji: ${secrets.join(",")}`);
  return { ok: errors.length === 0, errors };
}

/** Status uczciwy: bez dowodu połączenia nie wolno podnieść ponad CONFIGURED/UNKNOWN. */
export function deriveStatus(a: ProviderAdapter, evidence: { connected?: boolean; verifiedLive?: boolean; degraded?: boolean; blocked?: boolean }): ProviderStatus {
  if (!a.enabled) return "DISABLED";
  if (evidence.blocked) return "BLOCKED";
  if (evidence.verifiedLive && a.verification_status === "verified-live") return "VERIFIED";
  if (evidence.connected && evidence.degraded) return "DEGRADED";
  if (evidence.connected) return "CONNECTED";
  return a.authentication_ref || a.capabilities.length ? "CONFIGURED" : "UNKNOWN";
}

/** Budżet 0: płatny lub nieznany koszt = blokada, bez płatnego fallbacku. */
export function costAllowed(a: ProviderAdapter, budgetEur = 0): boolean {
  if (a.pricing_policy === "free") return true;
  if (a.pricing_policy === "unknown") return false;
  return budgetEur > 0 && (a.resource_limits.max_cost_eur ?? Infinity) <= budgetEur;
}

export interface RegistryExport {
  format: typeof PROVIDER_REGISTRY_FORMAT;
  format_version: typeof PROVIDER_REGISTRY_FORMAT_VERSION;
  providers: ProviderAdapter[];
}

export function exportRegistry(providers: ProviderAdapter[]): RegistryExport {
  const secrets = findSecretFields(providers);
  if (secrets.length) throw new Error(`eksport odrzucony, sekrety: ${secrets.join(",")}`);
  return { format: PROVIDER_REGISTRY_FORMAT, format_version: PROVIDER_REGISTRY_FORMAT_VERSION, providers };
}

export function importRegistry(raw: unknown): ProviderAdapter[] {
  const data = raw as RegistryExport;
  if (!data || data.format !== PROVIDER_REGISTRY_FORMAT) throw new Error("import: zły format");
  if (data.format_version !== PROVIDER_REGISTRY_FORMAT_VERSION) throw new Error("import: nieobsługiwana wersja");
  if (!Array.isArray(data.providers)) throw new Error("import: brak providers");
  const secrets = findSecretFields(data.providers);
  if (secrets.length) throw new Error(`import odrzucony, sekrety: ${secrets.join(",")}`);
  const ids = new Set<string>();
  for (const p of data.providers) {
    const v = validateProviderAdapter(p);
    if (!v.ok) throw new Error(`import ${p.provider_id}: ${v.errors.join("; ")}`);
    if (ids.has(p.provider_id)) throw new Error(`import: duplikat ${p.provider_id}`);
    ids.add(p.provider_id);
    // Import nigdy nie aktywuje ani nie weryfikuje dostawcy.
    p.enabled = false;
    if (p.verification_status === "verified-live") p.verification_status = "unverified";
    p.health_status = "UNKNOWN";
  }
  return data.providers;
}

// ---- Kontrakt sandboxa (rozszerzenie WorkspaceProvider, kompatybilny wstecz) ----
export type SandboxOp =
  | "create" | "start" | "exec" | "cancel" | "readFile" | "writeFile" | "listFiles"
  | "exposePort" | "checkpoint" | "restore" | "exportArtifacts" | "getMetrics"
  | "getStatus" | "stop" | "destroy";

export const SANDBOX_OPS: SandboxOp[] = [
  "create", "start", "exec", "cancel", "readFile", "writeFile", "listFiles",
  "exposePort", "checkpoint", "restore", "exportArtifacts", "getMetrics",
  "getStatus", "stop", "destroy",
];

export type SandboxResult<T> =
  | { status: "OK"; value: T }
  | { status: "UNSUPPORTED"; op: SandboxOp; provider_id: string }
  | { status: "BLOCKED"; op: SandboxOp; reason: string };

export const unsupported = (op: SandboxOp, provider_id: string): SandboxResult<never> =>
  ({ status: "UNSUPPORTED", op, provider_id });

export interface SandboxProvider {
  provider_id: string;
  supported_ops: SandboxOp[];
  create(spec: Record<string, unknown>): Promise<SandboxResult<{ workspace_id: string }>>;
  start(id: string): Promise<SandboxResult<void>>;
  exec(id: string, command: string): Promise<SandboxResult<{ exit_code: number; output: string }>>;
  cancel(id: string, processId: string): Promise<SandboxResult<void>>;
  readFile(id: string, path: string): Promise<SandboxResult<string>>;
  writeFile(id: string, path: string, content: string): Promise<SandboxResult<void>>;
  listFiles(id: string, path: string): Promise<SandboxResult<string[]>>;
  exposePort(id: string, port: number): Promise<SandboxResult<{ url: string }>>;
  checkpoint(id: string): Promise<SandboxResult<{ checkpoint_id: string; sha256: string }>>;
  restore(id: string, checkpointId: string): Promise<SandboxResult<void>>;
  exportArtifacts(id: string): Promise<SandboxResult<{ manifest: PortabilityManifest }>>;
  getMetrics(id: string): Promise<SandboxResult<Record<string, number>>>;
  getStatus(id: string): Promise<SandboxResult<ProviderStatus>>;
  stop(id: string): Promise<SandboxResult<void>>;
  destroy(id: string): Promise<SandboxResult<void>>;
}

/** Stary WorkspaceProvider (create/exec/writeFile/exposePort/stop) -> kontrakt REV2.
 *  Brakujące operacje zwracają UNSUPPORTED, nigdy symulację. */
export interface LegacyWorkspaceProvider {
  create(spec: Record<string, unknown>): Promise<{ workspace_id: string }>;
  exec(id: string, command: string): Promise<{ exit_code: number; output: string }>;
  writeFile(id: string, path: string, content: string): Promise<void>;
  exposePort(id: string, port: number): Promise<{ url: string }>;
  stop(id: string): Promise<void>;
}

export function adaptLegacyWorkspaceProvider(provider_id: string, legacy: LegacyWorkspaceProvider): SandboxProvider {
  const ok = async <T>(p: Promise<T>): Promise<SandboxResult<T>> => ({ status: "OK", value: await p });
  return {
    provider_id,
    supported_ops: ["create", "exec", "writeFile", "exposePort", "stop"],
    create: (s) => ok(legacy.create(s)),
    exec: (id, c) => ok(legacy.exec(id, c)),
    writeFile: (id, p, c) => ok(legacy.writeFile(id, p, c)),
    exposePort: (id, p) => ok(legacy.exposePort(id, p)),
    stop: (id) => ok(legacy.stop(id)),
    start: async () => unsupported("start", provider_id),
    cancel: async () => unsupported("cancel", provider_id),
    readFile: async () => unsupported("readFile", provider_id),
    listFiles: async () => unsupported("listFiles", provider_id),
    checkpoint: async () => unsupported("checkpoint", provider_id),
    restore: async () => unsupported("restore", provider_id),
    exportArtifacts: async () => unsupported("exportArtifacts", provider_id),
    getMetrics: async () => unsupported("getMetrics", provider_id),
    getStatus: async () => unsupported("getStatus", provider_id),
    destroy: async () => unsupported("destroy", provider_id),
  };
}

// ---- Manifest portability: tożsamość niezależna od dostawcy ----
export interface PortabilityManifest {
  format: "osa-workspace-portability";
  format_version: 1;
  workspace_id: string;
  agent_id: string;
  project_id: string;
  base_commit_sha: string;
  changes_patch_sha256: string;
  dependency_manifest: string[];
  allowed_context_refs: string[];
  checkpoint_ids: string[];
  execution_history_refs: string[];
  evidence_refs: string[];
  /** Snapshot pamięci procesu NIE jest przenośny między dostawcami. */
  process_snapshot_portable: false;
  requires_reverification: true;
}

export function validatePortabilityManifest(m: Partial<PortabilityManifest>): ValidationResult {
  const errors: string[] = [];
  for (const k of ["workspace_id", "agent_id", "project_id", "base_commit_sha", "changes_patch_sha256"] as const) {
    if (!m[k]) errors.push(`${k}: wymagane`);
  }
  if (m.process_snapshot_portable !== false) errors.push("process_snapshot_portable musi być false");
  if (m.requires_reverification !== true) errors.push("requires_reverification musi być true");
  const secrets = findSecretFields(m);
  if (secrets.length) errors.push(`sekrety w manifeście: ${secrets.join(",")}`);
  return { ok: errors.length === 0, errors };
}
