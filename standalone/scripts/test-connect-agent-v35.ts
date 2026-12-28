// Test przepływu „Polecenie dla agenta” (APK v35, rozkaz Osy
// 25.12.2026 15:54 CET): ludzkie polecenie PL bez surowego JSON,
// pending Gate 0, odrzucenie = stop + receipt, zatwierdzenie =
// kroki + pieczęć Ed25519 + receipt łańcuchowy, POŁĄCZONE tylko po
// prawdziwym sygnale, sekret nigdy w outputach. Mock embedded
// runtime jak test-connect-gate-v32. Uruchom:
// bun scripts/test-connect-agent-v35.ts
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";

const SQL = await initSqlJs();
const sqlite = new SQL.Database();
sqlite.exec("PRAGMA foreign_keys=ON;");
for (const file of readdirSync(join(import.meta.dir, "..", "drizzle"))
  .filter((f) => f.endsWith(".sql"))
  .sort()) {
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
  blobs: {
    async put() {},
    async getUrl() { throw new Error("brak bloba"); },
    async delete() {},
  },
};

let pass = 0;
let fail = 0;
const outputs: string[] = [];
async function check(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    pass++;
    console.log(`PASS ${name}`);
  } catch (e) {
    fail++;
    console.log(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}
function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}
async function call(action: string, args: unknown = {}, asCtx: any = ctx) {
  const def = (Actions as Record<string, any>)[action];
  assert(def, `brak akcji ${action}`);
  const parsedArgs = def.request.parse(args);
  const result = await def.handler(asCtx, parsedArgs);
  const parsed = def.response.safeParse(result);
  if (!parsed.success) throw new Error(`response schema mismatch ${action}: ${JSON.stringify(parsed.error.issues).slice(0, 300)}`);
  outputs.push(JSON.stringify(parsed.data));
  return parsed.data;
}

console.log(`actions=${Object.keys(Actions).length}`);
const ALL_CARDS = ["github", "google", "meta", "elevenlabs", "shopify", "mcp-neurosa", "mcp-gate", "codespace", "solana", "webhooks", "docker-sandbox"];

await check("polecenie ludzkie PL dla WSZYSTKICH kart: bez JSON, bez osa-connect-pair, z Gate 0", async () => {
  for (const id of ALL_CARDS) {
    const r = await call("connectGateAgentCommand", { id });
    assert(r.command.includes("Gate 0") && r.command.includes("Zatwierdzam"), `${id}: Gate 0 w poleceniu`);
    assert(!r.command.includes("{") && !r.command.includes("osa-connect-pair"), `${id}: zero surowego JSON`);
    assert(!/token\s*[:=]\s*\S+/i.test(r.command), `${id}: zero sekretu w poleceniu`);
    assert(r.question.startsWith("Czy zatwierdzasz podpinkę "), `${id}: pytanie Gate 0`);
    assert(r.gateId.startsWith("cg-gate-"), `${id}: gateId`);
    // od razu odrzucamy, żeby pending nie wisiały do kolejnych testów
    await call("connectGateAgentReject", { gateId: r.gateId, gateApproved: true });
  }
});

await check("gate pending widoczny w stanie, nic nie wykonane przed zatwierdzeniem", async () => {
  const cmd = await call("connectGateAgentCommand", { id: "docker-sandbox" });
  const s = await call("connectGateState");
  assert(s.pendingGates.some((g: any) => g.gateId === cmd.gateId), "pending w stanie");
  const docker = s.cards.find((c: any) => c.id === "docker-sandbox");
  assert(docker.status !== "CONNECTED", "bez zatwierdzenia zero POŁĄCZONE");
  await call("connectGateAgentReject", { gateId: cmd.gateId, gateApproved: true });
});

await check("odrzucenie = stop + receipt odrzucenia z podpisem Ed25519", async () => {
  const cmd = await call("connectGateAgentCommand", { id: "github" });
  const r = await call("connectGateAgentReject", { gateId: cmd.gateId, gateApproved: true });
  assert(r.steps.length === 1 && r.steps[0].status === "STOP", "krok STOP");
  assert(r.detail.includes("stop"), "detail stop");
  assert(r.receiptHash.length === 64 && r.signature.length > 20, "receipt + podpis");
  const s = await call("connectGateState");
  assert(s.receipts.some((x: any) => x.hash === r.receiptHash && x.action === "agent-reject" && x.signature.length > 20), "receipt odrzucenia w łańcuchu (stan pokazuje ostatnie 20)");
  assert(!s.pendingGates.some((g: any) => g.gateId === cmd.gateId), "pending zamknięty");
  let threw = false;
  try { await call("connectGateAgentApprove", { gateId: cmd.gateId, gateApproved: true }); } catch { threw = true; }
  assert(threw, "po odrzuceniu zatwierdzenie niemożliwe");
});

