// Test v39 (naprawy): domyślny backend Mini IDE = Docker Sandbox,
// coding framework S05→Harness→Gate 0→exec→receipt, bramka
// sieciowa agenta (allowlista dev, Komenda 0, receipty).
// Transporty MOCK oznaczone wprost — prawdziwe API wymaga PAT Osy
// w apce (GATED). Zero sekretów Osy w teście.
// Uruchom: bun scripts/test-coding-v39.ts
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";
import { setDockerTransport } from "../server/src/dockerSandbox";
import { setAgentNetTransport, agentNetCheck, AGENT_NET_ALLOWLIST } from "../server/src/codingAgent";

const SQL = await initSqlJs();
const sqlite = new SQL.Database();
sqlite.exec("PRAGMA foreign_keys=ON;");
for (const file of readdirSync(join(import.meta.dir, "..", "drizzle"))
  .filter((f) => f.endsWith(".sql")).sort()) {
  const sql = readFileSync(join(import.meta.dir, "..", "drizzle", file), "utf8");
  for (const stmt of sql.split("--> statement-breakpoint")) {
    if (stmt.trim()) sqlite.exec(stmt.trim());
  }
}
const db = drizzle(sqlite, { schema });
const ctx: any = {
  db: () => db,
  viewer: { isOwner: true, id: "owner" },
  invalidateQueries() {},
  async executePrivileged() { throw new Error("GATED"); },
  inference: { async complete() { throw new Error("GATED"); } },
  tool: { async generate_media() { throw new Error("GATED"); } },
  blobs: { async put() {}, async getUrl() { return ""; }, async delete() {} },
};

let pass = 0, fail = 0;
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

// MOCK bramki sieciowej
const netCalls: string[] = [];
setAgentNetTransport(async (_method, url) => {
  netCalls.push(url);
  if (url.includes("redirect-out")) return { status: 302, body: "", location: "https://evil.example.com/x" };
  return { status: 200, body: "mock-ok Bearer abcdefgh12345678" };
});

// MOCK Docker API (jak test-docker-sandbox-v33)
const FAKE_PAT = "dckr_pat_TESTONLY1234567890";
setDockerTransport(async (method, url, headers, body) => {
  if (url.includes("hub.docker.com/v2/auth/token"))
    return { status: 200, body: { access_token: "mock-bearer-xyz" } };
  assert(headers.Authorization === "Bearer <redacted>" || headers.Authorization?.startsWith("Bearer mock"), "bearer");
  if (method === "GET" && url.endsWith("/v0/sandboxes")) return { status: 200, body: [] };
  if (method === "GET" && url.endsWith("/v0/policies")) return { status: 200, body: [] };
  if (method === "POST" && url.endsWith("/v0/sandboxes"))
    return { status: 201, body: { id: "sbx_v39", status: "running" } };
  if (method === "POST" && url.endsWith("/exec")) {
    const stdout = Buffer.from(`osa-coding-ok ${FAKE_PAT}\n`).toString("base64");
    return { status: 200, body: { exit_code: 0, stdout, stderr: "" } };
  }
  return { status: 404, body: { message: "mock 404" } };
});

console.log(`actions=${Object.keys(Actions).length}`);

await check("backend domyślny: Docker Sandbox, GATED bez PAT, zero pól technicznych, źródło+czas", async () => {
  const s = await call("codingBackendState");
  assert(s.defaultBackend === "docker-sandbox" && s.status === "GATED", JSON.stringify(s).slice(0, 200));
  assert(s.technicalFieldsInMainFlow === false && s.connectLabel === "Podłącz", "jeden klik Podłącz");
  assert(s.source && s.updatedAt && s.framework.join(" ").includes("Gate 0"), "źródło+czas+framework");
  assert(s.allowlist.includes("api.github.com") && s.allowlist.includes("registry.npmjs.org"), "allowlista");
});

await check("codingTaskRun bez PAT: GATED fail-closed, zadanie blocked, trace S05/Harness/Gate0/receipt", async () => {
  const r = await call("codingTaskRun", {
    task: "Sprawdź środowisko", command: "echo x", gateApproved: true,
  });
  assert(r.status === "GATED" && r.exitCode === null && r.receiptHash.length === 64, JSON.stringify(r).slice(0, 200));
  assert(r.trace.map((t: any) => t.id).join(",") === "skill,harness,gate0,exec,receipt", "trace");
  const tasks = await call("listCodeTasks");
  assert(tasks.tasks.some((t: any) => t.id === r.taskId && t.status === "blocked"), "zadanie blocked w kolejce");
});

await check("bramka sieciowa: dozwolona domena PASS (mock) + receipt, sekret z body zredagowany", async () => {
  const before = netCalls.length;
  const r = await call("agentNetFetch", { url: "https://api.github.com/repos/HazEOskA/osa-proof", gateApproved: true });
  assert(r.status === "PASS" && r.httpStatus === 200 && r.receiptHash.length === 64, JSON.stringify(r).slice(0, 200));
  assert(netCalls.length === before + 1, "jedno wywołanie transportu");
  assert(!r.body.includes("abcdefgh12345678"), "redakcja Bearer w body");
});

