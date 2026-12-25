import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { ApiState, createApiServer } from "../apps/api/src";
import { createDevFixtureRegistry } from "../apps/api/src/server";
import type { Identity } from "../packages/contracts/src";
import { bindDraftScope } from "../dashboard-src/src/lib/workspace-scope";

const identity = (name: string, roles = ["operator"]): Identity => ({
  identity_id: `idn_${name}`, provider: "github", subject: `github:${name}`, display_name: name,
  organization_id: `org_${name}`, project_ids: [`project_${name}`], roles, verified: true,
});
const team = (name: string) => ({
  organization_id: `org_${name}`, project_id: `project_${name}`, team_id: "shared", version: "1",
  agents: [{ agent_id: "planner", role: "Planner", executor_ref: "dev.planner.v1" }], edges: [],
});
const mission = {
  mission_id: "mission_a", organization_id: "org_a", project_id: "project_a", team_id: "shared", team_version: "1",
  entry_agent_id: "planner", objective: "Private objective", input: {},
  requirements: [{ requirement_id: "plan", type: "evidence_field_equals", evidence_kind: "plan", field: "status", expected: "ready" }],
};

async function withApi(run: (call: (method: string, path: string, token?: string, body?: unknown) => Promise<{ status: number; body: any }>, state: ApiState) => Promise<void>, authMode: "session" | "open" = "session") {
  const state = new ApiState(undefined, undefined, undefined, authMode);
  const server = createApiServer(createDevFixtureRegistry(), state, { mode: "fixture" });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    await run(async (method, path, token, body) => {
      const response = await fetch(base + path, {
        method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    }, state);
  } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}

test("another organization cannot use a tenant's runs, deployments, queue or experiments", async () => {
  await withApi(async (call, state) => {
    const a = state.sessions.create(identity("a")).token, b = state.sessions.create(identity("b")).token;
    assert.equal((await call("POST", "/teams", a, team("a"))).status, 201);
    assert.equal((await call("POST", "/missions", a, mission)).status, 201);
    assert.equal((await call("POST", "/missions/mission_a/plan", a, {})).status, 200);
    const run = (await call("POST", "/missions/mission_a/run", a, {})).body.run_id;
    const deploy = { team_id: "shared", version: "1", environment: "preview" };
    const deployment = (await call("POST", "/deployments", a, deploy)).body.deployment_id;
    const job = (await call("POST", "/queue", a, { mission_id: "mission_a" })).body.job_id;
    assert.equal((await call("POST", "/evaluators", a, { evaluator_id: "review", spec: { type: "human_label", choices: [0, 1] } })).status, 201);
    assert.equal((await call("POST", "/datasets", a, { dataset_id: "d", name: "D", examples: [{ example_id: "one", objective: "x", input: {}, requirements: mission.requirements }] })).status, 201);
    const label = { evaluator_id: "review", labeler: "person", score: 0 };

    const attacks: Array<[string, string, unknown?]> = [
      ["GET", `/runs/${run}/evaluations`], ["POST", `/runs/${run}/evaluations`, { evaluator_ids: ["review"] }],
      ["POST", `/runs/${run}/labels`, label], ["POST", "/deployments", deploy], ["GET", `/deployments/${deployment}`],
      ["POST", `/deployments/${deployment}/promote`, {}], ["POST", `/deployments/${deployment}/run`, { mission }],
      ["POST", "/deployments/rollback", { team_id: "shared", environment: "preview" }],
      ["POST", "/queue", { mission_id: "mission_a" }], ["DELETE", `/queue/${job}`],
      ["POST", "/policies/evaluate", { team_id: "shared", version: "1" }],
      ["POST", "/experiments", { dataset_id: "d", team_id: "shared", version: "1", evaluator_ids: ["review"] }],
    ];
    for (const [method, path, body] of attacks) {
      const denied = await call(method, path, b, body);
      assert.equal(denied.status, 403, `${method} ${path}`);
      assert.deepEqual(denied.body, { error: "TENANT_SCOPE_DENIED" });
    }

    assert.equal((await call("GET", `/runs/${run}/evaluations`, a)).body.length, 0, "the rejected label was not stored");
    assert.equal((await call("POST", `/runs/${run}/labels`, a, label)).status, 201);
    assert.equal((await call("POST", `/deployments/${deployment}/run`, a, { mission })).status, 201);
    assert.equal((await call("POST", `/deployments/${deployment}/promote`, a, {})).status, 201);
    assert.equal((await call("DELETE", `/queue/${job}`, a)).status, 200);
  });
});

test("saving a build workspace cannot replace or reveal another tenant's data", async () => {
  await withApi(async (call, state) => {
    const a = state.sessions.create(identity("a")).token, b = state.sessions.create(identity("b")).token;
    const workspace = (name: string) => ({ team: team(name), resources: [] });
    assert.equal((await call("POST", "/build/workspace", a, workspace("a"))).status, 201);
    assert.deepEqual(await call("POST", "/build/workspace", b, workspace("a")), { status: 403, body: { error: "TENANT_SCOPE_DENIED" } });
    assert.deepEqual(await call("POST", "/build/workspace", b, workspace("b")), { status: 409, body: { error: "TEAM_SCOPE_CONFLICT" } });
    assert.equal((await call("GET", "/build/workspace", b)).status, 404);
    const own = { team: { ...team("b"), team_id: "team_b" }, resources: [] };
    assert.equal((await call("POST", "/build/workspace", b, own)).status, 201);
    assert.deepEqual((await call("GET", "/build/workspace", b)).body, own);
    assert.deepEqual((await call("GET", "/build/workspace", a)).body, workspace("a"));
    assert.equal((await call("GET", "/teams/shared?version=1", a)).body.organization_id, "org_a");
  });
});

test("a non-operator cannot make the server call a supplied MCP URL", async () => {
  let hits = 0;
  const target = createServer((_request, response) => { hits++; response.end("{}"); });
  await new Promise<void>(resolve => target.listen(0, "127.0.0.1", resolve));
  try {
    await withApi(async (call, state) => {
      const token = state.sessions.create(identity("a", ["developer"])).token;
      const body = { url: `http://127.0.0.1:${(target.address() as AddressInfo).port}/`, server_id: "x", version: "1" };
      assert.equal((await call("POST", "/capabilities/mcp%2Fregister", token, body)).status, 403);
      assert.equal(hits, 0);
    });
  } finally { await new Promise<void>(resolve => target.close(() => resolve())); }
});

test("a JSON body that is not an object is rejected without leaking internals", async () => {
  await withApi(async (call, state) => {
    const token = state.sessions.create(identity("a")).token;
    for (const body of [null, 0, "text"]) {
      const response = await call("POST", "/datasets", token, body);
      assert.equal(response.status, 400);
      assert.equal(response.body.code, "JSON_OBJECT_REQUIRED");
    }
  });
});

test("open mode keeps saving dashboard drafts that carry another organization id", async () => {
  await withApi(async call => {
    const draft = { team: team("snapshot"), resources: [] };
    assert.equal((await call("POST", "/build/workspace", undefined, draft)).status, 201);
    assert.deepEqual((await call("GET", "/build/workspace")).body, draft);
  }, "open");
});

test("a fresh dashboard draft is bound to the signed-in tenant and saves, for more than one tenant", async () => {
  const bundled = { ...team("snapshot"), team_id: "team_dev" };
  await withApi(async (call, state) => {
    assert.equal((await call("POST", "/build/workspace", state.sessions.create(identity("a")).token, { team: bundled, resources: [] })).status, 403);
    for (const name of ["a", "b"]) {
      const token = state.sessions.create(identity(name)).token;
      const session = (await call("GET", "/session", token)).body;
      const draft = { team: bindDraftScope(bundled, bundled, session.identity), resources: [] };
      assert.equal((await call("POST", "/build/workspace", token, draft)).status, 201, name);
      assert.deepEqual((await call("GET", "/build/workspace", token)).body, draft);
    }
  });
  assert.equal(bindDraftScope(bundled, bundled, { identity_id: "idn_open_mode", provider: "local-dev", organization_id: "org_dev_local" }), bundled);
  assert.equal(bindDraftScope(bundled, bundled, undefined), bundled);
  assert.equal(bindDraftScope(bundled, bundled, { organization_id: "org_a", project_ids: [] }), bundled, "no granted project: leave it to the API to refuse");
  assert.equal(bindDraftScope(bundled, bundled, { organization_id: "org_snapshot", project_ids: ["project_snapshot"] }), bundled);
  const foreign = { ...bundled, organization_id: "org_b" };
  assert.equal(bindDraftScope(foreign, bundled, identity("a")), foreign, "another tenant's draft is never relabelled");
});
