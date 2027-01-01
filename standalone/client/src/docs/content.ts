// OSA Proof — dokumentacja aplikacji mobilnej (APK), treść offline w bundlu
// (zero fetchy sieciowych). Dane mobilne od 26.12.2026 na rozkaz Osy:
// poprzednia treść była kopią desktopowych OSA Framework Docs
// (eksport osa.docs_export.v1) i nie opisywała apki mobilnej.
// Szablon renderowania (Docs.tsx + docs.css) bez zmian — tu są tylko dane.
// Statusy WORKING/GATED/BLOCKED/UNKNOWN uczciwie wg mapy funkcji v1–v36
// i audytu hubu testowego (64 funkcje: 41/9/3/11). CLAIM ≠ PROOF.

export type DocsStatus =
  | "WORKING"
  | "GATED"
  | "BLOCKED"
  | "UNKNOWN"
  | "REFERENCE"
  | "LIVE"
  | "REGISTERED"
  | "NOT REGISTERED"
  | "PLANNED"
  | "NOT VERIFIED"
  | "PARTIAL";

export interface DocsSection {
  /** kotwica, np. "quickstart-mobilny" -> #quickstart-mobilny (deep-link #docs/quickstart-mobilny) */
  id: string;
  group: string;
  title: string;
  status?: DocsStatus;
  /** markdown-lite: ##/### nagłówki, akapity, - listy, 1. listy, | tabele |,
   *  ``` bloki kodu, > callouty, `kod`, **bold**, [tekst](https://…) */
  body: string;
}

export const DOCS_META = {
  format: "osa.mobile_docs.v1",
  source: "https://github.com/HazEOskA/osa-proof",
  repo: "HazEOskA/osa-proof",
  repoUrl: "https://github.com/HazEOskA/osa-proof",
  version: "APK v51 / 1.49",
  warning:
    "To dokumentacja aplikacji mobilnej OSA Proof (APK v51 / 1.49), działa offline w apce. Nie jest dowodem gotowości produkcyjnej. Statusy WORKING, GATED, BLOCKED i UNKNOWN są częścią dokumentacji, nie marketingiem: WORKING = potwierdzone testami, GATED = za bramką, zgodą albo sekretem, BLOCKED = brak warunku, UNKNOWN = brak dowodu z urządzenia. CLAIM ≠ PROOF.",
} as const;

export interface DocsSearchHit {
  section: DocsSection;
  count: number;
  snippet: string;
}

/** Wyszukiwarka offline: filtr po tytule i treści, liczy trafienia. */
export function searchDocs(query: string, sections: DocsSection[] = DOCS_SECTIONS): DocsSearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: DocsSearchHit[] = [];
  for (const section of sections) {
    const hay = `${section.title}\n${section.group}\n${section.body}`.toLowerCase();
    let count = 0;
    let idx = hay.indexOf(q);
    const first = idx;
    while (idx !== -1) {
      count += 1;
      idx = hay.indexOf(q, idx + q.length);
    }
    if (count > 0) {
      const raw = `${section.title} — ${section.body.replace(/\s+/g, " ")}`;
      const at = Math.max(0, first - section.title.length - 3);
      const start = Math.max(0, at - 60);
      hits.push({ section, count, snippet: (start > 0 ? "…" : "") + raw.slice(start, start + 180) + "…" });
    }
  }
  return hits.sort((a, b) => b.count - a.count);
}

