// REV2 etap C — testy kontraktowe Docker + Remote Worker.
// Remote Worker: prawdziwy serwer lokalny (nie mock). Docker: żywy tylko gdy CLI
// istnieje; inaczej uczciwe BLOCKED. Run: bun scripts/test-sandbox-providers.ts
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validatePortabilityManifest, validateProviderAdapter } from "../shared/provider-registry";
import { RemoteWorkerServer } from "../server/sandbox/remote-worker-server";
import { LocalDockerProvider, RemoteWorkerProvider, dockerDeclaration, remoteWorkerDeclaration } from "../server/sandbox/providers";

let pass = 0, fail = 0, blocked = 0;
function assert(c: unknown, m: string) { if (!c) throw new Error(m); }
async function check(id: string, fn: () => Promise<string>) {
  try { console.log(`PASS ${id} ${await fn()}`); pass++; }
  catch (e) { console.log(`FAIL ${id} ${e instanceof Error ? e.message : e}`); fail++; }
}

const TOKEN = "test-token-0123456789abcdef";
const baseDir = await mkdtemp(join(tmpdir(), "osa-remote-worker-"));
const server = new RemoteWorkerServer({ token: TOKEN, baseDir, maxWorkspaces: 4 });
const port = await server.listen(0);
const rw = new RemoteWorkerProvider(`http://127.0.0.1:${port}`, TOKEN);
let ws = "";

await check("C01", async () => {
  assert(validateProviderAdapter(dockerDeclaration).ok, "docker deklaracja");
  assert(validateProviderAdapter(remoteWorkerDeclaration).ok, "remote deklaracja");
  assert(dockerDeclaration.verification_status === "unverified", "docker nie VERIFIED bez żywego testu");
  return "deklaracje valid, verification unverified (mock != VERIFIED LIVE)";
});
await check("C02", async () => {
  const res = await fetch(`http://127.0.0.1:${port}/v1/workspaces`, { method: "POST", body: "{}" });
  assert(res.status === 401, `bez auth 401, jest ${res.status}`);
  let threw = false;
  try { new RemoteWorkerServer({ token: "", baseDir }); } catch { threw = true; }
  assert(threw, "serwer bez tokenu nie wstaje");
  return "auth: 401 bez Bearer, serwer bez tokenu odrzucony";
});
await check("C03", async () => {
  const r = await rw.create({ agent_id: "osa-ghost", project_id: "osa-proof", base_commit_sha: "f96a1e1" });
  assert(r.status === "OK", JSON.stringify(r));
  ws = (r as { value: { workspace_id: string } }).value.workspace_id;
  return `create workspace ${ws}`;
});
await check("C04", async () => {
  assert((await rw.writeFile(ws, "src/hello.txt", "Zakon")).status === "OK", "write");
  const read = await rw.readFile(ws, "src/hello.txt");
  assert(read.status === "OK" && read.value === "Zakon", "read");
  const list = await rw.listFiles(ws, "src");
  assert(list.status === "OK" && list.value.includes("hello.txt"), "list");
  return "write/read/list plików";
});
await check("C05", async () => {
  const r = await rw.writeFile(ws, "../evil.txt", "x");
  assert(r.status === "BLOCKED", `traversal BLOCKED, jest ${r.status}`);
  return "path traversal zablokowany";
});
await check("C06", async () => {
  const r = await rw.exec(ws, "cat src/hello.txt && exit 3");
  assert(r.status === "OK" && r.value.exit_code === 3 && r.value.output.includes("Zakon"), JSON.stringify(r));
  return "exec: prawdziwy exit_code 3 i output";
});
await check("C07", async () => {
  const started = Date.now();
  const execP = rw.execWithId(ws, "sleep 10", "p_cancel_test");
  await new Promise((r) => setTimeout(r, 300));
  const c = await rw.cancel(ws, "p_cancel_test");
  assert(c.status === "OK", "cancel OK");
  const r = await execP;
  assert(r.status === "OK" && r.value.exit_code !== 0, "proces ubity");
  assert(Date.now() - started < 5000, "cancel szybki, nie czeka 10s");
  return "STOP/cancel ubija trwający proces";
});
await check("C08", async () => {
  const cp = await rw.checkpoint(ws);
  assert(cp.status === "OK", "checkpoint OK");
  const cpv = (cp as { value: { checkpoint_id: string; sha256: string } }).value;
  assert(/^[0-9a-f]{64}$/.test(cpv.sha256), "checkpoint sha256");
  await rw.writeFile(ws, "src/hello.txt", "zmienione");
  assert((await rw.restore(ws, cpv.checkpoint_id)).status === "OK", "restore");
  const read = await rw.readFile(ws, "src/hello.txt");
  assert(read.status === "OK" && read.value === "Zakon", "treść przywrócona");
  return "checkpoint/restore z SHA-256";
});
await check("C09", async () => {
  const exp = await rw.exportArtifacts(ws);
  assert(exp.status === "OK", "export OK");
  const manifest = (exp as { value: { manifest: import("../shared/provider-registry").PortabilityManifest } }).value.manifest;
  const v = validatePortabilityManifest(manifest);
  assert(v.ok, v.errors.join(";"));
  assert((manifest as { process_snapshot_portable: boolean }).process_snapshot_portable === false, "snapshot nieprzenośny");
  return "exportArtifacts: manifest portability valid";
});
await check("C10", async () => {
  const m = await rw.getMetrics(ws);
  assert(m.status === "OK" && m.value.files >= 1, "metrics");
  const s = await rw.getStatus(ws);
  assert(s.status === "OK" && s.value === "CONNECTED", "status");
  const up = await rw.exposePort();
  assert(up.status === "UNSUPPORTED", "exposePort UNSUPPORTED, nie symulacja");
  return "metrics/status OK, exposePort uczciwe UNSUPPORTED";
});
await check("C11", async () => {
  assert((await rw.stop(ws)).status === "OK", "stop");
  const r = await rw.exec(ws, "echo nope");
  assert(r.status === "BLOCKED", "exec po stop BLOCKED");
  assert((await rw.start(ws)).status === "OK", "start");
  assert((await rw.destroy(ws)).status === "OK", "destroy");
  const s = await rw.getStatus(ws);
  assert(s.status === "BLOCKED", "po destroy workspace nie istnieje");
  return "stop/start/destroy + cleanup";
});
await check("C12", async () => {
  const dead = new RemoteWorkerProvider("http://127.0.0.1:9", TOKEN);
  const r = await dead.create({});
  assert(r.status === "BLOCKED", "brak serwera = BLOCKED");
  return "niedostępny worker = BLOCKED, nie PASS";
});

