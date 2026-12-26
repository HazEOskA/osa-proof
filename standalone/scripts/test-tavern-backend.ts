// OSA Karczma v1 (tor backend) — testy kontraktu, rejestru, akcji
// (embedded sql.js), prawdziwego cancel Remote Workera i CLI Bridge E2E.
// Run: bun scripts/test-tavern-backend.ts
// (scripts/test-tavern.ts należy do toru frontendowego T01-T14.)
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  TAVERN_ACTIVITY_STATES,
  acquireLease,
  canTransitionActivity,
  containsSecret,
  deriveConnection,
  deriveDisplayState,
  leaseAllowsCommand,
  redactSecrets,
  validateEvidenceRef,
  validateTavernIds,
  type TavernSession,
} from "../shared/tavern-session";
import {
  MemoryTavernStore,
  TavernRegistry,
  remoteWorkerCancel,
} from "../server/src/tavern";
import { RemoteWorkerServer } from "../server/sandbox/remote-worker-server";

let pass = 0, fail = 0;
function assert(c: unknown, m: string) { if (!c) throw new Error(m); }
async function check(id: string, fn: () => Promise<string> | string) {
  try { console.log(`PASS ${id} ${await fn()}`); pass++; }
  catch (e) { console.log(`FAIL ${id} ${e instanceof Error ? e.message : e}`); fail++; }
}
async function expectThrow(fn: () => Promise<unknown>, re: RegExp, m: string) {
  try { await fn(); } catch (e) {
    assert(re.test(e instanceof Error ? e.message : String(e)), `${m}: ${e}`);
    return;
  }
  throw new Error(`${m}: brak wyjątku`);
}

const T0 = Date.parse("2026-12-22T22:00:00.000Z");
let clock = T0;
const mkRegistry = (store = new MemoryTavernStore(), cancel?: any) =>
  new TavernRegistry({
    store,
    now: () => clock,
    newId: () => `tav_test_${Math.random().toString(36).slice(2, 8)}`,
    ...(cancel ? { cancelExecutor: cancel } : {}),
  });

// --- kontrakt -----------------------------------------------------------------

