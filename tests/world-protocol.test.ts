import { test } from "node:test";
import { strict as assert } from "node:assert";
import { RuntimeEvent, RuntimeEventType } from "../packages/contracts/src";
import {
  WORLD_PROTOCOL_VERSION,
  applyAnchor,
  describeWorldState,
  initialWorldState,
  reduceRuntimeEvents,
  reduceWorld,
  toWorldEvent,
} from "../packages/world-protocol/src";

let sequence = 0;

function runtimeEvent(
  type: RuntimeEventType,
  options: { agent_id?: string; payload?: Record<string, unknown>; sequence?: number; run_id?: string } = {}
): RuntimeEvent {
  sequence = options.sequence ?? sequence + 1;
  return {
    event_id: `evt_${type}_${sequence}`,
    run_id: options.run_id ?? "run_1",
    execution_id: "exec_1",
    sequence,
    type,
    organization_id: "org_1",
    project_id: "proj_1",
    team_id: "team_1",
    team_version: "1.0.0",
    mission_id: "mission_1",
    agent_id: options.agent_id,
    payload: options.payload ?? {},
  };
}

function fold(events: readonly RuntimeEvent[], stations = 4) {
  return reduceRuntimeEvents(events, stations);
}

test("world protocol maps every canonical runtime event it represents", () => {
  const mapped: Array<[RuntimeEventType, string]> = [
    ["RUN_CREATED", "MISSION_ACCEPTED"],
    ["RUN_STARTED", "RUN_STARTED"],
    ["AGENT_STARTED", "AGENT_STARTED"],
    ["AGENT_COMPLETED", "AGENT_COMPLETED"],
    ["AGENT_FAILED", "AGENT_FAILED"],
    ["HANDOFF_CREATED", "HANDOFF"],
    ["TOOL_CALL_STARTED", "TOOL_CALL_STARTED"],
    ["TOOL_CALL_COMPLETED", "TOOL_CALL_COMPLETED"],
    ["TOOL_CALL_FAILED", "TOOL_CALL_FAILED"],
    ["EVIDENCE_RECORDED", "EVIDENCE_CAPTURED"],
    ["CLAIM_ATTRIBUTION_CHECKED", "ATTRIBUTION_CHECKED"],
    ["VERIFICATION_STARTED", "VERIFICATION_STARTED"],
    ["VERIFICATION_PASSED", "VERIFICATION_PASSED"],
    ["VERIFICATION_FAILED", "VERIFICATION_FAILED"],
    ["RUN_VERIFIED", "VERIFICATION_PASSED"],
    ["RUN_FAILED", "RUN_FAILED"],
    ["RUN_INCOMPLETE", "RUN_INCOMPLETE"],
  ];
  for (const [source, expected] of mapped) {
    const world = toWorldEvent(runtimeEvent(source));
    assert.ok(world, `${source} must map to a world event`);
    assert.equal(world.type, expected);
    assert.equal(world.source_type, source);
  }
});

test("a world event carries the runtime's own identity and ordering", () => {
  const event = runtimeEvent("AGENT_STARTED", { agent_id: "analyst" });
  const world = toWorldEvent(event);
  assert.ok(world);
  assert.equal(world.event_id, event.event_id);
  assert.equal(world.run_id, event.run_id);
  assert.equal(world.execution_id, event.execution_id);
  assert.equal(world.sequence, event.sequence);
  assert.equal(world.mission_id, event.mission_id);
});

test("a completed run does not set a proof status", () => {
  const state = fold([
    runtimeEvent("RUN_CREATED"),
    runtimeEvent("RUN_STARTED"),
    runtimeEvent("AGENT_STARTED", { agent_id: "analyst" }),
    runtimeEvent("AGENT_COMPLETED", { agent_id: "analyst" }),
  ]);
  assert.equal(state.execution, "RUNNING");
  assert.equal(state.proof, "NONE");
});

