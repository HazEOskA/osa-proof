import { verifyMastraOsaMissionRecord } from "../integrations/mastra/verify-mission";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Mission, TeamGraph } from "../packages/contracts/src";
import { createAgentKeyPair, signTrustPayload } from "../packages/identity/src/agent-crypto";
import { digest, receiptProvenancePayload, sealProofReceipt, verifyCompletedMission, verifyMissionExecution } from "../packages/proof-core/src";
import { ExecutorRegistry, FileMissionStore, MemoryMissionStore, MissionKernel, OsaRuntime } from "../packages/runtime/src";

const graph: TeamGraph = {
  organization_id: "tenant-a", project_id: "project-a", team_id: "team-a", version: "1",
  agents: [{ agent_id: "plan", role: "planner", executor_ref: "plan" }, { agent_id: "build", role: "builder", executor_ref: "build" }],
  edges: [{ edge_id: "handoff", from_agent_id: "plan", to_agent_id: "build", kind: "handoff" }],
};
const mission = (id = "mission-a"): Mission => ({
  organization_id: graph.organization_id, project_id: graph.project_id, mission_id: id,
  team_id: graph.team_id, team_version: graph.version, entry_agent_id: "plan", objective: "build an artifact",
  input: { request: "build" }, requirements: [{ requirement_id: "built", type: "evidence_field_equals", agent_id: "build", evidence_kind: "artifact", field: "status", expected: "built" }],
});
function registry(status = "built", onBuild = () => {}): ExecutorRegistry {
  const registry = new ExecutorRegistry();
  registry.register("plan", ({ input }) => ({ output: input, evidence: [] }));
  registry.register("build", ({ input }) => { onBuild(); return { output: input, evidence: [{ kind: "artifact", data: { status } }] }; });
  return registry;
}

test("mission lifecycle comes from real runtime and completion seals the bound receipts", async () => {
  const kernel = new MissionKernel();
  const created = await kernel.create(mission(), graph);
  assert.equal(created.state, "CREATED");
  assert.deepEqual(created.task_graph.nodes[1].depends_on, [created.task_graph.nodes[0].task_id]);
  let builds = 0;
  const executors = registry("built", () => builds++);
  const run = await kernel.execute(created.mission.mission_id, executors);
  const completed = (await kernel.get(created.mission.mission_id))!;
  assert.equal(completed.state, "COMPLETED");
  verifyCompletedMission(completed);
  const alteredReplay = structuredClone(completed);
  alteredReplay.run!.events[0].payload.injected = true;
  assert.throws(() => verifyCompletedMission(alteredReplay), /runtime replay rejected/);
  const missingReplayEvent = structuredClone(completed);
  missingReplayEvent.run!.events.pop();
  assert.throws(() => verifyCompletedMission(missingReplayEvent), /runtime replay rejected/);
  // Rehashing an incomplete timeline must not make an execution complete.
  const missingAllReplay = structuredClone(completed);
  missingAllReplay.run!.events = [];
  missingAllReplay.timeline = missingAllReplay.timeline.filter(e => e.payload.run_id === undefined && e.payload.execution_id === undefined);
  missingAllReplay.timeline.forEach((e, i, events) => {
    e.event_id = `${mission().mission_id}:mission:${i + 1}`;
    if (i) e.causation_id = events[i - 1].event_id; else delete e.causation_id;
  });
  const { receipt_sha256: _missingHash, ...missingBody } = missingAllReplay.mission_receipt!;
  const missingResealed = { ...missingBody, timeline_sha256: digest(missingAllReplay.timeline) };
  missingAllReplay.mission_receipt = { ...missingResealed, receipt_sha256: digest(missingResealed) };
  assert.throws(() => verifyCompletedMission(missingAllReplay), /replay incomplete/);
  const foreignTimeline = structuredClone(completed);
  foreignTimeline.timeline[0].tenant_id = "foreign";
  const { receipt_sha256: _foreignHash, ...foreignBody } = foreignTimeline.mission_receipt!;
  const foreignResealed = { ...foreignBody, timeline_sha256: digest(foreignTimeline.timeline) };
  foreignTimeline.mission_receipt = { ...foreignResealed, receipt_sha256: digest(foreignResealed) };
  assert.throws(() => verifyCompletedMission(foreignTimeline), /replay incomplete/);
  assert.deepEqual(completed.timeline.filter((e) => e.event_type.startsWith("MISSION_")).map((e) => e.event_type), ["MISSION_CREATED", "MISSION_PLANNED", "MISSION_EXECUTING", "MISSION_VERIFYING", "MISSION_COMPLETED"]);
  assert.ok(completed.timeline.every((e) => e.mission_id === mission().mission_id && e.tenant_id === graph.organization_id));
  assert.equal(completed.timeline.find((e) => e.event_type === "EVIDENCE_RECORDED")?.evidence[0], run.evidence[0].evidence_id);
  assert.equal((await kernel.execute(created.mission.mission_id, executors)).execution_id, run.execution_id);
  assert.equal(builds, 1);
  const modifiedTasks = structuredClone(completed);
  modifiedTasks.task_graph.nodes = [];
  const { receipt_sha256: _sha, ...receipt } = modifiedTasks.mission_receipt!;
  const forgedBody = { ...receipt, task_graph_sha256: digest(modifiedTasks.task_graph) };
  modifiedTasks.mission_receipt = { ...forgedBody, receipt_sha256: digest(forgedBody) };
  assert.throws(() => verifyCompletedMission(modifiedTasks), /MissionReceipt rejected/);
  completed.timeline[0].payload.tamper = true;
  assert.throws(() => verifyCompletedMission(completed), /MissionReceipt rejected/);
});