export const DOCS_SECTIONS: DocsSection[] = [
  {
    id: "start",
    group: "Start",
    title: "Start",
    body: `Start / **OSA Proof — aplikacja mobilna**

OSA Proof to **warstwa dowodowa dla agentów AI** w telefonie. Agent może gadać co chce — apka pokazuje, co naprawdę zrobił i kto to zatwierdził. Każda ważna akcja kończy się **receiptem**: zapisem z hashem i podpisem Ed25519, w łańcuchu receiptów z Merkle, z opcjonalną kotwicą na Solana Devnet. Przed mutacją stoi **bramka człowieka** — bez Twojej zgody agent nie rusza dalej.

## Najważniejsze w skrócie

- **Backend w środku APK** — SQLite/WASM + IndexedDB działają lokalnie w apce, „na klik”. Nie stawiasz osobnego serwera na własnych plecach.
- **286 akcji** embedded (176/176 nazw przestrzeni) w stanie v51 / 1.49 (pakiet \`dev.osatechgpt.osaproof\`).
- **Trzy tryby główne**: 1 Agent, 2 Code Dev, 3 AI Czat — plus układy ekranu A/B/C/D i 11 motywów premium.
- **Podpinki na klik**: GitHub, Google, MCP, Docker Sandbox i inne — agent pyta kartą Gate 0, zanim cokolwiek podepnie.
- **Hub testowy z czerwonym światłem**: audyt 76 funkcji mówi wprost, co działa (56 WORKING), a co nie (9 GATED, 2 BLOCKED, 9 UNKNOWN).

> Ta dokumentacja opisuje aplikację mobilną i działa offline. Statusy przy sekcjach są uczciwe: GATED i BLOCKED nie udają WORKING, a UNKNOWN znaczy brak dowodu z urządzenia.

## Od czego zacząć

1. **Quickstart mobilny** — instalacja, aktualizacja bez odinstalowania, pierwszy receipt.
2. **Proof i receipti** — jak działa dowód i jak go zweryfikować.
3. **Bramka człowieka** — Gate 0 i Komenda 0, czyli Twoja zgoda i Twój STOP.
4. **Hub testowy** — co faktycznie działa wg audytu, a co jeszcze nie.`,
  },
  {
    id: "quickstart-mobilny",
    group: "Start",
    title: "Quickstart mobilny",
    status: "WORKING",
    body: `## Instalacja

1. Pobierz APK z folderu „Osa apk” na Dysku Google (najnowsza wersja: **v51 / 1.49**, ekran główny 1:1 z przestrzenią: brązowy motyw, maskotka Guardian, karty 2×2, tip Gate 0, dock bez podpisów).
2. Zainstaluj jako **aktualizację poprzedniej wersji, bez odinstalowania** — dane, konfiguracja, dock i łańcuch receiptów zostają na miejscu. Migracje bazy dokładają tabele, nie kasują stanu.
3. Po pierwszym uruchomieniu apka działa lokalnie: backend jest w środku APK, więc Proof, receipti i większość modułów nie potrzebują sieci ani osobnego serwera.

> Runtime i wygląd v50 na fizycznym telefonie właściciela (Galaxy A56) mają status UNKNOWN do jego testu instalacji. v50 to maksymalny fix bez nowych funkcji: typecheck 2039→0 błędów, atomowa trwałość bazy (mutex+SHA-256+fallback kopii), fail-closed backendu poza loopback, scrub danych właściciela z pakietu. Komunikat MCP przy braku DNS Tailscale i kredyt Docker UNKNOWN z v49 bez zmian. Build, podpis apksigner (v1/v2/v3) i testy lokalne przeszły — to dowód buildu, nie dowód z urządzenia.

## Pierwszy receipt w 3 krokach

1. Wejdź w **Proof / Receipti** i utwórz receipt testowy.
2. Apka liczy hash, podpisuje go kluczem Ed25519 i dokłada do łańcucha z Merkle.
3. Otwórz receipt i kliknij weryfikację — wynik ma być **PASS**. Zmiana choćby jednego bajtu daje FAIL: tak działa dowód.

## Pierwsza bramka

Gdy agent chce wykonać mutację (np. podpinkę albo zapis), pokazuje kartę **Gate 0**: „Czy zatwierdzasz?” z przyciskami Zatwierdzam / Odrzucam. Odrzucenie = stop i receipt odrzucenia. Zatwierdzenie = wykonanie krok po kroku z postępem i receiptem na końcu.

## Co dalej

- **Tryby główne** — ustaw ekran startowy pod siebie (1 Agent / 2 Code Dev / 3 AI Czat).
- **Podpinki** — podepnij GitHuba, MCP albo Docker Sandbox na klik.
- **Hub testowy** — uruchom „Testuj wszystko” i zobacz uczciwy stan funkcji na swoim urządzeniu.`,
  },
  {
    id: "tryby-glowne",
    group: "Start",
    title: "Tryby główne i układy",
    status: "WORKING",
    body: `## Trzy tryby główne

Ekran główny przełączasz szybkim przełącznikiem 1/2/3 u góry albo w Ustawienia → Look & Feel. Wybór jest trwały i niezależny od motywu.

| Tryb | Co pokazuje | Dla kogo |
|---|---|---|
| 1 Agent | Karta OSA i lista modułów | Codzienna praca z agentem i modułami |
| 2 Code Dev | CodeSpace | Kod, sandbox, worker |
| 3 AI Czat | Czat główny jak przestrzeń („Message OSA…”) | Rozmowa z agentem |

## Układy ekranu A/B/C/D

- **A Claude** — układ czatu jak Claude, 4 ikony.
- **B Muse dock** — dolny dock jak Muse, 5 ikon.
- **C OSA Premium** — własny układ OSA Premium Dark.
- **D Android Pulpit** — launcher z ikonami modułów i normalną tapetą (domyślny od v21).

## Dock i nawigacja

Dolny dock jest **edytowalny**: 3–6 modułów z listy (m.in. Czat, Przestrzenie, Pomysły, Aktualności, Zadania, Agent, Skills), kolejność i etykiety ustawiasz sam, jest reset do domyślnych. Badge na docku to tylko prawdziwe liczniki — nowe pomysły i nieprzeczytane aktualności; zero = brak badge'a.

Status: WORKING wg testów (home-modes, layout). Wygląd na konkretnym urządzeniu może się różnić — UNKNOWN do testu właściciela.`,
  },
  {
    id: "proof-receipti",
    group: "Proof",
    title: "Proof i receipti",
    status: "WORKING",
    body: `## Czym jest receipt

Receipt to **dowód wykonania**: zapis tego, co agent zrobił, z hashem treści i podpisem **Ed25519**. Receipti łączą się w **łańcuch** (każdy wskazuje poprzedni) i drzewo **Merkle**, więc podmiana historii wychodzi przy weryfikacji. Opcjonalnie root łańcucha kotwiczy się na **Solana Devnet** — publiczny znacznik czasu poza telefonem.

## Co umie moduł Proof

- Tworzenie i pieczętowanie receiptów po akcjach agenta i bramkach.
- Weryfikacja PASS/FAIL każdego receiptu i całego łańcucha.
- **Mission Replay** — odtworzenie przebiegu misji krok po kroku z receiptów.
- Anchor Solana Devnet (RPC natywnym transportem apki; brak środków pokazuje się uczciwie jako NOT FUNDED dopiero po odczycie salda).
- Eksport i import stanu apki — import z bramką zastąpienia łańcucha receiptów, żeby nie nadpisać historii przypadkiem.

## Jak czytać statusy

| Status | Znaczenie |
|---|---|
| WORKING | Potwierdzone testami (receipti, hash-chain, Merkle, weryfikacja) |
| UNKNOWN | Anchor z fizycznego telefonu właściciela — bez dowodu z urządzenia |
| GATED | Funkcje za zgodą, sekretem albo bramką człowieka |

> Receipt nie mówi „agent miał rację”. Receipt mówi: „to się wydarzyło, w tej kolejności, i ten człowiek to zatwierdził”. Ocena należy do Ciebie.`,
  },
  {
    id: "bramka-czlowieka",
    group: "Proof",
    title: "Bramka człowieka: Gate 0 i Komenda 0",
    status: "WORKING",
    body: `## Zasada

**Zero samo-autoryzacji.** Agent proponuje, człowiek zatwierdza. Każda mutacja — podpinka, zapis, wysyłka, uruchomienie skilla — przechodzi przez bramkę. Eskalacja uprawnień bez zgody to BLOCKED.

## Gate 0 — karta zgody

- Agent pokazuje kartę: co chce zrobić, na czym, z jakim skutkiem.
- **Zatwierdzam** — wykonanie krok po kroku z postępem w czacie i receiptem Ed25519 na końcu.
- **Odrzucam** — stop, receipt odrzucenia, zero wykonania i zero kosztów.
- Karta ma termin ważności (przy podpinkach 10 minut); po czasie trzeba zacząć od nowa.

## Komenda 0 — Twój STOP

Komenda 0 to twardy stop właściciela: zatrzymuje agenta, sesję sandboxa i bieżące wykonanie. Działa m.in. w Guardianie, Skill Engine, Widget Engine i przy sesjach Docker Sandbox. STOP nie pyta agenta o zdanie.

## Gdzie bramka występuje

- Podpinki Connect Gate (zatwierdzenie podpinki X).
- Skill Engine RUN i import manifestów (importowany skill jest nieaktywny i nie dziedziczy uprawnień).
- Network Gate: propose → bramka człowieka → commit → receipt.
- Pomysły: zmiana statusu, edycja i usunięcie za Gate 0.
- MCP: wywołania narzędzi bramką człowieka.

Status: WORKING wg testów modułów. Bramka działa lokalnie w apce, także offline.`,
  },
  {
    id: "czat-agenta",
    group: "Proof",
    title: "Czat agenta",
    status: "WORKING",
    body: `## Co to jest

Czat z agentem OSA z **Human Gate**: agent odpowiada, proponuje akcje i wykonuje je dopiero po Twojej zgodzie. Composer „Message OSA…”, fleet agentów, limit dziś, główny + poboczne wątki z pinezką. Answer Harness pokazuje prawdziwy przebieg pracy (trace) i bogate bloki odpowiedzi zamiast samego tekstu.

## Tryb offline

Bez sieci i bez API czat odpowiada lokalnie ze stanu bazy jako **[OFFLINE/LOCAL]** — uczciwie oznaczone, bez udawania połączenia. Dane czatu i ustawień przeżywają restart apki (SQLite + IndexedDB + natywne Preferences).

## Czego czat nie robi

- Nie wykonuje mutacji bez Gate 0.
- Nie pokazuje fikcyjnego ONLINE — status połączenia ma źródło i czas, brak połączenia to OFFLINE/STALE/UNKNOWN.
- Czat chmurowy Guardiana bez podpiętego agenta/modelu jest **BLOCKED** — apka mówi to wprost zamiast symulować odpowiedzi.

Status: WORKING (czat lokalny i bramka); czat chmurowy bez agenta BLOCKED wg audytu hubu.`,
  },
  {
    id: "podpinki-connect-gate",
    group: "Podpinki",
    title: "Podpinki (Connect Gate)",
    status: "GATED",
    body: `## Co to jest

Ekran **Podpinki** to bramka podłączania usług na klik: 11 kart — GitHub, Google, Instagram/Facebook (tylko ręczna publikacja), ElevenLabs/Eve, Shopify, MCP NeurOSA, MCP Gate, CodeSpace worker, Solana Devnet, webhooki/pluginy i Docker Sandbox. Każda karta pokazuje status ze **źródłem i czasem** sprawdzenia.

## Jak działa podpinka

1. Klikasz **„Polecenie dla agenta”** na karcie — apka kopiuje ludzkie polecenie po polsku (zero surowego JSON i zero sekretów) i przełącza na czat agenta z wpisanym poleceniem.
2. Agent odpowiada kartą **Gate 0**: „Czy zatwierdzasz podpinkę X?” — Zatwierdzam / Odrzucam (10 minut na decyzję).
3. Po zgodzie agent wykonuje kroki z postępem w czacie: przygotowanie sesji, pieczętowanie kluczy receiptem Ed25519, test połączenia.
4. Status **POŁĄCZONE** pojawia się tylko po prawdziwym sygnale albo odpowiedzi 2xx usługi. Bez dowodu karta pokazuje GATED albo UNKNOWN z powodem — nigdy fikcyjne połączenie.

## QR i kreator

Kreator prowadzi laika krok po kroku: QR albo login, test, receipt podpinki. Generator QR działa lokalnie (kod ważny 10 minut, token poza kodem QR). Surowy JSON parowania jest schowany w sekcji „dla deva” za potwierdzeniem.

> Status: mechanizm podpinek WORKING wg testów (connect-gate, connect-agent). Żywy OAuth i deploy generatora QR są GATED za zgodą właściciela. Publikacja na Instagramie/Facebooku zawsze ręczna — apka nic nie publikuje sama.`,
  },
  {
    id: "docker-sandbox-codespace",
    group: "Podpinki",
    title: "Docker Sandbox i CodeSpace",
    status: "GATED",
    body: `## CodeSpace

Mini IDE z 11 zakładkami, Proof Engine, Pre-PR Gate i checkpointami. Routing Engine i Cost Control pilnują kosztów (domyślnie 0 EUR), Provider Hub trzyma adaptery sandboxów za zgodą per dostawca. Od v39 domyślny backend Mini IDE to **Docker Sandbox** (samo-spięcie, jeden klik „Podłącz”, zero pól adres/token w głównym przepływie); worker PC przez Tailscale jest tylko opcją zaawansowaną (połączenie UNKNOWN do testu). Zadanie kodowe idzie przez coding framework: Skill Engine S05 → Answer Harness → Gate 0 → exec w sandboxie → receipt. Internet agenta działa tylko przez bramkę sieciową z allowlistą domen dev (github.com, api.github.com, registry.npmjs.org, docs.docker.com…), receiptem każdego wywołania i Komendą 0.

## Docker Sandbox

Karta Docker Sandbox w Podpinkach i widok **Sandbox 1:1** jak panel Docker Sandboxes:

- Status sesji (Running/Paused/Stopped) ze źródłem i czasem — wyłącznie z odpowiedzi API.
- Specyfikacja i koszt tylko z API; brak pola w odpowiedzi = UNKNOWN, apka nic nie zgaduje.
- Licznik „stops in”, kredyt widoczny w panelu (zużycie UNKNOWN, dopóki API go nie zwróci).
- Pause/Delete/Start prawdziwym API za bramką, zakładki Terminal/SSH/Ports (dane z API albo GATED z powodem).
- Exec z **receiptem**: hash, kod wyjścia i czas wykonania; sekrety redagowane w logach.
- **Komenda 0** zatrzymuje sesję od razu.

## Warunek startu

Prawdziwe połączenie wymaga wklejenia **PAT wyłącznie w aplikacji** (nigdy w czacie) i testu 2xx. Bez tokenu widok jest GATED z jednym klikiem „Podłącz” i nie pokazuje żadnego fikcyjnego Running. Lokalny Docker CLI w APK jest niedostępny — droga live prowadzi przez Docker Sandbox API (GATED do PAT).

Status: widok i przepływ WORKING wg testów na mocku transportu; prawdziwe połączenie GATED do PAT + 2xx.`,
  },
  {
    id: "parowanie-mcp-qr",
    group: "Podpinki",
    title: "Parowanie MCP kodem QR",
    status: "WORKING",
    body: `## Co to jest

Parowanie MCP łączy apkę z serwerem narzędzi MCP kodem QR — kreator prostym polskim, deep link \`osaproof://pair\`, skanowanie kamerą. Token parowania jest szyfrowany (RSA-OAEP-256) i nie wędruje po czatach ani notatnikach.

## Przebieg

1. Na komputerze albo serwerze generujesz kod QR parowania.
2. W apce otwierasz kreator parowania i skanujesz kod.
3. Apka pokazuje, co dokładnie parujesz, i pyta o zgodę.
4. Po sparowaniu wywołania narzędzi MCP przechodzą **bramką człowieka** — agent nie woła narzędzi po cichu.

Parowanie udowodniono live na telefonie właściciela (E2E, 6 narzędzi). Katalog integracji MCP pokazuje status każdej integracji ze źródłem; NeurOSA LIVE przez MCP jest osobną bramką — patrz sekcja NeurOSA.

Status: WORKING (parowanie live PASS); poszczególne integracje mogą być GATED.`,
  },
  {
    id: "skill-engine",
    group: "Moduły",
    title: "Skill Engine S01–S25",
    status: "WORKING",
    body: `## Co to jest

Skill Engine to katalog **25 skilli S01–S25** z manifestami, statusami i executorami lokalnymi — od Voice, Design i Research po Sales, Music i Pixel. Fazy 1–4 domknięte: katalog kompletny, do tego **Composer, Passport, Replay, Genome, Dojo i Marketplace** (lokalny).

## Zasady bezpieczeństwa

- **RUN tylko za bramką** i z receiptem; STOP działa zawsze.
- Import manifestu albo pliku SKILL.md tworzy skill **nieaktywny**, bez dziedziczenia uprawnień — aktywacja to osobna zgoda.
- Runtime fail-closed: limity, izolacja projektów, executor ≠ verifier (wykonawca nie ocenia sam siebie).
- Evidence receipt Ed25519 wiąże wykonanie z artefaktem.
- Płatni i zewnętrzni dostawcy skilli są **GATED** — bez klucza i zgody skill nie wyda ani grosza. Publikacja skillu Ad na Meta jest BLOCKED z zasady: publikuje tylko właściciel, ręcznie.

## Gdzie szukać

Zakładka SKILLS: Library, Inspector, History, Import. Historia wykonań i artefaktów zostaje w apce i przeżywa restart.

Status: WORKING wg testów faz 1–4; dostawcy zewnętrzni GATED, publikacja Meta BLOCKED.`,
  },
  {
    id: "widget-engine",
    group: "Moduły",
    title: "Widget Engine",
    status: "WORKING",
    body: `## Co to jest

Jeden silnik i **10 natywnych widgetów** agentowych (m.in. YARD, TOKYO, PIT STOP, ZERO, DOJO, CAPSULE, CASH GUARD, KARCZMA, BRAIN, PROOF) plus szablon **Dolina Krzemowa** — zamiast dziesięciu osobnych backendów. Wspólny runtime: registry widgetów i agentów, Event Bus, Action Dispatcher, izolacja per projekt/instancja, kolejka offline z późniejszą synchronizacją.

## Zasady

- Każdy widget ma manifest, schemat stanu, akcje i politykę uprawnień.
- Statusy ze źródłem i czasem; brak połączenia = OFFLINE/STALE/UNKNOWN, nigdy fikcyjne ONLINE.
- Akcje widgetów przechodzą Gate 0, Komenda 0 zatrzymuje wykonanie.
- Motywy widgetów idą za motywem apki; ustawienia globalne to jedno źródło prawdy.

> Natywne widgety Androida (Glance/Room) są BLOCKED brakiem toolchainu kotlinc — widgety działają w apce (WebView). Oryginał widgetu Dolina Krzemowa ma status UNKNOWN.

Status: WORKING wg testów silnika; Glance/Room BLOCKED.`,
  },
  {
    id: "pomysly-aktualnosci",
    group: "Moduły",
    title: "Pomysły i Aktualności",
    status: "WORKING",
    body: `## Pomysły

Własne pomysły (tytuł + opis) zapisane trwale w bazie apki. Statusy: **nowy / w toku / odrzucony / zrobiony** — każda zmiana, edycja i usunięcie za Gate 0. Import z kolejki propozycji agentów działa tylko na prawdziwych danych lokalnej bazy; gdy propozycji nie ma, apka pokazuje GATED z powodem zamiast wymyślać kandydatów. Limit pomysłów pending pilnuje kontrakt contentu.

## Aktualności (Feed)

Feed budowany wyłącznie z **prawdziwych zdarzeń apki**: receipti, anchory, kontrakty, PR-y z cache GitHub, dostawy pluginów, weryfikacje, powiadomienia, pomysły i zdarzenia systemowe. Każdy wpis ma źródło i czas, filtry kategorii i szczegóły po kliku. Brak cache albo bundle = status źródła UNKNOWN z powodem; pusta baza = uczciwy pusty stan, zero fikcyjnych newsów.

## Kontrakt contentu

Agent robi Pomysły i Aktualności z prawdziwej pracy, nie z powietrza: edytowalny prompt feedu w ustawieniach globalnych, dedup, cisza bez zdarzeń. Badge w docku liczy tylko prawdziwe nowe pomysły i nieprzeczytane aktualności.

Status: WORKING wg testów; import kolejki GATED bez prawdziwych propozycji, PR-y UNKNOWN bez cache GitHub.`,
  },
  {
    id: "guardian-zakon-karczma",
    group: "Moduły",
    title: "Guardian, Zakon i Karczma",
    status: "WORKING",
    body: `## Guardian

Maskotka właściciela (czarny kaptur, czerwone oczy) jako strażnik apki: tryby **TEACH / GUIDE / EXECUTE / VERIFY / RECOVERY**, komendy 0–9, STOP i Human Gate. Guardian pilnuje, żeby agent nie wykonał mutacji bez zgody, i prowadzi użytkownika po funkcjach. Izolacja tenantów (G08) jest GATED — apka jednoosobowa nie udaje multi-tenanta. Czat chmurowy Guardiana bez podpiętego agenta jest BLOCKED.

## Zakon

**Agent DNA**: 11 postaci z oryginalnymi grafikami, import i eksport bez sekretów. Zakon to tożsamość i role agentów w ekosystemie OSA — kto jest kim i co wolno mu robić.

## Karczma

8 pomieszczeń, CLI Bridge i ciągłość sesji. Statusy sesji pochodzą wyłącznie z runtime — Karczma nie pokazuje fikcyjnych sesji. Żywa sesja CLI w APK ma status UNKNOWN do testu na urządzeniu.

Status: WORKING wg testów modułów; G08 GATED, żywa sesja CLI UNKNOWN.`,
  },
  {
    id: "network-gate",
    group: "Moduły",
    title: "Network Gate",
    status: "WORKING",
    body: `## Co to jest

Network Gate koordynuje agentów w apce: sygnały **GO / WAIT / STOP** per agent, budżety tokenów i kosztów, kill switch globalny i per agent oraz audit log. Koncepcja inspirowana Network-AI (MIT), implementacja własna OSA na lokalnej bazie apki.

## Przepływ

1. Agent **proponuje** akcję (propose) — sama propozycja nic nie wykonuje i nic nie pieczętuje.
2. **Bramka człowieka** zatwierdza albo odrzuca.
3. Po zgodzie następuje **commit** i receipt Ed25519 w łańcuchu OSA Proof.
4. Odrzucenie nie zostawia receiptu ani obciążenia budżetu. Zablokowany commit (kill switch, sygnał STOP, przekroczony budżet) zostaje pending i można go ponowić po zdjęciu blokady.

Budżet 0 znaczy brak limitu; zużycie rośnie tylko po udanym commicie, o estymatę propozycji. Audit log zapisuje propose, approve, reject, commit, kill i blokady budżetowe.

Status: WORKING wg testów (kill switch, WAIT i budżet blokują commit — udowodnione).`,
  },
  {
    id: "motywy-dock-motion",
    group: "Wygląd",
    title: "Motywy, dock i Motion",
    status: "WORKING",
    body: `## Motywy premium

**11 motywów** w Ustawienia → Look & Feel, domyślny **OSA Premium Dark**. Wybór jest trwały (zapisywany w stanie apki, przeżywa aktualizację), jest reset do domyślnego. Motyw zmienia kolory całej apki i widgetów; ustawienia globalne to jedno źródło prawdy — zmiana w jednym miejscu obowiązuje wszędzie.

## Dock

Edytowalny dolny dock: 3–6 modułów, kolejność, etykiety włącz/wyłącz, reset. Działa we wszystkich trybach głównych 1/2/3 i układach A/B/C/D. Konfiguracja użytkownika jest zachowywana przy aktualizacji APK.

## Motion

Animacje pod kontrolą: intensywność (off / subtelne / normalne / pełne), przejścia (fade / slide / scale / brak), ruch docka, composera, maskotki, list i kart oraz **reduced motion** dla osób wrażliwych na ruch.

Status: WORKING wg testów motywów, layoutu i home-modes; wygląd na konkretnym urządzeniu UNKNOWN do testu właściciela.`,
  },
  {
    id: "powiadomienia-webhooki",
    group: "Wygląd",
    title: "Powiadomienia i webhooki",
    status: "WORKING",
    body: `## Powiadomienia w apce

Inbox powiadomień z kategoriami (receipti, bramki, system i inne) oraz dzwonek w hubie. Powiadomienie prowadzi do szczegółów zdarzenia, nie jest martwym klikiem.

## Webhooki i ntfy

Apka wysyła zdarzenia (m.in. receipt zapieczętowany, zakotwiczony, weryfikacja zakończona) na Twój webhook albo kanał ntfy — natywnym transportem apki, z retry (3 próby, backoff) przy błędach sieci i nagłówkami zdarzenia/dostawy/próby. Pluginy mają manifest, log dostaw i ping testowy.

- Status dostawy **WORKING tylko po odpowiedzi 2xx** Twojego endpointu.
- Przykładowy endpoint example.com jest zablokowany z zasady — apka nie udaje dostaw w próżnię.
- Dostawa na prawdziwy endpoint właściciela ma status UNKNOWN do jego testu.

Status: WORKING wg testów na mocku transportu; prawdziwy endpoint UNKNOWN.`,
  },
  {
    id: "trwalosc-offline",
    group: "Dane",
    title: "Trwałość danych i OFFLINE/LOCAL",
    status: "WORKING",
    body: `## Gdzie mieszkają dane

Stan apki trzyma **SQLite w środku APK** z lustrem IndexedDB i natywnymi Preferences. Zapis jest flushowany przy pauzie i zamknięciu, migracje przy aktualizacji dokładają tabele bez utraty danych, a konfiguracja (motyw, dock, tryb główny, token workera) przeżywa upgrade.

## Bez sieci

Bez API i bez sieci apka działa dalej lokalnie: Proof, receipti, bramki, Pomysły, Aktualności z lokalnych zdarzeń i czat oznaczony **[OFFLINE/LOCAL]**. Kolejka offline widgetów synchronizuje się po powrocie połączenia. Brak połączenia nigdy nie jest pokazywany jako ONLINE.

## Eksport i import

Eksport stanu (w tym konfiguracji, pomysłów i znacznika przeczytania feedu) służy jako backup. Import waliduje dane przed zapisem — zła sekcja odrzuca cały import i nic nie zapisuje. Import łańcucha receiptów wymaga osobnej bramki zastąpienia.

Status: WORKING wg testów trwałości (zapis → restart → dane są); trwałość po uboju procesu na fizycznym telefonie UNKNOWN do testu właściciela.`,
  },
  {
    id: "aktualizacje-backup",
    group: "Dane",
    title: "Aktualizacje i backup",
    status: "WORKING",
    body: `## Aktualizacja APK

1. Pobierz nową wersję z folderu „Osa apk” na Dysku Google — każda wersja ma README release'u ze zmianami, testami i hashem.
2. Zainstaluj **jako aktualizację, bez odinstalowania**. Dane, konfiguracja i łańcuch receiptów zostają; migracje dokładają tylko nowe tabele.
3. Po aktualizacji otwórz **Hub testowy** i uruchom „Testuj wszystko” — sondy read-only pokażą stan funkcji na Twoim urządzeniu.

Wersja v37 / 1.35 zmieniła wyłącznie logo aplikacji (wyjątek od czerwonego światła hubu); kod i 174 akcje bez zmian względem v36.

## Backup

- Regularnie eksportuj stan apki (Ustawienia → eksport) i trzymaj kopię poza telefonem.
- Backup tożsamości agentów trzymaj zaszyfrowany i w dwóch miejscach poza urządzeniem.
- Przed importem backupu apka waliduje plik; import łańcucha receiptów wymaga bramki zastąpienia, żeby historia nie zniknęła przypadkiem.

> Odinstalowanie apki kasuje lokalną bazę. Aktualizacja bez odinstalowania jest bezpieczną drogą; backup jest siatką na wypadek zgubienia telefonu.`,
  },
  {
    id: "bezpieczenstwo-sekrety",
    group: "Dane",
    title: "Bezpieczeństwo i sekrety",
    status: "WORKING",
    body: `## Zasady, które apka egzekwuje

- **Klucze i tokeny wklejasz tylko w aplikacji** — nigdy w czacie, nigdy w notatniku. Dotyczy to m.in. PAT Docker Sandbox, tokenu workera CodeSpace i kluczy dostawców.
- Sekrety nie trafiają do receiptów, logów ani eksportów bez szyfrowania; logi exec redagują sekrety.
- Mutacje wymagają właściciela i Gate 0; importowane skille i manifesty startują nieaktywne, bez dziedziczenia uprawnień.
- Status połączenia zawsze ma źródło i czas. Brak dowodu = GATED albo UNKNOWN, nigdy fikcyjne POŁĄCZONE.
- Publikacja na Instagramie i Facebooku jest zawsze ręczna — apka nie ma automatyzacji Meta i nic nie publikuje sama.

## Czego apka nie obiecuje

- Żywy OAuth podpinek jest GATED — do czasu domknięcia apka nie twierdzi, że logowanie działa.
- Izolacja tenantów Guardiana (G08) jest GATED; apka jest jednoosobowa.
- Dokumentacja i statusy WORKING z testów lokalnych nie są dowodem z Twojego urządzenia — od tego jest Hub testowy.

> Jeśli coś prosi Cię o wklejenie klucza poza aplikacją, to nie jest OSA Proof. Zatrzymaj się i sprawdź źródło.`,
  },
  {
    id: "hub-testowy",
    group: "Status",
    title: "Hub testowy i czerwone światło",
    status: "BLOCKED",
    body: `## Po co hub

Hub testowy mówi wprost: **co wprowadzaliśmy od v1 do v41 i co faktycznie działa** wg dowodu — testu lokalnego, sondy w apce albo urządzenia. GATED nie udaje PASS, UNKNOWN nie udaje WORKING.

## Stan bieżący (v51 + desktop 0.1.1): 76 funkcji — 56 WORKING / 9 GATED / 2 BLOCKED / 9 UNKNOWN

## Audyt 68 funkcji — historyczny (v41, 26.12.2026; audyt bazowy v36: 60 funkcji 37/8/4/11)

| Status | Ile | Znaczenie |
|---|---|---|
| WORKING | 41 | Potwierdzone testami |
| GATED | 9 | Za bramką, zgodą albo sekretem (m.in. OAuth live, NeurOSA LIVE, Docker PAT/live) |
| BLOCKED | 3 | Brak warunku (czat chmurowy bez agenta, publikacja Meta — zakaz, widgety Glance/Room bez kotlinc) |
| UNKNOWN | 11 | Brak dowodu z urządzenia (m.in. runtime na S22, worker PC, webhook endpoint, anchor z telefonu) |

## Czerwone światło

20 z 76 funkcji nie ma statusu WORKING, więc obowiązuje **STOP dla nowych funkcji** do czasu domknięcia braków. v39 to tylko naprawy i środowisko testerskie (tester-env, domyślny backend Docker Sandbox, coding framework, bramka sieciowa agenta) — czerwone światło zostaje.

## Testuj wszystko

W hubie: filtry statusów, lista braków z powodami, „Uruchom test” per funkcja i **„Testuj wszystko”** — sondy read-only akcji apki, zero mutacji i zero wysyłek, wynik PASS/FAIL/GATED/BLOCKED/UNKNOWN z dowodem, czasem i milisekundami. Wiersz GATED nie zamienia się w PASS bez prawdziwego sygnału połączenia.

Wejścia: pulpit D ikona „Hub testowy” oraz hub Agent na górze listy modułów.`,
  },
  {
    id: "neurosa",
    group: "Status",
    title: "NeurOSA — pamięć agentów",
    status: "GATED",
    body: `## Co to jest

NeurOSA to **wspólna pamięć agentów** ekosystemu OSA, dostępna przez MCP: remember za bramką, recall z dowodem, receipt z każdej operacji pamięci. Przepływ kontrakt → executor → NeurOSA → receipt → anchor Solana Devnet zweryfikowano end-to-end poza apką.

## Status w aplikacji mobilnej

- Karta **MCP NeurOSA** jest w Podpinkach; parowanie i bramka działają jak przy innych podpinkach.
- **NeurOSA LIVE w apce jest GATED** — do czasu domknięcia integracji apka nie twierdzi, że pamięć jest podpięta na żywo.
- Rdzeń NeurOSA ma zejść z hostingu w chmurze na własny sprzęt właściciela; do tego czasu status integracji mobilnej pozostaje GATED, a nie WORKING.

> Pamięć agenta bez dowodu to plotka. Dlatego remember przechodzi bramkę, a recall pokazuje źródło i receipt.`,
  },
  {
    id: "reference-akcje",
    group: "Status",
    title: "Reference: 286 akcji i statusy",
    status: "REFERENCE",
    body: `## Liczby stanu v51 / 1.49

| Pozycja | Wartość |
|---|---|
| Wersja APK | v51 / 1.49 (versionCode 51) |
| Pakiet | \`dev.osatechgpt.osaproof\` |
| Akcje embedded | 286 (176/176 nazw przestrzeni) |
| Skill Engine | S01–S25 komplet |
| Widgety | 10 + szablon Dolina Krzemowa |
| Motywy / układy | 11 motywów, układy A/B/C/D, tryby 1/2/3 |
| Audyt hubu | 76 funkcji: 56 WORKING / 9 GATED / 2 BLOCKED / 9 UNKNOWN |
| Suite'y testowe | tester-env v39: wszystkie suite'y + smoke + probe bundla (raport JSON+MD) |

## Słownik statusów

- **WORKING** — potwierdzone testami albo live; dowód istnieje.
- **GATED** — działa mechanizm, ale funkcja czeka na zgodę, sekret albo bramkę (np. OAuth live, Docker PAT, NeurOSA LIVE).
- **BLOCKED** — brak warunku technicznego albo zakaz właściciela (np. publikacja Meta, Docker CLI w APK).
- **UNKNOWN** — brak dowodu z urządzenia; apka nie zgaduje (np. runtime v41 na S22).

## Historia wersji w skrócie

- v1–v7: fundament, backend w APK, parowanie MCP QR live.
- v8–v11: Guardian i Zakon.
- v12–v15: CodeSpace i Karczma.
- v16–v19: Framework, Docs offline, Solana Devnet, pluginy.
- v20–v24: motywy premium, układy, Network Gate, webhooki, Motion.
- v25–v28: Skill Engine Fazy 1–4, katalog S01–S25 komplet.
- v29–v31: Widget Engine, Pomysły/Aktualności, kontrakt contentu, trwałość OFFLINE/LOCAL.
- v32–v35: Podpinki Connect Gate, Docker Sandbox, widok Sandbox 1:1, Gate 0 w czacie.
- v36: Hub testowy i czerwone światło. v37: tylko nowe logo. v38: dokumentacja mobilna. v39: naprawy — tester-env, Mini IDE domyślnie Docker Sandbox (zero pól technicznych), coding framework S05→Harness→Gate 0→exec→receipt, bramka sieciowa agenta (allowlista dev, Komenda 0). v40: mapa funkcji i fale wdrażania (preset Release 1 PH, reszta schowana na update\u2019y), kącik contentowo-workflow (brief→opublikowane ręcznie, checklista, paczka manual-only), dodatki self-hosted z ryzykiem przed instalacją. v41: Workspace Loops — CodeSpace przebudowane na Workspace (Loops/Context/Skills, prawdziwe metryki, skill .md, czat z chipem kontekstu za Gate 0), Mini IDE jako legacy. v42: pulpit główny jak Muse + łatwiejsza wpinka. v43: OSA IDE + SDK (8 akcji, E2E 5 kroków, pakiet osa-proof-sdk v0.1.0, IDE Context z diffem, CLI osa) + parytet przestrzeni 176/176 nazw (75 akcje P1/P2/aliasy, eksport receiptu osa-proof-receipt.v0, fale: S1 SDK core/I1 edytor Context/CLI z dowodu w łańcuchu, S2 klient HTTP+Gate/S3 publikacja npm/I2 terminal+git/I3 panel agenta GATED). v44–v47: layout 1:1/dock (suite, werdykt wizualny na A56). v48: naprawa mostu natywnego native-bridge.js. v49: MCP błąd DNS Tailscale po polsku z krokami i Ponów test, Docker Sandbox bez kwoty kredytu (UNKNOWN), konsolidacja kodu. v50: maksymalny fix — typecheck 2039→0, atomowa persystencja z walidacją kopii, fail-closed backendu, scrub pakietu, zero nowych funkcji.`,
  },
  {
    id: "faq",
    group: "Status",
    title: "FAQ i rozwiązywanie problemów",
    status: "REFERENCE",
    body: `## Apka pokazuje GATED przy podpince. Co robić?

To znaczy, że brakuje dowodu połączenia: zgody Gate 0, sekretu wklejonego w apce albo odpowiedzi 2xx usługi. Kliknij „Polecenie dla agenta”, zatwierdź kartę Gate 0 i poczekaj na test połączenia. Jeśli usługa nie odpowiada, karta pokaże powód — apka nie zmieni statusu na POŁĄCZONE bez dowodu.

## Czy aktualizacja skasuje moje dane?

Nie, jeśli instalujesz jako aktualizację bez odinstalowania. Dane, konfiguracja i łańcuch receiptów zostają, migracje dokładają tabele. Odinstalowanie kasuje lokalną bazę — przed nim zrób eksport stanu.

## Dlaczego hub pokazuje czerwone światło?

Bo 20 z 76 funkcji nie ma statusu WORKING (9 GATED, 2 BLOCKED, 9 UNKNOWN). Czerwone światło to STOP dla nowych funkcji do czasu domknięcia braków — uczciwy stan zamiast dokładania kolejnych modułów na niepewny fundament.

## Czat odpowiada [OFFLINE/LOCAL]. Czy coś się zepsuło?

Nie. Bez sieci albo API czat działa lokalnie ze stanu bazy i oznacza to wprost. Po powrocie połączenia status zmieni się na podstawie prawdziwego sygnału, z źródłem i czasem.

## Gdzie wkleić klucz albo token?

Tylko w aplikacji, w polu do tego przeznaczonym (np. PAT w karcie Docker Sandbox). Nigdy w czacie, mailu ani notatniku. Jeśli ktoś prosi o klucz poza apką, to nie jest OSA Proof.

## Receipt ma FAIL przy weryfikacji. Co to znaczy?

Treść albo łańcuch zostały zmienione po zapieczętowaniu, albo dane są uszkodzone. Nie nadpisuj historii importem bez backupu — najpierw wyeksportuj obecny stan i sprawdź Mission Replay, który krok się rozjeżdża.`,
  },
];
