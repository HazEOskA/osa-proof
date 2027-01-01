// Test v46 1:1 do przestrzeni: paleta, maskotka Guardian, powitanie,
// linia statusu, góra, tryby, karty 2×2, tip Gate 0 + sheet, composer,
// dock bez podpisów, drawer/ustawienia/onboarding, import, upgrade
// v45→v46 z danymi + persistence. Statyka UI + akcje embedded;
// wygląd/runtime na A56 UNKNOWN. CLAIM ≠ PROOF.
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

const app = read("client/src/App.tsx");
const home = read("client/src/HomeV46.tsx");
const theme = read("client/src/theme.css");
const lookfeel = read("client/src/LookFeel.tsx");
const settings = read("client/src/SettingsHub.tsx");
const gradle = read("android/app/build.gradle");
const docs = read("client/src/docs/content.ts");

await check("1 paleta przestrzeni wszędzie (theme.css + domyślny motyw), koniec czerni v45", () => {
  for (const hex of ["#190f0e", "#211313", "#261616", "#e05a3a", "#f3e9e2", "#b08d84"]) {
    assert(theme.includes(hex), `theme.css brak ${hex}`);
    assert(lookfeel.includes(hex), `LookFeel brak ${hex}`);
    // v51: HomeV46 używa tokenów var(--*) zamiast kopii hex palety.
    assert(home.includes("var(--bg)") && home.includes("var(--accent)"), "HomeV46 tokeny palety");
  }
  assert(!theme.includes("--bg: #131313"), "czarne tło v45 w theme.css");
  assert(!lookfeel.includes('"bg": "#131313"'), "czarny motyw domyślny v45");
});
await check("2 maskotka Guardian kolorowa + pigułka Pracuję…, bez czerwonej kropki", () => {
  assert(home.includes('from "./assets/order/card-guardian.webp"'), "grafika Guardian");
  assert(home.includes("Pracuję…"), "pigułka statusu");
  assert(!home.includes("<Mascot "), "stara maskotka z badge v45");
  assert(!home.includes("#e11d2e"), "czerwona kropka");
});
await check("3 powitanie serif, progi 5:00–11:59 = Dzień dobry, Osa", () => {
  assert(home.includes("h >= 5 && h < 12") && home.includes('"Dzień dobry, Osa"'), "próg poranka");
  assert(home.includes("Co robimy dziś?"), "podtytuł");
  assert(home.includes("Georgia"), "serif");
  assert(!home.includes("Dzień dobry, OSA"), "stare OSA wielkimi");
});
await check("4 linia statusu z prawdziwych danych", () => {
  assert(home.includes("OSA · WORKING · łańcuch {chainCount} receiptów · integralność"), "format linii");
  assert(app.includes("chainCount={chain.count}") && app.includes("integrity={chain.integrity}"), "dane z łańcucha");
});
await check("5 góra: drawer badge, Nowy czat/Lokalnie, szukaj, pierścień, OSA ▾", () => {
  for (const t of ["Nowy czat", "Lokalnie", 'aria-label="Szukaj"', "Powiadomienia: ${unread}", "OSA <ChevronDown"])
    assert(home.includes(t), `brak ${t}`);
  assert(home.includes("pending > 0") && home.includes("var(--broken)"), "badge potwierdzeń na drawerze (token)");
  assert(!home.includes("Ten telefon</span>\n          <span className=\"flex items-center gap-1.5 text-[11px]"), "stara pigułka Ten telefon na górze");
});
await check("6 tryby Praca ▾ + Pytaj zawsze ▾", () => {
  assert(home.includes("Praca") && home.includes("Pytaj zawsze"), "tryby");
  assert(!home.includes("Bramka człowieka <ChevronDown"), "stary tryb v45");
});
await check("7 karty 2×2 dokładnie jak przestrzeń, ikony pomarańczowe, tekst do lewej", () => {
  for (const t of ["Przeglądaj workspace", "Co tu żyje i co czeka na decyzję",
    "Napisz skrypt", "Najpierw plan, potem kod za bramką",
    "Nowy projekt", "Loopy, zadania i kontekst",
    "Wyjaśnij receipt", "w łańcuchu ·", "on-chain"])
    assert(home.includes(t), `brak karty ${t}`);
  assert(home.includes("SPACE_PALETTE.icon") && home.includes("text-left"), "ikony/tekst");
  assert(app.includes("onChain={data.anchoredAnchors}"), "M on-chain z danych");
  for (const v of ['go("codespace")', 'go("idesdk")', 'go("receipts")'])
    assert(home.includes(v), `klik karty ${v}`);
});
await check("8 tip Gate 0 prawdziwy licznik + sheet decyzji, pusty stan uczciwy", () => {
  assert(home.includes("Gate 0 czeka: ${pending} decyzji do zatwierdzenia albo odrzucenia"), "tip z licznikiem");
  assert(home.includes("Gate 0 czysty: 0 decyzji"), "pusty tip");
  assert(home.includes("getMainDesktop") && home.includes("Zatwierdź") && home.includes("Odrzuć"), "sheet decyzji");
  assert(home.includes("ideasUpdate") && home.includes("ngDecideProposal"), "decyzje tymi samymi akcjami co moduły");
});
await check("9 composer Zapytaj OSA… + mikrofon + okrągły przycisk głosowy", () => {
  assert(home.includes('placeholder="Zapytaj OSA…"'), "placeholder");
  assert(home.includes("Mikrofon — czat głosowy") && home.includes("AudioLines"), "mikrofon/głos");
  assert(!home.includes("Sparkles"), "stary przycisk v45");
});
await check("10 dock same ikony bez podpisów, aktywna jasna pigułka, badge prawdziwe", () => {
  assert(app.includes('"chat", "spaces", "ideas", "feed", "tasks", "agent"'), "dock 6");
  assert(app.includes('background: "var(--dock-pill)"') && app.includes("width: 44"), "pigułka aktywnej przygaszona 44px (token --dock-pill=#d9c3ba)");
  assert(app.includes("LayoutGrid") && app.includes("ListChecks") && app.includes("Bot"), "ikony jak referencja");
  assert(app.includes('background: "var(--soon)"') && app.includes('background: "var(--broken)"'), "badge żółty/czerwony (tokeny)");
  assert(app.includes("ideasFeedBadges.data?.newIdeas") && app.includes("ideasFeedBadges.data?.unreadFeed")
    && app.includes("data.notifications.unread"), "badge z prawdziwych liczników");
});
await check("11 drawer/ustawienia/onboarding v45 funkcjonalnie w motywie przestrzeni", () => {
  for (const t of ["Szukaj czatów", "PRZYPIĘTY", "Brak czatów", "Pokoje Karczmy", "Ten telefon",
    "Uprawnienia — po co każde", "Lokalnie — ten telefon", "Z telefonu / PC — kod QR", "Pierwszy dowód"])
    assert(home.includes(t), `brak ${t}`);
  for (const t of ["Agent i model", "Bramka i uprawnienia", "Dane i eksport", "Wygląd", "Dev"])
    assert(settings.includes(t), `brak kategorii ${t}`);
  assert(settings.includes("var(--accent)"), "ikony ustawień pomarańczowe (token accent)");
});
await check("12 import stanu w onboardingu zostaje", () => {
  assert(home.includes("ImportStatePanel compact"), "import w kreatorze");
  assert(home.includes("osa.onboarding.v45"), "klucz onboardingu bez resetu przy upgrade");
});
await check("wersja 48/1.46, 286 akcji, Docs v48, brak nowej migracji", () => {
  assert(gradle.includes("versionCode 51") && gradle.includes('versionName "1.49"'), "gradle");
  assert(Object.keys(Actions).length === 286, `akcji=${Object.keys(Actions).length}`);
  assert(docs.includes("APK v51 / 1.49") && docs.includes("286 akcji"), "docs");
  const mig = readdirSync(join(ROOT, "drizzle")).filter((f) => f.endsWith(".sql")).sort();
  assert(mig.at(-1) === "0016_workspace_loops.sql", `ostatnia migracja ${mig.at(-1)}`);
});

