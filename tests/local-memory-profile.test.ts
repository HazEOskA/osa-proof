import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { ApiState, createApiServer } from "../apps/api/src";
import { LocalOperator, localMemoryEnvironment, readLocalMemoryProfile } from "../apps/api/src/local-operator";
import { BrainControlPlane } from "../packages/brain/src";
import { digest } from "../packages/proof-core/src";
import type { MemoryEvent, WritableBrainMemory } from "../packages/contracts/src";
import { ExecutorRegistry } from "../packages/runtime/src";

const binding = { organization_id: "org_n8_test", project_id: "n8-notes" };
function profile(port = 3112) { return {
  schema: "osa.local-memory-profile.v1", host: "127.0.0.1", port,
  organizationId: binding.organization_id, projectId: binding.project_id,
  operatorToken: randomBytes(32).toString("hex"),
  neurosa: { baseUrl: "http://127.0.0.1:8644", token: randomBytes(32).toString("hex"), brainId: "OsaBrain" },
}; }
function temporaryProfile(port?: number) {
  const dir = mkdtempSync(join(tmpdir(), "osa-local-auth-test-")), file = join(dir, "profile.json");
  const config = profile(port); writeFileSync(file, JSON.stringify(config), { mode: 0o600 });
  return { dir, file, config, close: () => rmSync(dir, { recursive: true, force: true }) };
}
async function freePort() {
  const server = createServer();
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  await new Promise<void>(resolve => server.close(() => resolve()));
  return port;
}

test("N8 local profile: explicit opt-in, private credentials and exact server binding", { skip: process.platform === "win32" }, () => {
  const f = temporaryProfile();
  try {
    assert.equal(LocalOperator.fromEnvironment({}), undefined);
    const env = localMemoryEnvironment(f.file), operator = LocalOperator.fromEnvironment(env)!;
    assert.equal(env.OSA_AUTH_MODE, "session"); assert.equal(env.OSA_INTEGRATION_ENABLED, "0");
    assert.equal(operator.session.identity.provider, "local-operator");
    assert.deepEqual(operator.session.identity.project_ids, [binding.project_id]);
    assert.equal(operator.session.token, "");
    assert.ok(!JSON.stringify(operator.session).includes(f.config.operatorToken));
    for (const change of [{ OSA_AUTH_MODE: "open" }, { HOST: "0.0.0.0" }, { OSA_EXECUTION_MODE: "provider" },
      { OSA_NEUROSA_PROJECT_ID: "foreign" }, { OSA_NEUROSA_ORGANIZATION_ID: "foreign" },
      { OSA_NEUROSA_TOKEN: "wrong-token" }, { OSA_PREVIEW_SINGLE_OPERATOR: "enabled" }, { VERCEL: "1" }])
      assert.throws(() => LocalOperator.fromEnvironment({ ...env, ...change }), /LOCAL_MEMORY_PROFILE/);
    chmodSync(f.file, 0o644); assert.throws(() => readLocalMemoryProfile(f.file), /NOT_PRIVATE/);
    chmodSync(f.file, 0o600);
    const link = join(f.dir, "linked.json"); symlinkSync(f.file, link);
    assert.throws(() => readLocalMemoryProfile(link), /NOT_PRIVATE/);
    writeFileSync(f.file, JSON.stringify({ ...f.config, operatorToken: f.config.neurosa.token }));
    assert.throws(() => readLocalMemoryProfile(f.file), /LOCAL_MEMORY_PROFILE/);
    writeFileSync(f.file, JSON.stringify({ ...f.config, neurosa: { ...f.config.neurosa, baseUrl: "https://example.test" } }));
    assert.throws(() => readLocalMemoryProfile(f.file), /LOCAL_MEMORY_PROFILE/);
  } finally { f.close(); }
});

