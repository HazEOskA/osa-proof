# @osa/world-protocol

Bidirectional contract between visual/3D surfaces and canonical Team Graph /
runtime events.

Status: **v1 implemented.** Pure, renderer-agnostic, no dependencies.

## The one rule

A surface renders what the runtime recorded. It never invents progress, never
advances on a timer, and never decides a verdict.

```text
RuntimeEvent (canonical, persisted, sequenced)
  -> toWorldEvent()      map, or null when the world has no representation
  -> reduceWorld()       fold into WorldState
  -> surface             render
```

The other direction carries intent only. `WorldIntent` is what a surface may
*ask* for (start a mission, select an agent, open a proof). The runtime decides.

## Three statuses that must never be merged

| Field | Moved by | Never moved by |
| --- | --- | --- |
| `execution` | run and agent lifecycle events | anything about proof |
| `proof` | `VERIFICATION_*` / `RUN_VERIFIED` only | a completed run |
| `anchor` | `applyAnchor()` with a finalized registry readback | any runtime event |

`RUN_COMPLETED` sets `execution: "COMPLETED"` and leaves `proof` untouched.
`VERIFICATION_STARTED` is what produces `COMPLETED | PENDING` — the frame that
makes **CLAIM ≠ PROOF** visible. A test asserts that pending precedes verified,
and another asserts that no runtime event can ever produce `ANCHORED`.

## Stations

A runtime may run more agents than a surface has places to show them.
`reduceWorld` assigns each agent a station, reusing the one released longest
ago. Role labels come from the runtime's payload (`role`, `agent_role`,
`capability`) or the agent id — never from the surface.

## Usage

```ts
import {
  reduceRuntimeEvents,
  applyAnchor,
  describeWorldState,
} from "../../packages/world-protocol/src";

const world = reduceRuntimeEvents(events, 4);
const anchored = applyAnchor(world, { finalized: true, reference: signature });
describeWorldState(anchored); // "EXECUTION COMPLETED · PROOF VERIFIED · ANCHOR ANCHORED"
```

## Contract reference

- `WorldEventType` — the world vocabulary
- `WorldState` — what a surface renders
- `WorldIntent` — what a surface may ask for
- `toWorldEvent` / `reduceWorld` / `reduceRuntimeEvents` — pure folds
- `applyAnchor` — the only path to `ANCHORED`

See [docs/WORLD_PROTOCOL_V1.md](../../docs/WORLD_PROTOCOL_V1.md) and
`tests/world-protocol.test.ts`.
