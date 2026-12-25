/**
 * @osa/world-protocol — the bidirectional contract between visual surfaces and
 * canonical Team Graph / runtime events.
 *
 * One direction of truth: a `RuntimeEvent` that the runtime already recorded is
 * mapped to a `WorldEvent`, and world events are folded into a `WorldState`
 * that a surface renders. A surface never invents progress, never advances on a
 * timer and never decides a verdict. The other direction carries intent only: a
 * surface may ask for something (`WorldIntent`), and the runtime decides.
 *
 * Everything here is pure and renderer-agnostic, so the 3D control plane, the
 * Solar World graph and any future surface read the same state.
 *
 * What this protocol represents and what it must never claim:
 *   - execution status and proof status are separate fields, always;
 *   - a completed run does not set a proof status;
 *   - only a verification event sets a proof status;
 *   - only a registry readback sets an anchor status.
 */

import { RuntimeEventType } from "../../contracts/src";

/**
 * The minimum a surface must supply. The canonical `RuntimeEvent` satisfies it,
 * and so does a projection that carries less (a dashboard snapshot, a replay
 * export). Tenancy fields are deliberately not required here: a surface renders
 * a run it was already allowed to read.
 */
export interface WorldSourceEvent {
  readonly event_id: string;
  readonly run_id: string;
  readonly execution_id?: string;
  readonly sequence: number;
  readonly type: string;
  readonly agent_id?: string;
  readonly mission_id: string;
  readonly payload?: Record<string, unknown>;
}

export const WORLD_PROTOCOL_VERSION = "osa.world-protocol.v1";

/** Default number of physical stations a surface shows. */
export const DEFAULT_STATION_COUNT = 4;

export type WorldEventType =
  | "MISSION_ACCEPTED"
  | "RUN_STARTED"
  | "AGENT_STARTED"
  | "AGENT_COMPLETED"
  | "AGENT_FAILED"
  | "HANDOFF"
  | "TOOL_CALL_STARTED"
  | "TOOL_CALL_COMPLETED"
  | "TOOL_CALL_FAILED"
  | "EVIDENCE_CAPTURED"
  | "ATTRIBUTION_CHECKED"
  | "VERIFICATION_STARTED"
  | "VERIFICATION_PASSED"
  | "VERIFICATION_FAILED"
  | "RUN_COMPLETED"
  | "RUN_FAILED"
  | "RUN_INCOMPLETE";

/** Execution progress. Never a statement about proof. */
export type ExecutionStatus = "IDLE" | "RUNNING" | "COMPLETED" | "FAILED" | "INCOMPLETE";

/** Proof status. Only a verification event moves this. */
export type ProofStatus = "NONE" | "PENDING" | "VERIFIED" | "FAILED";

/** On-chain commitment. Only a registry readback moves this. */
export type AnchorStatus = "UNANCHORED" | "PENDING" | "ANCHORED" | "FAILED";

export type StationStatus = "IDLE" | "ASSIGNED" | "WORKING" | "DONE" | "FAILED";

export interface WorldEvent {
  readonly type: WorldEventType;
  /** Identity of the source runtime event; a surface can de-duplicate on it. */
  readonly event_id: string;
  readonly run_id: string;
  readonly execution_id?: string;
  /** The runtime's own ordering. A surface must not reorder. */
  readonly sequence: number;
  readonly agent_id?: string;
  readonly mission_id: string;
  readonly source_type: RuntimeEventType;
  readonly payload: Record<string, unknown>;
}

export interface Station {
  readonly index: number;
  readonly agent_id: string | null;
  /** Role label as the runtime reported it; never chosen by the surface. */
  readonly role: string | null;
  readonly status: StationStatus;
  /** Monotonic marker used to reuse the station released longest ago. */
  readonly released_at: number;
}

export interface Handoff {
  readonly id: string;
  readonly from_agent: string | null;
  readonly to_agent: string | null;
  readonly from_station: number | null;
  readonly to_station: number | null;
  readonly to_core: boolean;
  readonly sequence: number;
}

