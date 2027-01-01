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
await check("domyślny tryb 1 Agent + dock domyślny + motion normal/fade", async () => {
  const s = await call("getState");
  assert(s.settings.homeMode === "agent", `homeMode=${s.settings.homeMode}`);
  assert(JSON.stringify(s.settings.dockItems) === JSON.stringify(["chat","spaces","ideas","feed","tasks","agent"]), "dock default 6 (v44)");
  assert(s.settings.dockLabels === false, "labels off domyślnie v46 (dock bez podpisów jak przestrzeń)");
  assert(s.settings.motionIntensity === "normal" && s.settings.motionTransition === "fade", "motion default");
  assert(s.settings.motionDock === true && s.settings.motionLists === true, "motion toggles on");
  assert(s.settings.layoutVariant === "muse-dock" && s.settings.themeId === "osa-premium-dark", "layout domyślny muse-dock (v44: android-pulpit nie domyślny) i motyw zachowane");
});
for (const m of ["code-dev", "ai-chat", "agent"]) {
  await check(`tryb ekranu głównego ${m} trwały`, async () => {
    await call("updateSettings", { homeMode: m });
    const s = await call("getState");
    assert(s.settings.homeMode === m, JSON.stringify(s.settings.homeMode));
  });
}
await check("dock edytowalny: kolejność, 3 i 6 ikon, etykiety off", async () => {
  await call("updateSettings", { dockItems: ["code", "chat", "guardian"], dockLabels: false });
  let s = await call("getState");
  assert(JSON.stringify(s.settings.dockItems) === JSON.stringify(["code","chat","guardian"]) && s.settings.dockLabels === false, "dock 3");
  await call("updateSettings", { dockItems: ["agent","tavern","networkgate","map","settings","spaces"], dockLabels: true });
  s = await call("getState");
  assert(s.settings.dockItems.length === 6 && s.settings.dockItems[0] === "agent" && s.settings.dockLabels === true, "dock 6");
});
await check("dock odrzuca <3, >6, duplikaty i nieznane moduły", async () => {
  for (const bad of [["chat","agent"], ["chat","spaces","ideas","tasks","agent","code","guardian"], ["chat","chat","agent"], ["chat","agent","neon-xxx"]]) {
    let threw = false;
    try { await call("updateSettings", { dockItems: bad }); } catch { threw = true; }
    assert(threw, `schema powinna odrzucić ${JSON.stringify(bad)}`);
  }
});
await check("motion trwały: intensywność, przejścia, dock/listy, reduced", async () => {
  await call("updateSettings", { motionIntensity: "full", motionTransition: "slide", motionDock: false, motionLists: false, animateCharacters: false, reduceMotion: true });
  const s = await call("getState");
  assert(s.settings.motionIntensity === "full" && s.settings.motionTransition === "slide", "motion enum");
  assert(s.settings.motionDock === false && s.settings.motionLists === false, "motion toggles");
  assert(s.settings.animateCharacters === false && s.settings.reduceMotion === true, "mascotka/reduced");
  await call("updateSettings", { motionIntensity: "subtle", motionTransition: "scale", motionDock: true, motionLists: true, animateCharacters: true, reduceMotion: false });
  const s2 = await call("getState");
  assert(s2.settings.motionIntensity === "subtle" && s2.settings.motionTransition === "scale" && s2.settings.reduceMotion === false, "motion powrót");
});
await check("nieznany tryb/motion odrzucony schematem", async () => {
  for (const bad of [{ homeMode: "neon" }, { motionIntensity: "turbo" }, { motionTransition: "spin" }]) {
    let threw = false;
    try { await call("updateSettings", bad); } catch { threw = true; }
    assert(threw, `schema powinna odrzucić ${JSON.stringify(bad)}`);
  }
});
await check("brak pływającego przycisku ołówka (FAB) w UI", async () => {
  const app = readFileSync(join(import.meta.dir, "..", "client/src/App.tsx"), "utf8");
  const chat = readFileSync(join(import.meta.dir, "..", "client/src/Chat.tsx"), "utf8");
  const replay = readFileSync(join(import.meta.dir, "..", "client/src/MissionReplay.tsx"), "utf8");
  for (const [name, src] of [["App", app], ["Chat", chat], ["Replay", replay]] as const) {
    assert(!src.includes("bottom-safe-offset-28"), `${name}: FAB offset został`);
  }
  assert(app.includes("Zapieczętuj nowy receipt") && app.includes("1 · Agent"), "funkcja receiptu i przełącznik w normalnej nawigacji");
  assert(chat.includes('label="Nowy czat"'), "Nowy czat w nagłówku");
});
console.log(`\nhome-modes-v24: ${pass} PASS, ${fail} FAIL`);
if (fail) process.exit(1);
