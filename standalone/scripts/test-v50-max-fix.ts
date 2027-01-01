// v50 maksymalny fix — dowód: persystencja (walidacja kopii, fallback,
// bootstrap migracji, upgrade seed), fail-closed auth, scrub pakietu,
// durable writerzy, kontrakt widgetów, gateApproved w schemacie.
// Uruchom: bun scripts/test-v50-max-fix.ts
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import {
  isAlreadyExistsError,
  isCopyIntact,
  makePersistMeta,
  orderPersistCandidates,
} from "../client/src/embedded/persistCore";
import { authenticate, unsafeBindReason } from "../server/auth";
import { Actions } from "../server/src/actions";

const root = join(import.meta.dir, "..");
let pass = 0, fail = 0;
function check(name: string, cond: unknown, detail = "") {
  if (cond) { pass++; console.log(`PASS ${name}${detail ? ` — ${detail}` : ""}`); }
  else { fail++; console.log(`FAIL ${name}${detail ? ` — ${detail}` : ""}`); }
}
const read = (p: string) => readFileSync(join(root, p), "utf8");

// --- 1. Walidacja kopii: uszkodzona nowsza nie wygrywa ze zdrową starszą
const healthy = new TextEncoder().encode("zdrowa-baza-v49");
const corrupt = new TextEncoder().encode("uszkodzona-generacja!");
const healthyMeta = JSON.stringify({
  savedAt: "2027-01-01T00:00:00.000Z", bytes: healthy.length,
  sha256: JSON.parse(await makePersistMeta(healthy)).sha256,
});
const corruptMeta = JSON.stringify({
  savedAt: "2027-01-01T01:00:00.000Z", bytes: corrupt.length,
  sha256: "0".repeat(64), // meta z innej generacji niż bytes
});
check("kopia zdrowa intact", await isCopyIntact({ source: "idb", bytes: healthy, metaRaw: healthyMeta }));
check("kopia z rozjazdem SHA odrzucona",
  !(await isCopyIntact({ source: "preferences", bytes: corrupt, metaRaw: corruptMeta })));
check("kopia z rozjazdem długości odrzucona",
  !(await isCopyIntact({
    source: "idb", bytes: healthy,
    metaRaw: JSON.stringify({ savedAt: "2027-01-01T02:00:00.000Z", bytes: 999 }),
  })));
const ordered = await orderPersistCandidates([
  { source: "preferences", bytes: corrupt, metaRaw: corruptMeta },
  { source: "idb", bytes: healthy, metaRaw: healthyMeta },
]);
check("fallback: zdrowa starsza wygrywa z uszkodzoną nowszą",
  ordered.length === 1 && ordered[0].source === "idb");
check("meta sprzed v50 (bez SHA, zgodna długość) akceptowana",
  await isCopyIntact({
    source: "idb", bytes: healthy,
    metaRaw: JSON.stringify({ savedAt: "2026-12-31T00:00:00.000Z", bytes: healthy.length }),
  }));

