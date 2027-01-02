// HUB TESTOWY v36 — test rejestru + smoke sond read-only na
// prawdziwych akcjach embedded (sql.js + migracje, jak APK).
// Rozkaz Osy 25.12.2026 16:08 CET: STOP nowe funkcje, czerwone
// światło BLOCKED dopóki nie wszystkie możliwe funkcje działają.
// Uruchom: bun scripts/test-hub-v36.ts
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";
import { HUB_ROWS, hubCounts, hubRedLight } from "../client/src/testhub/registry";

let pass = 0, fail = 0;
function check(name: string, cond: unknown, detail = "") {
  if (cond) { pass++; console.log(`PASS ${name}${detail ? ` — ${detail}` : ""}`); }
  else { fail++; console.log(`FAIL ${name}${detail ? ` — ${detail}` : ""}`); }
}

// --- rejestr ---
const counts = hubCounts();
console.log(`hub rows=${HUB_ROWS.length} WORKING=${counts.WORKING} GATED=${counts.GATED} BLOCKED=${counts.BLOCKED} UNKNOWN=${counts.UNKNOWN}`);
check("rejestr niepusty, unikalne id", HUB_ROWS.length > 40 && new Set(HUB_ROWS.map(r => r.id)).size === HUB_ROWS.length);
// v48: wiersze historyczne v1/v2 usunięte 01.01.2027 (zastąpione v4 embedded);
// rejestr obejmuje v3–v48, dowód urządzenia w x-a56-runtime.
for (let v = 3; v <= 50; v++) {
  const covered = HUB_ROWS.some(r => {
    const m = r.version.match(/v(\d+)(?:[–-]v?(\d+))?/);
    if (!m) return false;
    const lo = Number(m[1]), hi = m[2] ? Number(m[2]) : lo;
    return v >= lo && v <= hi;
  });
  if (!covered) check(`wersja v${v} w rejestrze`, false);
}
check("każda wersja v3–v50 ma wiersz", true);
check("każdy wiersz: status+źródło+czas", HUB_ROWS.every(r =>
  ["WORKING", "GATED", "BLOCKED", "UNKNOWN"].includes(r.status) && r.source.length > 3 && (r.checkedAt.includes("2026") || r.checkedAt.includes("2027"))));
check("każdy nie-WORKING ma powód (gap)", HUB_ROWS.filter(r => r.status !== "WORKING").every(r => (r.gap ?? "").length > 10),
  HUB_ROWS.filter(r => r.status !== "WORKING" && !(r.gap ?? "").length).map(r => r.id).join(","));
check("czerwone światło BLOCKED aktywne (nie wszystko WORKING)", hubRedLight() === true);
// v50 higiena: WORKING bez gap (gap = powód nie-WORKING; uwagi live
// należą do wierszy UNKNOWN/GATED) + baseline liczników, żeby regresja
// WORKING→UNKNOWN nie przeszła po cichu.
check("WORKING bez gap", HUB_ROWS.filter(r => r.status === "WORKING").every(r => !(r.gap ?? "").length),
  HUB_ROWS.filter(r => r.status === "WORKING" && (r.gap ?? "").length).map(r => r.id).join(","));
check("baseline hubu desktop: 77 = 57/9/2/9",
  HUB_ROWS.length === 77 && counts.WORKING === 57 && counts.GATED === 9 &&
  counts.BLOCKED === 2 && counts.UNKNOWN === 9,
  `${HUB_ROWS.length} = ${counts.WORKING}/${counts.GATED}/${counts.BLOCKED}/${counts.UNKNOWN}`);
check("są wiersze BLOCKED/GATED/UNKNOWN (uczciwa lista braków)",
  counts.BLOCKED > 0 && counts.GATED > 0 && counts.UNKNOWN > 0);

// UI: ekran huba istnieje z wymaganymi elementami
const ui = readFileSync(join(import.meta.dir, "../client/src/testhub/TestHub.tsx"), "utf8");
const app = readFileSync(join(import.meta.dir, "../client/src/App.tsx"), "utf8");
check("UI: czerwone światło BLOCKED na górze", ui.includes("BLOCKED — STOP nowe funkcje"));
check("UI: Testuj wszystko + Uruchom test per funkcja", ui.includes("Testuj wszystko") && ui.includes("Uruchom test"));
check("UI: lista braków + PASS/FAIL z dowodem", ui.includes("Braki do domknięcia") && ui.includes("evidence"));
check("UI: wejścia pulpit D + hub Agent", app.includes('"Hub testowy"') && app.includes("HUB TESTOWY") && app.includes('"testhub"'));

// --- smoke sond read-only na embedded ---
const SQL = await initSqlJs();
const sqlite = new SQL.Database();
sqlite.exec("PRAGMA foreign_keys=ON;");
for (const file of readdirSync(join(import.meta.dir, "..", "drizzle")).filter(f => f.endsWith(".sql")).sort()) {
  for (const stmt of readFileSync(join(import.meta.dir, "..", "drizzle", file), "utf8").split("--> statement-breakpoint")) {
    if (stmt.trim()) sqlite.exec(stmt.trim());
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
    if (name === "termuxProbe") return contract.response.parse({ ok: false, banner: null, error: gated, durationMs: 0 });
    if (name === "termuxCommand") return contract.response.parse({ ok: false, exitCode: null, stdout: "", stderr: "", error: gated, durationMs: 0 });
    throw new Error(`GATED: privileged ${name ?? "?"}`);
  },
  inference: { async complete() { throw new Error("GATED: wbudowany model niedostępny w APK offline"); } },
  tool: { async generate_media() { throw new Error("GATED: generowanie grafik niedostępne w APK offline"); } },
  blobs: {
    async put(key: string, bytes: Uint8Array, opts?: any) { blobStore.set(key, { bytes, type: opts?.contentType ?? "application/octet-stream" }); },
    async getUrl(key: string) { const r = blobStore.get(key); if (!r) throw new Error(`Brak bloba ${key}.`); return `data:${r.type};base64,${Buffer.from(r.bytes).toString("base64")}`; },
    async delete(key: string) { blobStore.delete(key); },
  },
};

const probeActions = [...new Set(HUB_ROWS.map(r => r.probeAction).filter(Boolean))] as string[];
console.log(`actions=${Object.keys(Actions).length} sondy=${probeActions.join(",")}`);
let probePass = 0, probeFail = 0;
for (const name of probeActions) {
  const def = (Actions as Record<string, any>)[name];
  if (!def) { probeFail++; console.log(`FAIL sonda ${name}: brak akcji`); continue; }
  try {
    const args = def.request.parse({});
    const result = await def.handler(ctx, args);
    const parsed = def.response.safeParse(result);
    if (!parsed.success) throw new Error("response schema mismatch");
    probePass++;
    console.log(`PASS sonda ${name} → ${JSON.stringify(parsed.data).slice(0, 160)}`);
  } catch (e) {
    probeFail++;
    console.log(`FAIL sonda ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}
check(`smoke sond read-only embedded: ${probePass}/${probeActions.length} PASS`, probeFail === 0);

console.log(`\nhub-v36: ${pass} PASS / ${fail} FAIL (sondy ${probePass} PASS / ${probeFail} FAIL)`);
process.exit(fail ? 1 : 0);