test("verification is the only thing that sets a proof status", () => {
  const started = fold([
    runtimeEvent("RUN_STARTED"),
    runtimeEvent("VERIFICATION_STARTED"),
  ]);
  assert.equal(started.execution, "COMPLETED");
  assert.equal(started.proof, "PENDING", "execution finished, proof pending");

  const passed = reduceWorld(started, toWorldEvent(runtimeEvent("RUN_VERIFIED"))!);
  assert.equal(passed.execution, "COMPLETED");
  assert.equal(passed.proof, "VERIFIED");

  const failed = reduceWorld(
    started,
    toWorldEvent(runtimeEvent("VERIFICATION_FAILED", { payload: { reason: "digest mismatch" } }))!
  );
  assert.equal(failed.proof, "FAILED");
  assert.equal(failed.failure, "digest mismatch");
});

test("PENDING is observable before VERIFIED in a full recorded run", () => {
  const events = [
    runtimeEvent("RUN_CREATED"),
    runtimeEvent("RUN_STARTED"),
    runtimeEvent("AGENT_STARTED", { agent_id: "analyst" }),
    runtimeEvent("AGENT_COMPLETED", { agent_id: "analyst" }),
    runtimeEvent("VERIFICATION_STARTED"),
    runtimeEvent("RUN_VERIFIED"),
  ];
  const seen: Array<string> = [];
  let state = initialWorldState();
  for (const event of events) {
    const world = toWorldEvent(event);
    if (!world) continue;
    state = reduceWorld(state, world);
    const key = `${state.execution}|${state.proof}`;
    if (seen[seen.length - 1] !== key) seen.push(key);
  }
  assert.ok(seen.includes("COMPLETED|PENDING"), `expected a pending frame, saw ${seen.join(" -> ")}`);
  assert.ok(
    seen.indexOf("COMPLETED|PENDING") < seen.indexOf("COMPLETED|VERIFIED"),
    "pending must precede verified"
  );
});

test("roles come from the runtime, never from the surface", () => {
  const state = fold([
    runtimeEvent("AGENT_STARTED", { agent_id: "a1", payload: { role: "ANALYST" } }),
    runtimeEvent("AGENT_STARTED", { agent_id: "a2", payload: { capability: "CRITIC" } }),
    runtimeEvent("AGENT_STARTED", { agent_id: "report_writer" }),
  ]);
  const roles = state.stations.filter((s) => s.agent_id).map((s) => s.role);
  assert.deepEqual(roles, ["ANALYST", "CRITIC", "REPORT WRITER"]);
});

test("more agents than stations reuse the station released longest ago", () => {
  const state = fold(
    [
      runtimeEvent("AGENT_STARTED", { agent_id: "a1" }),
      runtimeEvent("AGENT_COMPLETED", { agent_id: "a1" }),
      runtimeEvent("AGENT_STARTED", { agent_id: "a2" }),
      runtimeEvent("AGENT_COMPLETED", { agent_id: "a2" }),
      runtimeEvent("AGENT_STARTED", { agent_id: "a3" }),
    ],
    2
  );
  assert.equal(state.stations.length, 2);
  const occupied = state.stations.map((s) => s.agent_id);
  assert.ok(occupied.includes("a3"), "the third agent must get a station");
  assert.equal(new Set(occupied).size, 2, "stations stay distinct");
});

test("a handoff reserves its destination and can target the proof core", () => {
  const between = fold([
    runtimeEvent("AGENT_STARTED", { agent_id: "a1" }),
    runtimeEvent("HANDOFF_CREATED", { agent_id: "a1", payload: { from_agent_id: "a1", to_agent_id: "a2" } }),
  ]);
  assert.equal(between.handoffs.length, 1);
  assert.equal(between.handoffs[0].from_agent, "a1");
  assert.equal(between.handoffs[0].to_agent, "a2");
  assert.equal(between.handoffs[0].to_core, false);
  assert.notEqual(between.handoffs[0].to_station, null, "the destination must have a station to travel to");

  const toCore = fold([
    runtimeEvent("AGENT_STARTED", { agent_id: "a1" }),
    runtimeEvent("HANDOFF_CREATED", { agent_id: "a1", payload: { from_agent_id: "a1" } }),
  ]);
  assert.equal(toCore.handoffs[0].to_core, true);
  assert.equal(toCore.handoffs[0].to_agent, null);
});

