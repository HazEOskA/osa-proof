// Test v43: OSA IDE + SDK — fale z dowodu w łańcuchu, E2E 5 kroków
// (seal/verify/eksport-bez-bazy/tamper FAIL/wektor) z werdyktem
// receiptem, sdkseal+sekret BLOCKED, pakiet osa-proof-sdk v0.1.0
// (import src/index.ts i weryfikacja eksportu), IDE Context
// zapis+sekret, CLI komendy+nieznana+Gate 0, upgrade v42→v43 z
// zasianymi danymi + persistence po restarcie procesu embedded,
// świeża instalacja, wersja 43/1.41.
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";

const ROOT = join(import.meta.dir, "..");
const SQL = await initSqlJs();
function freshDb(bytes?: Uint8Array) {
  const sqlite = bytes ? new SQL.Database(bytes) : new SQL.Database();
  if (!bytes) {
    sqlite.exec("PRAGMA foreign_keys=ON;");
    for (const file of readdirSync(join(ROOT, "drizzle")).filter((f) => f.endsWith(".sql")).sort()) {
      const sql = readFileSync(join(ROOT, "drizzle", file), "utf8");
      for (const stmt of sql.split("--> statement-breakpoint"))
        if (stmt.trim()) sqlite.exec(stmt.trim());
    }
  }
  return { sqlite, db: drizzle(sqlite, { schema }) };
}
let { sqlite, db } = freshDb();
const ctx: any = {
  db: () => db, viewer: { isOwner: true, id: "owner" }, invalidateQueries() {},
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
function assert(c: unknown, m: string) { if (!c) throw new Error(m); }
async function call(action: string, args: unknown = {}) {
  const def = (Actions as Record<string, any>)[action];
  assert(def, `brak akcji ${action}`);
  const result = await def.handler(ctx, def.request.parse(args));
  const parsed = def.response.safeParse(result);
  if (!parsed.success) throw new Error(`schema ${action}: ${JSON.stringify(parsed.error.issues).slice(0, 300)}`);
  return parsed.data;
}
console.log(`actions=${Object.keys(Actions).length}`);

await check("świeża instalacja: 286 akcji, 8 akcji IDE+SDK, fale 1:1 UNKNOWN/GATED bez dowodu", async () => {
  assert(Object.keys(Actions).length === 286, `akcji=${Object.keys(Actions).length}`);
  const s = await call("idesdkstate");
  assert(s.actions.length === 8 && s.package.version === "0.1.0", "8 akcji + pakiet 0.1.0");
  const byId = Object.fromEntries(s.waves.map((w: any) => [w.id, w]));
  assert(byId.S1.status === "UNKNOWN" && byId.I1.status === "UNKNOWN" && byId.CLI.status === "UNKNOWN",
    "S1/I1/CLI UNKNOWN przed dowodem (zero fikcyjnych WORKING)");
  for (const id of ["S2", "S3", "I2", "I3"])
    assert(byId[id].status === "GATED" && byId[id].reason && byId[id].source && byId[id].checkedAt,
      `${id} GATED z powodem+źródłem+czasem`);
  // Fale 1:1 z przestrzenią (definicje, nie stare S2=publikacja itd.)
  assert(s.waves.map((w: any) => w.id).join(",") === "S1,S2,S3,I1,I2,I3,CLI", "kolejność fal S1..CLI");
  assert(byId.S1.label.includes("SDK core") && byId.S1.label.includes("verify eksportu offline"), "S1 SDK core");
  assert(byId.S2.label.includes("klient HTTP + Gate") && byId.S2.label.includes("propose→bramka człowieka→commit")
    && byId.S2.label.includes("401 bez tokenu"), "S2 klient HTTP + Gate");
  assert(byId.S3.label.includes("publikacja npm") && byId.S3.label.includes("decyzja właściciela"), "S3 publikacja npm");
  assert(byId.I1.label.includes("edytor plików Context"), "I1 edytor Context");
  assert(byId.I2.label.includes("terminal + git") && byId.I2.label.includes("Docker Sandbox")
    && byId.I2.label.includes("merge tylko człowiek"), "I2 terminal+git");
  assert(byId.I3.label.includes("panel agenta") && byId.I3.label.includes("kill switch")
    && byId.I3.label.includes("prompt→receipt"), "I3 panel agenta");
  assert(s.lastE2e === null && s.chain.count === 0, "pusty łańcuch na świeżej instalacji");
});

let e2e: any;
await check("E2E za Gate 0: 5/5 PASS, werdykt receiptem, fala S1/CLI WORKING z dowodu", async () => {
  e2e = await call("runsdke2e", { gateApproved: true });
  assert(e2e.verdict === "PASS" && e2e.steps.length === 5 && e2e.steps.every((x: any) => x.ok),
    JSON.stringify(e2e.steps));
  assert(e2e.verdictReceipt.id === e2e.testReceipt.id + 1, "werdykt tuż po teście");
  const s = await call("idesdkstate");
  const byId = Object.fromEntries(s.waves.map((w: any) => [w.id, w]));
  assert(byId.S1.status === "WORKING" && byId.CLI.status === "WORKING", "S1/CLI WORKING po werdykcie");
  assert(s.lastE2e.verdict === "PASS" && s.lastE2e.testReceiptId === e2e.testReceipt.id, "lastE2e z łańcucha");
});

await check("sdkseal + verify/export/tamper; sekret BLOCKED; gość GATED", async () => {
  const r = await call("sdkseal", { title: "SDK test", text: "dowód z SDK v43", gateApproved: true });
  assert(r.receipt.id > 0 && r.exportJson.includes("osa-proof-receipt.v0"), "seal+eksport v0");
  const v = await call("sdkverifyreceipt", { id: r.receipt.id });
  assert(v.result === "pass" && v.checks.length === 5, "verify 5 sprawdzeń");
  const exp = await call("sdkexportreceipt", { id: r.receipt.id });
  const expObj = JSON.parse(exp.exportJson);
  assert(expObj.format === "osa-proof-receipt.v0", "format v0 1:1 z przestrzenią");
  assert(JSON.stringify(Object.keys(expObj).sort()) === JSON.stringify(
    ["agentName","anchorStatus","anchorTx","createdAt","format","id","intent",
     "merkleRoot","payload","payloadHash","prevHash","publicKeyPem","receiptHash",
     "signature","title"].sort()),
    `pola eksportu v0 dokładnie jak przestrzeń: ${Object.keys(expObj).join(",")}`);
  const ve = await call("sdkverifyexport", { json: exp.exportJson });
  assert(ve.result === "pass", "verify eksportu v0 bez bazy (roundtrip)");
  const v1 = await call("sdkverifyexport",
    { json: JSON.stringify({ ...expObj, format: "osa-proof-receipt-export.v1" }) });
  assert(v1.result === "pass", "verify wstecznie przyjmuje v1");
  const badFmt = await call("sdkverifyexport",
    { json: JSON.stringify({ ...expObj, format: "osa-proof-receipt.v9" }) });
  assert(badFmt.result === "fail", "nieznany format eksportu FAIL");
  const tampered = JSON.parse(exp.exportJson); tampered.payload += " ";
  const vt = await call("sdkverifyexport", { json: JSON.stringify(tampered) });
  assert(vt.result === "fail", "tamper FAIL");
  let blocked = false;
  try { await call("sdkseal", { text: "token: abcdefgh12345678", gateApproved: true }); }
  catch (e) { blocked = String(e).includes("BLOCKED"); }
  assert(blocked, "sekret w sdkseal BLOCKED");
  const guest = { ...ctx, viewer: { isOwner: false, id: "guest" } };
  const def = (Actions as Record<string, any>).runsdke2e;
  let gated = false;
  try { await def.handler(guest, def.request.parse({ gateApproved: true })); }
  catch { gated = true; }
  assert(gated, "gość nie uruchamia E2E");
});

await check("sdkpackage: osa-proof-sdk v0.1.0 zero zależności, import i weryfikacja eksportu", async () => {
  const pkg = await call("sdkpackage");
  assert(pkg.name === "osa-proof-sdk" && pkg.version === "0.1.0", "nazwa+wersja");
  const paths = pkg.files.map((f: any) => f.path);
  assert(paths.includes("src/index.ts") && paths.includes("README.md") && paths.includes("package.json"), "pliki pakietu");
  const pj = JSON.parse(pkg.files.find((f: any) => f.path === "package.json").content);
  assert(!pj.dependencies || Object.keys(pj.dependencies).length === 0, "zero zależności");
  assert(pj.name === "osa-proof-sdk" && pj.version === "0.1.0" && pj.license === "UNLICENSED"
    && pj.main === "src/index.ts" && pj.exports["."] === "./src/index.ts"
    && pj.engines.node === ">=20", `package.json 1:1: ${JSON.stringify(pj)}`);
  const readme = pkg.files.find((f: any) => f.path === "README.md").content;
  assert(readme.includes("Quickstart") && readme.includes("osa-proof-receipt.v0")
    && readme.includes("S3") && !readme.includes("(S2) GATED"), "README quickstart v0 + publikacja S3");
  assert(pkg.files.find((f: any) => f.path === "src/index.ts").content.includes("ReceiptExportV0"),
    "typ ReceiptExportV0 w SDK");
  const dir = mkdtempSync(join(tmpdir(), "osa-sdk-"));
  const indexPath = join(dir, "index.ts");
  writeFileSync(indexPath, pkg.files.find((f: any) => f.path === "src/index.ts").content);
  const sdk = await import(indexPath);
  const exp = JSON.parse(e2e.exportJson);
  const ok = await sdk.verifyReceiptExport(exp);
  assert(ok.result === "pass", "SDK verify eksportu PASS");
  const bad = await sdk.verifyReceiptExport({ ...exp, title: "podmieniony" });
  assert(bad.result === "fail", "SDK tamper FAIL");
  assert(sdk.canonicalJson({ b: 1, a: [2] }) === '{"a":[2],"b":1}', "canonical JSON");
});

await check("IDE I1: prawdziwe pliki Context, zapis za Gate 0 z receiptem, sekret BLOCKED, fala I1 WORKING", async () => {
  const c = await call("contextList", {});
  assert(c.files.length >= 4 && c.files.some((f: any) => f.name === "product.md"), "pliki Context seedowane");
  const r = await call("contextUpsert", {
    name: "ide-v43.md", content: "# IDE v43\nZapis z modułu OSA IDE + SDK.", gateApproved: true,
  });
  assert(r.receipt.id > 0, "receipt zapisu IDE");
  let blocked = false;
  try {
    await call("contextUpsert", { name: "x.md", content: "klucz ghp_1234567890abcdef", gateApproved: true });
  } catch (e) { blocked = String(e).includes("BLOCKED"); }
  assert(blocked, "sekret w IDE BLOCKED");
  const s = await call("idesdkstate");
  assert(s.waves.find((w: any) => w.id === "I1").status === "WORKING", "I1 WORKING po zapisie z receiptem");
});

await check("CLI: help/verify/seal za Gate 0/anchor uczciwy/nieznana komenda błąd z listą", async () => {
  const help = await call("osacli", { command: "osa help" });
  assert(help.ok && help.output.includes("osa sdk e2e") && help.output.includes("osa anchor status"), "help z listą");
  const unknown = await call("osacli", { command: "osa frobnicate" });
  assert(!unknown.ok && unknown.exitCode === 2 && unknown.output.includes("nieznana komenda")
    && unknown.output.includes("osa help"), "nieznana = błąd z listą");
  const verify = await call("osacli", { command: `osa receipt verify ${e2e.testReceipt.id}` });
  assert(verify.ok && verify.output.includes("PASS"), "receipt verify PASS");
  const noGate = await call("osacli", { command: "osa receipt seal dowód z CLI" });
  assert(!noGate.ok && noGate.requiresGate, "seal bez Gate 0 = requiresGate");
  const seal = await call("osacli", { command: "osa receipt seal dowód z CLI v43", gateApproved: true });
  assert(seal.ok && seal.receipt.id > 0, "seal za Gate 0 z receiptem");
  const secret = await call("osacli", { command: "osa receipt seal token: abcdefgh12345678", gateApproved: true });
  assert(!secret.ok && secret.output.includes("BLOCKED"), "sekret w CLI BLOCKED");
  const anchor = await call("osacli", { command: "osa anchor status" });
  assert(anchor.output.includes("Anchor Solana Devnet:")
    && (anchor.output.includes("WORKING") || anchor.output.includes("UNKNOWN")),
    `anchor prawdziwy albo UNKNOWN: ${anchor.output.slice(0, 160)}`);
});

await check("upgrade v42→v43: zasiane dane/konfiguracja/podpinki przetrwają, persistence po restarcie", async () => {
  // Dane „z v42”: receipt + konfiguracja MCP + kontekst już są w bazie;
  // dokładamy podpinkę/config jak w v42 i restartujemy proces embedded
  // z bajtów SQLite (jak test-persistence-v31).
  sqlite.exec("INSERT INTO settings (key, value) VALUES ('mcp_url','https://example.ts.net/mcp'),('connect_gate_v1','{\"cards\":{},\"sessions\":{},\"receipts\":[],\"pendingGates\":{}}') ON CONFLICT(key) DO UPDATE SET value=excluded.value");
  const before = await call("idesdkstate");
  const bytes = sqlite.export();
  const restored = freshDb(bytes);
  sqlite = restored.sqlite; db = restored.db;
  const after = await call("idesdkstate");
  assert(after.chain.count === before.chain.count && after.chain.headHash === before.chain.headHash,
    "łańcuch po restarcie ten sam");
  assert(after.lastE2e?.verdict === "PASS", "werdykt E2E po restarcie");
  const mcp = sqlite.exec("SELECT value FROM settings WHERE key='mcp_url'")[0].values[0][0];
  assert(mcp === "https://example.ts.net/mcp", "konfiguracja MCP przetrwała upgrade");
  const c = await call("contextList", {});
  assert(c.files.some((f: any) => f.name === "ide-v43.md"), "plik IDE po restarcie");
  const v = await call("sdkverifyreceipt", { id: e2e.testReceipt.id });
  assert(v.result === "pass", "verify po restarcie PASS (klucz podpisujący przetrwał)");
});

await check("wersja v48/1.46 w gradle/docs/tester-env, pakiet bez zmian", async () => {
  const gradle = readFileSync(join(ROOT, "android/app/build.gradle"), "utf8");
  assert(gradle.includes("versionCode 50") && gradle.includes('versionName "1.48"'), "gradle 48/1.46");
  assert(gradle.includes('applicationId "dev.osatechgpt.osaproof"'), "pakiet bez zmian");
  const docs = readFileSync(join(ROOT, "client/src/docs/content.ts"), "utf8");
  assert(docs.includes("APK v50 / 1.48") && docs.includes("286 akcji"), "docs v48/286");
  const tester = readFileSync(join(ROOT, "scripts/tester-env.ts"), "utf8");
  assert(tester.includes("APK v50 / 1.48") && tester.includes("OSA IDE + SDK"), "tester-env probe v48");
  const app = readFileSync(join(ROOT, "client/src/App.tsx"), "utf8");
  const desktop = readFileSync(join(ROOT, "client/src/MainDesktop.tsx"), "utf8");
  assert(desktop.includes('label: "IDE+SDK", view: "idesdk"') && app.includes("OSA IDE + SDK · v48")
    && app.includes("OSA IDE + SDK · Dev") && app.includes('name: "OSA IDE + SDK (v48)"'),
    "wejścia pulpit/hub/Ustawienia Dev/mapa funkcji");
});

console.log(`\ntest-ide-sdk-v43: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