export interface WorldArtifact {
  readonly id: string;
  readonly agent_id: string | null;
  readonly kind: string;
  readonly digest: string | null;
  readonly sequence: number;
}

export interface WorldState {
  readonly protocol: typeof WORLD_PROTOCOL_VERSION;
  readonly run_id: string | null;
  readonly execution_id: string | null;
  readonly mission_id: string | null;
  readonly execution: ExecutionStatus;
  readonly proof: ProofStatus;
  readonly anchor: AnchorStatus;
  /** Finalized chain reference, only ever set from a registry readback. */
  readonly anchor_reference: string | null;
  readonly stations: readonly Station[];
  readonly handoffs: readonly Handoff[];
  readonly artifacts: readonly WorldArtifact[];
  readonly active_tool_calls: number;
  /** The highest runtime sequence already folded in. */
  readonly sequence: number;
  readonly failure: string | null;
}

/** Intent a surface may raise. The runtime decides; this is never a command. */
export type WorldIntent =
  | { readonly kind: "START_MISSION"; readonly mission_id: string }
  | { readonly kind: "SELECT_AGENT"; readonly agent_id: string }
  | { readonly kind: "SELECT_RUN"; readonly run_id: string }
  | { readonly kind: "OPEN_PROOF"; readonly run_id: string }
  | { readonly kind: "FOCUS_ENTITY"; readonly entity_id: string };

const EVENT_MAP: Partial<Record<RuntimeEventType, WorldEventType>> = {
  RUN_CREATED: "MISSION_ACCEPTED",
  RUN_STARTED: "RUN_STARTED",
  AGENT_STARTED: "AGENT_STARTED",
  AGENT_COMPLETED: "AGENT_COMPLETED",
  AGENT_FAILED: "AGENT_FAILED",
  HANDOFF_CREATED: "HANDOFF",
  TOOL_CALL_STARTED: "TOOL_CALL_STARTED",
  TOOL_CALL_COMPLETED: "TOOL_CALL_COMPLETED",
  TOOL_CALL_FAILED: "TOOL_CALL_FAILED",
  EVIDENCE_RECORDED: "EVIDENCE_CAPTURED",
  CLAIM_ATTRIBUTION_CHECKED: "ATTRIBUTION_CHECKED",
  VERIFICATION_STARTED: "VERIFICATION_STARTED",
  VERIFICATION_PASSED: "VERIFICATION_PASSED",
  VERIFICATION_FAILED: "VERIFICATION_FAILED",
  RUN_VERIFIED: "VERIFICATION_PASSED",
  RUN_FAILED: "RUN_FAILED",
  RUN_INCOMPLETE: "RUN_INCOMPLETE",
};

/**
 * Map one canonical runtime event onto a world event.
 * Returns null for an event the world has no representation for; a surface
 * shows nothing rather than guessing.
 */
export function toWorldEvent(event: WorldSourceEvent): WorldEvent | null {
  const type = EVENT_MAP[event.type as RuntimeEventType];
  if (!type) return null;
  return {
    type,
    event_id: event.event_id,
    run_id: event.run_id,
    execution_id: event.execution_id,
    sequence: event.sequence,
    agent_id: event.agent_id,
    mission_id: event.mission_id,
    source_type: event.type as RuntimeEventType,
    payload: event.payload ?? {},
  };
}

