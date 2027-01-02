// Test widoku Sandbox v34 (1:1 Docker Sandboxes) na embedded runtime.
// Transport MOCK oznaczony wprost — prawdziwe API wymaga PAT Osy
// w apce (GATED). Mock zwraca sandbox jak ze screena Osy
// (pbht3p/Claude Code/1 vCPU/2GB/linux-amd64/$0.07/stops 59m) —
// wartości pochodzą z odpowiedzi mock-API, nie z kodu widoku.
// Uruchom: bun scripts/test-sandbox-view-v34.ts
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";
import { setDockerTransport, parseSandboxDetail } from "../server/src/dockerSandbox";

const SQL = await initSqlJs();
const sqlite = new SQL.Database();
sqlite.exec("PRAGMA foreign_keys=ON;");
for (const file of readdirSync(join(import.meta.dir, "..", "drizzle"))
  .filter((f) => f.endsWith(".sql")).sort()) {
  const sql = readFileSync(join(import.meta.dir, "..", "drizzle", file), "utf8");
  for (const stmt of sql.split("--> statement-breakpoint")) {
    const trimmed = stmt.trim();
    if (trimmed) sqlite.exec(trimmed);
  }
}
const db = drizzle(sqlite, { schema });
const ctx: any = {
  db: () => db,
  viewer: { isOwner: true, id: "owner" },
  invalidateQueries() {},
  async executePrivileged(contract: any) {
    throw new Error(`GATED: privileged ${contract.__osaPrivilegedName ?? "?"}`);
  },
  inference: { async complete() { throw new Error("GATED: inference offline"); } },
  tool: { async generate_media() { throw new Error("GATED: media offline"); } },
  blobs: { async put() {}, async getUrl() { throw new Error("brak bloba"); }, async delete() {} },
};

