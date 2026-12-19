import assert from "node:assert/strict";
import test from "node:test";
import { NeurosaMemoryAdapter } from "../packages/adapters/src/brain";
import { verifyMemoryContext, sealMemoryEvent, verifyMemoryEvent } from "../packages/brain/src/memory";
import { digest } from "../packages/proof-core/src/canonical";
import type { BrainMemoryContext } from "../packages/contracts/src";

const scope = { organization_id: "n8", project_id: "n8-project", mission_id: "n8-read-policy" };
function fixture(override: Record<string, unknown> = {}) {
  const requests: Record<string, unknown>[] = [];
  const adapter = new NeurosaMemoryAdapter({ baseUrl: "http://127.0.0.1:8644", token: "synthetic-token-".repeat(3),
    brainId: "brain", organizationId: scope.organization_id, projectId: scope.project_id,
    fetch: async (url, init) => {
      if (String(url).endsWith("/status")) return Response.json({ brainId: "brain", ledgerValid: true });
      const request = JSON.parse(String(init?.body)) as Record<string, unknown>; requests.push(request);
      return Response.json({ brainId: "brain", ledgerValid: true, ledgerHead: "test-ledger", text: "", references: [], truncated: false,
        mode: request.mode, projectId: request.projectId, scope: request.scope ?? "ALL_ACTIONS", restrictions: [], ...override });
    } });
  return { adapter, requests };
}
test("N8: HISTORY explicitly binds project, upstream mode and restrictions to the context hash", async () => {
  const restriction = { subjectId: "subject-a", scope: "EMAIL", ledgerEventId: "restriction-event" };
  const { adapter, requests } = fixture({ restrictions: [restriction] });
  const context = await adapter.recall(scope, "later correction", 512);
  assert.equal(requests[0].projectId, scope.project_id);
  assert.equal(requests[0].mode, "HISTORY");
  assert.deepEqual(context.read_policy, { schema: "osa.neurosa_read_policy.v1", project_id: scope.project_id,
    mode: "HISTORY", action_scope: "ALL_ACTIONS", restrictions: [restriction] });
  verifyMemoryContext(context);
  assert.throws(() => verifyMemoryContext({ ...context, read_policy: { ...context.read_policy!, mode: "CURRENT" } }), /MEMORY_CONTEXT_REJECTED/);
});
test("N8: explicit CURRENT may be empty after observation import; it is not promoted to actionable", async () => {
  const { adapter } = fixture();
  const context = await adapter.recall(scope, "test", 512, { mode: "CURRENT" });
  assert.equal(context.read_policy?.mode, "CURRENT");
  assert.deepEqual(context.references, []);
});
test("N8: wrong project, mode, action scope, legacy and malformed restrictions fail closed", async () => {
  for (const override of [{ projectId: "other" }, { mode: "CURRENT" }, { scope: "EMAIL" }, { legacy: true },
    { restrictions: undefined }, { restrictions: [{ subjectId: "subject-a", scope: "MADE_UP", ledgerEventId: "event" }] }]) {
    await assert.rejects(fixture(override).adapter.recall(scope, "test", 512), /NEUROSA_CONTEXT_REJECTED/);
  }
});
test("N8: CURRENT references must be eligible/current and requested subject is hash-bound", async () => {
  const eligible = { documentId: "doc", mode: "CURRENT", actionable: false, status: "OPEN", eligibility: "ELIGIBLE", sourceCurrent: true };
  const f = fixture({ references: [eligible] });
  const accepted = await f.adapter.recall(scope, "test", 512, { mode: "CURRENT", subjectId: "subject-a" });
  assert.equal(accepted.read_policy?.subject_id, "subject-a"); assert.equal(f.requests[0].subjectId, "subject-a");
  for (const change of [{ actionable: true }, { status: "CLOSED" }, { eligibility: "UNKNOWN" }, { sourceCurrent: false }, { mode: "HISTORY" }])
    await assert.rejects(fixture({ references: [{ ...eligible, ...change }] }).adapter.recall(scope, "test", 512, { mode: "CURRENT" }), /NEUROSA_CONTEXT_REJECTED/);
});
test("N8: ACTIONABLE requires an explicit scope and validated eligible references", async () => {
  const noScope = fixture();
  await assert.rejects(noScope.adapter.recall(scope, "test", 512, { mode: "ACTIONABLE" }), /INVALID_MEMORY_READ_POLICY/);
  assert.equal(noScope.requests.length, 0);
  const eligible = { documentId: "doc", mode: "ACTIONABLE", actionable: true, status: "OPEN", eligibility: "ELIGIBLE", sourceCurrent: true };
  const accepted = await fixture({ references: [eligible] }).adapter.recall(scope, "test", 512, { mode: "ACTIONABLE", scope: "EMAIL" });
  assert.equal(accepted.read_policy?.action_scope, "EMAIL");
  for (const change of [{ actionable: false }, { status: "CLOSED" }, { eligibility: "REQUIRES_APPROVAL" }, { sourceCurrent: false }, { mode: "HISTORY" }])
    await assert.rejects(fixture({ references: [{ ...eligible, ...change }] }).adapter.recall(scope, "test", 512, { mode: "ACTIONABLE", scope: "EMAIL" }), /NEUROSA_CONTEXT_REJECTED/);
});
test("N8: original historical v1 context and CHAT_PROVENANCE receipts remain verifiable", () => {
  const body = { scope, brain_id: "brain", ledger_head: "old-ledger", text: "historical source", references: [], truncated: false };
  const old: BrainMemoryContext = { ...body, context_sha256: digest(body) };
  verifyMemoryContext(old);
  const response = { text: "historical answer", request_sha256: "a".repeat(64) };
  const event = sealMemoryEvent({ scope, kind: "CHAT_PROVENANCE", verification_scope: "Historical provenance only",
    data: { memory: old, response, response_sha256: digest(response.text) } });
  verifyMemoryEvent(event);
  assert.equal(old.read_policy, undefined);
});
