// Test v47: naprawa wyglądu po screenie Osy z telefonu (29.12.2026).
// Defekty v46: dock 4 pozycje z podpisami (Aktualności/Czat/Zadania/
// Agent) zamiast 6 ikon bez podpisów, ogromna pusta przestrzeń pod
// composerem, aktywna pigułka za duża/jasna, maskotka kwadratowa z
// uciętym napisem. Przyczyna docka: zapisane ustawienia użytkownika
// wygrywały z domyślnymi v46 — test symuluje bazę po v46 (dock_items
// 4 + dock_labels on + global_settings_v1 z tym samym) i sprawdza
// jednorazową migrację, zachowanie późniejszej personalizacji,
// persistence restartu i import starego eksportu. Statyka layoutu:
// flex/100dvh + spacer, maskotka w proporcji karty 301×506.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";

const ROOT = join(import.meta.dir, "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
let pass = 0, fail = 0;
async function check(n: string, fn: () => void | Promise<void>) {
  try { await fn(); pass++; console.log(`PASS ${n}`); }
  catch (e) { fail++; console.log(`FAIL ${n}: ${e instanceof Error ? e.message : String(e)}`); }
}
function assert(c: unknown, m: string) { if (!c) throw new Error(m); }
const DOCK6 = ["chat", "spaces", "ideas", "feed", "tasks", "agent"];

const app = read("client/src/App.tsx");
const home = read("client/src/HomeV46.tsx");
const theme = read("client/src/theme.css");
const server = read("server/src/actions.ts");
const gradle = read("android/app/build.gradle");

await check("1 layout: flex/100dvh, composer tuż nad dockiem, brak pb-36 na home (v48: bez spacera, kompensacja zoomu)", () => {
  assert(home.includes("min-h-[calc((100dvh-76px)/var(--osa-zoom,1))]"), "home 100dvh minus dock, kompensacja zoomu");
  assert(!home.includes('className="min-h-3 flex-1"'), "v48: spacer flex-1 usunięty (martwa dziura)");
  assert(home.includes("sticky bottom-[calc(70px/var(--osa-zoom,1))]"), "composer przy docku");
  assert(app.includes('home ? "pb-[calc(76px/var(--osa-zoom,1))]" : "pb-36"'), "shell: home bez 144px martwej przestrzeni");
  assert(!home.includes("bottom-[76px] z-20 mt-3"), "stary composer w przepływie v46");
});
await check("2 maskotka proporcjonalna 301×506, bez ucięcia napisu", () => {
  assert(home.includes("aspect-[301/506]"), "proporcja karty Guardian");
  assert(home.includes("object-contain"), "pełna grafika, bez cropa");
  assert(!home.includes("h-[104px] w-[104px]"), "kwadrat v46 usunięty");
  assert(!home.includes("object-cover\""), "object-cover ucinał napis");
});
await check("3 dock: pigułka 44×32 przygaszona, badge mniejsze, bez scale 1.12", () => {
  assert(app.includes('background: "var(--dock-pill)", width: 44'), "pigułka 44px przygaszona (token)");
  assert(!app.includes("width: 56"), "pigułka 56px v46 usunięta");
  assert(app.includes("h-4 min-w-4"), "badge 16px");
  assert(!theme.includes("scale(1.12)"), "motion-dock nie powiększa pigułki");
  assert(app.includes("data.notifications.unread"), "badge czatu = prawdziwy licznik");
});
await check("4 migracja docka w kodzie: flaga jednorazowa + sync globalnych + import", () => {
  assert(server.includes("dock_layout_v47_applied"), "flaga migracji");
  assert(server.includes("applyDockLayoutV47"), "migracja przy odczycie ustawień");
  assert(server.includes("syncDockToGlobal"), "sync legacy↔globalne");
  assert(server.includes("import nie przywraca docka sprzed naprawy"), "import normalizuje dock");
});
await check("5 wersja 48/1.46, 286 akcji, brak nowej migracji SQL", () => {
  assert(gradle.includes("versionCode 52") && gradle.includes('versionName "1.50"'), "gradle 48/1.46");
  assert(Object.keys(Actions).length === 286, `akcji=${Object.keys(Actions).length}`);
  const mig = readdirSync(join(ROOT, "drizzle")).filter((f) => f.endsWith(".sql")).sort();
  assert(mig.at(-1) === "0016_workspace_loops.sql", `ostatnia migracja ${mig.at(-1)}`);
});

// Baza po v46: dock 4 z podpisami w legacy i w global_settings_v1
// (dokładnie układ ze screena Osy), dane użytkownika obecne.
const SQL = await initSqlJs();
function freshDb() {
  const sqlite = new SQL.Database();
  for (const f of readdirSync(join(ROOT, "drizzle")).filter((x) => x.endsWith(".sql")).sort())
    for (const stmt of readFileSync(join(ROOT, "drizzle", f), "utf8").split("--> statement-breakpoint"))
      if (stmt.trim()) sqlite.exec(stmt.trim());
  return sqlite;
}
const mkCtx = (db: ReturnType<typeof drizzle>) => ({
  db: () => db, viewer: { isOwner: true, id: "owner" }, invalidateQueries() {},
  executePrivileged: async () => { throw new Error("GATED"); },
  inference: { complete: async () => { throw new Error("GATED"); } },
  tool: { generate_media: async () => { throw new Error("GATED"); } },
  blobs: { put: async () => {}, getUrl: async () => "", delete: async () => {} },
}) as never;
const call = async (ctx: never, a: string, args: Record<string, unknown> = {}) => {
  const d = (Actions as Record<string, { handler: Function; request: { parse: Function }; response: { safeParse: Function } }>)[a]!;
  const r = await d.handler(ctx, d.request.parse(args));
  const p = d.response.safeParse(r) as { success: boolean; data: never; error?: unknown };
  if (!p.success) throw new Error(a + " schema " + JSON.stringify(p.error).slice(0, 200));
  return p.data as Record<string, never>;
};
type State = { chain: { count: number }; settings: { dockItems: string[]; dockLabels: boolean } };

const sqlite = freshDb();
const ctx = mkCtx(drizzle(sqlite, { schema }));
await call(ctx, "createReceipt", { title: "v46 receipt", intent: "upgrade v47", payloadText: "{}", gateApproved: true, agentName: "OSA" });
// Seed ustawień sprzed v47 prosto do tabeli settings (jak baza telefonu).
const seed = (k: string, v: string) =>
  sqlite.exec(`INSERT INTO settings (key, value) VALUES ('${k}', '${v.replaceAll("'", "''")}') ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
sqlite.exec("DELETE FROM settings WHERE key = 'dock_layout_v47_applied'"); // baza v46 nie zna flagi
seed("dock_items", JSON.stringify(["feed", "chat", "tasks", "agent"]));
seed("dock_labels", "on");
seed("global_settings_v1", JSON.stringify({
  version: 1,
  appearance: { dockItems: ["feed", "chat", "tasks", "agent"], dockLabels: true },
}));

await check("6 upgrade v46→v47: dock 4 z podpisami → 6 bez podpisów (legacy + globalne), dane zostają", async () => {
  const s = await call(ctx, "getState") as unknown as State;
  assert(JSON.stringify(s.settings.dockItems) === JSON.stringify(DOCK6), `dock=${s.settings.dockItems}`);
  assert(s.settings.dockLabels === false, "podpisy wyłączone po upgrade");
  assert(s.chain.count === 1, "receipt użytkownika przeżył migrację");
  const g = await call(ctx, "getGlobalSettings") as unknown as {
    settings: { appearance: { dockItems: string[]; dockLabels: boolean } };
  };
  assert(JSON.stringify(g.settings.appearance.dockItems) === JSON.stringify(DOCK6),
    `globalny dock=${g.settings.appearance.dockItems}`);
  assert(g.settings.appearance.dockLabels === false, "globalne podpisy off");
});
await check("7 personalizacja po migracji działa i synchronizuje globalne", async () => {
  const r = await call(ctx, "updateSettings", { dockItems: ["chat", "tasks", "agent"], dockLabels: true }) as unknown as { settings: State["settings"] };
  assert(r.settings.dockItems.length === 3 && r.settings.dockLabels === true, "wybór użytkownika zapisany");
  const g = await call(ctx, "getGlobalSettings") as unknown as {
    settings: { appearance: { dockItems: string[]; dockLabels: boolean } };
  };
  assert(g.settings.appearance.dockItems.length === 3 && g.settings.appearance.dockLabels === true,
    "globalne zsynchronizowane (write-through nie wskrzesza starego)");
});
await check("8 restart bazy: migracja jednorazowa, personalizacja przeżywa", async () => {
  const sqlite2 = new SQL.Database(sqlite.export());
  const s = await call(mkCtx(drizzle(sqlite2, { schema })), "getState") as unknown as State;
  assert(s.settings.dockItems.length === 3 && s.settings.dockLabels === true,
    `po restarcie dock=${s.settings.dockItems} labels=${s.settings.dockLabels}`);
  assert(s.chain.count === 1, "łańcuch po restarcie");
});
await check("9 import starego eksportu (dock 4 + podpisy) nie przywraca defektu", async () => {
  const exp = await call(ctx, "exportState") as unknown as { json?: string; exportJson?: string };
  const raw = exp.json ?? exp.exportJson;
  assert(typeof raw === "string", `exportState pola: ${Object.keys(exp)}`);
  const parsed = JSON.parse(raw as string) as { settings: Record<string, unknown> };
  parsed.settings.dockItems = ["feed", "chat", "tasks", "agent"];
  parsed.settings.dockLabels = true;
  const sqlite3 = freshDb();
  const ctx3 = mkCtx(drizzle(sqlite3, { schema }));
  const imp = await call(ctx3, "importState", {
    json: JSON.stringify(parsed), gateApproved: true, replaceLocalChain: true,
  }) as unknown as { ok: boolean };
  assert(imp.ok, "import przyjęty");
  const s = await call(ctx3, "getState") as unknown as State;
  assert(JSON.stringify(s.settings.dockItems) === JSON.stringify(DOCK6), `dock po imporcie=${s.settings.dockItems}`);
  assert(s.settings.dockLabels === false, "podpisy po imporcie off");
});
await check("10 świeża baza: dock 6 bez podpisów od pierwszego odczytu", async () => {
  const s = await call(mkCtx(drizzle(freshDb(), { schema })), "getState") as unknown as State;
  assert(JSON.stringify(s.settings.dockItems) === JSON.stringify(DOCK6), `dock=${s.settings.dockItems}`);
  assert(s.settings.dockLabels === false, "labels off");
});

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