test("N8 local HTTP: authentication and same-origin precede every private/model route; no identity fallback", { skip: process.platform === "win32" }, async () => {
  const f = temporaryProfile(await freePort()), events: MemoryEvent[] = [];
  let upstreamCalls = 0;
  // Storage is a counted contract fixture here; the separate cross-repo test
  // exercises actual NeurOSA HTTP/SQLite and process restart.
  const adapter: WritableBrainMemory = { id: "local-auth-contract-fixture", binding,
    async probe() { upstreamCalls++; return { brain_id: "OsaBrain", ledger_valid: true }; },
    async recall(scope) { upstreamCalls++; const body = { scope, brain_id: "OsaBrain", ledger_head: "a".repeat(64),
      text: "", references: [], truncated: false }; return { ...body, context_sha256: digest(body) }; },
    async readEvent() { upstreamCalls++; throw Error("No fixture read"); },
    async observe(event) { upstreamCalls++; events.push(event);
      const body = { schema: "osa.memory_write_receipt.v1" as const, scope: event.scope, brain_id: "OsaBrain",
        event_sha256: event.event_sha256, document_id: "doc_" + event.event_sha256, document_revision: 1, content_sha256: digest(event) };
      return { ...body, receipt_sha256: digest(body) }; },
  };
  const operator = LocalOperator.fromEnvironment(localMemoryEnvironment(f.file))!;
  const state = new ApiState(undefined, undefined, undefined, "session", undefined,
    new BrainControlPlane(undefined, adapter), undefined, undefined, undefined, undefined, operator);
  const server = createApiServer(new ExecutorRegistry(), state);
  await new Promise<void>(resolve => server.listen(f.config.port, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${f.config.port}`, auth = { authorization: `Bearer ${f.config.operatorToken}` };
  const body = { message: "Oblicz SHA-256 tekstu: local-auth-proof", execution_id: "exec_" + randomUUID(),
    organization_id: "forged-org", project_id: "forged-project" };
  try {
    const developer = state.sessions.create({ identity_id: "dev", provider: "local-dev", subject: "dev", display_name: "dev",
      verified: true, organization_id: binding.organization_id, project_ids: [binding.project_id], roles: ["operator"] });
    for (const path of ["/nvidia/fleet-chat", "/unified/execute", "/memory/remember", "/memory/diagnostic", "/auth/dev-login"]) {
      for (const authorization of [undefined, `Bearer ${"0".repeat(64)}`, `Bearer ${developer.token}`]) {
        const response = await fetch(base + path, { method: "POST", headers: authorization ? { authorization } : {}, body: JSON.stringify(body) });
        assert.equal(response.status, 401, path); assert.equal((await response.json() as { code: string }).code, "LOCAL_OPERATOR_AUTH_REQUIRED");
      }
    }
    for (const headers of [{ ...auth, origin: "https://evil.test" }, { ...auth, host: "attacker.test" }, { ...auth, "sec-fetch-site": "cross-site" }]) {
      // Fetch may replace the supplied Host header. Use a raw HTTP request so
      // the negative case actually reaches the server with the forged value.
      const status = await new Promise<number | undefined>((resolve, reject) => {
        const req = request(base + "/unified/execute", { method: "POST", headers }, res => { res.resume(); res.on("end", () => resolve(res.statusCode)); });
        req.on("error", reject); req.end(JSON.stringify(body));
      });
      assert.equal(status, 403, JSON.stringify(Object.keys(headers)));
    }
    for (const path of ["/nvidia/fleet-chat", "/auth/dev-login", "/durable/submit", "/missions"]) {
      const result = await fetch(base + path, { method: "POST", headers: auth, body: JSON.stringify(body) });
      assert.equal(result.status, 403); assert.equal((await result.json() as { code: string }).code, "LOCAL_MEMORY_PROFILE_ROUTE_DISABLED");
    }
    for (const request of [{ ...body, message: "sprawdź status workera" }, { ...body, tool: "osa.crypto.sha256.v1" }])
      assert.equal((await fetch(base + "/unified/execute", { method: "POST", headers: auth, body: JSON.stringify(request) })).status, 403);
    assert.equal(upstreamCalls, 0); assert.equal(events.length, 0); assert.equal(state.runs.size, 0);
    const session = await (await fetch(base + "/session", { headers: auth })).json() as { identity: { provider: string; project_ids: string[] } };
    assert.equal(session.identity.provider, "local-operator"); assert.deepEqual(session.identity.project_ids, [binding.project_id]);
    const executed = await fetch(base + "/unified/execute", { method: "POST", headers: { ...auth, origin: base }, body: JSON.stringify(body) });
    assert.equal(executed.status, 200);
    const result = await executed.json() as { status: string; provider: string; integrity: { ok: boolean }; mission: typeof binding;
      run: { final_output: { sha256: string } }; memory_write: { scope: typeof binding } };
    assert.equal(result.status, "EXECUTED"); assert.equal(result.provider, "NONE"); assert.equal(result.integrity.ok, true);
    assert.equal(result.run.final_output.sha256, createHash("sha256").update("local-auth-proof").digest("hex"));
    assert.equal(result.mission.project_id, binding.project_id); assert.equal(result.memory_write.scope.project_id, binding.project_id);
    assert.equal(events.length, 1); assert.equal(events[0].kind, "VERIFIED_RUNTIME");
    const remembered = await fetch(base + "/memory/remember", { method: "POST", headers: auth,
      body: JSON.stringify({ conversation_id: "operator-note", text: "Synthetic observation, not an accepted fact." }) });
    assert.equal(remembered.status, 200); assert.equal(events[1].kind, "AUTHENTICATED_USER_STATEMENT");
    assert.equal(events[1].data.subject, "local-operator:capability");
    assert.throws(() => new ApiState(undefined, undefined, undefined, "open", undefined,
      new BrainControlPlane(undefined, adapter), undefined, undefined, undefined, undefined, operator), /SCOPED_SESSION_AUTH/);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); f.close(); }
});

test("N8 dashboard bridge: one-time ticket and HttpOnly cookie authenticate the real scoped API without exposing its capability", { skip: process.platform === "win32" }, async () => {
  const { startMemoryDashboard } = require("../../bin/osa-memory-ui.cjs");
  const f = temporaryProfile(await freePort());
  let probes = 0;
  const upstream = createServer((_req, response) => {
    probes++; response.writeHead(200, { "content-type": "application/json" }); response.end(JSON.stringify({ brainId: "OsaBrain", ledgerValid: true }));
  });
  await new Promise<void>(resolve => upstream.listen(0, "127.0.0.1", resolve));
  f.config.neurosa.baseUrl = "http://127.0.0.1:" + (upstream.address() as AddressInfo).port;
  writeFileSync(f.file, JSON.stringify(f.config)); writeFileSync(join(f.dir, "index.html"), "<!doctype html><title>Fixture static shell</title>");
  await assert.rejects(startMemoryDashboard(f.file, localMemoryEnvironment(f.file), { noBrowser: true, staticRoot: f.dir }), /PROFILE_IN_WEB_ROOT/);
  const web = join(f.dir, "web"); mkdirSync(web); writeFileSync(join(web, "index.html"), "<!doctype html><title>Fixture static shell</title>");
  const host = await startMemoryDashboard(f.file, localMemoryEnvironment(f.file), { noBrowser: true, staticRoot: web });
  const base = `http://127.0.0.1:${f.config.port}`;
  try {
    assert.equal((await fetch(base + "/")).status, 403);
    assert.equal((await fetch(base + "/api/memory/status")).status, 403);
    assert.equal((await fetch(base + "/nvidia/fleet-chat", { method: "POST", body: "{}" })).status, 401);
    assert.equal(probes, 0);
    const link = JSON.parse(readFileSync(host.launchFile, "utf8"));
    const entry = await fetch(link.url, { redirect: "manual" });
    assert.equal(entry.status, 302);
    const setCookie = entry.headers.get("set-cookie")!;
    assert.match(setCookie, /HttpOnly/); assert.match(setCookie, /SameSite=Strict/);
    const cookie = setCookie.split(";")[0];
    assert.equal((await fetch(link.url, { redirect: "manual" })).status, 403);
    const identity = await (await fetch(base + "/api/session", { headers: { cookie } })).json() as { identity: { provider: string; project_ids: string[] } };
    assert.equal(identity.identity.provider, "local-operator"); assert.deepEqual(identity.identity.project_ids, [binding.project_id]);
    assert.ok(!JSON.stringify(identity).includes(f.config.operatorToken));
    const status = await (await fetch(base + "/api/memory/status", { headers: { cookie } })).json() as { state: string };
    assert.equal(status.state, "AVAILABLE"); assert.equal(probes, 1);
    assert.equal((await fetch(base + "/memory/status", { headers: { cookie } })).status, 401);
    assert.equal((await fetch(base + "/api/memory/diagnostic", { method: "POST", headers: { cookie, origin: "https://evil.test" }, body: "{}" })).status, 403);
    assert.equal(probes, 1);
    const disabled = await fetch(base + "/api/nvidia/fleet-chat", { method: "POST", headers: { cookie, origin: base }, body: "{}" });
    assert.equal(disabled.status, 403); assert.equal((await disabled.json() as { model_execution: string }).model_execution, "DISABLED");
  } finally {
    await new Promise<void>(resolve => { host.server.once("close", resolve); host.shutdown(); });
    await new Promise<void>(resolve => upstream.close(() => resolve())); f.close();
  }
});