await check("B01", () => {
  assert(TAVERN_ACTIVITY_STATES.length === 11, "11 stanów");
  assert(TAVERN_ACTIVITY_STATES[0] === "OFFLINE" && TAVERN_ACTIVITY_STATES.at(-1) === "UNKNOWN", "OFFLINE..UNKNOWN");
  return "stany OFFLINE..UNKNOWN (11)";
});
await check("B02", () => {
  assert(canTransitionActivity("IDLE", "EXECUTING"), "idle->exec");
  assert(canTransitionActivity("EXECUTING", "TESTING"), "exec->test");
  assert(!canTransitionActivity("OFFLINE", "EXECUTING"), "offline->exec zakaz");
  assert(canTransitionActivity("UNKNOWN", "EXECUTING"), "unknown->exec tylko raport runtime");
  return "przejścia stanów wg kontraktu";
});
await check("B03", () => {
  const base = { lifecycle: "active" as const, last_seen_at: null };
  assert(deriveConnection(base, T0) === "unknown", "brak heartbeat = unknown");
  assert(deriveConnection({ lifecycle: "active", last_seen_at: new Date(T0 - 10_000).toISOString() }, T0) === "connected", "świeży = connected");
  assert(deriveConnection({ lifecycle: "active", last_seen_at: new Date(T0 - 600_000).toISOString() }, T0) === "disconnected", "stary = disconnected");
  assert(deriveConnection({ lifecycle: "stopped", last_seen_at: new Date(T0).toISOString() }, T0) === "disconnected", "stopped oś osobna");
  return "disconnected ≠ stopped ≠ unknown (osie osobne)";
});
await check("B04", () => {
  const s = {
    lifecycle: "active", activity: "EXECUTING", stop_state: "none",
    last_seen_at: new Date(T0 - 600_000).toISOString(),
  } as TavernSession;
  assert(deriveDisplayState(s, T0).label === "DISCONNECTED", "disconnected nie udaje OFFLINE/stopped");
  assert(deriveDisplayState({ ...s, lifecycle: "stopped" }, T0).label === "STOPPED", "stopped");
  assert(deriveDisplayState({ ...s, lifecycle: "left" }, T0).label === "LEFT", "left");
  assert(deriveDisplayState({ ...s, last_seen_at: null }, T0).label === "UNKNOWN", "unknown");
  return "display: DISCONNECTED/STOPPED/LEFT/UNKNOWN rozróżnialne";
});
await check("B05", () => {
  const a = acquireLease(null, { holder_id: "cli:a", holder_kind: "cli" }, T0);
  assert(a.ok && a.lease.fencing_token === 1, "acquire fencing 1");
  if (!a.ok) throw new Error("acquire");
  const conflict = acquireLease(a.lease, { holder_id: "dash:b", holder_kind: "dashboard" }, T0 + 1000);
  assert(!conflict.ok, "konflikt lease");
  const renew = acquireLease(a.lease, { holder_id: "cli:a", holder_kind: "cli" }, T0 + 1000);
  assert(renew.ok && renew.renewed && renew.lease.fencing_token === 1, "renew bez fencing+1");
  const takeover = acquireLease(a.lease, { holder_id: "dash:b", holder_kind: "dashboard" }, T0 + 1000, { force: true });
  assert(takeover.ok && takeover.takenOver && takeover.lease.fencing_token === 2, "takeover fencing 2");
  if (!takeover.ok) throw new Error("takeover");
  assert(!leaseAllowsCommand(takeover.lease, "cli:a", 1, T0 + 2000).ok, "stary holder odrzucony");
  assert(leaseAllowsCommand(takeover.lease, "dash:b", 2, T0 + 2000).ok, "nowy holder ok");
  assert(!leaseAllowsCommand(takeover.lease, "dash:b", 2, T0 + 10 * 60_000).ok, "wygasła lease odrzucona");
  return "ownership lease + fencing + takeover";
});
await check("B06", () => {
  const dirty = {
    api_key: "sekret-123", note: "Bearer abcdefghijklmnop i sk-1234567890abcdef",
    url: "https://user:haslo123@example.com/x", nested: { token: "xyz", ok: "widoczne" },
  };
  const { value, redacted } = redactSecrets(dirty);
  const text = JSON.stringify(value);
  assert(redacted && !text.includes("sekret-123") && !text.includes("haslo123") && !text.includes("sk-1234"), "sekrety zredagowane");
  assert(text.includes("widoczne"), "niesekret zostaje");
  assert(containsSecret("ghp_1234567890abcdef"), "wykrywanie sekretu");
  return "redakcja sekretów (klucze, Bearer, sk-, URL credentials)";
});
await check("B07", () => {
  assert(validateTavernIds({ agent_id: "osman", project_id: "osa-proof" }).ok, "ids ok");
  assert(!validateTavernIds({ agent_id: "", project_id: "p" }).ok, "agent wymagany");
  assert(!validateTavernIds({ agent_id: "a", project_id: "zły projekt!" }).ok, "format project");
  assert(!validateEvidenceRef({ kind: "receipt", ref: "receipt:1" }).ok, "receipt linkage wymaga id/hash");
  assert(validateEvidenceRef({ kind: "receipt", ref: "receipt:1", receipt_id: 1 }).ok, "receipt ok");
  assert(!validateEvidenceRef({ kind: "note", ref: "Bearer abcdefghijklmnop" }).ok, "sekret w evidence odrzucony");
  return "walidacja id + evidence_refs";
});

// --- rejestr --------------------------------------------------------------------

