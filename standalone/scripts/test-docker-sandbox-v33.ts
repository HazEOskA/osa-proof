// Test Docker Sandbox v33 na embedded runtime poza WebView.
// Transport MOCK oznaczony wprost — prawdziwe API wymaga PAT Osy
// wklejonego w apce (GATED). Mock dowodzi kontraktu: wymiana PAT,
// GET /v0/sandboxes, create z kitem+timeout 3600, exec base64,
// stop, redakcja sekretów, fail-closed bez tokenu.
// Uruchom: bun scripts/test-docker-sandbox-v33.ts
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";
import { setDockerTransport, redactSecrets } from "../server/src/dockerSandbox";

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
  const parsedArgs = def.request.parse(args);
  const result = await def.handler(ctx, parsedArgs);
  const parsed = def.response.safeParse(result);
  if (!parsed.success) throw new Error(`schema mismatch ${action}: ${JSON.stringify(parsed.error.issues).slice(0, 300)}`);
  return parsed.data;
}

// MOCK transportu API Docker (tylko test; produkcja = CapacitorHttp/fetch)
const calls: { method: string; url: string; body: any; auth: string }[] = [];
const FAKE_PAT = "dckr_pat_TESTONLY1234567890";
setDockerTransport(async (method, url, headers, body) => {
  calls.push({ method, url, body, auth: headers.Authorization ?? "" });
  if (url.includes("hub.docker.com/v2/auth/token")) {
    assert((body as any).identifier === "osa-test", "identifier=username");
    assert((body as any).secret === FAKE_PAT, "secret=PAT tylko do Docker Hub");
    return { status: 200, body: { access_token: "mock-bearer-xyz" } };
  }
  assert(headers.Authorization === "Bearer mock-bearer-xyz", "bearer w nagłówku");
  if (method === "GET" && url.endsWith("/v0/sandboxes"))
    return { status: 200, body: [{ id: "sbx_existing" }] };
  if (method === "GET" && url.endsWith("/v0/policies"))
    return { status: 200, body: [{ id: "open" }] };
  if (method === "POST" && url.endsWith("/v0/sandboxes")) {
    assert((body as any).timeout_seconds === 3600, "timeout 1h");
    assert((body as any).kits[0].ref === "oci://docker.io/sbx/claude:latest", "kit agenta");
    return { status: 201, body: { id: "sbx_test123", status: "running" } };
  }
  if (method === "POST" && url.endsWith("/exec")) {
    assert(JSON.stringify((body as any).cmd).includes("echo"), "cmd array");
    const stdout = Buffer.from(`hello ${FAKE_PAT} ghp_1234567890abcdef\n`).toString("base64");
    return { status: 200, body: { exit_code: 0, stdout, stderr: "" } };
  }
  if (method === "POST" && url.endsWith("/stop"))
    return { status: 200, body: { id: "sbx_test123", status: "stopped" } };
  return { status: 404, body: { message: "mock 404" } };
});

console.log(`actions=${Object.keys(Actions).length}`);

