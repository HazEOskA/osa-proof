import type { EvidenceRecord, Mission, Requirement, Run, TeamGraph } from "../data/types";

function validateLinear(team: TeamGraph): string[] {
  const errors: string[] = [];
  const ids = new Set(team.agents.map((agent) => agent.agent_id));
  if (!team.agents.length) errors.push("Dodaj co najmniej jednego agenta.");
  if (ids.size !== team.agents.length) errors.push("Identyfikatory agentów muszą być unikalne.");
  for (const agent of team.agents) {
    if (!agent.agent_id.trim() || !agent.role.trim() || !agent.executor_ref.trim()) errors.push("Agent wymaga identyfikatora, roli i wykonawcy.");
  }
  const outgoing = new Map<string, string>();
  for (const edge of team.edges) {
    if (!ids.has(edge.from_agent_id) || !ids.has(edge.to_agent_id)) errors.push("Połączenie wskazuje nieznanego agenta.");
    if (outgoing.has(edge.from_agent_id)) errors.push("Runtime obsługuje tylko jedno wyjście z agenta.");
    outgoing.set(edge.from_agent_id, edge.to_agent_id);
  }
  for (const id of ids) {
    const seen = new Set<string>();
    let current: string | undefined = id;
    while (current) {
      if (seen.has(current)) {
        errors.push("Graf zawiera cykl.");
        break;
      }
      seen.add(current);
      current = outgoing.get(current);
    }
  }
  return [...new Set(errors)];
}

export type DecisionState = "UNKNOWN" | "BLOCKED" | "GO" | "NO_GO";

export interface DecisionLane {
  agent_id: string;
  role: string;
  reachable: boolean;
  claim: { reported: boolean; state: DecisionState; reason: string };
  evidence: { state: DecisionState; reason: string; requirement_ids: string[]; evidence_ids: string[] };
  gate: { state: DecisionState; reason: string };
}

export interface DecisionResult {
  graph_errors: string[];
  order: string[];
  lanes: DecisionLane[];
  decision: DecisionState;
  reason: string;
}

function valuesEqual(actual: unknown, expected: unknown): boolean {
  return JSON.stringify(actual) === JSON.stringify(expected);
}

export function executionOrder(team: TeamGraph, entryAgentId?: string): string[] {
  const ids = new Set(team.agents.map((agent) => agent.agent_id));
  const outgoing = new Map<string, string>();
  const incoming = new Set<string>();
  for (const edge of team.edges) {
    if (!ids.has(edge.from_agent_id) || !ids.has(edge.to_agent_id)) continue;
    if (!outgoing.has(edge.from_agent_id)) outgoing.set(edge.from_agent_id, edge.to_agent_id);
    incoming.add(edge.to_agent_id);
  }

  const start =
    (entryAgentId && ids.has(entryAgentId) ? entryAgentId : undefined) ??
    team.agents.find((agent) => !incoming.has(agent.agent_id))?.agent_id ??
    team.agents[0]?.agent_id;

  const order: string[] = [];
  const seen = new Set<string>();
  let current: string | undefined = start;
  while (current && !seen.has(current)) {
    seen.add(current);
    order.push(current);
    current = outgoing.get(current);
  }
  for (const agent of team.agents) {
    if (!seen.has(agent.agent_id)) order.push(agent.agent_id);
  }
  return order;
}

function requirementsFor(agentId: string, mission: Mission, isTerminal: boolean): Requirement[] {
  return mission.requirements.filter((requirement) => {
    if (requirement.agent_id) return requirement.agent_id === agentId;
    return isTerminal;
  });
}

