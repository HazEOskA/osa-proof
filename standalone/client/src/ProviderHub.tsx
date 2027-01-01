// Provider Hub (REV 2 etap D): dostawcy, routing, koszt 0 EUR.
// Sekrety wyłącznie server-side — UI trzyma tylko authentication_ref.
// Test połączenia: prawdziwy fetch do podanego endpointu albo uczciwe
// BLOCKED/UNKNOWN; zapis konfiguracji nie oznacza CONNECTED/VERIFIED.
import { durableSet } from "./durable-config";
import { useMemo, useState } from "react";
import { ArrowLeft, Ban, Download, Plus, RefreshCw, Upload } from "lucide-react";
import {
  PROVIDER_TYPES, deriveStatus, exportRegistry, importRegistry, validateProviderAdapter,
  type ProviderAdapter, type ProviderType,
} from "../../shared/provider-registry";
import {
  ROUTING_MODES, costSummary, emptyCostState, routeProvider, stopAllCostly,
  type CostState, type RoutingMode,
} from "../../shared/routing-cost";
import osaLogo from "./assets/order/osa-logo.webp";
import muralGuardian from "./assets/order/mural-guardian.webp";

const LS_KEY = "osa-provider-hub-v1";
const seed = (): ProviderAdapter[] => [
  { provider_id: "osa-local-docker", provider_type: "SANDBOX", version: "1.0.0", capabilities: ["exec", "readFile", "writeFile", "listFiles", "getStatus", "stop", "destroy"], authentication_ref: null, supported_runtimes: ["node22"], resource_limits: { ttl_seconds: 3600 }, isolation_level: "container", supported_regions: ["local"], data_policy: "local-only", pricing_policy: "free", health_status: "BLOCKED", verification_status: "unverified", enabled: true, priority: 1 },
  { provider_id: "osa-remote-worker", provider_type: "SANDBOX", version: "1.0.0", capabilities: ["exec", "cancel", "readFile", "writeFile", "listFiles", "checkpoint", "restore", "getMetrics", "getStatus", "stop", "destroy"], authentication_ref: "secret:remote-worker-token", supported_runtimes: ["node22"], resource_limits: { ttl_seconds: 3600 }, isolation_level: "process", supported_regions: ["local"], data_policy: "local-only", pricing_policy: "free", health_status: "UNKNOWN", verification_status: "unverified", enabled: true, priority: 2 },
  { provider_id: "e2b", provider_type: "SANDBOX", version: "0.0.0", capabilities: [], authentication_ref: null, supported_runtimes: [], resource_limits: {}, isolation_level: "microvm", supported_regions: [], data_policy: "external", pricing_policy: "unknown", health_status: "UNKNOWN", verification_status: "unverified", enabled: false, priority: 9 },
  { provider_id: "vercel-sandbox", provider_type: "SANDBOX", version: "0.0.0", capabilities: [], authentication_ref: null, supported_runtimes: [], resource_limits: {}, isolation_level: "microvm", supported_regions: [], data_policy: "external", pricing_policy: "unknown", health_status: "UNKNOWN", verification_status: "unverified", enabled: false, priority: 10 },
  { provider_id: "daytona", provider_type: "SANDBOX", version: "0.0.0", capabilities: [], authentication_ref: null, supported_runtimes: [], resource_limits: {}, isolation_level: "unknown", supported_regions: [], data_policy: "external", pricing_policy: "unknown", health_status: "UNKNOWN", verification_status: "unverified", enabled: false, priority: 11 },
];

interface HubState { providers: ProviderAdapter[]; mode: RoutingMode; cost: CostState; endpoints: Record<string, string>; lastTest: Record<string, string>; }
function load(): HubState {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) { const p = JSON.parse(raw); if (Array.isArray(p.providers)) return { mode: "AUTO", cost: emptyCostState(), endpoints: {}, lastTest: {}, ...p }; }
  } catch { /* świeży seed */ }
  return { providers: seed(), mode: "AUTO", cost: emptyCostState(), endpoints: {}, lastTest: {} };
}