test("evidence becomes an artifact and tool calls are counted", () => {
  const state = fold([
    runtimeEvent("TOOL_CALL_STARTED", { agent_id: "a1" }),
    runtimeEvent("TOOL_CALL_STARTED", { agent_id: "a1" }),
    runtimeEvent("TOOL_CALL_COMPLETED", { agent_id: "a1" }),
    runtimeEvent("EVIDENCE_RECORDED", { agent_id: "a1", payload: { kind: "artifact", digest: "sha256:abc" } }),
  ]);
  assert.equal(state.active_tool_calls, 1);
  assert.equal(state.artifacts.length, 1);
  assert.equal(state.artifacts[0].kind, "artifact");
  assert.equal(state.artifacts[0].digest, "sha256:abc");
});

test("a replayed or out-of-order event never moves the world backwards", () => {
  const start = fold([runtimeEvent("RUN_STARTED"), runtimeEvent("VERIFICATION_STARTED")]);
  const stale = reduceWorld(start, toWorldEvent(runtimeEvent("RUN_CREATED", { sequence: 1 }))!);
  assert.equal(stale.proof, "PENDING", "a stale event must not reset proof");
  assert.equal(stale.sequence, start.sequence);
});

test("no runtime event can produce an anchored state", () => {
  const every: RuntimeEventType[] = [
    "RUN_CREATED", "RUN_STARTED", "AGENT_STARTED", "AGENT_COMPLETED", "AGENT_FAILED",
    "HANDOFF_CREATED", "EVIDENCE_RECORDED", "VERIFICATION_STARTED", "VERIFICATION_PASSED",
    "TOOL_CALL_STARTED", "TOOL_CALL_COMPLETED", "TOOL_CALL_FAILED", "CLAIM_ATTRIBUTION_CHECKED",
    "VERIFICATION_FAILED", "RUN_VERIFIED", "RUN_FAILED", "RUN_INCOMPLETE",
  ];
  const state = fold(every.map((type) => runtimeEvent(type, { agent_id: "a1" })));
  assert.equal(state.anchor, "UNANCHORED", "an anchor is read back from the chain, never asserted by a run");
});

test("only a finalized registry readback anchors the world", () => {
  const base = fold([runtimeEvent("RUN_STARTED"), runtimeEvent("RUN_VERIFIED")]);
  assert.equal(applyAnchor(base, { finalized: false }).anchor, "UNANCHORED");
  assert.equal(applyAnchor(base, { finalized: false, pending: true }).anchor, "PENDING");
  assert.equal(applyAnchor(base, { finalized: false, failed: true }).anchor, "FAILED");

  const anchored = applyAnchor(base, { finalized: true, reference: "tx_27ArGoAkr" });
  assert.equal(anchored.anchor, "ANCHORED");
  assert.equal(anchored.anchor_reference, "tx_27ArGoAkr");
  assert.equal(anchored.proof, "VERIFIED", "anchoring does not change the proof verdict");
});

test("the initial state is idle, unproven and unanchored", () => {
  const state = initialWorldState();
  assert.equal(state.protocol, WORLD_PROTOCOL_VERSION);
  assert.equal(state.execution, "IDLE");
  assert.equal(state.proof, "NONE");
  assert.equal(state.anchor, "UNANCHORED");
  assert.equal(state.stations.length, 4);
  assert.equal(describeWorldState(state), "EXECUTION IDLE · PROOF NONE · ANCHOR UNANCHORED");
});