function evaluateRequirement(requirement: Requirement, evidence: EvidenceRecord[]): { state: DecisionState; reason: string; evidence_ids: string[] } {
  const matches = evidence.filter((record) => {
    if (record.kind !== requirement.evidence_kind) return false;
    if (requirement.agent_id && record.agent_id !== requirement.agent_id) return false;
    return true;
  });
  if (!matches.length) {
    return {
      state: "UNKNOWN",
      reason: `Brak evidence ${requirement.evidence_kind} dla ${requirement.requirement_id}.`,
      evidence_ids: [],
    };
  }
  if (requirement.type !== "evidence_field_equals") {
    return {
      state: "UNKNOWN",
      reason: `Kryterium ${requirement.requirement_id} ma nieobsługiwany typ ${requirement.type}.`,
      evidence_ids: matches.map((record) => record.evidence_id),
    };
  }
  const passed = matches.filter((record) => valuesEqual(record.data[requirement.field], requirement.expected));
  if (passed.length) {
    return {
      state: "GO",
      reason: `${requirement.requirement_id}: ${requirement.field} = ${JSON.stringify(requirement.expected)}.`,
      evidence_ids: passed.map((record) => record.evidence_id),
    };
  }
  return {
    state: "NO_GO",
    reason: `${requirement.requirement_id}: evidence jest, ale ${requirement.field} nie spełnia oczekiwanego wyniku.`,
    evidence_ids: matches.map((record) => record.evidence_id),
  };
}

function laneFor(agentId: string, role: string, reachable: boolean, mission: Mission | null, run: Run | null, isTerminal: boolean): DecisionLane {
  const reported = Boolean(run?.events.some((event) => event.agent_id === agentId && event.type === "AGENT_COMPLETED"));
  const claim = reported
    ? { reported: true, state: "UNKNOWN" as const, reason: "Agent zgłosił zakończenie. To jest claim, nie proof." }
    : { reported: false, state: "UNKNOWN" as const, reason: run ? "Brak zdarzenia AGENT_COMPLETED. Claim niepotwierdzony." : "Brak uruchomienia. Claim nie istnieje." };

  if (!reachable) {
    return {
      agent_id: agentId,
      role,
      reachable: false,
      claim,
      evidence: { state: "BLOCKED", reason: "Agent leży poza liniowym łańcuchem wykonania.", requirement_ids: [], evidence_ids: [] },
      gate: { state: "BLOCKED", reason: "Bramka zamknięta: agent poza kontraktem liniowym." },
    };
  }

  if (!mission || mission.requirements.length === 0) {
    return {
      agent_id: agentId,
      role,
      reachable: true,
      claim,
      evidence: { state: "UNKNOWN", reason: "Brak kryteriów misji. Bez wymagań nie ma decyzji.", requirement_ids: [], evidence_ids: [] },
      gate: { state: "UNKNOWN", reason: "CLAIM ≠ PROOF. Bramka czeka na kryteria i evidence." },
    };
  }

  const scoped = requirementsFor(agentId, mission, isTerminal);
  if (!run) {
    return {
      agent_id: agentId,
      role,
      reachable: true,
      claim,
      evidence: {
        state: "UNKNOWN",
        reason: scoped.length ? "Misja ma kryteria, ale nie ma uruchomienia ani evidence." : "Ten krok nie ma własnego kryterium. Decyzja nadal czeka na proof całej misji.",
        requirement_ids: scoped.map((requirement) => requirement.requirement_id),
        evidence_ids: [],
      },
      gate: { state: "UNKNOWN", reason: "CLAIM ≠ PROOF. Bez receiptu bramka zostaje UNKNOWN." },
    };
  }

  if (!scoped.length) {
    return {
      agent_id: agentId,
      role,
      reachable: true,
      claim,
      evidence: { state: "UNKNOWN", reason: "Brak kryterium przypisanego do tego agenta. Claim wykonania nie zamyka kroku.", requirement_ids: [], evidence_ids: [] },
      gate: { state: "UNKNOWN", reason: "CLAIM ≠ PROOF. Krok bez własnego evidence nie dostaje GO." },
    };
  }

  const checked = scoped.map((requirement) => evaluateRequirement(requirement, run.evidence));
  const evidenceIds = [...new Set(checked.flatMap((item) => item.evidence_ids))];
  const evidenceState: DecisionState = checked.some((item) => item.state === "NO_GO")
    ? "NO_GO"
    : checked.every((item) => item.state === "GO")
      ? "GO"
      : "UNKNOWN";
  const evidenceReason = checked.map((item) => item.reason).join(" ");
  const gateState: DecisionState = evidenceState === "GO" ? "GO" : evidenceState === "NO_GO" ? "NO_GO" : "UNKNOWN";
  const gateReason =
    gateState === "GO"
      ? "Evidence spełnia kryteria tego kroku. Claim sam nie wystarczył."
      : gateState === "NO_GO"
        ? "Evidence nie spełnia kryterium. Decyzja kroku: NO-GO."
        : "CLAIM ≠ PROOF. Brak wystarczającego evidence zostawia bramkę jako UNKNOWN.";

  return {
    agent_id: agentId,
    role,
    reachable: true,
    claim,
    evidence: { state: evidenceState, reason: evidenceReason, requirement_ids: scoped.map((requirement) => requirement.requirement_id), evidence_ids: evidenceIds },
    gate: { state: gateState, reason: gateReason },
  };
}

