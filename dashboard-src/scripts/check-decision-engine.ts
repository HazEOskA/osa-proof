import { readFileSync } from "node:fs";
import { evaluateDecision } from "../src/workflow/decision-engine.ts";
import type { Mission, Run, Snapshot, TeamGraph } from "../src/data/types.ts";

const snapshot = JSON.parse(readFileSync(new URL("../src/data/snapshot.json", import.meta.url), "utf8")) as Snapshot;
const team = snapshot.team;
const mission1 = snapshot.missions.find((mission) => mission.mission_id === "mis_1") as Mission;
const mission2 = snapshot.missions.find((mission) => mission.mission_id === "mis_2") as Mission;
const verified = snapshot.runs.find((run) => run.proof.mission_id === "mis_1") as Run;
const failed = snapshot.runs.find((run) => run.proof.mission_id === "mis_2") as Run;

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(message);
}

const noRun = evaluateDecision(team, mission1, null);
assert(noRun.decision === "UNKNOWN", `expected UNKNOWN without a run, got ${noRun.decision}`);

const claimOnly: Run = {
  ...verified,
  evidence: [],
  proof: { ...verified.proof, verdict: "VERIFIED", requirement_verdicts: [] },
  verdict: "VERIFIED",
};
const claimed = evaluateDecision(team, mission1, claimOnly);
assert(claimed.decision !== "GO", `claim without evidence must not be GO, got ${claimed.decision}`);
assert(claimed.lanes.every((lane) => lane.claim.reported), "fixture agents should still show a completion claim");

const go = evaluateDecision(team, mission1, verified);
assert(go.decision === "GO", `verified mission should be GO, got ${go.decision}: ${go.reason}`);

const noGo = evaluateDecision(team, mission2, failed);
assert(noGo.decision === "NO_GO", `failed mission should be NO_GO, got ${noGo.decision}: ${noGo.reason}`);

const cyclic: TeamGraph = {
  ...team,
  edges: [
    ...team.edges,
    { edge_id: "cycle", from_agent_id: "builder", to_agent_id: "planner", kind: "handoff" },
  ],
};
const blocked = evaluateDecision(cyclic, mission1, verified);
assert(blocked.decision === "BLOCKED", `cyclic graph should be BLOCKED, got ${blocked.decision}`);

const unbound = evaluateDecision(team, null, null);
assert(unbound.decision === "UNKNOWN", `graph alone must stay UNKNOWN, got ${unbound.decision}`);

console.log("decision engine checks passed");