await check("bramka sieciowa: niedozwolona domena/http/credentials BLOCKED, zero wywołań", async () => {
  const before = netCalls.length;
  for (const url of [
    "https://evil.example.com/x",
    "http://github.com/x",
    "https://user:pass@github.com/x",
    "https://github.com.evil.example.com/x",
    "https://127.0.0.1/admin",
  ]) {
    const r = await call("agentNetFetch", { url, gateApproved: true });
    assert(r.status === "BLOCKED" && r.receiptHash.length === 64, `${url} -> ${r.status}`);
  }
  assert(netCalls.length === before, "zero wywołań sieciowych przy BLOCKED");
  assert(agentNetCheck("https://docs.docker.com/").ok, "docs.docker.com dozwolona");
  assert(AGENT_NET_ALLOWLIST.length >= 4, "allowlista dev");
});

await check("bramka sieciowa: redirect poza allowlistę BLOCKED", async () => {
  const r = await call("agentNetFetch", { url: "https://github.com/redirect-out", gateApproved: true });
  assert(r.status === "BLOCKED" && r.httpStatus === 302, JSON.stringify(r).slice(0, 200));
});

await check("Komenda 0: stop blokuje nawet dozwoloną domenę, resume za Gate 0 wznawia", async () => {
  const stop = await call("agentNetControl", { command: "stop", gateApproved: true });
  assert(stop.stopped === true && stop.receiptHash.length === 64, "stop+receipt");
  const before = netCalls.length;
  const r = await call("agentNetFetch", { url: "https://github.com/", gateApproved: true });
  assert(r.status === "BLOCKED" && r.detail.includes("Komenda 0"), "BLOCKED po Komendzie 0");
  assert(netCalls.length === before, "zero wywołań po STOP");
  const resume = await call("agentNetControl", { command: "resume", gateApproved: true });
  assert(resume.stopped === false, "resume");
  const r2 = await call("agentNetFetch", { url: "https://registry.npmjs.org/react", gateApproved: true });
  assert(r2.status === "PASS", "po resume PASS");
  const state = await call("agentNetState");
  assert(state.receipts.length >= 5 && state.receipts.every((x: any) => x.hash.length === 64), "receipty bramki");
  assert(!JSON.stringify(state).includes("user:pass"), "zero sekretów w receiptach");
});

await check("coding framework live (mock Docker): connect+sesja+exec PASS, zadanie done, redakcja PAT", async () => {
  const c = await call("dockerSandboxConnect", {
    username: "osa-test", secret: FAKE_PAT, agent: "shell", gateApproved: true,
  });
  assert(c.status === "CONNECTED", JSON.stringify(c).slice(0, 200));
  const backend = await call("codingBackendState");
  assert(backend.status === "CONNECTED" && backend.tokenSet, "backend CONNECTED z dowodu API (mock)");
  const start = await call("dockerSandboxSessionStart", { gateApproved: true });
  assert(start.sessionId === "sbx_v39", "sesja sandboxa");
  const r = await call("codingTaskRun", {
    task: "Napraw sprawdzenie środowiska", command: "echo osa-coding-ok", gateApproved: true,
  });
  assert(r.status === "PASS" && r.exitCode === 0 && r.stdout.includes("osa-coding-ok"), JSON.stringify(r).slice(0, 300));
  assert(!r.stdout.includes(FAKE_PAT), "PAT zredagowany z stdout");
  assert(r.receiptHash.length === 64 && r.execReceiptHash.length === 64, "receipty zadania+exec");
  const tasks = await call("listCodeTasks");
  assert(tasks.tasks.some((t: any) => t.id === r.taskId && t.status === "done"), "zadanie done");
});

await check("Skill Engine S05 mode=sandbox: exec przez coding framework + receipt skilla", async () => {
  const r = await call("skRunSkill", {
    skillId: "S05",
    inputJson: JSON.stringify({ task: "Test S05 sandbox", mode: "sandbox", command: "echo osa-coding-ok" }),
    projectId: "projekt-a", executorId: "osman", verifierId: "osa-reviewer", gateApproved: true,
  });
  assert(r.execution.status === "succeeded", JSON.stringify(r).slice(0, 300));
  const out = JSON.parse(r.execution.outputJson ?? r.execution.resultJson ?? "{}");
  assert(out.kind === "codespace-docker-sandbox" && out.status === "PASS", JSON.stringify(out).slice(0, 300));
});

await check("UI CodeSpace: główny przepływ bez pól adres/token (tylko opcje zaawansowane)", async () => {
  const ui = readFileSync(join(import.meta.dir, "../client/src/codespace/CodeSpace.tsx"), "utf8");
  const card = ui.indexOf("CodingBackendCard notice");
  const advanced = ui.indexOf("Opcje zaawansowane: worker PC");
  assert(card > 0 && advanced > card, "karta backendu przed opcjami zaawansowanymi");
  assert(ui.includes("Backend Mini IDE: Docker Sandbox (domyślny)"), "domyślny backend w UI");
  assert(ui.includes("Gate 0: zatwierdzam wykonanie"), "Gate 0 w UI");
  const mainFlow = ui.slice(card, advanced);
  assert(!mainFlow.includes("Adres workera") && !mainFlow.includes("Token sesji"),
    "zero pól technicznych w głównym przepływie");
});

console.log(`\ncoding-v39: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
