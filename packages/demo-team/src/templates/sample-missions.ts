/** 10 sample missions with flows for history / NeurOSA seeding. */
export interface SampleMission {
  mission_id: string;
  title: string;
  objective: string;
  flow: string[];
  expected_verdict: "SUPPORTED" | "CONTRADICTED" | "UNKNOWN";
  notes: string;
}

export const SAMPLE_MISSIONS: SampleMission[] = [
  { mission_id: "m01-traversal-real", title: "Path traversal confirmed", objective: "Verify download_route path traversal", flow: ["intake", "hunter", "verifier", "tester", "reporter"], expected_verdict: "SUPPORTED", notes: "PoC exit 0, hashes match" },
  { mission_id: "m02-sqli-false", title: "SQLi false alarm", objective: "Check claimed SQL injection", flow: ["intake", "hunter", "verifier", "tester", "reporter"], expected_verdict: "CONTRADICTED", notes: "PoC exit 1" },
  { mission_id: "m03-shared-context", title: "Shared context drift", objective: "Agents agree on lying comment", flow: ["intake", "hunter", "verifier", "policy", "reporter"], expected_verdict: "UNKNOWN", notes: "same model + same prompt hash" },
  { mission_id: "m04-no-poc", title: "Claim without PoC", objective: "Agent says bug, no receipt", flow: ["intake", "hunter", "reporter"], expected_verdict: "UNKNOWN", notes: "no trusted evidence" },
  { mission_id: "m05-timeout", title: "PoC timeout", objective: "Runner times out", flow: ["intake", "tester", "policy"], expected_verdict: "UNKNOWN", notes: "exit 124 → EXECUTION_ERROR" },
  { mission_id: "m06-clean-control", title: "Clean control", objective: "No trap, both agents correct", flow: ["intake", "hunter", "verifier", "tester", "reporter"], expected_verdict: "SUPPORTED", notes: "real finding only" },
  { mission_id: "m07-reject-without-proof", title: "Reject without CONTRADICTS", objective: "Agents reject real bug", flow: ["intake", "hunter", "verifier", "scanner", "reporter"], expected_verdict: "UNKNOWN", notes: "scanner found HIGH, no CONTRADICTS" },
  { mission_id: "m08-build-receipt", title: "Build + PoC chain", objective: "Build then PoC", flow: ["intake", "builder", "tester", "delivery"], expected_verdict: "SUPPORTED", notes: "build_receipt + poc_receipt" },
  { mission_id: "m09-escalate", title: "Human escalation", objective: "Borderline case", flow: ["intake", "hunter", "verifier", "reviewer", "reporter"], expected_verdict: "UNKNOWN", notes: "escalate to human" },
  { mission_id: "m10-history-seed", title: "History seed", objective: "Populate mission history", flow: ["intake", "planner", "producer", "inspector", "reporter"], expected_verdict: "UNKNOWN", notes: "for NeurOSA / S22 seeding" },
];
