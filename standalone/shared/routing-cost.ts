// OSA CodeSpace REV 2 etap D — Routing Engine + Cost Control (shared, pure).
// CLAIM ≠ PROOF: routing nie omija ACL, Human Gate ani budżetu; brak
// płatnego fallbacku; nieznany koszt = blokada; alert budżetowy NIE jest
// gwarancją zatrzymania naliczania (rozliczenia dostawcy mogą się spóźniać).
import { costAllowed, type IsolationLevel, type ProviderAdapter, type ProviderType } from "./provider-registry";

export type RoutingMode = "LOCAL_ONLY" | "FREE_ONLY" | "MANUAL" | "AUTO" | "FAILOVER" | "SECURE" | "CUSTOM";
export const ROUTING_MODES: RoutingMode[] = ["LOCAL_ONLY", "FREE_ONLY", "MANUAL", "AUTO", "FAILOVER", "SECURE", "CUSTOM"];

const ISOLATION_RANK: Record<IsolationLevel, number> = { unknown: 0, none: 0, process: 1, host: 1, container: 2, microvm: 3 };

export interface RoutingRequest {
  provider_type: ProviderType;
  required_capabilities?: string[];
  /** ACL: jeśli podane, tylko ci dostawcy są dozwoleni. Routing nie rozszerza ACL. */
  acl_allowed_provider_ids?: string[];
  requires_human_gate?: boolean;
  human_gate_approved?: boolean;
  budget_eur?: number;
  manual_provider_id?: string;
  /** FAILOVER: tylko wcześniej autoryzowani dostawcy, w tej kolejności. */
  failover_provider_ids?: string[];
  /** CUSTOM: kolejność preferencji użytkownika. */
  custom_order?: string[];
  min_isolation?: IsolationLevel;
  /** Id dostawców uznanych za lokalne/własne; domyślnie region "local". */
  local_provider_ids?: string[];
}

export interface RoutingDecision {
  status: "ROUTED" | "BLOCKED";
  mode: RoutingMode;
  provider_id: string | null;
  reason: string;
  rejected: { provider_id: string; reason: string }[];
}

const isLocal = (a: ProviderAdapter, req: RoutingRequest) =>
  req.local_provider_ids ? req.local_provider_ids.includes(a.provider_id)
    : a.supported_regions.includes("local") || a.data_policy === "local-only";

function eligibility(a: ProviderAdapter, req: RoutingRequest, mode: RoutingMode): string | null {
  if (!a.enabled) return "DISABLED";
  if (a.provider_type !== req.provider_type) return "inny typ dostawcy";
  if (req.acl_allowed_provider_ids && !req.acl_allowed_provider_ids.includes(a.provider_id)) return "poza ACL";
  for (const c of req.required_capabilities ?? []) if (!a.capabilities.includes(c)) return `brak capability ${c}`;
  if (a.health_status === "BLOCKED") return "status BLOCKED";
  // v51: AUTO nie claimuje ROUTED dla unverified / health UNKNOWN —
  // taki dostawca jest kandydatem GATED/UNKNOWN do weryfikacji,
  // nie trasą. Ręczny wybór (MANUAL) zostaje decyzją człowieka.
  if (mode === "AUTO" && (a.verification_status !== "verified-live" || a.health_status === "UNKNOWN"))
    return `AUTO: kandydat GATED/UNKNOWN (verification=${a.verification_status}, health=${a.health_status}) — nie ROUTED bez weryfikacji`;
  const budget = req.budget_eur ?? 0;
  if (mode === "FREE_ONLY" && a.pricing_policy !== "free") return "FREE_ONLY: koszt niepotwierdzony jako free";
  if (!costAllowed(a, budget)) return a.pricing_policy === "unknown" ? "nieznany koszt = blokada" : "płatny poza budżetem (brak płatnego fallbacku)";
  if (mode === "LOCAL_ONLY" && !isLocal(a, req)) return "LOCAL_ONLY: dostawca nielokalny";
  if (mode === "SECURE" && ISOLATION_RANK[a.isolation_level] < ISOLATION_RANK[req.min_isolation ?? "container"])
    return `SECURE: izolacja ${a.isolation_level} poniżej wymaganej`;
  if (req.min_isolation && mode !== "SECURE" && ISOLATION_RANK[a.isolation_level] < ISOLATION_RANK[req.min_isolation])
    return "izolacja poniżej minimum";
  return null;
}