await check("B08", async () => {
  clock = T0;
  const reg = mkRegistry();
  const { session } = await reg.join({
    agent_id: "osman", project_id: "osa-proof", mission_id: "m1",
    workspace_id: "ws-main", conversation_id: "conv-1", agent_name: "Osman",
    host: "pc", detail: "token=nie-wolno Bearer abcdefghijklmnop",
    capabilities: ["code", "test"],
  });
  assert(session.session_id.startsWith("tav_test_"), "session id");
  assert(session.display === "IDLE" && session.connection === "connected", "join = IDLE/connected");
  assert(session.lease?.holder_id === "cli:osman" && session.lease.fencing_token === 1, "lease join");
  assert(!JSON.stringify(session).includes("abcdefghijklmnop"), "sekret z detail zredagowany");
  const list = await reg.list("osa-proof");
  assert(list.sessions.length === 1 && list.cursor >= 1 && list.poll_after_ms > 0, "list + kursor");
  assert(list.isolation_note.includes("logiczna"), "uczciwa izolacja embedded");
  return "join/list, lease, redakcja detail, isolation_note";
});
await check("B09", async () => {
  clock = T0;
  const reg = mkRegistry();
  const { session } = await reg.join({ agent_id: "a", project_id: "p1" });
  await expectThrow(() => reg.get(session.session_id, "p2"), /nie znaleziona/, "izolacja projektu");
  await expectThrow(
    () => reg.heartbeat({ session_id: session.session_id, project_id: "p2" }),
    /nie znaleziona/, "heartbeat cudzy projekt",
  );
  assert((await reg.list("p2")).sessions.length === 0, "list cudzy projekt pusty");
  return "izolacja projektów logiczna (mismatch = not found)";
});
await check("B10", async () => {
  clock = T0;
  const reg = mkRegistry();
  const { session } = await reg.join({ agent_id: "a", project_id: "p" });
  clock = T0 + 600_000; // heartbeat zamilkł
  const stale = await reg.get(session.session_id, "p");
  assert(stale.session.display === "DISCONNECTED" && stale.session.lifecycle === "active", "disconnected, nie stopped");
  const back = await reg.heartbeat({ session_id: session.session_id, project_id: "p", activity: "EXECUTING" });
  assert(back.session.connection === "connected" && back.session.activity === "EXECUTING", "reconnect heartbeat");
  const poll = await reg.poll({ after_id: 0, project_id: "p" });
  assert(poll.events.some((e) => e.type === "session.reconnected"), "event reconnected");
  await expectThrow(
    () => reg.heartbeat({ session_id: session.session_id, project_id: "p", activity: "OFFLINE" }).then(() =>
      reg.heartbeat({ session_id: session.session_id, project_id: "p", activity: "EXECUTING" })),
    /niedozwolone/, "OFFLINE->EXECUTING odrzucone",
  );
  return "heartbeat: disconnected→reconnected, przejścia pilnowane";
});
await check("B11", async () => {
  clock = T0;
  const reg = mkRegistry();
  const { session } = await reg.join({ agent_id: "a", project_id: "p" });
  await expectThrow(
    () => reg.attach({ session_id: session.session_id, project_id: "p", holder_id: "dash:b" }),
    /zajęta/, "attach konflikt",
  );
  await expectThrow(
    () => reg.attach({ session_id: session.session_id, project_id: "p", holder_id: "dash:b", force: true }),
    /gate/, "force bez gate",
  );
  const taken = await reg.attach({
    session_id: session.session_id, project_id: "p", holder_id: "dash:b",
    force: true, gate_approved: true,
  });
  assert(taken.lease.fencing_token === 2, "takeover fencing 2");
  await expectThrow(
    () => reg.stop({
      session_id: session.session_id, project_id: "p",
      holder_id: "cli:a", fencing_token: 1, gate_approved: true,
    }),
    /odrzucona|fencing/, "STOP starego holdera odrzucony",
  );
  return "attach/takeover/gate, sprzeczna komenda odrzucona";
});
await check("B12", async () => {
  clock = T0;
  const reg = mkRegistry();
  const { session } = await reg.join({ agent_id: "a", project_id: "p" });
  await expectThrow(
    () => reg.stop({ session_id: session.session_id, project_id: "p", holder_id: "cli:a" }),
    /gate/, "STOP bez gate",
  );
  const r = await reg.stop({
    session_id: session.session_id, project_id: "p",
    holder_id: "cli:a", fencing_token: 1, gate_approved: true,
  });
  assert(!r.confirmed && r.session.stop_state === "requested" && r.session.lifecycle === "active",
    "cli bez cancel = requested, nie stopped");
  const ack = await reg.heartbeat({ session_id: session.session_id, project_id: "p", stop_ack: true });
  assert(ack.session.lifecycle === "stopped" && ack.session.display === "STOPPED", "stop_ack potwierdza");
  await expectThrow(
    () => reg.join({ session_id: session.session_id, agent_id: "a", project_id: "p" }),
    /terminalna/, "stopped terminalny",
  );
  return "STOP cli: requested → stop_ack → stopped (terminalny)";
});
await check("B13", async () => {
  clock = T0;
  const reg = mkRegistry();
  const { session } = await reg.join({ agent_id: "a", project_id: "p" });
  const left = await reg.leave({ session_id: session.session_id, project_id: "p" });
  assert(left.session.lifecycle === "left" && left.session.display === "LEFT" && !left.session.lease, "left + lease zwolniona");
  await expectThrow(
    () => reg.stop({ session_id: session.session_id, project_id: "p", gate_approved: true, force: true }),
    /left/, "STOP po leave odrzucony",
  );
  const rejoined = await reg.join({ session_id: session.session_id, agent_id: "a", project_id: "p" });
  assert(rejoined.session.lifecycle === "active", "rejoin po left ok");
  return "leave ≠ stopped, rejoin po left";
});
await check("B14", async () => {
  clock = T0;
  const store = new MemoryTavernStore();
  store.receipts.set(25, { id: 25, hash: "a".repeat(64), title: "E2E receipt" });
  const reg = mkRegistry(store);
  const { session } = await reg.join({ agent_id: "a", project_id: "p" });
  await expectThrow(
    () => reg.linkReceipt({ session_id: session.session_id, project_id: "p", receipt_id: 999 }),
    /nie istnieje/, "linkage nieistniejącego receiptu",
  );
  const linked = await reg.linkReceipt({ session_id: session.session_id, project_id: "p", receipt_id: 25 });
  assert(linked.evidence.receipt_hash === "a".repeat(64), "evidence z hashem receiptu");
  const again = await reg.linkReceipt({ session_id: session.session_id, project_id: "p", receipt_hash: "a".repeat(64) });
  assert(again.session.evidence_refs.filter((e) => e.receipt_id === 25).length === 1, "dedupe evidence");
  await reg.appendEvent({
    session_id: session.session_id, project_id: "p", type: "agent.log",
    payload: { msg: "testy PASS", api_key: "sekret-999" },
  });
  const poll1 = await reg.poll({ after_id: 0, project_id: "p", limit: 2 });
  assert(poll1.has_more && poll1.events.length === 2, "polling stronicowanie");
  const poll2 = await reg.poll({ after_id: poll1.next_cursor, project_id: "p" });
  const log = poll2.events.find((e) => e.type === "agent.log");
  assert(log && !JSON.stringify(log.payload).includes("sekret-999"), "payload zdarzenia zredagowany");
  assert(poll2.events.some((e) => e.type === "evidence.linked"), "event evidence.linked");
  return "receipt linkage + polling kursor + redakcja zdarzeń";
});

