// KARCZMA / THE TAVERN v1 — projekcja sesji agentów z runtime.
//
// CLAIM ≠ PROOF: stan karty wynika WYŁĄCZNIE z danych runtime, które
// klient już ma (fleet z getState, status MCP, łańcuch receiptów,
// powiadomienia). Sesje CLI żyją w rejestrze Karczmy
// (tavernListSessions/tavernPollEvents, sekcja w Tavern.tsx) i NIE są
// wiązane z kartami Zakonu bez dowodu powiązania agent_id, więc na
// karcie Zakonu sesja/misja/workspace bez źródła = UNKNOWN —
// nigdy wymyślone THINKING/EXECUTING z animacji ani z szablonu DNA.
// Szablon Zakonu (order/templates) daje tożsamość i capabilities,
// nie status wykonania. Animacja nigdy nie jest statusem.

import type { ApiResponse } from "../api";
import type { api } from "../api";
import { ORDER_TEMPLATES } from "../order/templates";
import type { AgentDNA } from "../../../shared/agent-dna";
import type { TavernActivityState } from "../../../shared/tavern-session";

export type TavernState = ApiResponse<typeof api, "getState">;
export type FleetAgent = TavernState["fleet"]["agents"][number];

/** Stany z kontraktu shared/tavern-session; v1 osiąga tylko te z dowodem runtime. */
export type AgentRuntimeState = TavernActivityState;

export interface TavernAgentCard {
  /** template_id Zakonu albo `fleet-<id>` dla agenta bez szablonu. */
  key: string;
  dna: AgentDNA | null;
  name: string;
  role: string;
  kind: string;
  /** Oryginalna karta Zakonu (assets/order) albo null = pusty slot. */
  assetKey: string | null;
  state: AgentRuntimeState;
  /** Skąd stan — dowód runtime, nie deklaracja. */
  stateSource: string;
  model: string;
  provider: string;
  connection: string;
  session: string;
  mission: string;
  workspace: string;
  lastActivity: string;
  capabilities: string[];
  executor: string;
  evidence: string;
  fleetId: number | null;
  active: boolean;
}

export const UNKNOWN = "UNKNOWN";

const providerLabel = (a: FleetAgent): string => {
  if (a.connection === "builtin") return "OSA Proof (wbudowany)";
  if (a.connection === "webhook") return a.webhookUrl.trim() ? "webhook własnego agenta" : UNKNOWN;
  // openai-compatible: host endpointu to provider; sam URL z fleet,
  // bez sekretu (klucz nigdy nie opuszcza serwera, apiKeySet to boolean).
  try {
    return a.baseUrl.trim() ? new URL(a.baseUrl).host : UNKNOWN;
  } catch {
    return UNKNOWN;
  }
};

/**
 * Stan agenta fleet z dowodu połączenia:
 * working (test/odpowiedź OK) = IDLE — połączony, ale bez rejestru sesji
 * nie wiemy, czy akurat myśli/wykonuje, więc nie udajemy THINKING.
 * fail = ERROR, unverified = UNKNOWN (brak testu to nie OFFLINE).
 */
export function fleetAgentState(a: FleetAgent): { state: AgentRuntimeState; source: string } {
  const when = a.statusCheckedAt ? ` · sprawdzono ${a.statusCheckedAt}` : "";
  if (a.status === "working")
    return { state: "IDLE", source: `fleet: test połączenia OK${when}; aktywność sesji CLI tylko z rejestru Karczmy` };
  if (a.status === "fail")
    return { state: "ERROR", source: `fleet: test połączenia FAIL${a.statusDetail ? ` — ${a.statusDetail}` : ""}${when}` };
  return { state: "UNKNOWN", source: "fleet: brak testu połączenia (unverified) — zrób Test w Settings → Fleet" };
}

const matchFleet = (dna: AgentDNA, agents: FleetAgent[]): FleetAgent | null => {
  const wanted = dna.name.toLowerCase();
  return (
    agents.find((a) => a.name.trim().toLowerCase() === wanted) ??
    // Aktywny agent fleet jest wykonawcą czatu OSA — jedyne uczciwe
    // powiązanie szablonu OSA z runtime bez rejestru sesji.
    (dna.template_id === "osa" ? (agents.find((a) => a.active) ?? null) : null)
  );
};

/**
 * Karty Karczmy: 11 postaci Zakonu (oryginalne maskotki) + agenci fleet
 * bez szablonu. Usługi gated (Sandbox, NeurOSA MCP bez konfiguracji)
 * pokazują BLOCKED z executor_availability/MCP, nie fake-PASS.
 */