const statusColor = (s: string) => s === "VERIFIED" || s === "CONNECTED" ? "#34d399" : s === "BLOCKED" ? "#f87171" : s === "DISABLED" ? "#9ca3af" : "#fbbf24";

export function ProviderHubScreen({ onBack }: { onBack: () => void }) {
  const [hub, setHubState] = useState<HubState>(load);
  const [notice, setNotice] = useState("");
  const [ioText, setIoText] = useState("");
  const [form, setForm] = useState({ provider_id: "", provider_type: "SANDBOX" as ProviderType, pricing_policy: "unknown" as ProviderAdapter["pricing_policy"], authentication_ref: "" });
  const save = (next: HubState) => { setHubState(next); try { durableSet(LS_KEY, JSON.stringify(next)); } catch { /* embedded bez storage */ } };
  const patchProvider = (id: string, patch: Partial<ProviderAdapter>) =>
    save({ ...hub, providers: hub.providers.map((p) => p.provider_id === id ? { ...p, ...patch } : p) });

  const decision = useMemo(() => routeProvider(hub.providers, hub.mode, {
    provider_type: "SANDBOX", budget_eur: 0,
    manual_provider_id: hub.providers.find((p) => p.enabled)?.provider_id,
    failover_provider_ids: hub.providers.filter((p) => p.enabled).map((p) => p.provider_id),
    custom_order: [...hub.providers].sort((a, b) => a.priority - b.priority).map((p) => p.provider_id),
  }), [hub.providers, hub.mode]);
  const cost = costSummary(hub.cost);

  async function testConnection(p: ProviderAdapter) {
    const endpoint = (hub.endpoints[p.provider_id] ?? "").trim();
    if (!endpoint) { setNotice(`${p.provider_id}: BLOCKED — brak endpointu do testu; konfiguracja ≠ połączenie.`); return; }
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 5000);
      const res = await fetch(endpoint, { signal: ctl.signal }); clearTimeout(t);
      const msg = `${new Date().toLocaleTimeString()} HTTP ${res.status}`;
      save({ ...hub, lastTest: { ...hub.lastTest, [p.provider_id]: msg }, providers: hub.providers.map((x) => x.provider_id === p.provider_id ? { ...x, health_status: res.ok ? "CONNECTED" : "DEGRADED" } : x) });
      setNotice(`${p.provider_id}: test połączenia ${msg}. CONNECTED ≠ VERIFIED LIVE.`);
    } catch {
      save({ ...hub, lastTest: { ...hub.lastTest, [p.provider_id]: "FAIL/BLOCKED" }, providers: hub.providers.map((x) => x.provider_id === p.provider_id ? { ...x, health_status: "BLOCKED" } : x) });
      setNotice(`${p.provider_id}: BLOCKED — endpoint nieosiągalny.`);
    }
  }

  function addProvider() {
    const candidate: ProviderAdapter = { provider_id: form.provider_id.trim(), provider_type: form.provider_type, version: "1.0.0", capabilities: [], authentication_ref: form.authentication_ref.trim() || null, supported_runtimes: [], resource_limits: {}, isolation_level: "unknown", supported_regions: [], data_policy: "external", pricing_policy: form.pricing_policy, health_status: "UNKNOWN", verification_status: "unverified", enabled: false, priority: 99 };
    const v = validateProviderAdapter(candidate);
    if (!v.ok) { setNotice(`Odrzucono: ${v.errors.join("; ")}`); return; }
    if (hub.providers.some((p) => p.provider_id === candidate.provider_id)) { setNotice("Duplikat provider_id."); return; }
    save({ ...hub, providers: [...hub.providers, candidate] });
    setNotice(`${candidate.provider_id} dodany jako DISABLED/UNKNOWN. Włącz i przetestuj, zanim routing go użyje.`);
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-28">
      <button onClick={onBack} className="mb-3 flex min-h-12 items-center gap-2 text-sm font-bold"><ArrowLeft size={20} /> Wróć</button>
      <section className="relative overflow-hidden rounded-3xl border border-white/10">
        <img src={muralGuardian} alt="" className="absolute inset-0 h-full w-full object-cover opacity-35" />
        <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(0,0,0,.82), rgba(0,0,0,.96))" }} />
        <div className="relative p-5">
          <div className="flex items-center gap-3">
            <img src={osaLogo} alt="OSA" className="h-12 w-12 object-contain" />
            <div>
              <p className="mono text-[11px] tracking-[.25em] text-red-400">ZAKON / PROVIDER HUB</p>
              <h1 className="text-2xl font-extrabold text-white">Dostawcy i routing</h1>
            </div>
          </div>
          <p className="mt-3 text-sm text-zinc-200">Budżet dodatkowy <b>0 EUR</b>. Płatny i nieznany koszt = blokada, bez płatnego fallbacku. Sekrety tylko server-side — tu wyłącznie referencja. Zapis ≠ CONNECTED ≠ VERIFIED.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {ROUTING_MODES.map((m) => (
              <button key={m} onClick={() => save({ ...hub, mode: m })} className="min-h-11 rounded-full px-3 text-xs font-bold"
                style={{ background: hub.mode === m ? "#dc2626" : "rgba(0,0,0,.6)", color: "#fff", border: "1px solid rgba(255,255,255,.35)" }}>{m}</button>
            ))}
          </div>
          <p className="mt-3 rounded-2xl bg-black/60 p-3 text-sm text-zinc-100">
            Routing SANDBOX ({hub.mode}): <b>{decision.status}</b>{decision.provider_id ? ` → ${decision.provider_id}` : ""} — {decision.reason}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-zinc-100">
            <span className="rounded-full bg-black/60 px-3 py-2">Rezerwacje: {cost.reservations} · {cost.reserved_eur.toFixed(2)} EUR</span>
            <button onClick={() => { save({ ...hub, cost: stopAllCostly(hub.cost) }); setNotice("STOP ALL kosztowe aktywne: nowe operacje płatne zablokowane."); }}
              className="flex min-h-11 items-center gap-2 rounded-full bg-red-700 px-3 font-bold text-white"><Ban size={16} /> STOP ALL kosztowe</button>
          </div>
          <p className="mt-2 text-xs text-zinc-300">{cost.note}</p>
        </div>
      </section>

      {notice && <p className="mt-3 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-3 text-sm">{notice}</p>}

      <h2 className="mt-6 text-lg font-extrabold">Dostawcy</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {[...hub.providers].sort((a, b) => a.priority - b.priority).map((p) => {
          const status = deriveStatus(p, { connected: p.health_status === "CONNECTED", degraded: p.health_status === "DEGRADED", blocked: p.health_status === "BLOCKED" });
          return (
            <article key={p.provider_id} className="rounded-3xl border border-white/10 bg-zinc-950/80 p-4">
              <div className="flex items-start justify-between gap-2">
                <div><h3 className="font-extrabold">{p.provider_id}</h3><p className="mono text-[11px] text-zinc-400">{p.provider_type} · priorytet {p.priority} · {p.pricing_policy} · izolacja {p.isolation_level}</p></div>
                <span className="mono rounded-full px-2 py-1 text-[10px] font-bold" style={{ color: statusColor(status), border: `1px solid ${statusColor(status)}` }}>{status}</span>
              </div>
              <p className="mt-2 text-xs text-zinc-400">Capabilities: {p.capabilities.join(", ") || "brak deklaracji"}<br />Sekret: {p.authentication_ref ? `referencja ${p.authentication_ref} (server-side)` : "brak"}<br />Ostatni test: {hub.lastTest[p.provider_id] ?? "brak — UNKNOWN"}</p>
              <input value={hub.endpoints[p.provider_id] ?? ""} onChange={(e) => save({ ...hub, endpoints: { ...hub.endpoints, [p.provider_id]: e.target.value } })}
                placeholder="Endpoint testu (opcjonalnie, bez klucza)" className="mt-3 min-h-11 w-full rounded-xl bg-black px-3 text-sm outline-none ring-1 ring-white/15" />
              <div className="mt-3 flex flex-wrap gap-2">
                <button onClick={() => patchProvider(p.provider_id, { enabled: !p.enabled })} className="min-h-11 rounded-full bg-zinc-800 px-3 text-xs font-bold text-white">{p.enabled ? "Wyłącz" : "Włącz"}</button>
                <button onClick={() => void testConnection(p)} className="flex min-h-11 items-center gap-1 rounded-full bg-zinc-800 px-3 text-xs font-bold text-white"><RefreshCw size={14} /> Test połączenia</button>
                <button onClick={() => patchProvider(p.provider_id, { priority: Math.max(1, p.priority - 1) })} className="min-h-11 rounded-full bg-zinc-800 px-3 text-xs font-bold text-white">Priorytet ↑</button>
                <button onClick={() => patchProvider(p.provider_id, { priority: p.priority + 1 })} className="min-h-11 rounded-full bg-zinc-800 px-3 text-xs font-bold text-white">Priorytet ↓</button>
              </div>
            </article>
          );
        })}
      </div>

      <h2 className="mt-6 text-lg font-extrabold">Dodaj dostawcę</h2>
      <div className="mt-3 grid gap-2 rounded-3xl border border-white/10 bg-zinc-950/80 p-4 sm:grid-cols-2">
        <input value={form.provider_id} onChange={(e) => setForm({ ...form, provider_id: e.target.value })} placeholder="provider_id (slug)" className="min-h-11 rounded-xl bg-black px-3 text-sm ring-1 ring-white/15" />
        <select value={form.provider_type} onChange={(e) => setForm({ ...form, provider_type: e.target.value as ProviderType })} className="min-h-11 rounded-xl bg-black px-3 text-sm ring-1 ring-white/15">
          {PROVIDER_TYPES.map((t) => <option key={t}>{t}</option>)}
        </select>
        <select value={form.pricing_policy} onChange={(e) => setForm({ ...form, pricing_policy: e.target.value as ProviderAdapter["pricing_policy"] })} className="min-h-11 rounded-xl bg-black px-3 text-sm ring-1 ring-white/15">
          <option value="unknown">koszt: unknown (blokada)</option><option value="free">koszt: free</option><option value="paid">koszt: paid</option>
        </select>
        <input value={form.authentication_ref} onChange={(e) => setForm({ ...form, authentication_ref: e.target.value })} placeholder="authentication_ref (nie klucz!)" className="min-h-11 rounded-xl bg-black px-3 text-sm ring-1 ring-white/15" />
        <button onClick={addProvider} className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-red-700 px-4 font-bold text-white sm:col-span-2"><Plus size={16} /> Dodaj jako DISABLED</button>
      </div>

      <h2 className="mt-6 text-lg font-extrabold">Eksport / import bez sekretów</h2>
      <textarea value={ioText} onChange={(e) => setIoText(e.target.value)} rows={6} placeholder="JSON rejestru dostawców (bez kluczy)"
        className="mt-3 w-full rounded-2xl bg-black p-3 mono text-xs ring-1 ring-white/15" />
      <div className="mt-2 flex flex-wrap gap-2">
        <button onClick={() => { try { setIoText(JSON.stringify(exportRegistry(hub.providers), null, 2)); setNotice("Eksport gotowy, bez sekretów."); } catch (e) { setNotice(String(e)); } }}
          className="flex min-h-11 items-center gap-2 rounded-full bg-zinc-800 px-4 font-bold text-white"><Download size={16} /> Eksport</button>
        <button onClick={() => { try { const providers = importRegistry(JSON.parse(ioText)); save({ ...hub, providers }); setNotice("Import OK: dostawcy DISABLED/UNKNOWN, import nie aktywuje ani nie weryfikuje."); } catch (e) { setNotice(`Import odrzucony: ${e instanceof Error ? e.message : e}`); } }}
          className="flex min-h-11 items-center gap-2 rounded-full bg-zinc-800 px-4 font-bold text-white"><Upload size={16} /> Import</button>
      </div>
    </div>
  );
}