let pass = 0; let fail = 0;
async function check(name: string, fn: () => Promise<void>) {
  try { await fn(); pass++; console.log(`PASS ${name}`); }
  catch (e) { fail++; console.log(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
function assert(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }
async function call(action: string, args: unknown = {}) {
  const def = (Actions as Record<string, any>)[action];
  assert(def, `brak akcji ${action}`);
  const result = await def.handler(ctx, def.request.parse(args));
  const parsed = def.response.safeParse(result);
  if (!parsed.success) throw new Error(`schema mismatch ${action}: ${JSON.stringify(parsed.error.issues).slice(0, 300)}`);
  return parsed.data;
}

// MOCK transportu API Docker (tylko test)
const calls: { method: string; url: string }[] = [];
const FAKE_PAT = "dckr_pat_TESTONLY1234567890";
let mockStatus = "running";
const mockSandbox = () => ({
  id: "pbht3p", display_name: "pbht3p", status: mockStatus,
  agent: "claude", vcpu: 1, ram_gb: 2, arch: "linux/amd64",
  cost_per_hour_usd: 0.07,
  stops_at: new Date(Date.now() + 59 * 60_000).toISOString(),
  ssh: { host: "ssh.example.invalid", user: "sandbox", port: 22 },
  ports: [{ port: 3000, url: "https://example.invalid:3000", status: "open" }],
});
setDockerTransport(async (method, url, headers, body) => {
  calls.push({ method, url });
  if (url.includes("hub.docker.com/v2/auth/token"))
    return { status: 200, body: { access_token: "mock-bearer-xyz" } };
  assert(headers.Authorization === "Bearer mock-bearer-xyz", "bearer");
  if (method === "GET" && url.endsWith("/v0/sandboxes"))
    return { status: 200, body: [mockSandbox()] };
  if (method === "GET" && url.endsWith("/v0/policies"))
    return { status: 200, body: [{ id: "open" }] };
  if (method === "GET" && url.endsWith("/v0/sandboxes/pbht3p"))
    return { status: 200, body: mockSandbox() };
  if (method === "POST" && url.endsWith("/exec"))
    return { status: 200, body: { exit_code: 0, stdout: Buffer.from("osa-sandbox-live\n").toString("base64"), stderr: "" } };
  if (method === "POST" && url.endsWith("/pause")) return { status: 404, body: { message: "no pause" } };
  if (method === "POST" && url.endsWith("/stop")) { mockStatus = "paused"; return { status: 200, body: { id: "pbht3p", status: "paused" } }; }
  if (method === "POST" && url.endsWith("/start")) return { status: 404, body: { message: "no start" } };
  if (method === "POST" && url.endsWith("/resume")) { mockStatus = "running"; return { status: 200, body: { id: "pbht3p", status: "running" } }; }
  if (method === "DELETE" && url.includes("/v0/sandboxes/pbht3p")) return { status: 204, body: {} };
  return { status: 404, body: { message: "mock 404" } };
});

console.log(`actions=${Object.keys(Actions).length}`);

await check("brak PAT: widok GATED, sandbox null, OFFLINE, zero fikcyjnego Running", async () => {
  const s = await call("dockerSandboxState");
  assert(s.view.gated && s.view.sandbox === null && !s.view.connected, "gated");
  assert(s.view.connectionLabel.includes("OFFLINE"), "OFFLINE");
  assert(s.view.creditUsd === null && s.view.usedUsd === null, "kredyt UNKNOWN/null");
  assert(!JSON.stringify(s).includes("50"+" USD"), "zero kwoty kredytu w widoku");
  assert(!JSON.stringify(s.view).includes("Running"), "zero Running bez PAT");
});
await check("brak PAT: Pause/Start/Delete/Refresh GATED, zero wywołań API", async () => {
  const before = calls.length;
  for (const a of ["dockerSandboxPause", "dockerSandboxStart", "dockerSandboxDelete", "dockerSandboxRefresh"]) {
    const r = await call(a, { gateApproved: true });
    assert(r.status === "GATED" && r.receiptHash.length === 64, `${a} GATED+receipt`);
  }
  assert(calls.length === before, "zero wywołań bez PAT");
});
await check("connect: widok 1:1 z API (nazwa/Running/agent/spec/$/hr/stops/SSH/ports/Connected)", async () => {
  const r = await call("dockerSandboxConnect", {
    username: "osa-test", secret: FAKE_PAT, agent: "claude", gateApproved: true,
  });
  assert(r.status === "CONNECTED", "connected");
  const s = await call("dockerSandboxState");
  const sb = s.view.sandbox;
  assert(sb.name === "pbht3p" && sb.id === "pbht3p" && sb.statusLabel === "Running", "nazwa/status");
  assert(sb.agentLabel === "Claude Code" && sb.vcpu === 1 && sb.ramGb === 2 && sb.arch === "linux/amd64", "spec z API");
  assert(sb.costPerHourUsd === 0.07 && sb.stopsAt, "koszt/stops z API");
  assert(sb.sshCommand === "ssh sandbox@ssh.example.invalid", "SSH z API");
  assert(sb.ports[0].port === 3000 && sb.ports[0].url.includes("3000"), "ports z API");
  assert(s.view.connected && s.view.connectionLabel === "Connected", "Connected");
  assert(sb.source.includes("/v0/sandboxes") && sb.updatedAt, "źródło+czas");
});
await check("terminal: exec na sandboxie z API bez sesji, receipt każdej komendy", async () => {
  const r = await call("dockerSandboxExec", { command: "echo osa-sandbox-live", gateApproved: true });
  assert(r.status === "PASS" && r.exitCode === 0 && r.receiptHash.length === 64, "PASS+receipt");
  assert(calls.some((c) => c.url.endsWith("/v0/sandboxes/pbht3p/exec")), "exec na id z widoku");
});
await check("Pause: /pause 404 -> odpowiednik /stop, status Paused, exec zablokowany", async () => {
  const r = await call("dockerSandboxPause", { gateApproved: true });
  assert(r.status === "CONNECTED" && r.detail.includes("odpowiednik /stop"), "pause fallback");
  const s = await call("dockerSandboxState");
  assert(s.view.sandbox.statusLabel === "Paused" && !s.view.connected, "Paused/OFFLINE");
  const ex = await call("dockerSandboxExec", { command: "echo x", gateApproved: true });
  assert(ex.status === "GATED", "exec GATED na Paused");
});
await check("Start: /start 404 -> odpowiednik /resume, status Running + Connected", async () => {
  const r = await call("dockerSandboxStart", { gateApproved: true });
  assert(r.status === "CONNECTED" && r.detail.includes("odpowiednik /resume"), "start fallback");
  const s = await call("dockerSandboxState");
  assert(s.view.sandbox.statusLabel === "Running" && s.view.connected, "Running/Connected");
});
await check("Refresh: GET /v0/sandboxes/{id} odświeża widok ze źródłem", async () => {
  const r = await call("dockerSandboxRefresh", { gateApproved: true });
  assert(r.status === "CONNECTED" && r.sandboxId === "pbht3p", "refresh");
  assert(calls.some((c) => c.method === "GET" && c.url.endsWith("/v0/sandboxes/pbht3p")), "GET id");
  const s = await call("dockerSandboxState");
  assert(s.view.sandbox.source.includes("/v0/sandboxes/{id}"), "źródło refresh");
});
await check("Delete: DELETE ?force=true, widok czysty, receipt", async () => {
  const r = await call("dockerSandboxDelete", { gateApproved: true });
  assert(r.status === "CONNECTED" && r.receiptHash.length === 64, "delete+receipt");
  assert(calls.some((c) => c.method === "DELETE" && c.url.includes("force=true")), "DELETE force");
  const s = await call("dockerSandboxState");
  assert(s.view.sandbox === null && !s.view.connected, "widok pusty po Delete");
});
await check("brak pól w API = UNKNOWN/GATED, nic wymyślonego (spec/koszt/SSH/ports)", async () => {
  const d = parseSandboxDetail({ id: "sbx_min", status: "stopped" }, "test", "shell");
  assert(d && d.statusLabel === "Stopped" && d.vcpu === null && d.ramGb === null, "spec null");
  assert(d!.arch === null && d!.costPerHourUsd === null && d!.stopsAt === null, "koszt/arch/stops null");
  assert(d!.sshStatus === "GATED" && d!.ports.length === 0 && d!.portsDetail.includes("GATED"), "SSH/ports GATED");
});
await check("UI: ekran Sandbox + nawigacja pulpit/Podpinki/CodeSpace, zero martwych wejść", async () => {
  const root = join(import.meta.dir, "..");
  const view = readFileSync(join(root, "client/src/SandboxView.tsx"), "utf8");
  for (const t of ["Pause", "Delete", "Start", "SSH", "Ports", "Podłącz", "Komenda 0", "DockerCreditLine", "connect-compact", "stops in"])
    assert(view.includes(t), `widok zawiera ${t}`);
  const panel = readFileSync(join(root, "client/src/DockerSandbox.tsx"), "utf8");
  assert(panel.includes("Kredyt: <b>UNKNOWN</b>") && !panel.includes("50"+" USD"), "wspólna linia kredytu UNKNOWN, zero kwoty");
  assert(panel.includes('mode !== "connect-compact"'), "panel compact bez dubla sesji/exec (terminal SandboxView kanoniczny)");
  const app = readFileSync(join(root, "client/src/App.tsx"), "utf8");
  assert(app.includes('view: "sandbox"') && app.includes("SandboxScreen"), "pulpit+routing sandbox");
  assert(readFileSync(join(root, "client/src/ConnectGate.tsx"), "utf8").includes("onOpenSandbox"), "Podpinki -> Sandbox");
  assert(readFileSync(join(root, "client/src/codespace/CodeSpace.tsx"), "utf8").includes('props.go("providers")'), "CodeSpace -> Providers (sesja Sandbox kanonicznie, v51)");
});
await check("mutacja bez gateApproved odrzucona", async () => {
  let threw = false;
  try { await call("dockerSandboxDelete", {}); } catch { threw = true; }
  assert(threw, "gate wymagana");
});
setDockerTransport(null);
console.log(`\nsandbox-view-v34 (MOCK transportu): ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