export function buildTavernCards(data: TavernState): TavernAgentCard[] {
  const agents = data.fleet.agents;
  const matched = new Set<number>();
  const lastReceipt = data.receipts[0];

  const cards: TavernAgentCard[] = ORDER_TEMPLATES.map((dna) => {
    const fleet = matchFleet(dna, agents);
    if (fleet) matched.add(fleet.id);

    let state: AgentRuntimeState = UNKNOWN;
    let stateSource = "brak powiązanej sesji fleet; sesje CLI sprawdź w rejestrze Karczmy poniżej (bez wiązania po nazwie)";
    if (fleet) {
      ({ state, source: stateSource } = fleetAgentState(fleet));
    } else if (dna.executor_availability === "gated") {
      state = "BLOCKED";
      stateSource =
        dna.template_id === "neurosa-baba-jaga"
          ? `executor gated; MCP: ${data.mcp.status}${data.mcp.detail ? ` — ${data.mcp.detail}` : ""}`
          : `executor gated (${dna.executor_ref ?? "brak"}) — brak executora w standalone`;
    } else if (dna.executor_availability === "none") {
      stateSource = "tożsamość/ekosystem, nie executor — stan wykonania nie dotyczy";
    } else if (dna.template_id === "osa-proof") {
      state = data.chain.integrity ? "IDLE" : "ERROR";
      stateSource = `łańcuch receiptów: ${data.chain.count}, integralność ${data.chain.integrity ? "PASS" : `FAIL przy #${data.chain.brokenAt ?? "?"}`}`;
    } else if (dna.template_id === "osa-gate") {
      // Kategoria "approval" = już zatwierdzone gate'em, "action" =
      // wymaga reakcji; żadna nie dowodzi oczekującej zgody, więc bez
      // rejestru sesji nie udajemy WAITING_APPROVAL.
      const action = data.notifications.categories.find((c) => c.id === "action")?.unread ?? 0;
      state = "IDLE";
      stateSource = `Human Gate w kliencie; powiadomienia „wymaga reakcji” nieprzeczytane: ${action}`;
    } else if (dna.template_id === "guardian") {
      state = "IDLE";
      stateSource = "client:guardian-core działa offline w APK (kontekst tavern w rejestrze)";
    }

    return {
      key: dna.template_id,
      dna,
      name: dna.name,
      role: dna.role,
      kind: dna.kind,
      assetKey: dna.avatar.graphic_provided ? dna.avatar.asset : null,
      state,
      stateSource,
      model: fleet?.model.trim() || dna.model_ref || UNKNOWN,
      provider: fleet ? providerLabel(fleet) : UNKNOWN,
      connection: fleet ? fleet.connection : UNKNOWN,
      session: UNKNOWN,
      mission: UNKNOWN,
      workspace: UNKNOWN,
      lastActivity: fleet?.statusCheckedAt ?? UNKNOWN,
      capabilities: dna.capabilities,
      executor: dna.executor_ref
        ? `${dna.executor_ref} · ${dna.executor_availability}`
        : "brak (tożsamość)",
      evidence:
        dna.template_id === "osa-proof" && lastReceipt
          ? `receipt #${lastReceipt.id} „${lastReceipt.title}”`
          : UNKNOWN,
      fleetId: fleet?.id ?? null,
      active: fleet?.active ?? false,
    };
  });

  for (const a of agents) {
    if (matched.has(a.id)) continue;
    const { state, source } = fleetAgentState(a);
    cards.push({
      key: `fleet-${a.id}`,
      dna: null,
      name: a.name,
      role: "agent fleet (bez szablonu Zakonu)",
      kind: "AGENT",
      assetKey: null,
      state,
      stateSource: source,
      model: a.model.trim() || UNKNOWN,
      provider: providerLabel(a),
      connection: a.connection,
      session: UNKNOWN,
      mission: UNKNOWN,
      workspace: UNKNOWN,
      lastActivity: a.statusCheckedAt ?? UNKNOWN,
      capabilities: [],
      executor: UNKNOWN,
      evidence: UNKNOWN,
      fleetId: a.id,
      active: a.active,
    });
  }
  return cards;
}

export const STATE_COLOR: Record<AgentRuntimeState, string> = {
  OFFLINE: "#71717a",
  IDLE: "#22c55e",
  THINKING: "#38bdf8",
  PLANNING: "#38bdf8",
  EXECUTING: "#f59e0b",
  TESTING: "#f59e0b",
  VERIFYING: "#a78bfa",
  WAITING_APPROVAL: "#e11d2e",
  BLOCKED: "#e11d2e",
  ERROR: "#ef4444",
  UNKNOWN: "#a1a1aa",
};