// Docker: żywy tylko gdy CLI+daemon+obraz; inaczej BLOCKED z powodem.
const docker = new LocalDockerProvider();
const probe = await docker.create({ agent_id: "probe" });
if (probe.status === "BLOCKED") {
  blocked++;
  console.log(`BLOCKED C13 Docker live: ${probe.reason}`);
  await check("C14", async () => {
    const r = await docker.exec("ws_probe", "echo hi");
    assert(r.status === "BLOCKED", "exec BLOCKED bez Dockera");
    const u = await docker.checkpoint();
    assert(u.status === "UNSUPPORTED", "checkpoint UNSUPPORTED");
    return "Docker bez CLI: operacje BLOCKED, checkpoint UNSUPPORTED";
  });
} else {
  const id = (probe as { value: { workspace_id: string } }).value.workspace_id;
  await check("C13", async () => {
    assert((await docker.start(id)).status === "OK", "start");
    const r = await docker.exec(id, "echo zakon");
    assert(r.status === "OK" && r.value.output.includes("zakon"), "exec w kontenerze");
    return "Docker live: create/start/exec";
  });
  await check("C14", async () => {
    assert((await docker.writeFile(id, "a.txt", "proof")).status === "OK", "write");
    const read = await docker.readFile(id, "a.txt");
    assert(read.status === "OK" && read.value === "proof", "read");
    assert((await docker.stop(id)).status === "OK", "stop");
    assert((await docker.destroy(id)).status === "OK", "destroy");
    return "Docker live: pliki + stop/destroy";
  });
}

await server.close();
await rm(baseDir, { recursive: true, force: true });
console.log(`\nWYNIK: ${pass} PASS / ${fail} FAIL / ${blocked} BLOCKED`);
if (fail) process.exit(1);