test("failure and missing evidence cannot complete a mission", async () => {
  for (const status of ["wrong", "missing"]) {
    const kernel = new MissionKernel();
    const executors = registry(status);
    if (status === "missing") executors.register("build", () => ({ output: {}, evidence: [] }));
    await kernel.create(mission(), graph);
    await kernel.execute(mission().mission_id, executors);
    const record = (await kernel.get(mission().mission_id))!;
    assert.equal(record.state, "FAILED");
    assert.equal(record.verification_receipt, undefined);
    assert.equal(record.mission_receipt, undefined);
    await assert.rejects(kernel.execute(mission().mission_id, executors), /illegal mission transition/);
  }
});

test("runtime failure overrides earlier satisfying evidence", async () => {
  const kernel = new MissionKernel();
  const input = mission(); input.requirements[0].agent_id = "plan";
  const executors = registry();
  executors.register("plan", () => ({ output: {}, evidence: [{ kind: "artifact", data: { status: "built" } }] }));
  executors.register("build", () => { throw new Error("crashed"); });
  await kernel.create(input, graph);
  assert.equal((await kernel.execute(input.mission_id, executors)).verdict, "FAILED");
  const record = (await kernel.get(input.mission_id))!;
  assert.equal(record.state, "FAILED");
  assert.equal(record.task_graph.nodes[1].state, "FAILED");
});

test("validation and policy reject work before any executor runs", async () => {
  const kernel = new MissionKernel();
  await assert.rejects(kernel.create({ ...mission(), organization_id: "other-tenant" }, graph), /tenant/);
  await assert.rejects(kernel.create({ ...mission(), budget: { max_tasks: 1 } }, graph), /budget/);
  await assert.rejects(kernel.create({ ...mission(), policy: { allowed_executor_refs: ["plan"] } }, graph), /denied/);
  const duplicate = mission(); duplicate.requirements.push(duplicate.requirements[0]);
  await assert.rejects(kernel.create(duplicate, graph), /requirement/);
  await assert.rejects(kernel.create(mission(), { ...graph, edges: [...graph.edges, { edge_id: "cycle", from_agent_id: "build", to_agent_id: "plan", kind: "handoff" }] }), /cycle/);
  assert.equal(await kernel.get(mission().mission_id), undefined);
});

test("receipt tampering, foreign tenant/mission and consistently resealed false verdict are rejected", async () => {
  const input = mission();
  const run = await new OsaRuntime(registry()).run(graph, input);
  verifyMissionExecution(graph, input, run);
  assert.throws(() => verifyMissionExecution(graph, { ...input, mission_id: "foreign" }, run), /rejected/);
  assert.throws(() => verifyMissionExecution({ ...graph, organization_id: "foreign" }, { ...input, organization_id: "foreign" }, run), /rejected/);
  const tampered = structuredClone(run); tampered.evidence[0].data.status = "wrong";
  assert.throws(() => verifyMissionExecution(graph, input, tampered), /rejected/);
  const failed = await new OsaRuntime(registry("wrong")).run(graph, input);
  const { proof_id, receipt_sha256, ...body } = failed.proof;
  failed.proof = sealProofReceipt({ ...body, verdict: "VERIFIED", requirement_verdicts: body.requirement_verdicts.map((r) => ({ ...r, verdict: "VERIFIED" })) });
  failed.verdict = "VERIFIED";
  assert.throws(() => verifyMissionExecution(graph, input, failed), /rejected/);
});