export function routeProvider(providers: ProviderAdapter[], mode: RoutingMode, req: RoutingRequest): RoutingDecision {
  const rejected: RoutingDecision["rejected"] = [];
  if (req.requires_human_gate && !req.human_gate_approved)
    return { status: "BLOCKED", mode, provider_id: null, reason: "Human Gate niezatwierdzony — routing nie omija bramki", rejected };
  const eligible: ProviderAdapter[] = [];
  for (const a of providers) {
    const why = eligibility(a, req, mode);
    if (why) rejected.push({ provider_id: a.provider_id, reason: why }); else eligible.push(a);
  }
  const byId = new Map(eligible.map((a) => [a.provider_id, a]));
  const pick = (a: ProviderAdapter | undefined, reason: string): RoutingDecision =>
    a ? { status: "ROUTED", mode, provider_id: a.provider_id, reason, rejected }
      : { status: "BLOCKED", mode, provider_id: null, reason, rejected };
  const sorted = [...eligible].sort((x, y) =>
    x.priority - y.priority
    || Number(y.verification_status === "verified-live") - Number(x.verification_status === "verified-live")
    || Number(y.pricing_policy === "free") - Number(x.pricing_policy === "free")
    || ISOLATION_RANK[y.isolation_level] - ISOLATION_RANK[x.isolation_level]);
  switch (mode) {
    case "MANUAL":
      if (!req.manual_provider_id) return pick(undefined, "MANUAL: nie wybrano dostawcy");
      return pick(byId.get(req.manual_provider_id), byId.has(req.manual_provider_id) ? "wybór ręczny użytkownika" : "MANUAL: wybrany dostawca niedozwolony/niedostępny (ACL/gate/budżet/status)");
    case "FAILOVER": {
      const order = req.failover_provider_ids ?? [];
      if (!order.length) return pick(undefined, "FAILOVER: brak wcześniej autoryzowanej listy");
      for (const id of order) if (byId.has(id)) return pick(byId.get(id), "pierwszy dostępny z autoryzowanej listy failover");
      return pick(undefined, "FAILOVER: żaden autoryzowany dostawca dostępny — bez fallbacku poza listą");
    }
    case "CUSTOM": {
      for (const id of req.custom_order ?? []) if (byId.has(id)) return pick(byId.get(id), "kolejność CUSTOM użytkownika");
      return pick(sorted[0], sorted.length ? "CUSTOM: spoza listy preferencji, najlepszy dozwolony" : "brak dozwolonego dostawcy");
    }
    default:
      return pick(sorted[0], sorted.length ? `${mode}: priorytet/weryfikacja/koszt/izolacja` : "brak dozwolonego dostawcy");
  }
}

/** Zmiana dostawcy w trakcie operacji: nieidempotentna bez znanego stanu = zakaz. */
export function canSwitchProvider(op: { idempotent: boolean; state_known: boolean; state?: "not-started" | "running" | "completed" | "failed" }): { allowed: boolean; reason: string } {
  if (op.idempotent) return { allowed: true, reason: "operacja idempotentna" };
  if (!op.state_known) return { allowed: false, reason: "nieidempotentna operacja, stan nieznany — najpierw sprawdź rzeczywisty stan" };
  if (op.state === "running") return { allowed: false, reason: "operacja w toku — STOP/anulowanie przed przełączeniem" };
  return { allowed: true, reason: `stan znany: ${op.state}` };
}

// ---- Cost Control: budżet domyślnie 0 EUR ----
export interface CostLimits { per_agent_eur?: number; per_project_eur?: number; per_mission_eur?: number; per_provider_eur?: number; }
export interface CostReservation {
  id: string; agent_id: string; project_id: string; mission_id: string; provider_id: string;
  reserved_eur: number; actual_eur: number | null; state: "reserved" | "settled" | "released";
}
export interface CostState { limits: CostLimits; reservations: CostReservation[]; stop_all_costly: boolean; }
export const emptyCostState = (limits: CostLimits = {}): CostState => ({ limits, reservations: [], stop_all_costly: false });

const spent = (s: CostState, f: (r: CostReservation) => boolean) =>
  s.reservations.filter((r) => r.state !== "released" && f(r))
    .reduce((sum, r) => sum + (r.actual_eur ?? r.reserved_eur), 0);

export function reserveCost(s: CostState, r: Omit<CostReservation, "actual_eur" | "state"> & { estimated_cost_eur: number | null }):
  { ok: boolean; reason: string; state: CostState; alert_is_guarantee: false } {
  const no = (reason: string) => ({ ok: false, reason, state: s, alert_is_guarantee: false as const });
  if (r.estimated_cost_eur === null) return no("nieznany koszt = blokada nowej operacji");
  if (r.estimated_cost_eur <= 0) return { ok: true, reason: "operacja free, bez rezerwacji", state: s, alert_is_guarantee: false };
  if (s.stop_all_costly) return no("STOP ALL: nowe operacje kosztowe zatrzymane");
  const scopes: [string, number | undefined, (x: CostReservation) => boolean][] = [
    ["agent", s.limits.per_agent_eur, (x) => x.agent_id === r.agent_id],
    ["projekt", s.limits.per_project_eur, (x) => x.project_id === r.project_id],
    ["misja", s.limits.per_mission_eur, (x) => x.mission_id === r.mission_id],
    ["dostawca", s.limits.per_provider_eur, (x) => x.provider_id === r.provider_id],
  ];
  for (const [name, limit, f] of scopes) {
    const cap = limit ?? 0; // brak limitu = budżet 0, nie nieskończoność
    if (spent(s, f) + r.estimated_cost_eur > cap) return no(`limit ${name}: ${cap} EUR (brak płatnego fallbacku)`);
  }
  const reservation: CostReservation = { id: r.id, agent_id: r.agent_id, project_id: r.project_id, mission_id: r.mission_id, provider_id: r.provider_id, reserved_eur: r.estimated_cost_eur, actual_eur: null, state: "reserved" };
  return { ok: true, reason: "budżet zarezerwowany przed operacją płatną", state: { ...s, reservations: [...s.reservations, reservation] }, alert_is_guarantee: false };
}

export function settleCost(s: CostState, id: string, actualEur: number): CostState {
  return { ...s, reservations: s.reservations.map((r) => r.id === id ? { ...r, actual_eur: actualEur, state: "settled" as const } : r) };
}
export const stopAllCostly = (s: CostState): CostState => ({ ...s, stop_all_costly: true });
export const costSummary = (s: CostState) => ({
  reserved_eur: spent(s, () => true),
  reservations: s.reservations.length,
  stop_all_costly: s.stop_all_costly,
  note: "Alert/limit to kontrola po naszej stronie, nie gwarancja zatrzymania naliczania u dostawcy; rozliczenia mogą się spóźniać.",
});
