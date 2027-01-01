// Test v48: naprawa layoutu po screenie Osy z Galaxy A56 (v47,
// 29.12.2026). Defekty: (1) ogromna pusta przestrzeń POD dockiem,
// dock ~82% wysokości ekranu; (2) pusta przestrzeń między tipem
// Gate 0 a composerem; (3) maskotka Guardian jako wysoka karta
// 76 px (128 px wysokości) dominująca pion.
//
// Przyczyna (1) — dwa tory, oba naprawione u źródła:
// a) MainActivity ustawiał padding contentu = insets
//    systemBars|displayCutout W TYM bars.bottom — natywny padding
//    dołu kurczył WebView, fixed dock lądował na dole viewportu,
//    a pod nim zostawał pas paddingu z tłem okna (granat).
// b) Dock był fixed WEWNĄTRZ shella z `zoom` (textScale z ustawień/
//    importu, min 85%) — przy zoomie 0.85 dock ląduje na ~85%
//    wysokości viewportu. Sam inset nawigacji (gest ~24 dp /
//    przyciski ~48 dp = 3–5% wysokości) nie tłumaczy pasa ~15%
//    ze screena; zoom 85% tłumaczy go wprost.
// Naprawa: padding dołu 0 (WebView pełna wysokość, tło okna brąz
// #190f0e), dock przez portal do body poza zoomem (fixed bottom-0
// + pb-safe + wewnętrzny pb-3), wysokości home/shella/composera
// kompensowane --osa-zoom, karty 2×2 rosną (flex-1) zamiast
// spacera flex-1, maskotka 56 px w proporcji 301×506.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Actions } from "../server/src/actions";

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
const mainActivity = read(
  "android/app/src/main/java/dev/osatechgpt/osaproof/MainActivity.java",
);
const styles = read("android/app/src/main/res/values/styles.xml");
const gradle = read("android/app/build.gradle");
const docs = read("client/src/docs/content.ts");

await check("1 natywny: brak paddingu dołu kurczącego WebView, tło okna brąz", () => {
  assert(mainActivity.includes("view.setPadding(bars.left, bars.top, bars.right, 0)"),
    "padding dołu = 0, WebView pełna wysokość");
  assert(!mainActivity.includes("bars.right, bars.bottom"),
    "bars.bottom nie kurczy już viewportu");
  assert(mainActivity.includes("content.setBackgroundColor(0xFF190F0E)"),
    "tło contentu = brąz motywu");
  assert(styles.includes('<item name="android:windowBackground">#190f0e</item>'),
    "windowBackground brąz, nie granat");
});

await check("2 dock: fixed bottom-0 poza zoomem shella (portal do body), safe-area", () => {
  assert(app.includes("const bottomNav = data ? createPortal("), "dock przez portal");
  assert(app.includes("</nav>, document.body,"), "portal do body, poza zoomem");
  assert(app.includes('className="osa-dock fixed inset-x-0 bottom-0 z-30 pb-safe"'),
    "dock zakotwiczony przy dolnej krawędzi + pb-safe/env");
  assert(app.includes("px-1 pt-1.5 pb-3"), "wewnętrzny padding dołu docka");
  assert(app.includes('"--osa-zoom": shellZoom'), "shell wystawia --osa-zoom");
  assert(app.includes("min-h-[calc(100dvh/var(--osa-zoom,1))]"),
    "shell pełna wysokość wizualnie przy każdym textScale");
});

await check("3 home: 100dvh z kompensacją zoomu, composer tuż nad dockiem", () => {
  assert(home.includes("min-h-[calc((100dvh-76px)/var(--osa-zoom,1))]"),
    "home = 100dvh minus dock, kompensacja zoomu");
  assert(home.includes("sticky bottom-[calc(70px/var(--osa-zoom,1))]"),
    "composer sticky tuż nad dockiem");
  assert(app.includes('home ? "pb-[calc(76px/var(--osa-zoom,1))]" : "pb-36"'),
    "padding dołu home = rezerwa docka");
});

await check("4 brak martwej dziury: spacer flex-1 usunięty, karty rosną", () => {
  assert(!home.includes('className="min-h-3 flex-1"'), "spacer flex-1 usunięty");
  assert(home.includes("flex w-full flex-1 flex-col items-center"),
    "sekcja środkowa rośnie");
  assert(home.includes("grid w-full max-w-xl flex-1 grid-cols-2 grid-rows-2"),
    "siatka kart bierze wolny pion");
  assert(home.includes("flex flex-col items-start justify-center rounded-3xl"),
    "treść karty wyśrodkowana w rosnącej karcie");
  assert(home.includes("mt-3 flex items-center gap-1.5 rounded-full"),
    "composer tuż pod tipem Gate 0");
});

await check("5 maskotka mniejsza, proporcja karty zachowana, pigułka zostaje", () => {
  assert(home.includes("aspect-[301/506] w-[56px]"), "56 px szerokości, proporcja 301×506");
  assert(!home.includes("aspect-[301/506] w-[76px]"), "wysoka karta 76 px usunięta");
  assert(home.includes("object-contain"), "pełna grafika bez cropa napisów");
  assert(home.includes("MASCOT_PILL[mascotState]"), "pigułka statusu bez zmian");
});

await check("6 motyw i teksty bez zmian, zero nowych funkcji", () => {
  assert(home.includes('bg: "var(--bg)"'), "brązowa paleta przestrzeni (token --bg=#190f0e)");
  assert(home.includes("Co robimy dziś?") && home.includes("Zapytaj OSA…"),
    "teksty home bez zmian");
  assert(home.includes("Przeglądaj workspace") && home.includes("Wyjaśnij receipt"),
    "karty 2×2 bez zmian");
  assert(Object.keys(Actions).length === 286, `akcji=${Object.keys(Actions).length}`);
});

await check("7 wersja 48/1.46 w gradle/docs/UI, brak nowej migracji SQL", () => {
  assert(gradle.includes("versionCode 51") && gradle.includes('versionName "1.49"'),
    "gradle 48/1.46");
  assert(docs.includes("APK v51 / 1.49") && docs.includes("286 akcji"), "docs v48");
  assert(app.includes('name: "OSA IDE + SDK (v48)"'), "hub v48");
  const mig = readdirSync(join(ROOT, "drizzle")).filter((f) => f.endsWith(".sql")).sort();
  assert(mig.at(-1) === "0016_workspace_loops.sql", `ostatnia migracja ${mig.at(-1)}`);
});

console.log(`${pass} PASS / ${fail} FAIL`);
if (fail > 0) process.exit(1);