test("independent mission verifier rejects a pinned executor excluded by policy", async () => {
  const input = mission();
  input.policy = { allowed_executor_refs: ["plan", "build"] };
  const run = await new OsaRuntime(registry()).run(graph, input);
  verifyMissionExecution(graph, input, run);
  const denied = { ...input, policy: { allowed_executor_refs: ["plan"] } };
  assert.throws(() => verifyMissionExecution(graph, denied, run), /executor policy rejected/);
});

test("cancellation is terminal and active cancellation fails closed", async () => {
  const kernel = new MissionKernel();
  await kernel.create(mission(), graph);
  assert.equal((await kernel.cancel(mission().mission_id)).state, "CANCELLED");
  await assert.rejects(kernel.execute(mission().mission_id, registry()), /illegal/);
  await assert.rejects(kernel.cancel(mission().mission_id), /illegal/);
  const active = new MissionKernel(); await active.create(mission(), graph);
  const executors = registry();
  executors.register("build", async () => {
    await assert.rejects(active.cancel(mission().mission_id), /illegal/);
    return { output: {}, evidence: [{ kind: "artifact", data: { status: "built" } }] };
  });
  assert.equal((await active.execute(mission().mission_id, executors)).verdict, "VERIFIED");
});

test("optimistic concurrency prevents duplicate create and concurrent execution", async () => {
  const store = new MemoryMissionStore();
  const a = new MissionKernel(store), b = new MissionKernel(store);
  await a.create(mission(), graph);
  await assert.rejects(b.create(mission(), graph), /conflict/);
  let builds = 0;
  const outcomes = await Promise.allSettled([a.execute(mission().mission_id, registry("built", () => builds++)), b.execute(mission().mission_id, registry("built", () => builds++))]);
  assert.equal(outcomes.filter((o) => o.status === "fulfilled").length, 1);
  assert.equal(builds, 1);
});