export function initialWorldState(stationCount: number = DEFAULT_STATION_COUNT): WorldState {
  const count = Math.max(1, Math.floor(stationCount));
  return {
    protocol: WORLD_PROTOCOL_VERSION,
    run_id: null,
    execution_id: null,
    mission_id: null,
    execution: "IDLE",
    proof: "NONE",
    anchor: "UNANCHORED",
    anchor_reference: null,
    stations: Array.from({ length: count }, (_, index) => ({
      index,
      agent_id: null,
      role: null,
      status: "IDLE" as StationStatus,
      released_at: 0,
    })),
    handoffs: [],
    artifacts: [],
    active_tool_calls: 0,
    sequence: 0,
    failure: null,
  };
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** Role label from the runtime's payload. The surface never invents one. */
function roleFrom(event: WorldEvent): string | null {
  const payload = event.payload;
  return (
    text(payload.role) ??
    text(payload.agent_role) ??
    text(payload.capability) ??
    (event.agent_id ? event.agent_id.replace(/[._-]+/g, " ").toUpperCase() : null)
  );
}

function stationForAgent(state: WorldState, agentId: string): Station | undefined {
  return state.stations.find((station) => station.agent_id === agentId);
}

/**
 * Give an agent a station. A runtime may run more agents than a surface has
 * stations, so a free station is reused: never-used first, then the one
 * released longest ago.
 */
function assignStation(
  state: WorldState,
  agentId: string,
  role: string | null,
  status: StationStatus
): WorldState {
  const existing = stationForAgent(state, agentId);
  if (existing) {
    return {
      ...state,
      stations: state.stations.map((station) =>
        station.index === existing.index
          ? { ...station, status, role: role ?? station.role }
          : station
      ),
    };
  }
  const free = state.stations.filter((s) => s.status === "IDLE" || s.status === "DONE");
  const pool = free.length > 0 ? free : state.stations;
  const target = [...pool].sort((a, b) => {
    if (a.status === "IDLE" && b.status !== "IDLE") return -1;
    if (b.status === "IDLE" && a.status !== "IDLE") return 1;
    if (a.released_at !== b.released_at) return a.released_at - b.released_at;
    return a.index - b.index;
  })[0];
  return {
    ...state,
    stations: state.stations.map((station) =>
      station.index === target.index
        ? { ...station, agent_id: agentId, role, status, released_at: station.released_at }
        : station
    ),
  };
}

function withStationStatus(
  state: WorldState,
  agentId: string,
  status: StationStatus,
  releasedAt: number
): WorldState {
  return {
    ...state,
    stations: state.stations.map((station) =>
      station.agent_id === agentId ? { ...station, status, released_at: releasedAt } : station
    ),
  };
}

/**
 * Fold one world event into the state.
 *
 * Out-of-order and already-seen events are ignored: the runtime's `sequence` is
 * the only ordering, and a surface may not replay history backwards.
 */
export function reduceWorld(state: WorldState, event: WorldEvent): WorldState {
  if (event.sequence <= state.sequence && state.run_id === event.run_id) return state;

  const base: WorldState = {
    ...state,
    run_id: event.run_id,
    execution_id: event.execution_id ?? state.execution_id,
    mission_id: event.mission_id,
    sequence: Math.max(state.sequence, event.sequence),
  };

  switch (event.type) {
    case "MISSION_ACCEPTED":
      return { ...base, execution: "IDLE", proof: "NONE" };

    case "RUN_STARTED":
      return { ...base, execution: "RUNNING" };

    case "AGENT_STARTED": {
      if (!event.agent_id) return base;
      return assignStation(base, event.agent_id, roleFrom(event), "WORKING");
    }

    case "AGENT_COMPLETED": {
      if (!event.agent_id) return base;
      const assigned = assignStation(base, event.agent_id, roleFrom(event), "DONE");
      return withStationStatus(assigned, event.agent_id, "DONE", event.sequence);
    }

    case "AGENT_FAILED": {
      if (!event.agent_id) return { ...base, execution: "FAILED" };
      const assigned = assignStation(base, event.agent_id, roleFrom(event), "FAILED");
      return {
        ...withStationStatus(assigned, event.agent_id, "FAILED", event.sequence),
        execution: "FAILED",
        failure: text(event.payload.reason) ?? "AGENT_FAILED",
      };
    }

    case "HANDOFF": {
      const from = text(event.payload.from_agent_id) ?? text(event.payload.from) ?? event.agent_id ?? null;
      const to = text(event.payload.to_agent_id) ?? text(event.payload.to) ?? null;
      const toCore = to === null || to === "proof" || to === "apr";
      let next = base;
      // Reserve the destination so the transfer has a real target to travel to.
      if (to && !toCore) next = assignStation(next, to, null, "ASSIGNED");
      const handoff: Handoff = {
        id: event.event_id,
        from_agent: from,
        to_agent: toCore ? null : to,
        from_station: from ? stationForAgent(next, from)?.index ?? null : null,
        to_station: toCore || !to ? null : stationForAgent(next, to)?.index ?? null,
        to_core: toCore,
        sequence: event.sequence,
      };
      return { ...next, handoffs: [...next.handoffs, handoff].slice(-16) };
    }

    case "TOOL_CALL_STARTED":
      return { ...base, active_tool_calls: base.active_tool_calls + 1 };

    case "TOOL_CALL_COMPLETED":
    case "TOOL_CALL_FAILED":
      return { ...base, active_tool_calls: Math.max(0, base.active_tool_calls - 1) };

    case "EVIDENCE_CAPTURED": {
      const artifact: WorldArtifact = {
        id: event.event_id,
        agent_id: event.agent_id ?? null,
        kind: text(event.payload.kind) ?? "evidence",
        digest: text(event.payload.digest) ?? text(event.payload.hash),
        sequence: event.sequence,
      };
      return { ...base, artifacts: [...base.artifacts, artifact].slice(-64) };
    }

    case "ATTRIBUTION_CHECKED":
      return base;

    // Execution finished. Proof has NOT. This split is the product.
    case "RUN_COMPLETED":
      return { ...base, execution: "COMPLETED" };

    case "VERIFICATION_STARTED":
      return { ...base, execution: "COMPLETED", proof: "PENDING" };

    case "VERIFICATION_PASSED":
      return { ...base, execution: "COMPLETED", proof: "VERIFIED" };

    case "VERIFICATION_FAILED":
      return {
        ...base,
        proof: "FAILED",
        failure: text(event.payload.reason) ?? "VERIFICATION_FAILED",
      };

    case "RUN_FAILED":
      return {
        ...base,
        execution: "FAILED",
        failure: text(event.payload.reason) ?? "RUN_FAILED",
      };

    case "RUN_INCOMPLETE":
      return { ...base, execution: "INCOMPLETE" };

    default:
      return base;
  }
}

/** Fold a recorded run in the runtime's own order. */
export function reduceRuntimeEvents(
  events: readonly WorldSourceEvent[],
  stationCount: number = DEFAULT_STATION_COUNT
): WorldState {
  const ordered = [...events].sort((a, b) => a.sequence - b.sequence);
  let state = initialWorldState(stationCount);
  for (const event of ordered) {
    const worldEvent = toWorldEvent(event);
    if (worldEvent) state = reduceWorld(state, worldEvent);
  }
  return state;
}

export interface AnchorReadback {
  /** True only for a commitment read back as finalized from the registry. */
  readonly finalized: boolean;
  readonly reference?: string;
  readonly pending?: boolean;
  readonly failed?: boolean;
}

/**
 * Apply an on-chain registry readback.
 *
 * Deliberately separate from the event stream: an anchor is a fact read back
 * from the chain, not something a run can assert about itself. A readback that
 * is not finalized never produces ANCHORED.
 */
export function applyAnchor(state: WorldState, readback: AnchorReadback): WorldState {
  if (readback.failed) return { ...state, anchor: "FAILED" };
  if (readback.finalized) {
    return {
      ...state,
      anchor: "ANCHORED",
      anchor_reference: readback.reference ?? state.anchor_reference,
    };
  }
  if (readback.pending) return { ...state, anchor: "PENDING" };
  return state;
}

/**
 * A single sentence a surface may show. It states execution and proof apart,
 * because a finished run is not a verified one.
 */
export function describeWorldState(state: WorldState): string {
  return `EXECUTION ${state.execution} · PROOF ${state.proof} · ANCHOR ${state.anchor}`;
}
