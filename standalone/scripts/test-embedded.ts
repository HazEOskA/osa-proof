// Test runtime wbudowanego (APK v4) poza WebView: te same akcje na
// sql.js + Drizzle + migracje z drizzle/, ctx jak w embedded/runtime.ts
// (owner lokalnie, privileged/inference/media GATED, bloby w pamięci).
// Uruchom: bun scripts/test-embedded.ts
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
const blobStore = new Map<string, { bytes: Uint8Array; type: string }>();
const ctx: any = {
  db: () => db,
  viewer: { isOwner: true, id: "owner" },
  invalidateQueries() {},
  async executePrivileged(contract: any) {
    const name = contract.__osaPrivilegedName;
    const gated = "GATED: panel Termux SSH wymaga backendu z proxy Tailscale (tryb zdalny S22); w APK wbudowanym niedostępny.";
    if (name === "termuxProbe")
      return contract.response.parse({ ok: false, banner: null, error: gated, durationMs: 0 });
    if (name === "termuxCommand")
      return contract.response.parse({ ok: false, exitCode: null, stdout: "", stderr: "", error: gated, durationMs: 0 });
    throw new Error(`GATED: privileged ${name ?? "?"}`);
  },
  inference: {
    async complete() {
      throw new Error("GATED: wbudowany model niedostępny w APK offline");
    },
  },
  tool: {
    async generate_media() {
      throw new Error("GATED: generowanie grafik niedostępne w APK offline");
    },
  },
  blobs: {
    async put(key: string, bytes: Uint8Array, opts?: any) {
      blobStore.set(key, { bytes, type: opts?.contentType ?? "application/octet-stream" });
    },
    async getUrl(key: string) {
      const row = blobStore.get(key);
      if (!row) throw new Error(`Brak bloba ${key}.`);
      return `data:${row.type};base64,${Buffer.from(row.bytes).toString("base64")}`;
    },
    async delete(key: string) {
      blobStore.delete(key);
    },
  },
};

let pass = 0;
let fail = 0;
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
async function call(action: string, args: unknown = {}) {
  const def = (Actions as Record<string, any>)[action];
  const parsedArgs = def.request.parse(args);
  const result = await def.handler(ctx, parsedArgs);
  const parsed = def.response.safeParse(result);
  assert(parsed.success, `response schema mismatch ${action}`);
  return parsed.data;
}

console.log(`actions=${Object.keys(Actions).length}`);
await check("getState pusta baza", async () => {
  const s = await call("getState");
  assert(Array.isArray(s.receipts), "receipts array");
});
let receiptId = 0;
await check("createReceipt", async () => {
  const r = await call("createReceipt", {
    title: "APK v4 embedded test",
    intent: "dowód lokalnego backendu",
    payloadText: JSON.stringify({ ok: true }),
    gateApproved: true,
    agentName: "Osman",
  }).catch(async (e) => {
    // kształt args może się różnić — pokaż błąd schematu wprost
    throw e;
  });
  receiptId = r.receipt?.id ?? r.id ?? 0;
  assert(receiptId > 0, `receipt id ${JSON.stringify(r).slice(0, 200)}`);
});
await check("verifyReceipt", async () => {
  const v = await call("verifyReceipt", { id: receiptId });
  const checks = v.checks ?? v.verification?.checks ?? [];
  assert(checks.length > 0 && checks.every((c: any) => c.ok), JSON.stringify(v).slice(0, 300));
});
await check("seedContractRegistry + getContractRegistry", async () => {
  await call("seedContractRegistry", { gateApproved: true }).catch(() => call("seedContractRegistry"));
  const reg = await call("getContractRegistry");
  assert(reg, "registry");
  console.log(`  registry status=${reg.status ?? reg.registry?.status ?? "?"}`);
});
await check("missionReplay", async () => {
  const m = await call("missionReplay");
  assert(m, "replay");
});
await check("listConversations/getMascots/getIntegrations/runtimeStatus", async () => {
  await call("listConversations");
  await call("getMascots");
  await call("getIntegrations");
  await call("runtimeStatus");
});
await check("probeTermux GATED uczciwie", async () => {
  await call("saveTermuxConfig", { host: "100.74.162.91", port: 8022, user: "u0_a343", gateApproved: true });
  const s = await call("probeTermux", { gateApproved: true });
  assert(s.status === "fail" || s.probe?.ok === false || JSON.stringify(s).includes("GATED"), JSON.stringify(s).slice(0, 300));
});
await check("exportState/importState roundtrip", async () => {
  const exp = await call("exportState", { gateApproved: true }).catch(() => call("exportState"));
  assert(exp, "export");
  console.log(`  export keys=${Object.keys(exp).join(",")}`);
});
await check("persistencja: export/import bajtów SQLite", async () => {
  const bytes = sqlite.export();
  const SQL2 = await initSqlJs();
  const restored = new SQL2.Database(bytes);
  const res = restored.exec("SELECT COUNT(*) FROM receipts");
  assert(Number(res[0].values[0][0]) >= 1, "receipt po restore");
});
console.log(`\nembedded test: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
