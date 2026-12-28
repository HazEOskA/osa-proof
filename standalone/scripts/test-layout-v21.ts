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

let pass = 0; let fail = 0;
async function check(name: string, fn: () => Promise<void>) {
  try { await fn(); pass++; console.log(`PASS ${name}`); }
  catch (e) { fail++; console.log(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
function assert(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }
async function call(action: string, args: unknown = {}) {
  const def = (Actions as Record<string, any>)[action];
  const result = await def.handler(ctx, def.request.parse(args));
  const parsed = def.response.safeParse(result);
  assert(parsed.success, `response schema mismatch ${action}`);
  return parsed.data;
}
await check("domyślny tryb D Android Pulpit (migracja bez kasowania ustawień)", async () => {
  const s = await call("getState");
  assert(s.settings.layoutVariant === "android-pulpit", `layoutVariant=${s.settings.layoutVariant}`);
  assert(s.settings.themeId === "osa-premium-dark", "motyw zachowany");
});
for (const v of ["claude", "osa-premium", "android-pulpit", "muse-dock"]) {
  await check(`wybór wariantu ${v} zapisuje się i wraca z getState`, async () => {
    await call("updateSettings", { layoutVariant: v });
    const s = await call("getState");
    assert(s.settings.layoutVariant === v, JSON.stringify(s.settings.layoutVariant));
  });
}
await check("wariant niezależny od motywu", async () => {
  await call("updateSettings", { layoutVariant: "android-pulpit", themeId: "dracula", accent: "#BD93F9", appearance: "dark" });
  const s = await call("getState");
  assert(s.settings.layoutVariant === "android-pulpit" && s.settings.themeId === "dracula", "layout+theme");
  await call("updateSettings", { themeId: "osa-premium-dark", accent: "#D97757", appearance: "dark" });
  const s2 = await call("getState");
  assert(s2.settings.layoutVariant === "android-pulpit", "zmiana motywu nie rusza układu");
});
await check("nieznany wariant odrzucony schematem", async () => {
  let threw = false;
  try { await call("updateSettings", { layoutVariant: "neon-xxx" }); } catch { threw = true; }
  assert(threw, "schema powinna odrzucić");
});
console.log(`\nlayout-v21: ${pass} PASS, ${fail} FAIL`);
if (fail) process.exit(1);
