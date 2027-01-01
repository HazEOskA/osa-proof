// Test v45: czysty ekran czatu + drawer + ustawienia ukategoryzowane
// + onboarding + naprawy audytu E2E 001. Statyka UI + akcje embedded;
// wygląd/runtime na A56 UNKNOWN. CLAIM ≠ PROOF.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Actions } from "../server/src/actions";

const ROOT = join(import.meta.dir, "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
let pass = 0, fail = 0;
function check(n: string, fn: () => void) {
  try { fn(); pass++; console.log(`PASS ${n}`); }
  catch (e) { fail++; console.log(`FAIL ${n}: ${e instanceof Error ? e.message : String(e)}`); }
}
function assert(c: unknown, m: string) { if (!c) throw new Error(m); }

const app = read("client/src/App.tsx");
const home = read("client/src/HomeV45.tsx");
const settings = read("client/src/SettingsHub.tsx");
const testhub = read("client/src/testhub/TestHub.tsx");
const registry = read("client/src/testhub/registry.ts");
const docs = read("client/src/docs/content.ts");
const gradle = read("android/app/build.gradle");

check("ekran główny v45: powitanie, karty, composer, dock zachowany", () => {
  assert(home.includes("Dzień dobry, OSA") && home.includes("Zapytaj OSA"), "powitanie/composer");
  assert(app.includes("<HomeV45"), "App renderuje HomeV45");
  assert(app.includes('"chat", "spaces", "ideas", "feed", "tasks", "agent"'), "dock 6 domyślny");
});
check("drawer: szukaj, przypięty, tryby, Ten telefon, koło zębate", () => {
  for (const t of ["Szukaj czatów", "PRZYPIĘTY", "Praca", "Towarzysz", "Karczma", "Ten telefon", "Brak czatów"])
    assert(home.includes(t), `brak ${t}`);
  assert(home.includes('aria-label="Ustawienia"'), "koło zębate");
});
check("ustawienia: jedno miejsce, 8 kategorii", () => {
  for (const t of ["Agent i model", "Połączenia i podpinki", "Bramka i uprawnienia",
    "Dane i eksport", "Wygląd", "Powiadomienia", "Dev", "Przestrzenie i moduły"])
    assert(settings.includes(t), `brak kategorii ${t}`);
  assert(app.includes("<SettingsHub"), "App renderuje SettingsHub");
});
check("onboarding: uprawnienia, local vs QR, import, pierwszy dowód", () => {
  for (const t of ["Uprawnienia — po co każde", "Lokalnie — ten telefon", "Z telefonu / PC — kod QR",
    "ImportStatePanel", "Pierwszy dowód", "osa.onboarding.v45"])
    assert(home.includes(t), `brak ${t}`);
});
check("Wróć w 6 modułach audytu", () => {
  for (const t of ['title="Code"', 'title="Guardian"', 'title="Zakon"', 'title="CLI Agent"',
    'title="Przestrzenie"', 'title="Pulpit D"'])
    assert(app.includes(`BackHeader ${t}`), `brak Wróć ${t}`);
});
check("Parity: prawdziwy ekran parityaudit, nie atrapa soon", () => {
  assert(app.includes("api.parityaudit"), "wywołanie parityaudit");
  assert(!app.includes('goSoon("Parity'), "atrapa soon usunięta");
});
check("hub: sonda bez mutacji, brak PASS z deklaracji", () => {
  assert(!registry.includes('probeAction: "exportState"'), "sonda exportState usunięta");
  assert(testhub.includes("brak sondy w apce"), "UNKNOWN bez sondy");
  assert(!testhub.includes('done("PASS", `dowód suite'), "PASS z deklaracji usunięty");
});
check("Docs: 286/73/v45", () => {
  assert(docs.includes("286 akcji") && docs.includes("73 funkcji") && docs.includes("v45"), "liczby Docs");
  assert(!docs.includes("285 (176"), "brak 285");
});
check("wersja 45/1.43, 286 akcji bez zmian", () => {
  assert(gradle.includes("versionCode 45") && gradle.includes('versionName "1.43"'), "gradle");
  assert(Object.keys(Actions).length === 286, `akcji=${Object.keys(Actions).length}`);
});

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
