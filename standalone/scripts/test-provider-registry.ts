// OSA CodeSpace REV2 etap B — testy Provider Registry + kontrakt sandboxa.
// Run: bun scripts/test-provider-registry.ts
import {
  adaptLegacyWorkspaceProvider, costAllowed, deriveStatus, exportRegistry,
  importRegistry, PROVIDER_TYPES, SANDBOX_OPS, validatePortabilityManifest,
  validateProviderAdapter, type ProviderAdapter,
} from "../shared/provider-registry";

let pass = 0, fail = 0;
function assert(c: unknown, m: string) { if (!c) throw new Error(m); }
async function check(id: string, fn: () => Promise<string> | string) {
  try { console.log(`PASS ${id} ${await fn()}`); pass++; }
  catch (e) { console.log(`FAIL ${id} ${e instanceof Error ? e.message : e}`); fail++; }
}
const base = (over: Partial<ProviderAdapter> = {}): ProviderAdapter => ({
  provider_id: "osa-local-docker", provider_type: "SANDBOX", version: "1.0.0",
  capabilities: ["exec", "checkpoint"], authentication_ref: null,
  supported_runtimes: ["node22"], resource_limits: { ttl_seconds: 3600 },
  isolation_level: "container", supported_regions: ["local"],
  data_policy: "local-only", pricing_policy: "free",
  health_status: "UNKNOWN", verification_status: "unverified",
  enabled: true, priority: 1, ...over,
});

await check("P01", () => { assert(PROVIDER_TYPES.length === 11, "11 typów"); return "11 typów REV2"; });
await check("P02", () => { assert(validateProviderAdapter(base()).ok, "valid"); return "deklaracja adaptera valid"; });
await check("P03", () => {
  const bad = validateProviderAdapter(base({ provider_type: "NOPE" as never }));
  assert(!bad.ok, "typ odrzucony"); return "nieznany typ odrzucony";
});
await check("P04", () => {
  const s = validateProviderAdapter({ ...base(), api_key: "x" } as never);
  assert(!s.ok, "sekret odrzucony"); return "sekret w deklaracji odrzucony";
});
await check("P05", () => {
  assert(deriveStatus(base(), {}) === "CONFIGURED", "configured");
  assert(deriveStatus(base({ enabled: false }), { connected: true }) === "DISABLED", "disabled");
  assert(deriveStatus(base(), { verifiedLive: true }) !== "VERIFIED", "mock != verified");
  return "statusy uczciwe, mock != VERIFIED";
});
await check("P06", () => {
  assert(costAllowed(base(), 0), "free ok");
  assert(!costAllowed(base({ pricing_policy: "unknown" }), 0), "unknown blokada");
  assert(!costAllowed(base({ pricing_policy: "paid" }), 0), "paid blokada przy 0 EUR");
  return "budżet 0: paid/unknown zablokowane";
});
await check("P07", () => {
  const exp = exportRegistry([base()]);
  const imp = importRegistry(JSON.parse(JSON.stringify(exp)));
  assert(imp[0].enabled === false && imp[0].health_status === "UNKNOWN", "import nie aktywuje");
  return "eksport/import bez sekretów, import nie aktywuje";
});
await check("P08", () => {
  let threw = false;
  try { importRegistry({ format: "osa-provider-registry", format_version: 1, providers: [{ ...base(), token: "x" }] }); }
  catch { threw = true; }
  assert(threw, "import sekretu odrzucony"); return "import z sekretem odrzucony";
});
await check("P09", async () => {
  const legacy = adaptLegacyWorkspaceProvider("legacy", {
    create: async () => ({ workspace_id: "w1" }),
    exec: async () => ({ exit_code: 0, output: "ok" }),
    writeFile: async () => {}, exposePort: async () => ({ url: "http://x" }), stop: async () => {},
  });
  assert((await legacy.exec("w1", "true")).status === "OK", "exec ok");
  assert((await legacy.checkpoint("w1")).status === "UNSUPPORTED", "checkpoint unsupported");
  assert(legacy.supported_ops.length === 5 && SANDBOX_OPS.length === 15, "ops");
  return "WorkspaceProvider kompatybilny, brakujące = UNSUPPORTED";
});
await check("P10", () => {
  const m = {
    format: "osa-workspace-portability" as const, format_version: 1 as const,
    workspace_id: "w1", agent_id: "a1", project_id: "p1", base_commit_sha: "abc",
    changes_patch_sha256: "def", dependency_manifest: ["bun.lock"],
    allowed_context_refs: [], checkpoint_ids: [], execution_history_refs: [],
    evidence_refs: [], process_snapshot_portable: false as const, requires_reverification: true as const,
  };
  assert(validatePortabilityManifest(m).ok, "manifest ok");
  assert(!validatePortabilityManifest({ ...m, process_snapshot_portable: true as never }).ok, "snapshot odrzucony");
  return "manifest portability, snapshot procesu nieprzenośny";
});

console.log(`\nProvider Registry: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
