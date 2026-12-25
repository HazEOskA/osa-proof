# World Protocol V1

The contract that lets a visual surface show a run without being able to lie
about it.

OSA Proof already records what happened: `RuntimeEvent` is canonical, typed,
sequenced and persisted. What was missing was a defined way for a 3D or graph
surface to consume it. `packages/world-protocol` is that way, and it is
deliberately a *protocol*, not a renderer: the 3D control plane, the Solar World
graph and any later surface fold the same events into the same state.

## Direction of truth

```text
Team Graph / Mission Kernel
  -> Durable worker / Runtime
  -> RuntimeEvent          canonical, sequenced, already persisted
  -> toWorldEvent()        pure map
  -> reduceWorld()         pure fold
  -> WorldState
  -> surface               renders, and nothing else
```

Reverse direction: `WorldIntent` only. A surface may ask to start a mission,
select an agent or open a proof. It raises intent; the runtime decides. There is
no path by which a surface writes execution state.

## Event mapping

| RuntimeEventType | WorldEventType |
| --- | --- |
| `RUN_CREATED` | `MISSION_ACCEPTED` |
| `RUN_STARTED` | `RUN_STARTED` |
| `AGENT_STARTED` | `AGENT_STARTED` |
| `AGENT_COMPLETED` | `AGENT_COMPLETED` |
| `AGENT_FAILED` | `AGENT_FAILED` |
| `HANDOFF_CREATED` | `HANDOFF` |
| `TOOL_CALL_STARTED` / `_COMPLETED` / `_FAILED` | same, counted |
| `EVIDENCE_RECORDED` | `EVIDENCE_CAPTURED` |
| `CLAIM_ATTRIBUTION_CHECKED` | `ATTRIBUTION_CHECKED` |
| `VERIFICATION_STARTED` | `VERIFICATION_STARTED` |
| `VERIFICATION_PASSED`, `RUN_VERIFIED` | `VERIFICATION_PASSED` |
| `VERIFICATION_FAILED` | `VERIFICATION_FAILED` |
| `RUN_FAILED` | `RUN_FAILED` |
| `RUN_INCOMPLETE` | `RUN_INCOMPLETE` |

An unmapped event returns `null`. The surface shows nothing rather than
guessing.

## Three statuses, never merged

`WorldState` keeps `execution`, `proof` and `anchor` apart, and each has exactly
one mover:

- **`execution`** — run and agent lifecycle. A finished run sets `COMPLETED`.
- **`proof`** — verification events only. A finished run leaves it untouched.
- **`anchor`** — `applyAnchor()` with a finalized registry readback, nothing else.

This is the product stated as a type. `VERIFICATION_STARTED` produces the frame
where execution reads `COMPLETED` and proof reads `PENDING`; only then can a
verification event resolve the verdict. Two tests hold the line: one asserts
that pending precedes verified across a full recorded run, and one folds every
single `RuntimeEventType` and asserts the result is still `UNANCHORED`.

### Why the anchor is separate

A commitment is a fact read back from Solana, not something a run can assert
about itself. `applyAnchor` returns `ANCHORED` only for `finalized: true`;
anything else yields `PENDING`, `FAILED` or no change. Anchoring never alters
the proof verdict — an anchored run whose verification failed stays failed.

## Ordering

`reduceWorld` ignores an event whose `sequence` is not past the state's, for the
same run. A replayed, duplicated or late event cannot move the world backwards.
`reduceRuntimeEvents` sorts by the runtime's sequence before folding.

## Stations

A runtime may run more agents than a surface shows. Each agent takes a station;
when none is free, the one released longest ago is reused. Roles come from the
runtime payload (`role`, `agent_role`, `capability`) or from the agent id —
never from the surface, so a plan naming `ANALYST` / `CRITIC` renders exactly
that.

## What this does not do

- It does not verify anything. `packages/proof-core` does.
- It does not sign anything. `packages/identity` does.
- It does not read the chain. `packages/web3` does; the result arrives through
  `applyAnchor`.
- It does not render. A surface does.
- It does not define a transport. Polling, SSE and replay all fold the same
  events.

## Tests

`tests/world-protocol.test.ts` — 13 tests covering the full event map, world
event identity, the execution/proof split, the observable pending frame, roles
from the runtime, station reuse under pressure, handoff destination reservation
and proof-core targeting, evidence and tool-call accounting, stale-event
rejection, the anchor invariant, and finalized-only anchoring.