// --- 2. Bootstrap migracji + upgrade seed v49→v50
const SQL = await initSqlJs();
const files = readdirSync(join(root, "drizzle")).filter((f) => f.endsWith(".sql")).sort();
function applyTolerant(sqlite: InstanceType<typeof SQL.Database>, f: string) {
  for (const stmt of readFileSync(join(root, "drizzle", f), "utf8").split("--> statement-breakpoint")) {
    if (!stmt.trim()) continue;
    try { sqlite.exec(stmt.trim()); }
    catch (e) { if (!isAlreadyExistsError(e)) throw e; }
  }
}
const sqlite = new SQL.Database();
// Baza „sprzed śledzenia”: migracje zaaplikowane, __osa_migrations puste.
for (const f of files) applyTolerant(sqlite, f);
sqlite.exec("CREATE TABLE IF NOT EXISTS __osa_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
// Seed konfiguracji użytkownika v49: MCP + dock + global settings.
sqlite.run("INSERT INTO settings (key, value) VALUES (?, ?)", ["mcp_url", "https://przyklad.tailXXXX.ts.net/mcp"]);
sqlite.run("INSERT INTO settings (key, value) VALUES (?, ?)", ["mcp_error_kind", "dns_tailscale"]);
sqlite.run("INSERT INTO settings (key, value) VALUES (?, ?)", ["dock_layout_v47_applied", "1"]);
// Upgrade v50: reaplikacja całości tolerancyjnie (jak runtime) nie wywala
// i nie kasuje seeda.
for (const f of files) applyTolerant(sqlite, f);
const seed = sqlite.exec("SELECT key, value FROM settings ORDER BY key")[0]?.values ?? [];
check("upgrade seed przeżywa reaplikację migracji",
  seed.length === 3 && seed.some((r) => String(r[1]).includes("tailXXXX")),
  JSON.stringify(seed.map((r) => r[0])));
check("integrity_check ok po upgrade",
  String(sqlite.exec("PRAGMA integrity_check")[0]?.values?.[0]?.[0]) === "ok");
check("isAlreadyExistsError rozróżnia błędy",
  isAlreadyExistsError(new Error("table receipts already exists")) &&
  !isAlreadyExistsError(new Error("no such column: x")));

// --- 3. Fail-closed auth
delete process.env.OSA_ALLOW_NO_AUTH_LOOPBACK;
check("bind poza loopback bez auth = STOP", unsafeBindReason("0.0.0.0", "") !== null);
check("bind loopback OK", unsafeBindReason("127.0.0.1", "") === null);
check("bind poza loopback z tokenem OK", unsafeBindReason("0.0.0.0", "token-testowy") === null);
const noBearer = new Request("http://127.0.0.1:8787/actions", { method: "POST" });
check("brak Bearera bez opt-in = null (nie owner)", authenticate(noBearer, "") === null);
process.env.OSA_ALLOW_NO_AUTH_LOOPBACK = "1";
check("jawny opt-in loopback-dev = owner", authenticate(noBearer, "")?.role === "owner");
delete process.env.OSA_ALLOW_NO_AUTH_LOOPBACK;

// --- 4. gateApproved egzekwowany schematem (nie tylko typem klienta)
const approve = (Actions as Record<string, any>).connectGateAgentApprove;
check("connectGateAgentApprove bez gateApproved odrzucony przez zod",
  !approve.request.safeParse({ gateId: "x" }).success &&
  approve.request.safeParse({ gateId: "x", gateApproved: true }).success);

// --- 5. Scrub pakietu (statycznie, bez wypisywania wartości)
const readme = read("README.md");
check("README bez konkretnego hosta tailnetu",
  !/https:\/\/(?!<twoj-host>)[a-z0-9.-]+\.ts\.net:8788/.test(readme));
check("test-embedded bez prawdziwego IP/usera Termuxa",
  read("scripts/test-embedded.ts").includes('host: "100.64.0.1"'));
check("agentGarage bez ID agenta ElevenLabs",
  !/agent_[A-Za-z0-9]{8,}/.test(read("server/src/agentGarage.ts")));
check("dist-backend-node.mjs usunięty i w .gitignore",
  !existsSync(join(root, "dist-backend-node.mjs")) &&
  read(".gitignore").includes("dist-backend-node.mjs"));

// --- 6. Durable writerzy + klucze
const durable = read("client/src/durable-config.ts");
check("durable: nowe klucze + prefiks czatu",
  durable.includes('"osa-widget-engine-v1"') &&
  durable.includes('"osa.onboarding.v45"') &&
  durable.includes('"osa-proof-chat-prefs-"'));
for (const [file, needle] of [
  ["client/src/Code.tsx", 'durableRemove("osa-code-repo")'],
  ["client/src/guardian/prefs.ts", "durableSet(GUARDIAN_PREFS_KEY"],
  ["client/src/ProviderHub.tsx", "durableSet(LS_KEY"],
  ["client/src/widgets/Widgets.tsx", "durableSet(LS_KEY"],
  ["client/src/Chat.tsx", "durableSet(prefsKey(convId)"],
] as const) {
  check(`durable writer ${file}`, read(file).includes(needle));
}

// --- 7. Runtime persystencji: mutex + atomowe IDB + propagacja błędu
const runtime = read("client/src/embedded/runtime.ts");
check("runtime: kolejka zapisów + idbPutMany + integrity + fallback",
  runtime.includes("persistChain") && runtime.includes("idbPutMany") &&
  runtime.includes("integrity_check") && runtime.includes("loadAllCopies") &&
  runtime.includes("decideRecovery") && runtime.includes("STOP bramki bazy"));
check("runtime: błąd obu luster propagowany do akcji",
  runtime.includes("!persisted.idb && !persisted.preferences"));

// --- 8. Kontrakt widgetów: manifest ↔ klasy Java (dowód statyczny;
// żywy widget na A56 nadal UNKNOWN w hubie)
const manifest = read("android/app/src/main/AndroidManifest.xml");
const providers = [...manifest.matchAll(/\.widgets\.(\w+WidgetProvider)/g)].map((m) => m[1]);
const javaDir = join(root, "android/app/src/main/java/dev/osatechgpt/osaproof/widgets");
check("widgety: każdy receiver z manifestu ma klasę Java",
  providers.length >= 10 && providers.every((p) => existsSync(join(javaDir, `${p}.java`))),
  providers.join(","));
check("widgety: providery dziedziczą bazowy OsaWidgetProvider",
  providers.every((p) => readFileSync(join(javaDir, `${p}.java`), "utf8").includes("extends OsaWidgetProvider")));

// --- 9. Typecheck root-cause na miejscu (dowód: bun run typecheck exit 0)
check("ActionsRef łamie cykl inferencji",
  read("server/src/actions.ts").includes("const ActionsRef: () => ActionsModule"));
check("defineAction rozdziela z.input/z.output",
  read("shim/space-sdk/index.ts").includes("z.input<ReqSchema>") &&
  read("shim/space-sdk/index.ts").includes("z.output<ReqSchema>"));

console.log(`\nv50-max-fix: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