await check("zatwierdzenie bez sygnału: kroki sesja→pieczęć→test, GATED/UNKNOWN, nie POŁĄCZONE", async () => {
  const cmd = await call("connectGateAgentCommand", { id: "mcp-neurosa" });
  const r = await call("connectGateAgentApprove", { gateId: cmd.gateId, gateApproved: true });
  assert(r.steps.map((x: any) => x.label).join("|") === "Przygotowanie sesji|Pieczętowanie kluczy|Test połączenia", "kroki po kolei");
  assert(r.steps[0].status === "DONE" && r.steps[1].status === "DONE", "sesja+pieczęć DONE");
  assert(r.steps[1].detail.includes("Ed25519"), "pieczęć Ed25519 w kroku");
  assert(r.status === "UNKNOWN" && r.statusPl === "UNKNOWN", "bez skanu UNKNOWN");
  assert(r.receiptHash.length === 64 && r.signature.length > 20 && r.keyFingerprint.length === 16, "receipt+podpis+fingerprint");
  const s = await call("connectGateState");
  const card = s.cards.find((c: any) => c.id === "mcp-neurosa");
  assert(card.status === "UNKNOWN", "karta UNKNOWN, nie fikcyjne POŁĄCZONE");
});

await check("zatwierdzenie login/token bez 2xx = GATED z powodem (shopify, docker)", async () => {
  for (const id of ["shopify", "docker-sandbox", "meta"]) {
    const cmd = await call("connectGateAgentCommand", { id });
    const r = await call("connectGateAgentApprove", { gateId: cmd.gateId, gateApproved: true });
    assert(r.status === "GATED", `${id} GATED`);
    assert(r.detail.length > 20, `${id} powód`);
  }
});

await check("POŁĄCZONE tylko po prawdziwym sygnale (cache GitHub w bazie)", async () => {
  await db.insert(schema.settings).values({ key: "github_cache_at", value: String(Date.now()) });
  const cmd = await call("connectGateAgentCommand", { id: "github" });
  const r = await call("connectGateAgentApprove", { gateId: cmd.gateId, gateApproved: true });
  assert(r.status === "CONNECTED" && r.statusPl === "POŁĄCZONE", "github POŁĄCZONE z sygnału");
  assert(r.steps[2].detail.includes("github_cache"), "źródło sygnału w teście");
});

await check("gateApproved wymagane + owner-only na approve/reject/command", async () => {
  const cmd = await call("connectGateAgentCommand", { id: "solana" });
  let threw = false;
  try { await call("connectGateAgentApprove", { gateId: cmd.gateId }); } catch { threw = true; }
  assert(threw, "approve bez gateApproved odrzucone");
  const viewerCtx = { ...ctx, viewer: { isOwner: false, id: "viewer" } };
  for (const [action, args] of [
    ["connectGateAgentCommand", { id: "solana" }],
    ["connectGateAgentApprove", { gateId: cmd.gateId, gateApproved: true }],
    ["connectGateAgentReject", { gateId: cmd.gateId, gateApproved: true }],
  ] as const) {
    let t = false;
    try { await call(action, args, viewerCtx); } catch { t = true; }
    assert(t, `${action} viewer zablokowany`);
  }
  await call("connectGateAgentReject", { gateId: cmd.gateId, gateApproved: true });
});

await check("sekret nigdy w outputach; surowy JSON tylko dev (connectGateQr poza poleceniem)", async () => {
  const secret = "dckr_pat_TESTSECRET_DO_NOT_LEAK_1234567890";
  await db.insert(schema.settings).values({ key: "docker_pat", value: secret })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value: secret } });
  const cmd = await call("connectGateAgentCommand", { id: "docker-sandbox" });
  await call("connectGateAgentApprove", { gateId: cmd.gateId, gateApproved: true });
  await call("connectGateState");
  assert(!outputs.join("\n").includes(secret), "sekret nie w żadnym outputcie");
  assert(!outputs.join("\n").includes("osa-connect-pair"), "surowy JSON parowania nie w outputach agenta");
  const dev = await call("connectGateQr", { id: "docker-sandbox", gateApproved: true });
  assert(dev.qrPayload.startsWith("osaproof://connect?card=docker-sandbox"), "payload dev istnieje osobno");
});

await check("UI: przycisk na każdej karcie + czat Gate 0 + dev-only JSON w źródłach", async () => {
  const root = join(import.meta.dir, "..");
  const connect = readFileSync(join(root, "client/src/ConnectGate.tsx"), "utf8");
  const docker = readFileSync(join(root, "client/src/DockerSandbox.tsx"), "utf8");
  const chat = readFileSync(join(root, "client/src/Chat.tsx"), "utf8");
  const helper = readFileSync(join(root, "client/src/connectAgent.ts"), "utf8");
  const app = readFileSync(join(root, "client/src/App.tsx"), "utf8");
  assert((connect.includes("Polecenie dla agenta") || connect.includes("Wpinka:")) && docker.includes("Polecenie dla agenta"), "przycisk karty + Docker");
  assert(helper.includes("navigator.clipboard") && helper.includes("localStorage"), "kopiowanie + pending localStorage");
  assert(app.includes("onOpenChat={openMainChat}"), "nawigacja do czatu głównego (v44: wątek, nie lista)");
  assert(chat.includes("Czy zatwierdzasz") || chat.includes("pendingConnect.question"), "pytanie Gate 0 w czacie");
  assert(chat.includes("Zatwierdzam") && chat.includes("Odrzucam"), "przyciski Gate 0");
  assert(chat.includes("connectGateAgentApprove") && chat.includes("connectGateAgentReject"), "akcje Gate 0 w czacie");
  assert(connect.includes("dla deva") && connect.includes("osa-connect-pair"), "surowy JSON tylko sekcja dev");
  assert(!chat.includes("osa-connect-pair") && !helper.includes("osa-connect-pair"), "JSON poza czatem/poleceniem");
});

console.log(`\nconnect-agent-v35: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
