"use strict";
// REAL local child processes, HTTP, SQLite, authenticated OSA and native SHA-256.
// Always creates a fresh synthetic DB. No remote endpoint or provider is accepted.
const assert = require("node:assert/strict");
const { spawn, execFileSync } = require("node:child_process");
const { createHash, randomBytes, randomUUID } = require("node:crypto");
const { createServer } = require("node:http");
const { createRequire } = require("node:module");
const fs = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { isAbsolute, join, resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const { setTimeout: delay } = require("node:timers/promises");
const { NeurosaMemoryAdapter } = require("../dist/packages/adapters/src/brain.js");
const { verifyMemoryContext, verifyMemoryEvent } = require("../dist/packages/brain/src/memory.js");
const { verifyUnifiedBundle } = require("../dist/apps/api/src/unified.js");

const OSA = resolve(__dirname, ".."), PROJECT = "osa-n8-test", ORG = "org_osa_n8_test";
const PIN = "5659fc65457a64166e842d7e72ac30f5c797fda7";
const hash = value => createHash("sha256").update(value).digest("hex");
const checks = [], tokens = [], children = new Set(), proof = {};
const token = () => { const value = randomBytes(32).toString("hex"); tokens.push(value); return value; };
const result = { schema: "osa.neurosa.cross_repo.v2", status: "BLOCKED", source: "REAL_LOCAL_HTTP_SQLITE",
  started_at: new Date().toISOString(), upstream_brain_pin: PIN, runtime: { node: process.version, platform: process.platform },
  model: "NOT_INVOKED", paid_calls: 0, deployed: false, production_mutation: false,
  gates: { FUNCTION: "BLOCKED", FRONTEND: "N/A", INTEGRATION: "BLOCKED", REGRESSION: "SEPARATE_NPM_TEST" }, checks };
let temporary, brain, osa, brainOrigin, osaOrigin, apiEnv, profileFile, profile, source;
const ui = process.env.NEUROSA_E2E_UI === "1";
const inherited = Object.fromEntries(["PATH", "Path", "SystemRoot", "WINDIR", "COMSPEC", "PATHEXT", "TMP", "TEMP", "TMPDIR"]
  .filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
function pass(name, evidence = {}) { checks.push({ name, status: "PASS", ...evidence }); console.log("PASS " + name); }
function git(directory, args) { try { return execFileSync("git", ["-C", directory, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return "UNAVAILABLE"; } }
async function sourceEvidence(directory, paths) {
  const files = {};
  for (const file of paths) files[file] = hash(await fs.readFile(join(directory, file)));
  return { git_head: git(directory, ["rev-parse", "HEAD"]), working_tree_dirty: git(directory, ["status", "--porcelain"]) !== "", files, source_fingerprint: hash(JSON.stringify(files)) };
}
function launch(args, cwd, env) {
  const child = spawn(process.execPath, args, { cwd, env, stdio: ["ignore", "pipe", "pipe", "ipc"], windowsHide: true });
  child.output = ""; child.failure = undefined;
  for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { child.output = (child.output + chunk).slice(-65536); });
  child.on("error", error => { child.failure = error.code || "CHILD_SPAWN_FAILED"; });
  children.add(child); return child;
}
async function waitReady(child, ready) {
  for (let count = 0; count < 200; count++) {
    if (child.failure || child.exitCode !== null || child.signalCode !== null) throw Error(child.failure || "CHILD_EXITED_BEFORE_READY");
    if (await ready(child.output)) return;
    await delay(50);
  }
  throw Error("CHILD_START_TIMEOUT");
}
async function stop(child) {
  if (!child) return;
  if (child.exitCode === null && child.signalCode === null) await new Promise((resolveExit, reject) => {
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(Error("CHILD_STOP_TIMEOUT")); }, 10000);
    child.once("exit", code => { clearTimeout(timer); code === 0 || child.signalCode === "SIGTERM" ? resolveExit() : reject(Error("CHILD_STOP_FAILED")); });
    if (process.platform === "win32" && child === brain && child.supportsIpcShutdown && child.connected)
      child.send({ close: true });
    else child.kill("SIGTERM");
  });
  assert.ok(tokens.every(value => !child.output.includes(value)), "TOKEN_IN_CHILD_OUTPUT");
  children.delete(child);
}
async function freePort() {
  const server = createServer(); await new Promise(resolveListen => server.listen(0, "127.0.0.1", resolveListen));
  const port = server.address().port; await new Promise(resolveClose => server.close(resolveClose)); return port;
}
async function startBrain() {
  const loader = pathToFileURL(createRequire(join(source, "package.json")).resolve("tsx")).href;
  brain = launch(["--import", loader, join(source, "apps/brain-api/src/server.ts")], source, apiEnv);
  brain.supportsIpcShutdown = (await fs.readFile(join(source, "apps/brain-api/src/server.ts"), "utf8")).includes('process.on("message"');
  await waitReady(brain, async output => {
    const found = output.match(/Brain API nasłuchuje: (http:\/\/127\.0\.0\.1:\d+)/u);
    if (!found) return false;
    brainOrigin = found[1]; return (await fetch(brainOrigin + "/health", { signal: AbortSignal.timeout(1000), redirect: "error" })).ok;
  });
  apiEnv.NEUROSA_API_PORT = new URL(brainOrigin).port;
}
async function startOsa() {
  osa = launch([join(OSA, "bin/osa-memory.cjs"), "--config", profileFile, ...(ui ? ["--ui", "--no-browser"] : [])], OSA, inherited);
  osaOrigin = `http://127.0.0.1:${profile.port}`;
  await waitReady(osa, async output => {
    if (!output.includes(ui ? '"service":"osa-proof-memory-dashboard"' : '"service":"osa-proof-api"')) return false;
    return (await fetch(osaOrigin + "/build/status", { headers: { authorization: "Bearer " + profile.operatorToken }, signal: AbortSignal.timeout(1000), redirect: "error" })).ok;
  });
}
async function request(origin, accessToken, path, body, expected = [200, 201], additionalHeaders = {}) {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  const response = await fetch(origin + path, { method: body === undefined ? "GET" : "POST", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { ...(accessToken ? { authorization: "Bearer " + accessToken } : {}), "content-type": "application/json", ...additionalHeaders },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const data = await response.json();
  assert.ok(expected.includes(response.status), `HTTP_${response.status}_EXPECTED_${expected.join("_")}_${path}`);
  return { status: response.status, data };
}
const brainRequest = (accessToken, path, body, expected, headers) => request(brainOrigin, accessToken, "/api/v1/" + path, body, expected,
  { "x-neurosa-brain-id": "OsaBrain", ...headers });
const osaRequest = (path, body, expected, accessToken = profile.operatorToken) => request(osaOrigin, accessToken, path, body, expected);

async function main() {
  if (process.argv.length !== 2 || !process.env.NEUROSA_SOURCE_DIR || !isAbsolute(process.env.NEUROSA_SOURCE_DIR))
    throw Error("NEUROSA_SOURCE_DIR_ABSOLUTE_LOCAL_CHECKOUT_REQUIRED");
  if (Number(process.versions.node.split(".")[0]) < 24) throw Error("NODE_24_REQUIRED");
  source = await fs.realpath(process.env.NEUROSA_SOURCE_DIR);
  result.brain_source = await sourceEvidence(source, ["apps/brain-api/src/server.ts", "packages/neurosa-brain-api/src/index.ts", "packages/neurosa-workspace/src/knowledge.ts"]);
  result.osa_source = await sourceEvidence(OSA, ["apps/api/src/local-operator.ts", "apps/api/src/index.ts", "apps/api/src/memory.ts", "packages/adapters/src/brain.ts", "packages/brain/src/memory.ts", "packages/contracts/src/brain.ts", "bin/osa-memory.cjs", "bin/osa-memory-ui.cjs", "dashboard-src/src/views/Memory.tsx", "dashboard-src/src/views/AccountControl.tsx"]);
  result.harness_source = await sourceEvidence(OSA, ["scripts/test-neurosa-cross-repo-memory-e2e.cjs", "scripts/test-neurosa-dashboard.cjs", "tests/fixtures/neurosa-n8-context.json"]);
  if (ui) {
    const assets = (await fs.readdir(join(OSA, "dashboard-dist/assets"), { withFileTypes: true }))
      .filter(entry => entry.isFile()).map(entry => "assets/" + entry.name).sort();
    result.dashboard_build = await sourceEvidence(join(OSA, "dashboard-dist"), ["index.html", ...assets]);
  }
  temporary = await fs.mkdtemp(join(tmpdir(), "osa-neurosa-real-n8-"));
  if (process.platform === "win32") {
    const script = "$ErrorActionPreference='Stop';$me=[System.Security.Principal.WindowsIdentity]::GetCurrent().User;" +
      "$acl=[System.Security.AccessControl.DirectorySecurity]::new();$acl.SetOwner($me);$acl.SetAccessRuleProtection($true,$false);" +
      "foreach($sid in @($me.Value,'S-1-5-18')){$id=[System.Security.Principal.SecurityIdentifier]::new($sid);" +
      "$rule=[System.Security.AccessControl.FileSystemAccessRule]::new($id,'FullControl','ContainerInherit,ObjectInherit','None','Allow');$acl.AddAccessRule($rule)};" +
      "Set-Acl -LiteralPath $env:OSA_TEST_PRIVATE_DIR -AclObject $acl";
    execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script],
      { env: { ...inherited, OSA_TEST_PRIVATE_DIR: temporary }, stdio: "pipe", windowsHide: true, timeout: 10000 });
  }
  const writerToken = token(), readerToken = token(), operatorToken = token();
  const grants = [{ projectId: PROJECT, read: true, write: true }, { projectId: "osa-n8-secondary", read: true, write: true }];
  const credentials = [
    { token: writerToken, agentId: "osa-n8-writer", scopes: ["brain:read", "memory:read", "memory:write"], projectAccess: grants },
    { token: readerToken, agentId: "osa-n8-reader", scopes: ["brain:read", "memory:read"], projectAccess: [{ projectId: PROJECT, read: true, write: false }] },
    { token: operatorToken, agentId: "osa-n8-stop-operator", scopes: ["brain:read", "memory:read", "human:stop", "human:resume"], projectAccess: [grants[0]] },
  ];
  const credentialsFile = join(temporary, "brain-credentials.json"), db = join(temporary, "brain.db");
  await fs.writeFile(credentialsFile, JSON.stringify(credentials), { mode: 0o600 });
  apiEnv = { ...inherited, NODE_ENV: "test", NEUROSA_CREDENTIALS_FILE: credentialsFile,
    NEUROSA_DATABASE_PATH: db, NEUROSA_API_HOST: "127.0.0.1", NEUROSA_API_PORT: "0", NEUROSA_ALLOW_REMOTE: "false",
    NEUROSA_BRAIN_SOURCE: join(source, "examples/minimal-brain/brain.nsa"), NEUROSA_ALLOWED_ORIGINS: "" };
  await startBrain();
  profile = { schema: "osa.local-memory-profile.v1", host: "127.0.0.1", port: await freePort(), organizationId: ORG, projectId: PROJECT,
    operatorToken: token(), neurosa: { baseUrl: brainOrigin, token: writerToken, brainId: "OsaBrain" } };
  profileFile = join(temporary, "osa-profile.json"); await fs.writeFile(profileFile, JSON.stringify(profile), { mode: 0o600 });
  // Windows acceptance requires the actual private file ACL, not chmod emulation.
  await startOsa();
  const session1 = (await osaRequest("/session")).data;
  assert.equal(session1.identity.provider, "local-operator"); assert.deepEqual(session1.identity.project_ids, [PROJECT]);
  assert.equal((await osaRequest("/build/status")).data.model_execution, "DISABLED");
  pass("Separate authenticated loopback OSA profile and fresh real Brain/SQLite started");

  const ledgerQuery = { mode: "HISTORY", projectId: PROJECT, query: "SYNTHETIC_N8", includeCore: true };
  const initialLedger = (await brainRequest(writerToken, "brain/recall", ledgerQuery)).data;
  assert.match(initialLedger.ledgerHead, /^[a-f0-9]{64}$/);
  for (const path of ["/memory/remember", "/memory/diagnostic", "/unified/execute", "/nvidia/fleet-chat"])
    assert.equal((await osaRequest(path, {}, [401], "")).data.code, "LOCAL_OPERATOR_AUTH_REQUIRED");
  assert.equal((await osaRequest("/nvidia/fleet-chat", { prompt: "must not run" }, [403])).data.model_execution, "DISABLED");
  await brainRequest(writerToken, "brain/recall", { query: "SYNTHETIC_N8", includeCore: true }, [403]);
  await brainRequest(readerToken, "brain/recall", { mode: "HISTORY", projectId: "foreign", query: "SYNTHETIC_N8" }, [403]);
  await brainRequest(readerToken, "brain/remember", { projectId: PROJECT, title: "denied", content: "must not write" }, [403]);
  assert.equal((await brainRequest(writerToken, "brain/recall", ledgerQuery)).data.ledgerHead, initialLedger.ledgerHead);
  pass("Anonymous/model routes, legacy multi-grant recall, read-only write and foreign project rejected before writes");

  const corpus = await fs.readFile(join(OSA, "tests/fixtures/neurosa-n8-context.json"), "utf8");
  const parsed = JSON.parse(corpus); assert.equal(parsed.events.length, 15);
  const nonce = "OSA_N8_NONCE_" + randomBytes(12).toString("hex"), note = "SYNTHETIC_N8 " + nonce + "\n" + corpus;
  const requestBody = { conversation_id: "synthetic-import", text: note };
  const remembered = (await osaRequest("/memory/remember", requestBody)).data;
  const repeated = (await osaRequest("/memory/remember", requestBody)).data;
  assert.equal(repeated.receipt_sha256, remembered.receipt_sha256);
  const recovered = (await osaRequest("/memory/receipts/" + remembered.document_id)).data;
  verifyMemoryEvent(recovered.event); assert.equal(recovered.event.data.text, note);
  assert.equal(recovered.receipt.receipt_sha256, remembered.receipt_sha256);
  const query = "SYNTHETIC_N8";
  assert.ok(!query.includes(nonce));
  const context = (await osaRequest("/memory/recall", { conversation_id: "fresh-history-session", query })).data;
  verifyMemoryContext(context); assert.equal(context.read_policy.mode, "HISTORY"); assert.equal(context.read_policy.project_id, PROJECT);
  assert.ok(context.text.includes(nonce)); assert.ok(context.references.some(ref => ref.documentId === remembered.document_id));
  for (const event of parsed.events) assert.ok(recovered.event.data.text.includes(event.id), "MISSING_STORED_EVENT_" + event.id);
  // NeurOSA deliberately bounds each recalled document excerpt to 3000 chars.
  // A truncated excerpt is not proof of missing stored source data.
  assert.equal(context.truncated, true);
  const reader = new NeurosaMemoryAdapter({ baseUrl: brainOrigin, token: readerToken, brainId: "OsaBrain", organizationId: ORG, projectId: PROJECT });
  const readerScope = { organization_id: ORG, project_id: PROJECT, mission_id: "fresh-independent-reader" };
  const otherContext = await reader.recall(readerScope, query, 12000);
  assert.ok(otherContext.text.includes(nonce)); assert.ok(otherContext.references.some(ref => ref.documentId === remembered.document_id));
  for (const mode of ["CURRENT", "ACTIONABLE"]) {
    const empty = await reader.recall(readerScope, query, 12000, { mode, ...(mode === "ACTIONABLE" ? { scope: "ALL_ACTIONS" } : {}) });
    assert.deepEqual(empty.references, []); assert.ok(!empty.text.includes(nonce));
  }
  const correctionExcerpts = [];
  for (const text of ["Korekta N8E01", "Korekta N8E02", "Korekta N8E03", "Odpowiadaj po polsku", "Odrzucam N8E11", "Alternatywna gałąź asystenta"]) {
    const excerpt = await reader.recall(readerScope, text, 12000);
    assert.ok(excerpt.text.includes(text)); assert.ok(excerpt.references.some(ref => ref.documentId === remembered.document_id));
    correctionExcerpts.push(excerpt);
  }
  proof.import = { corpus_sha256: hash(corpus), events: parsed.events.length, remembered, recovered, context, other_context: otherContext, correction_excerpts: correctionExcerpts };
  pass("Identical 15-event N8 corpus persisted, deduplicated and recalled by independent read-only client", { corpus_sha256: hash(corpus), document_id: remembered.document_id });
  pass("Contradictions/corrections/preferences/decisions survive HISTORY; no automatic CURRENT or ACTIONABLE promotion");

  const execution = (await osaRequest("/unified/execute", { message: "Oblicz SHA-256 tekstu: " + nonce, execution_id: "exec_" + randomUUID(),
    organization_id: "forged-org", project_id: "forged-project" })).data;
  assert.equal(execution.provider, "NONE"); assert.equal(execution.status, "EXECUTED"); assert.equal(execution.run.verdict, "VERIFIED");
  assert.equal(execution.run.final_output.sha256, hash(nonce)); assert.equal(verifyUnifiedBundle(execution).ok, true);
  assert.equal(execution.mission.project_id, PROJECT); assert.equal(execution.mission.organization_id, ORG);
  const executionMemory = (await osaRequest("/memory/receipts/" + execution.memory_write.document_id)).data;
  assert.equal(executionMemory.event.kind, "VERIFIED_RUNTIME");
  assert.equal(executionMemory.event.data.proof_receipt_sha256, execution.run.proof.receipt_sha256);
  const tampered = structuredClone(execution); tampered.run.final_output.sha256 = "f".repeat(64);
  assert.equal(verifyUnifiedBundle(tampered).ok, false);
  proof.execution = execution; proof.execution_memory = executionMemory;
  pass("Real native SHA-256 execution, scoped proof and durable VERIFIED_RUNTIME receipt; tampered proof rejected");

  if (ui) {
    const line = osa.output.split("\n").find(value => value.includes('"service":"osa-proof-memory-dashboard"'));
    const launchFile = JSON.parse(line).launch_file;
    const launch = JSON.parse(await fs.readFile(launchFile, "utf8"));
    const launchTicket = new URL(launch.url).searchParams.get("ticket"); tokens.push(launchTicket);
    const evidenceDir = process.env.NEUROSA_E2E_EVIDENCE_DIR;
    if (evidenceDir) await fs.mkdir(evidenceDir, { recursive: true });
    proof.frontend = await require("./test-neurosa-dashboard.cjs").testMemoryDashboard({ origin: osaOrigin, launchUrl: launch.url, evidenceDir, secrets: tokens.filter(value => value !== launchTicket) });
    result.gates.FRONTEND = "PASS";
    pass("Existing OSA dashboard: private session, real note write/read after reload and native SHA-256 proof");
  }

  const diagnostic = (await osaRequest("/memory/diagnostic", {})).data;
  assert.equal(diagnostic.status, "VERIFIED"); assert.equal(diagnostic.persistence_verified, false);
  proof.diagnostic = diagnostic;
  pass("Operator diagnostic verifies live I/O without claiming restart durability");

  await stop(osa); await stop(brain);
  const database = await fs.readFile(db);
  assert.equal(database.subarray(0, 16).toString(), "SQLite format 3\u0000");
  proof.sqlite_before_restart = { bytes: database.length, sha256: hash(database) };
  await startBrain(); await startOsa();
  const session2 = (await osaRequest("/session")).data; assert.notEqual(session2.session_id, session1.session_id);
  for (const original of [remembered, execution.memory_write]) {
    const after = (await osaRequest("/memory/receipts/" + original.document_id)).data;
    verifyMemoryEvent(after.event); assert.equal(after.receipt.receipt_sha256, original.receipt_sha256);
  }
  const afterRestart = (await osaRequest("/memory/recall", { conversation_id: "after-both-processes-restarted", query })).data;
  assert.ok(afterRestart.text.includes(nonce)); assert.ok(afterRestart.references.some(ref => ref.documentId === remembered.document_id));
  proof.after_restart = afterRestart;
  pass("Both real processes restarted on the same SQLite file; new authenticated session retains original receipt hashes");

  const stopped = await brainRequest(operatorToken, "projects/" + PROJECT + "/stop", { reason: "Synthetic N8 STOP negative control" }, [200], { "idempotency-key": "osa-n8-stop" });
  const stoppedLedger = (await brainRequest(writerToken, "brain/recall", ledgerQuery)).data.ledgerHead;
  await osaRequest("/memory/remember", { conversation_id: "denied-after-stop", text: "SYNTHETIC_N8_MUST_NOT_STORE" }, [502]);
  const state = (await brainRequest(operatorToken, "projects/" + PROJECT + "/state")).data;
  assert.equal(state.halted, true); assert.equal(state.epoch, 1);
  assert.equal((await brainRequest(writerToken, "brain/recall", ledgerQuery)).data.ledgerHead, stoppedLedger);
  proof.stop = { result: stopped.data, state };
  pass("Operator STOP rejects a subsequent OSA write without producing a memory receipt");
  await stop(osa); await stop(brain);
  await fs.writeFile(credentialsFile, JSON.stringify(credentials.filter(item => item.token !== readerToken)), { mode: 0o600 });
  await startBrain();
  await brainRequest(readerToken, "brain/recall", { mode: "HISTORY", projectId: PROJECT, query }, [401]);
  pass("Revoked read-only credential rejected after service restart");
  await stop(brain);
  await assert.rejects(() => reader.recall(readerScope, query, 12000), /NEUROSA_CONNECTION_REJECTED/);
  pass("Unavailable upstream fails closed; no fabricated recall");
  result.status = "PASS"; result.gates.FUNCTION = "PASS"; result.gates.INTEGRATION = "PASS";
  result.persistence_verified = true; result.semantic_model_answer = "NOT_TESTED"; result.native_windows_host = "SEPARATE_ACCEPTANCE_REQUIRED";
}

main().catch(error => {
  result.status = "FAIL"; result.gates.INTEGRATION = "FAIL";
  let detail = String(error.stack || error.message);
  for (const secret of tokens) detail = detail.replaceAll(secret, "[REDACTED]");
  result.error = detail.slice(0, 2000); process.exitCode = 1;
})
  .finally(async () => {
    for (const child of [...children]) try { await stop(child); } catch { child.kill("SIGKILL"); }
    result.finished_at = new Date().toISOString();
    const directory = process.env.NEUROSA_E2E_EVIDENCE_DIR;
    if (directory) {
      assert.ok(isAbsolute(directory), "ABSOLUTE_EVIDENCE_DIR_REQUIRED"); await fs.mkdir(directory, { recursive: true });
      const evidence = JSON.stringify({ result, proof }, null, 2);
      assert.ok(tokens.every(value => !evidence.includes(value)), "TOKEN_IN_EVIDENCE");
      await fs.writeFile(join(directory, "cross-repo-result.json"), evidence + "\n");
    }
    if (temporary) await fs.rm(temporary, { recursive: true, force: true });
    console.log(JSON.stringify(result, null, 2));
  });