// Upgrade v45→v46 z danymi + persistence: ta sama baza (brak migracji),
// seed receiptu, eksport bajtów SQLite i ponowne otwarcie (restart).
await check("upgrade v45→v46: dane przeżywają, liczniki zgodne, dock bez podpisów domyślnie", async () => {
  const SQL = await initSqlJs();
  const sqlite = new SQL.Database();
  for (const f of readdirSync(join(ROOT, "drizzle")).filter((x) => x.endsWith(".sql")).sort())
    for (const stmt of readFileSync(join(ROOT, "drizzle", f), "utf8").split("--> statement-breakpoint"))
      if (stmt.trim()) sqlite.exec(stmt.trim());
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
    const p = d.response.safeParse(r) as { success: boolean; data: never };
    if (!p.success) throw new Error(a + " schema");
    return p.data as Record<string, never>;
  };
  const ctx1 = mkCtx(drizzle(sqlite, { schema }));
  await call(ctx1, "createReceipt", { title: "v45 receipt", intent: "upgrade v46", payloadText: "{}", gateApproved: true, agentName: "OSA" });
  const s1 = await call(ctx1, "getState") as unknown as {
    chain: { count: number; integrity: boolean }; anchoredAnchors: number;
    settings: { dockLabels: boolean; themeId: string };
  };
  assert(s1.chain.count === 1 && s1.chain.integrity === true, `łańcuch ${JSON.stringify(s1.chain)}`);
  assert(s1.anchoredAnchors === 0, "on-chain uczciwe 0");
  assert(s1.settings.dockLabels === false, "dock bez podpisów domyślnie po upgrade");
  assert(s1.settings.themeId === "osa-premium-dark", "motyw domyślny = brąz przestrzeni");
  const bytes = sqlite.export();
  const sqlite2 = new SQL.Database(bytes);
  const s2 = await call(mkCtx(drizzle(sqlite2, { schema })), "getState") as unknown as typeof s1;
  assert(s2.chain.count === 1 && s2.chain.integrity === true, "persistence po restarcie bazy");
});

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
