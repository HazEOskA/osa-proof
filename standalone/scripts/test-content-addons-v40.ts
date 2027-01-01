// Test v40: kącik contentowo-workflow, addons self-hosted,
// feature flags Release 1, naprawa duplikatu updateGlobalSettings.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";

const SQL = await initSqlJs();
const sqlite = new SQL.Database();
for (const file of readdirSync(join(import.meta.dir, "..", "drizzle"))
  .filter((f) => f.endsWith(".sql")).sort()) {
  const sql = readFileSync(join(import.meta.dir, "..", "drizzle", file), "utf8");
  for (const stmt of sql.split("--> statement-breakpoint"))
    if (stmt.trim()) sqlite.exec(stmt.trim());
}
const db = drizzle(sqlite, { schema });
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

let itemId = 0;
await check("content: pusta lista uczciwa, create za Gate 0 z checklistą", async () => {
  const empty = await call("contentList");
  assert(empty.counts.total === 0, "pusto");
  const created = await call("contentCreate", { title: "OSA Proof PH", hook: "Agent pyta zanim zrobi", gateApproved: true });
  itemId = created.item.id;
  assert(created.item.stage === "brief" && created.item.checklist.length === 5, "brief+checklista");
});
await check("content: etapy i published_manual BLOCKED bez checklisty", async () => {
  await call("contentUpdate", { id: itemId, stage: "script", gateApproved: true });
  let blocked = false;
  try { await call("contentUpdate", { id: itemId, stage: "published_manual", gateApproved: true }); }
  catch { blocked = true; }
  assert(blocked, "published bez checklisty ma być BLOCKED");
  const done = await call("contentUpdate", { id: itemId, checklistDone: [0, 1, 2, 3, 4], caption: "caption", gateApproved: true });
  assert(done.item.checklist.every((c: any) => c.done), "checklista kompletna");
  const pub = await call("contentUpdate", { id: itemId, stage: "published_manual", gateApproved: true });
  assert(pub.item.stage === "published_manual", "published_manual po checkliście");
});
await check("content: paczka eksportu manual-only bez sekretów", async () => {
  const r = await call("contentExportPackage", { id: itemId });
  assert(r.packageJson.includes("osa-content-package.v1") && r.packageJson.includes("manual-only"), "paczka");
});
await check("addons: katalog z ryzykiem + liczniki rejestrów + eksport", async () => {
  const cat = await call("addonsCatalog");
  assert(cat.catalog.length >= 6 && cat.catalog.every((a: any) => a.risk && a.gate), "katalog z ryzykiem");
  assert(typeof cat.counts.skills === "number", "liczniki");
  const exp = await call("addonsExportCatalog");
  assert(exp.catalogJson.includes("osa-addon-catalog.v1"), "eksport katalogu");
});
await check("feature flags: preset Release 1 chowa moduły, dane zostają", async () => {
  const before = await call("getGlobalSettings");
  assert(before.settings.releasePreset === "full" && before.settings.modules.tavern === true, "full domyślnie");
  const after = await call("updateGlobalSettings", { patch: { releasePreset: "release1", modules: { tavern: false, order: false } } });
  assert(after.settings.releasePreset === "release1" && after.settings.modules.tavern === false, "release1");
  assert(after.settings.modules.chat === true, "chat zostaje");
  const list = await call("contentList");
  assert(list.counts.total === 1, "dane contentu nietknięte flagami");
});
await check("naprawa duplikatu: updateCodeGlobals osobno od updateGlobalSettings", async () => {
  assert((Actions as any).updateCodeGlobals && (Actions as any).updateGlobalSettings, "obie akcje istnieją");
  const r = await call("updateCodeGlobals", { model: undefined });
  assert(r && typeof r === "object", "updateCodeGlobals odpowiada stanem integracji");
});
console.log(`\ntest-content-addons-v40: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
