// REV 2 etap D — testy Routing Engine + Cost Control + Hub (logika).
// Run: bun scripts/test-routing-cost.ts
import type { ProviderAdapter } from "../shared/provider-registry";
import { exportRegistry, importRegistry } from "../shared/provider-registry";
import { canSwitchProvider, emptyCostState, reserveCost, routeProvider, settleCost, stopAllCostly } from "../shared/routing-cost";

let pass = 0, fail = 0;
function assert(c: unknown, m: string) { if (!c) throw new Error(m); }
async function check(id: string, fn: () => string) {
  try { console.log(`PASS ${id} ${fn()}`); pass++; }
  catch (e) { console.log(`FAIL ${id} ${e instanceof Error ? e.message : e}`); fail++; }
}
const base = (over: Partial<ProviderAdapter> = {}): ProviderAdapter => ({
  provider_id: "osa-remote-worker", provider_type: "SANDBOX", version: "1.0.0",
  capabilities: ["exec"], authentication_ref: null, supported_runtimes: ["node22"],
  resource_limits: {}, isolation_level: "process", supported_regions: ["local"],
  data_policy: "local-only", pricing_policy: "free", health_status: "UNKNOWN",
  verification_status: "unverified", enabled: true, priority: 2, ...over,
});
const docker = base({ provider_id: "osa-local-docker", isolation_level: "container", priority: 1, health_status: "BLOCKED" });
const e2b = base({ provider_id: "e2b", pricing_policy: "unknown", supported_regions: ["eu"], data_policy: "external", isolation_level: "microvm", priority: 0 });
const paid = base({ provider_id: "paid-sbx", pricing_policy: "paid", supported_regions: ["eu"], data_policy: "external", priority: 0 });
const all = [docker, base(), e2b, paid];

await check("D01", () => { const d = routeProvider(all, "AUTO", { provider_type: "SANDBOX" }); assert(d.status === "BLOCKED" && d.provider_id === null, JSON.stringify(d)); assert(d.rejected.some((r) => r.provider_id === "osa-remote-worker" && r.reason.includes("GATED/UNKNOWN")), JSON.stringify(d.rejected)); return "AUTO: unverified/health UNKNOWN = kandydat GATED/UNKNOWN, nie ROUTED (v51)"; });
await check("D02", () => { const d = routeProvider(all, "LOCAL_ONLY", { provider_type: "SANDBOX" }); assert(d.provider_id === "osa-remote-worker", d.reason); return "LOCAL_ONLY tylko własny/lokalny"; });
await check("D03", () => { const d = routeProvider([e2b, paid], "FREE_ONLY", { provider_type: "SANDBOX" }); assert(d.status === "BLOCKED", d.reason); return "FREE_ONLY blokuje unknown/paid, brak płatnego fallbacku"; });
await check("D04", () => { const d = routeProvider(all, "MANUAL", { provider_type: "SANDBOX", manual_provider_id: "e2b" }); assert(d.status === "BLOCKED", d.reason); return "MANUAL nie omija budżetu/nieznanego kosztu"; });
await check("D05", () => { const d = routeProvider(all, "AUTO", { provider_type: "SANDBOX", acl_allowed_provider_ids: ["e2b"] }); assert(d.status === "BLOCKED", d.reason); return "ACL nie jest rozszerzane przez routing"; });
await check("D06", () => { const d = routeProvider(all, "AUTO", { provider_type: "SANDBOX", requires_human_gate: true, human_gate_approved: false }); assert(d.status === "BLOCKED" && d.reason.includes("Human Gate"), d.reason); return "Human Gate wymagany przed routingiem"; });
await check("D07", () => { const d = routeProvider(all, "FAILOVER", { provider_type: "SANDBOX", failover_provider_ids: ["e2b", "osa-remote-worker"] }); assert(d.provider_id === "osa-remote-worker", d.reason); const d2 = routeProvider(all, "FAILOVER", { provider_type: "SANDBOX", failover_provider_ids: ["e2b"] }); assert(d2.status === "BLOCKED", d2.reason); return "FAILOVER tylko autoryzowana lista"; });
await check("D08", () => { const okDocker = { ...docker, health_status: "UNKNOWN" as const }; const d = routeProvider([base(), okDocker], "SECURE", { provider_type: "SANDBOX", min_isolation: "container" }); assert(d.provider_id === "osa-local-docker", d.reason); return "SECURE wymaga izolacji container+"; });
await check("D09", () => { const d = routeProvider(all, "CUSTOM", { provider_type: "SANDBOX", custom_order: ["paid-sbx", "osa-remote-worker"] }); assert(d.provider_id === "osa-remote-worker", d.reason); return "CUSTOM respektuje kolejność w granicach budżetu"; });
await check("D10", () => { assert(!canSwitchProvider({ idempotent: false, state_known: false }).allowed, "switch zakaz"); assert(canSwitchProvider({ idempotent: true, state_known: false }).allowed, "idempotent ok"); assert(!canSwitchProvider({ idempotent: false, state_known: true, state: "running" }).allowed, "running zakaz"); return "brak zmiany dostawcy w nieidempotentnej operacji bez stanu"; });
await check("D11", () => { const s = emptyCostState(); const r = reserveCost(s, { id: "r1", agent_id: "ghost", project_id: "p", mission_id: "m", provider_id: "e2b", reserved_eur: 0, estimated_cost_eur: null }); assert(!r.ok, r.reason); return "nieznany koszt = blokada"; });
await check("D12", () => { const s = emptyCostState(); const r = reserveCost(s, { id: "r1", agent_id: "ghost", project_id: "p", mission_id: "m", provider_id: "paid-sbx", reserved_eur: 1, estimated_cost_eur: 1 }); assert(!r.ok, r.reason); return "budżet 0: płatna operacja bez limitu zablokowana"; });
await check("D13", () => { let s = emptyCostState({ per_agent_eur: 5, per_project_eur: 5, per_mission_eur: 5, per_provider_eur: 5 }); const r = reserveCost(s, { id: "r1", agent_id: "ghost", project_id: "p", mission_id: "m", provider_id: "paid-sbx", reserved_eur: 3, estimated_cost_eur: 3 }); assert(r.ok, r.reason); s = settleCost(r.state, "r1", 2.5); const r2 = reserveCost(s, { id: "r2", agent_id: "ghost", project_id: "p", mission_id: "m", provider_id: "paid-sbx", reserved_eur: 3, estimated_cost_eur: 3 }); assert(!r2.ok, r2.reason); return "rezerwacja przed płatną + limity per scope + settle actual"; });
await check("D14", () => { const s = stopAllCostly(emptyCostState({ per_agent_eur: 99, per_project_eur: 99, per_mission_eur: 99, per_provider_eur: 99 })); const r = reserveCost(s, { id: "r1", agent_id: "g", project_id: "p", mission_id: "m", provider_id: "x", reserved_eur: 1, estimated_cost_eur: 1 }); assert(!r.ok && r.alert_is_guarantee === false, r.reason); return "STOP ALL kosztowe; alert nie jest gwarancją"; });
await check("D15", () => { const exp = exportRegistry(all); const imp = importRegistry(JSON.parse(JSON.stringify(exp))); assert(imp.every((p) => !p.enabled && p.health_status === "UNKNOWN"), "import hub nie aktywuje"); let threw = false; try { importRegistry({ ...exp, providers: [{ ...all[0], api_key: "x" }] }); } catch { threw = true; } assert(threw, "sekret odrzucony"); return "Hub eksport/import bez sekretów, import nie aktywuje"; });

console.log(`\nRouting/Cost/Hub: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