test("filesystem snapshot survives restart and cannot silently change or traverse paths", async () => {
  const directory = await mkdtemp(join(tmpdir(), "osa-mission-"));
  try {
    const input = mission("../../outside");
    const first = new MissionKernel(new FileMissionStore(directory));
    await first.create(input, graph);
    await first.execute(input.mission_id, registry());
    const second = new MissionKernel(new FileMissionStore(directory));
    const restored = (await second.get(input.mission_id))!;
    verifyCompletedMission(restored);
    let builds = 0;
    await second.execute(input.mission_id, registry("built", () => builds++));
    assert.equal(builds, 0);
    const files = await readdir(directory);
    assert.deepEqual(files, [`${digest(input.mission_id)}.json`]);
    const file = join(directory, files[0]);
    const envelope = JSON.parse(await readFile(file, "utf8"));
    envelope.record.state = "FAILED";
    await writeFile(file, JSON.stringify(envelope));
    await assert.rejects(second.get(input.mission_id), /integrity/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("separate file stores fence concurrent writers and stale revisions", async () => {
  const directory = await mkdtemp(join(tmpdir(), "osa-mission-cas-"));
  try {
    const a = new FileMissionStore(directory), b = new FileMissionStore(directory);
    await new MissionKernel(a).create(mission(), graph);
    const original = (await a.get(mission().mission_id))!;
    const next = { ...original, revision: original.revision + 1 };
    const results = await Promise.allSettled([a.save(next, original.revision), b.save(next, original.revision)]);
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    await assert.rejects(b.save(next, original.revision), /conflict/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("restart refuses to re-execute an unresolved active mission", async () => {
  const store = new MemoryMissionStore();
  const kernel = new MissionKernel(store);
  const created = await kernel.create(mission(), graph);
  await store.save({ ...created, state: "EXECUTING", revision: created.revision + 1 }, created.revision);
  const restarted = new MissionKernel(store);
  let executions = 0;
  await assert.rejects(restarted.execute(mission().mission_id, registry("built", () => executions++)), /illegal/);
  assert.equal(executions, 0);
});

test("Mastra bridge verifies a real completed MissionRecord and rejects tampering", async () => {
  const kernel = new MissionKernel();
  const id = "mastra-real-verifier-fixture";
  await kernel.create(mission(id), graph);
  const run = await kernel.execute(id, registry());
  const record = (await kernel.get(id))!;
  const expected = {
    mission_id: id,
    run_id: run.run_id,
    execution_id: run.execution_id,
    receipt_sha256: record.mission_receipt!.receipt_sha256,
  };
  assert.equal(verifyMastraOsaMissionRecord(record, expected), true);
  assert.throws(() => verifyMastraOsaMissionRecord(record, { ...expected, execution_id: "foreign" }), /MASTRA_OSA_BINDING_MISMATCH/);
  const tampered = structuredClone(record);
  tampered.timeline[0].payload.injected = true;
  assert.throws(() => verifyMastraOsaMissionRecord(tampered, expected), /MissionReceipt rejected/);
  const changedEvidence = structuredClone(record);
  changedEvidence.run!.evidence[0].data.status = "wrong";
  assert.throws(() => verifyMastraOsaMissionRecord(changedEvidence, expected), /VerificationReceipt rejected/);
});

test("mission verifier CLI requires all provenance options and a PASS verdict", async (t) => {
  const kernel = new MissionKernel();
  const input = mission();
  await kernel.create(input, graph);
  const run = await kernel.execute(input.mission_id, registry());
  const record = await kernel.get(input.mission_id);
  const keys = createAgentKeyPair();
  const signature = signTrustPayload(receiptProvenancePayload(run.proof), keys.private_key_pem, keys.key_id);

  const directory = await mkdtemp(join(tmpdir(), "osa-provenance-cli-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const recordFile = join(directory, "record.json");
  const signatureFile = join(directory, "signature.json");
  const keyFile = join(directory, "trusted.pem");
  const bindingFile = join(directory, "binding.json");
  await Promise.all([
    writeFile(recordFile, JSON.stringify(record)),
    writeFile(signatureFile, JSON.stringify(signature)),
    writeFile(keyFile, keys.public_key_pem),
    writeFile(bindingFile, JSON.stringify(run.proof.binding)),
  ]);

  const options = [
    ["--signature", signatureFile],
    ["--trusted-key", keyFile],
    ["--expected-binding", bindingFile],
  ];
  const script = join(__dirname, "../../scripts/verify-mission-record.cjs");
  const runCli = (flags: string[], expectedExit: number) => {
    const result = spawnSync(process.execPath, [script, recordFile, ...flags], { encoding: "utf8" });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    assert.equal(result.status, expectedExit, result.stderr || result.stdout);
    if (expectedExit === 1) {
      assert.equal(result.stdout, "");
      assert.deepEqual(JSON.parse(result.stderr), { status: "REJECTED", code: "MISSION_RECORD_VERIFICATION_FAILED" });
    } else {
      assert.equal(result.stderr, "");
      assert.equal(JSON.parse(result.stdout).status, "VERIFIED");
    }
    return result.stdout;
  };

  for (let mask = 0; mask < 8; mask++) {
    const selected = options.filter((_, index) => mask & (1 << index));
    await t.test(selected.map(([name]) => name).join(" ") || "no provenance options", () => {
      const expectedIssuer = mask === 0 ? "UNKNOWN" : mask === 7 ? "PASS" : undefined;
      const stdout = runCli(selected.flat(), expectedIssuer ? 0 : 1);
      if (expectedIssuer) assert.equal(JSON.parse(stdout).issuer_signature, expectedIssuer);
    });
  }

  const invalidInputs = [
    ["wrong key", 1, createAgentKeyPair().public_key_pem],
    ["wrong signature", 0, JSON.stringify({ ...signature, value: Buffer.alloc(64).toString("base64url") })],
    ["wrong binding", 2, JSON.stringify({ ...run.proof.binding, execution_id: "foreign" })],
    ["empty trusted key yields UNKNOWN", 1, ""],
    ["null signature yields UNKNOWN", 0, "null"],
  ] as const;
  for (const [name, index, value] of invalidInputs) {
    await t.test(name, async () => {
      const invalidFile = join(directory, "invalid-input");
      await writeFile(invalidFile, value);
      const flags = options.flatMap(([flag, file], optionIndex) => [flag, optionIndex === index ? invalidFile : file]);
      runCli(flags, 1);
    });
  }
});