export function evaluateDecision(team: TeamGraph, mission: Mission | null, run: Run | null): DecisionResult {
  const graph_errors = validateLinear(team);
  const order = executionOrder(team, mission?.entry_agent_id);
  const reachable = new Set<string>();
  if (!graph_errors.length) {
    const start = mission?.entry_agent_id && team.agents.some((agent) => agent.agent_id === mission.entry_agent_id)
      ? mission.entry_agent_id
      : order[0];
    const outgoing = new Map(team.edges.map((edge) => [edge.from_agent_id, edge.to_agent_id]));
    let current: string | undefined = start;
    while (current && !reachable.has(current)) {
      reachable.add(current);
      current = outgoing.get(current);
    }
  }

  const terminal = [...reachable].at(-1) ?? order.at(-1);
  const lanes = order.map((agentId) => {
    const agent = team.agents.find((item) => item.agent_id === agentId);
    return laneFor(agentId, agent?.role ?? agentId, reachable.has(agentId), mission, run, agentId === terminal);
  });

  if (graph_errors.length) {
    return { graph_errors, order, lanes, decision: "BLOCKED", reason: `Graf nie spełnia kontraktu liniowego: ${graph_errors.join(" ")}` };
  }
  if (mission && (mission.team_id !== team.team_id || mission.team_version !== team.version)) {
    return { graph_errors, order, lanes, decision: "BLOCKED", reason: "Misja nie jest związana z bieżącą wersją Team Graph." };
  }
  if (mission?.requirements.some((requirement) => requirement.agent_id && !team.agents.some((agent) => agent.agent_id === requirement.agent_id))) {
    return { graph_errors, order, lanes, decision: "BLOCKED", reason: "Kryterium wskazuje agenta spoza Team Graph." };
  }
  if (!mission || mission.requirements.length === 0) {
    return { graph_errors, order, lanes, decision: "UNKNOWN", reason: "Brak misji albo kryteriów. Sam graf nie jest decyzją GO." };
  }
  if (!run) {
    return { graph_errors, order, lanes, decision: "UNKNOWN", reason: "Brak uruchomienia i evidence. Decyzja zostaje UNKNOWN." };
  }
  if (run.proof.mission_id !== mission.mission_id) {
    return { graph_errors, order, lanes, decision: "UNKNOWN", reason: "Receipt należy do innej misji. Wynik nie jest przenoszony." };
  }

  const required = mission.requirements.map((requirement) => evaluateRequirement(requirement, run.evidence));
  if (required.some((item) => item.state === "NO_GO") || run.proof.verdict === "FAILED" || run.verdict === "FAILED") {
    return { graph_errors, order, lanes, decision: "NO_GO", reason: "Evidence albo ProofReceipt nie spełnia kryteriów. Decyzja: NO-GO." };
  }
  const allRequirementsGo = required.every((item) => item.state === "GO");
  const receiptVerified = run.proof.verdict === "VERIFIED" && run.verdict === "VERIFIED";
  if (allRequirementsGo && receiptVerified && lanes.every((lane) => lane.reachable)) {
    return { graph_errors, order, lanes, decision: "GO", reason: "Każde kryterium ma evidence, a ProofReceipt jest VERIFIED. Claim agentów nie był podstawą decyzji." };
  }
  return { graph_errors, order, lanes, decision: "UNKNOWN", reason: "Brakuje evidence albo receipt nie jest VERIFIED. Brak dowodu zostaje UNKNOWN, nie PASS." };
}
