import test from "node:test";
import assert from "node:assert/strict";
import { SAMPLE_MISSIONS } from "../packages/demo-team/src/templates/sample-missions";
import { AGENT_TEMPLATES } from "../packages/demo-team/src/templates/agent-templates";

test("sample missions exist and have required fields", () => {
  assert.ok(SAMPLE_MISSIONS.length >= 3);
  for (const m of SAMPLE_MISSIONS.slice(0, 3)) {
    assert.ok(m.mission_id);
    assert.ok(m.title);
    assert.ok(m.objective);
    assert.ok(["SUPPORTED", "CONTRADICTED", "UNKNOWN"].includes(m.expected_verdict));
  }
});

test("agent templates cover multiple roles", () => {
  const roles = new Set(AGENT_TEMPLATES.map(t => t.agent_id));
  assert.ok(roles.size >= 4);
  assert.ok(AGENT_TEMPLATES.length >= 9);
});