// --- prawdziwy cancel Remote Workera ---------------------------------------------

await check("B15", async () => {
  clock = T0;
  const dir = mkdtempSync(join(tmpdir(), "osa-tavern-worker-"));
  const token = `test-${Math.random().toString(36).slice(2)}-${Date.now()}`;
  const worker = new RemoteWorkerServer({ token, baseDir: dir });
  const port = await worker.listen(0);
  const base = `http://127.0.0.1:${port}`;
  const auth = { "content-type": "application/json", authorization: `Bearer ${token}` };
  try {
    const created = await (await fetch(`${base}/v1/workspaces`, {
      method: "POST", headers: auth,
      body: JSON.stringify({ agent_id: "a", project_id: "p" }),
    })).json() as any;
    const wsId = created.value.workspace_id as string;
    const execPromise = fetch(`${base}/v1/workspaces/${wsId}/exec`, {
      method: "POST", headers: auth,
      body: JSON.stringify({ command: "sleep 30", process_id: "proc-stop-test", timeout_ms: 60_000 }),
    }).then((r) => r.json()) as Promise<any>;
    await new Promise((r) => setTimeout(r, 400)); // proces startuje

    process.env.OSA_REMOTE_WORKER_URL = base;
    process.env.OSA_REMOTE_WORKER_TOKEN = token;
    const reg = new TavernRegistry({
      store: new MemoryTavernStore(), now: () => clock,
      cancelExecutor: remoteWorkerCancel,
    });
    const { session } = await reg.join({
      agent_id: "a", project_id: "p", activity: "EXECUTING",
      executor: { kind: "remote-worker", workspace_id: wsId, process_id: "proc-stop-test", supports_cancel: true },
    });
    const stopped = await reg.stop({
      session_id: session.session_id, project_id: "p",
      holder_id: "cli:a", fencing_token: 1, gate_approved: true,
    });
    assert(stopped.confirmed && stopped.session.lifecycle === "stopped", "STOP confirmed przez cancel");
    const execResult = await Promise.race([
      execPromise,
      new Promise((_, rej) => setTimeout(() => rej(new Error("exec nie wrócił po cancel")), 10_000)),
    ]) as any;
    assert(execResult.value.exit_code !== 0, `proces zabity (exit ${execResult.value.exit_code})`);
    return `prawdziwy cancel Remote Workera: proces sleep zabity, exit=${execResult.value.exit_code}`;
  } finally {
    delete process.env.OSA_REMOTE_WORKER_URL;
    delete process.env.OSA_REMOTE_WORKER_TOKEN;
    await worker.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
await check("B16", async () => {
  clock = T0;
  delete process.env.OSA_REMOTE_WORKER_TOKEN;
  const reg = new TavernRegistry({
    store: new MemoryTavernStore(), now: () => clock,
    cancelExecutor: remoteWorkerCancel,
  });
  const { session } = await reg.join({
    agent_id: "a", project_id: "p",
    executor: { kind: "remote-worker", workspace_id: "ws_x", process_id: "p1", supports_cancel: true },
  });
  await expectThrow(
    () => reg.stop({
      session_id: session.session_id, project_id: "p",
      holder_id: "cli:a", fencing_token: 1, gate_approved: true,
    }),
    /BLOCKED/, "brak tokenu = BLOCKED",
  );
  const after = await reg.get(session.session_id, "p");
  assert(after.session.lifecycle === "active" && after.session.stop_state === "failed",
    "nieudany cancel NIE oznacza stopped");
  return "cancel bez tokenu (embedded GATED): BLOCKED, sesja nie stopped";
});

// --- akcje na embedded sql.js ------------------------------------------------------

await check("B17", async () => {
  const initSqlJs = (await import("sql.js")).default;
  const { drizzle } = await import("drizzle-orm/sql-js");
  const { Actions } = await import("../server/src/actions");
  const schema = await import("../server/src/schema");
  const SQL = await initSqlJs();
  const sqlite = new SQL.Database();
  for (const file of readdirSync(join(import.meta.dir, "..", "drizzle"))
    .filter((f) => f.endsWith(".sql")).sort()) {
    const sql = readFileSync(join(import.meta.dir, "..", "drizzle", file), "utf8");
    for (const stmt of sql.split("--> statement-breakpoint")) {
      if (stmt.trim()) sqlite.exec(stmt);
    }
  }
  const db = drizzle(sqlite, { schema });
  const mkCtx = (isOwner: boolean): any => ({
    db: () => db,
    viewer: { isOwner, id: isOwner ? "owner" : "member" },
    invalidateQueries() {},
    async executePrivileged() { throw new Error("GATED"); },
    inference: { async complete() { throw new Error("GATED"); } },
    tool: { async generate_media() { throw new Error("GATED"); } },
    blobs: {
      async put() {}, async getUrl() { return ""; }, async delete() {},
    },
  });
  const call = async (ctx: any, action: string, args: unknown = {}) => {
    const def = (Actions as Record<string, any>)[action];
    assert(def, `akcja ${action} istnieje`);
    const result = await def.handler(ctx, def.request.parse(args));
    const parsed = def.response.safeParse(result);
    assert(parsed.success, `response schema ${action}: ${JSON.stringify(parsed.error?.issues)}`);
    return parsed.data;
  };
  const owner = mkCtx(true), member = mkCtx(false);
  const joined = await call(owner, "tavernJoin", {
    agent_id: "osman", project_id: "osa-proof", agent_name: "Osman", host: "s22",
  });
  assert(joined.ok && joined.session.display === "IDLE", "embedded join");
  const sid = joined.session.session_id;
  const memberJoin = await call(member, "tavernJoin", { agent_id: "x", project_id: "osa-proof" });
  assert(!memberJoin.ok && memberJoin.code === "forbidden", "member mutacja forbidden");
  const list = await call(member, "tavernListSessions", { project_id: "osa-proof" });
  assert(list.sessions.length === 1, "member read list ok");
  const receipt = await call(owner, "createReceipt", {
    title: "Karczma test", intent: "linkage", payloadText: "{}", gateApproved: true,
  });
  const linked = await call(owner, "tavernLinkReceipt", {
    session_id: sid, project_id: "osa-proof", receipt_id: receipt.receipt.id,
  });
  assert(linked.ok && linked.session.evidence_refs[0].receipt_hash === receipt.receipt.receiptHash,
    "linkage z prawdziwym receiptem embedded");
  const poll = await call(owner, "tavernPollEvents", { after_id: 0, project_id: "osa-proof" });
  assert(poll.events.length >= 2 && poll.next_cursor > 0, "polling embedded");
  const stop = await call(owner, "tavernStop", {
    session_id: sid, project_id: "osa-proof",
    holder_id: "cli:osman", fencing_token: 1, gate_approved: true,
  });
  assert(stop.ok && stop.confirmed === false && stop.session.stop_state === "requested",
    "embedded STOP cli = requested");
  return "akcje embedded (sql.js+migracja 0010): join/list/poll/link/stop, member read-only";
});

// --- CLI Bridge E2E przeciw backendowi standalone -----------------------------------

await check("B18", async () => {
  const dir = mkdtempSync(join(tmpdir(), "osa-tavern-cli-"));
  const port = 18787 + Math.floor(Math.random() * 500);
  const token = `cli-test-${Math.random().toString(36).slice(2)}`;
  const root = join(import.meta.dir, "..");
  const server = Bun.spawn(["bun", "run", "server/index.ts"], {
    cwd: root,
    env: {
      ...process.env, PORT: String(port), HOST: "127.0.0.1",
      OSA_API_TOKEN: token, OSA_DB: join(dir, "test.db"),
      OSA_DATA_DIR: dir, OSA_ROOT: root,
    },
    stdout: "pipe", stderr: "pipe",
  });
  const stateFile = join(dir, "tavern.json");
  const cliEnv = {
    ...process.env,
    OSA_TAVERN_URL: `http://127.0.0.1:${port}`,
    OSA_TAVERN_TOKEN: token,
    OSA_TAVERN_STATE: stateFile,
  };
  const cli = async (...args: string[]) => {
    const p = Bun.spawn(["bun", "scripts/osa.ts", "tavern", ...args], {
      cwd: root, env: cliEnv, stdout: "pipe", stderr: "pipe",
    });
    const [out, err, code] = await Promise.all([
      new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited,
    ]);
    return { out, err, code };
  };
  try {
    let healthy = false;
    for (let i = 0; i < 50 && !healthy; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/health`);
        healthy = r.ok;
      } catch { await new Promise((r) => setTimeout(r, 200)); }
    }
    assert(healthy, "backend standalone wstał");
    const noAuth = await fetch(`http://127.0.0.1:${port}/actions`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "tavernListSessions", args: {} }),
    });
    assert(noAuth.status === 401, `bez tokenu 401 (jest ${noAuth.status})`);

    const joined = await cli("join", "--agent", "osman", "--project", "osa-proof", "--mission", "karczma-v1");
    assert(joined.code === 0 && joined.out.includes("JOINED"), `join: ${joined.out} ${joined.err}`);
    assert(!joined.out.includes(token), "token nie wypisany");
    const sessions = await cli("sessions", "--project", "osa-proof");
    assert(sessions.code === 0 && sessions.out.includes("osman"), "sessions listuje");
    const status = await cli("status");
    assert(status.code === 0 && status.out.includes("IDLE"), `status: ${status.out}`);
    const attached = await cli("attach");
    assert(attached.code === 0 && attached.out.includes("ATTACHED"), `attach: ${attached.out} ${attached.err}`);
    const stopped = await cli("stop");
    assert(stopped.code === 0 && stopped.out.includes("STOP REQUESTED"), `stop cli requested: ${stopped.out} ${stopped.err}`);
    const left = await cli("leave");
    assert(left.code === 0 && left.out.includes("LEFT"), `leave: ${left.out} ${left.err}`);
    const stateText = readFileSync(stateFile, "utf8");
    assert(!stateText.includes(token), "token nie zapisany do stanu CLI");
    return "CLI join/sessions/status/attach/stop/leave E2E, 401 bez tokenu, token poza logiem/stanem";
  } finally {
    server.kill();
    await server.exited.catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  }
});

console.log(`\nKarczma v1 backend: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
