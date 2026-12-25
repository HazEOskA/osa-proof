// Bridge between a dashboard Run and the canonical world contract.
//
// The surface renders @osa/world-protocol state and nothing else. Nothing here
// invents progress, advances on a timer or decides a verdict: a run's recorded
// events are folded in the runtime's own order, and the anchor comes only from
// a finalized registry readback.
import {
  applyAnchor,
  describeWorldState,
  initialWorldState,
  reduceRuntimeEvents,
  type AnchorReadback,
  type WorldState,
} from "../../../../packages/world-protocol/src";
import type { Run } from "../../data/types";

export type { WorldState };
export { describeWorldState, initialWorldState };

export const STATION_COUNT = 4;

/** Fold a recorded run into world state. Pure; safe to call on every render. */
export function worldFromRun(run: Run | null | undefined, anchor?: AnchorReadback): WorldState {
  if (!run) return initialWorldState(STATION_COUNT);
  const state = reduceRuntimeEvents(run.events ?? [], STATION_COUNT);
  return anchor ? applyAnchor(state, anchor) : state;
}

/**
 * Replay a run up to a point in its own sequence, so the surface can show the
 * frames the runtime actually recorded — including the one where execution is
 * complete and proof is still pending.
 */
export function worldAtStep(run: Run | null | undefined, step: number, anchor?: AnchorReadback): WorldState {
  if (!run) return initialWorldState(STATION_COUNT);
  const ordered = [...(run.events ?? [])].sort((a, b) => a.sequence - b.sequence);
  const state = reduceRuntimeEvents(ordered.slice(0, Math.max(0, step)), STATION_COUNT);
  return anchor ? applyAnchor(state, anchor) : state;
}

export function stepCount(run: Run | null | undefined): number {
  return run?.events?.length ?? 0;
}

/**
 * A run carries an on-chain commitment only when the registry was read back and
 * reported it finalized. Absent that, the world stays UNANCHORED — which is the
 * honest state for most runs.
 */
export function anchorFromRun(run: Run | null | undefined): AnchorReadback | undefined {
  if (!run) return undefined;
  const proof = run.proof as Record<string, unknown> | undefined;
  const commitment = (proof?.chain_commitment ?? proof?.anchor) as Record<string, unknown> | undefined;
  if (!commitment || typeof commitment !== "object") return undefined;
  const status = typeof commitment.status === "string" ? commitment.status.toUpperCase() : "";
  const reference =
    typeof commitment.signature === "string"
      ? commitment.signature
      : typeof commitment.reference === "string"
        ? commitment.reference
        : undefined;
  if (status === "FINALIZED" || commitment.finalized === true) return { finalized: true, reference };
  if (status === "FAILED") return { finalized: false, failed: true };
  if (status === "PENDING" || status === "SUBMITTED") return { finalized: false, pending: true };
  return undefined;
}

export const EXECUTION_LABEL: Record<WorldState["execution"], string> = {
  IDLE: "BEZCZYNNE",
  RUNNING: "W TRAKCIE",
  COMPLETED: "ZAKOŃCZONE",
  FAILED: "NIEUDANE",
  INCOMPLETE: "NIEKOMPLETNE",
};

export const PROOF_LABEL: Record<WorldState["proof"], string> = {
  NONE: "BRAK",
  PENDING: "OCZEKUJE NA WERYFIKACJĘ",
  VERIFIED: "ZWERYFIKOWANO",
  FAILED: "NIEZWERYFIKOWANE",
};

export const ANCHOR_LABEL: Record<WorldState["anchor"], string> = {
  UNANCHORED: "BEZ KOTWICY",
  PENDING: "KOTWICZENIE",
  ANCHORED: "ZAKOTWICZONE",
  FAILED: "KOTWICA NIEUDANA",
};