await check("upgrade: stary detail z kwotą kredytu scrubowany przy odczycie", async () => {
  const oldDetail = "API odpowiada (HTTP 200), sandboxów na koncie: 1. Kredyt " + "50" + " USD (screen Osy), zużycie UNKNOWN.";
  sqlite.exec("INSERT INTO settings (key, value) VALUES ('docker_sandbox_v1', '" +
    JSON.stringify({ status: "CONNECTED", detail: oldDetail, source: "test", updatedAt: new Date().toISOString() }).replace(/'/g, "''") +
    "') ON CONFLICT(key) DO UPDATE SET value=excluded.value");
  const s = await call("dockerSandboxState");
  assert(!s.detail.includes("50"+" USD") && s.detail.includes("UNKNOWN"), "scrub detailu");
  assert(s.creditUsd === null && s.view.creditUsd === null, "creditUsd null");
  sqlite.exec("DELETE FROM settings WHERE key='docker_sandbox_v1'");
});
await check("stan startowy: NIE, kredyt UNKNOWN (null), zużycie UNKNOWN, agenci ze screena, sekcje panelu", async () => {
  const s = await call("dockerSandboxState");
  assert(s.status === "NOT_CONNECTED" && s.creditUsd === null && s.usedUsd === null, "kredyt/UNKNOWN");
  assert(s.creditDetail.includes("UNKNOWN") && !JSON.stringify(s).includes("50"+" USD"), "zero kwoty kredytu w stanie");
  for (const a of ["opencode","claude","codex","copilot","antigravity","hermes-agent","openclaw","shell"])
    assert(s.agents.includes(a), `agent ${a}`);
  for (const id of ["sandboxes","schedules","triggers","kits","mcp","secrets","policies"])
    assert(s.sections.some((x: any) => x.id === id && x.source && x.updatedAt), `sekcja ${id}`);
  assert(!JSON.stringify(s).includes(FAKE_PAT), "zero sekretu w stanie");
});
await check("fail-closed bez tokenu: test/start/exec GATED, zero wywołań API", async () => {
  const before = calls.length;
  const t = await call("dockerSandboxTest", { gateApproved: true });
  assert(t.status === "GATED" && t.receiptHash.length === 64, "test GATED+receipt");
  const st = await call("dockerSandboxSessionStart", { gateApproved: true });
  assert(st.status === "GATED" && !st.sessionId, "start GATED");
  const ex = await call("dockerSandboxExec", { command: "echo x", gateApproved: true });
  assert(ex.status === "GATED" && ex.exitCode === null, "exec GATED");
  assert(calls.length === before, "zero wywołań API bez tokenu");
});
await check("connect mock: PAT->bearer, GET sandboxes = POŁĄCZONE z dowodu, receipt bez sekretu", async () => {
  const r = await call("dockerSandboxConnect", {
    username: "osa-test", secret: FAKE_PAT, agent: "claude", gateApproved: true,
  });
  assert(r.status === "CONNECTED" && r.source.includes("/v0/sandboxes"), "CONNECTED z API");
  assert(!JSON.stringify(r).includes(FAKE_PAT), "sekret nie wraca");
  const s = await call("dockerSandboxState");
  assert(s.tokenSet && s.sandboxCount === 1, "tokenSet+liczba");
  assert(s.sections.find((x: any) => x.id === "policies").detail.includes("1 polityk"), "policies z API");
});
await check("karta w Podpinkach: docker-sandbox POŁĄCZONE ze źródłem+czasem (11 kart)", async () => {
  const s = await call("connectGateState");
  assert(s.cards.length === 11, "11 kart");
  const d = s.cards.find((c: any) => c.id === "docker-sandbox");
  assert(d.status === "CONNECTED" && d.source && d.updatedAt, "karta docker z dowodu");
});
await check("secrets drugiego rzędu: GitHub token+signing key tylko fingerprint", async () => {
  const gh = await call("dockerSandboxSetSecret", { kind: "github-token", value: "ghp_TESTONLYabcdefghij", gateApproved: true });
  assert(gh.set && gh.fingerprint.length === 8 && !JSON.stringify(gh).includes("ghp_TEST"), "gh fingerprint");
  const sk = await call("dockerSandboxSetSecret", { kind: "signing-key", value: "-----BEGIN PRIVATE KEY-----\nTEST\n-----END PRIVATE KEY-----", gateApproved: true });
  assert(sk.set && !JSON.stringify(sk).includes("PRIVATE KEY"), "signing fingerprint");
});
await check("sesja: create kit+3600, licznik 1h, druga sesja nie tworzy dubla", async () => {
  const r = await call("dockerSandboxSessionStart", { agent: "claude", gateApproved: true });
  assert(r.status === "CONNECTED" && r.sessionId === "sbx_test123", "sesja id");
  const s = await call("dockerSandboxState");
  assert(s.session.remainingSeconds > 3500 && s.session.remainingSeconds <= 3600, "licznik 1h");
  const creates = calls.filter((c) => c.method === "POST" && c.url.endsWith("/v0/sandboxes")).length;
  const again = await call("dockerSandboxSessionStart", { gateApproved: true });
  assert(again.sessionId === "sbx_test123", "ta sama sesja");
  assert(calls.filter((c) => c.method === "POST" && c.url.endsWith("/v0/sandboxes")).length === creates, "bez dubla create");
});
await check("exec: exit 0, base64 decode, redakcja PAT/GitHub w wyjściu, receipt hash", async () => {
  const r = await call("dockerSandboxExec", { command: "echo hello", gateApproved: true });
  assert(r.status === "PASS" && r.exitCode === 0 && r.receiptHash.length === 64, "PASS+receipt");
  assert(r.stdout.includes("hello") && r.stdout.includes("[REDACTED]"), "redakcja w stdout");
  assert(!r.stdout.includes(FAKE_PAT) && !r.stdout.includes("ghp_1234"), "zero sekretów");
  const s = await call("dockerSandboxState");
  assert(s.execs[0].hash === r.receiptHash, "log exec z hashem");
});
await check("redakcja: Bearer/PAT/PEM/JSON secret", async () => {
  const out = redactSecrets(
    'Authorization: Bearer abcdefgh12345678 {"secret":"xyz123456"} dckr_pat_abc123 -----BEGIN PRIVATE KEY-----\nX\n-----END PRIVATE KEY-----',
  );
  assert(!out.includes("abcdefgh12345678") && !out.includes("xyz123456") && !out.includes("dckr_pat_abc"), "wszystko zredagowane");
});
await check("stop/Komenda 0 + disconnect kasuje PAT", async () => {
  const stop = await call("dockerSandboxSessionStop", { gateApproved: true });
  assert(stop.detail.includes("Komenda 0"), "stop");
  const s1 = await call("dockerSandboxState");
  assert(s1.session === null, "sesja null po stopie");
  const d = await call("dockerSandboxDisconnect", { gateApproved: true });
  assert(d.status === "NOT_CONNECTED", "odłączone");
  const s2 = await call("dockerSandboxState");
  assert(!s2.tokenSet, "PAT usunięty");
});
await check("mutacja bez gateApproved odrzucona", async () => {
  let threw = false;
  try { await call("dockerSandboxExec", { command: "echo x" }); } catch { threw = true; }
  assert(threw, "gate wymagana");
});
setDockerTransport(null);
console.log(`\ndocker-sandbox-v33 (MOCK transportu): ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
