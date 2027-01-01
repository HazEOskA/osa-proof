import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertCapability, assertHumanGate, createPersonalWorkspace, makeCheckpoint, transition, verifyCheckpoint } from "../packages/workspace-runtime/src/identity";
import { LocalWorkspaceExecutor } from "../packages/workspace-runtime/src/local-executor";
import { runCodingLoop } from "../packages/builder-core/src/coding-loop";

const base = {
  agent_instance_id: "agt_ghost_1", owner_id: "own_osa", project_id: "prj_osa_proof",
  repository_ref: "HazEOskA/osa-proof", base_commit_sha: "f96a1e17a57f91b5300f6ad40f30907face81a09",
  branch_ref: "feat/osa-codespace-v1", executor_ref: "durable-executor",
  resource_limits: { cpu: 1, memoryMb: 1024, diskMb: 512, pids: 128, timeoutMs: 60000 },
  capability_scope: ["workspace.exec", "workspace.write"],
};

describe("OSA CodeSpace etap B", () => {
  test("CS01 tworzenie workspace z tożsamością", () => {
    const ws = createPersonalWorkspace(base);
    expect(ws.workspace_id).toStartWith("ws_");
    expect(ws.lifecycle_state).toBe("CREATED");
    expect(transition(ws, "RUNNING").lifecycle_state).toBe("RUNNING");
    expect(() => transition(ws, "STOPPED")).toThrow();
  });

  test("CS02 izolacja dwóch agentów (katalogi + capability)", async () => {
    const a = new LocalWorkspaceExecutor(await mkdtemp(join(tmpdir(), "cs-a-")));
    const b = new LocalWorkspaceExecutor(await mkdtemp(join(tmpdir(), "cs-b-")));
    await a.init(); await b.init();
    await a.writeFile("secret.txt", "A");
    await expect(b.readFile("secret.txt")).rejects.toThrow();
    const wsB = createPersonalWorkspace({ ...base, agent_instance_id: "agt_other", capability_scope: [] });
    expect(() => assertCapability(wsB, "workspace.exec")).toThrow("CAPABILITY_DENIED");
    await a.cleanup(); await b.cleanup();
  });

  test("CS03 zapis i odczyt pliku", async () => {
    const ex = new LocalWorkspaceExecutor(await mkdtemp(join(tmpdir(), "cs-")));
    await ex.init();
    await ex.writeFile("src/app.ts", "export const x = 1;");
    expect(await ex.readFile("src/app.ts")).toContain("x = 1");
    await ex.cleanup();
  });

  test("CS04 kompilacja + CS05 smoke przez coding loop", async () => {
    const ex = new LocalWorkspaceExecutor(await mkdtemp(join(tmpdir(), "cs-")));
    await ex.init();
    await ex.writeFile("app.js", "console.log('ok')");
    const r = await runCodingLoop(ex, {
      buildCommand: "node --check app.js",
      testCommands: { SMOKE_TEST: "node app.js", FUNCTION_TEST: "node app.js" },
    });
    // FRONTEND/INTEGRATION/REGRESSION/SECURITY bez komend = BLOCKED, nie PASS
    expect(r.verdict).toBe("BLOCKED");
    expect(r.stages.find((s) => s.stage === "BUILD")?.status).toBe("PASS");
    expect(r.stages.find((s) => s.stage === "SMOKE_TEST")?.status).toBe("PASS");
    await ex.cleanup();
  });

  test("CS06 wykrycie błędu i FIX→RETEST", async () => {
    const ex = new LocalWorkspaceExecutor(await mkdtemp(join(tmpdir(), "cs-")));
    await ex.init();
    await ex.writeFile("app.js", "process.exit(1)");
    const r = await runCodingLoop(ex, {
      buildCommand: "true",
      testCommands: { FUNCTION_TEST: "node app.js", FRONTEND_TEST: "true", SMOKE_TEST: "true", INTEGRATION_TEST: "true", REGRESSION_TEST: "true", SECURITY_CHECK: "true" },
      fix: async () => { await ex.writeFile("app.js", "process.exit(0)"); },
    });
    expect(r.verdict).toBe("PASS");
    expect(r.attempts).toBe(2);
    await ex.cleanup();
  });

  test("CS08 zatrzymanie procesu (timeout)", async () => {
    const ex = new LocalWorkspaceExecutor(await mkdtemp(join(tmpdir(), "cs-")));
    await ex.init();
    const r = await ex.exec("sleep 5", 300);
    expect(r.exitCode).not.toBe(0);
    await ex.cleanup();
  });

  test("CS09 checkpoint i odzyskanie przestrzeni", async () => {
    const ws = transition(createPersonalWorkspace(base), "RUNNING");
    const ckpt = makeCheckpoint(ws, { "src/app.ts": "export const x = 1;" });
    expect(verifyCheckpoint(ckpt)).toBe(true);
    expect(transition(ws, "CHECKPOINTED").lifecycle_state).toBe("CHECKPOINTED");
    const ex = new LocalWorkspaceExecutor(await mkdtemp(join(tmpdir(), "cs-")));
    await ex.init();
    for (const [p, c] of Object.entries(ckpt.files)) await ex.writeFile(p, c);
    expect(await ex.readFile("src/app.ts")).toContain("x = 1");
    await ex.cleanup();
  });

  test("CS10 blokada dostępu do hosta (path escape + gate)", async () => {
    const ex = new LocalWorkspaceExecutor(await mkdtemp(join(tmpdir(), "cs-")));
    await ex.init();
    await expect(ex.writeFile("../escape.txt", "x")).rejects.toThrow("PATH_ESCAPE_DENIED");
    await expect(ex.readFile("/etc/passwd")).rejects.toThrow("PATH_ESCAPE_DENIED");
    expect(() => assertHumanGate({ action: "exec", workspace_id: "ws_1", scope: "workspace.exec" }, false)).toThrow("HUMAN_GATE_REQUIRED");
    await ex.cleanup();
  });

  test("CS15 cleanup kontenera/katalogu", async () => {
    const dir = await mkdtemp(join(tmpdir(), "cs-"));
    const ex = new LocalWorkspaceExecutor(dir);
    await ex.init();
    await ex.writeFile("a.txt", "1");
    await ex.cleanup();
    await expect(ex.readFile("a.txt")).rejects.toThrow();
  });
});
