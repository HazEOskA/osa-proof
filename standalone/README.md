# OSA Proof — standalone (APK + własny backend)

Cała przestrzeń OSA Proof poza runtime Muse: ten sam klient 1:1
(czat, CLI Agent, Code, ustawienia, Replay, graf dowodów, workflowy,
Termux, MCP, maskotka, rejestr kontraktu) jako APK (Capacitor) oraz
ten sam backend — 69 akcji, SQLite, migracje Drizzle z eksportu.

## Architektura

- `client/` — źródła UI z eksportu przestrzeni, bez zmian funkcjonalnych.
  Jedyny dodatek: ekran konfiguracji endpointu backendu (APK) i przycisk ⚙.
- `shim/space-sdk/` — własna warstwa zastępująca `@hatch/space-sdk`
  (client RPC, fields, defineAction/Ctx/privileged). Zero kodu runtime Muse.
- `server/src/` — akcje, schemat i privileged Termux z eksportu 1:1.
- `server/index.ts` — host HTTP (Bun): dispatch 69 akcji z walidacją zod,
  SQLite + migracje z `drizzle/`, bloby lokalnie, privileged server-side,
  inference/media przez endpointy OpenAI-compatible z env.
- `android/` — projekt Capacitor, `dev.osatechgpt.osaproof`.

Sekrety (klucz podpisujący w bazie, klucz SSH panelu Termux, tokeny MCP
i providerów) żyją wyłącznie na serwerze. W APK jest tylko adres
backendu i token dostępu do niego, wpisane przez właściciela.

## Backend

```bash
bun install
OSA_API_TOKEN=<długi-losowy-token> PORT=8787 bun run server/index.ts
# opcjonalnie:
# OSA_INFERENCE_BASE_URL / OSA_INFERENCE_MODEL / OSA_INFERENCE_API_KEY
# OSA_IMAGE_BASE_URL / OSA_IMAGE_MODEL / OSA_IMAGE_API_KEY
# HOST=0.0.0.0 tylko za HTTPS/tailscale; domyślnie 127.0.0.1
```

Smoke test:

```bash
OSA_SMOKE_URL=http://127.0.0.1:8787 OSA_API_TOKEN=... bun scripts/smoke.ts
```

Dane: `data/osa-proof.db` + `data/blobs/` (albo `OSA_DATA_DIR`).
Import stanu z przestrzeni: akcje `exportState`/`importState` w UI.

## APK (debug)

Wymaga JDK 17 + Android SDK 35:

```bash
export JAVA_HOME=/path/to/jdk-17
export ANDROID_HOME=/path/to/android-sdk
./scripts/build-apk.sh
# wynik: android/app/build/outputs/apk/debug/app-debug.apk
```

Sandbox bez egressu Javy (Sentinel): zależności Maven dociąga curl do
lokalnego repo file://, Gradle buduje offline:

```bash
OSA_MAVEN_LOCAL=$HOME/workspace/tools/maven-local ./scripts/build-apk.sh
```

Po instalacji APK pyta o adres backendu i token (ekran startowy,
potem przycisk ⚙). Backend musi być osiągalny z telefonu po HTTPS
(np. Tailscale Serve / tunel) — cleartext jest wyłączony.

## Status uczciwie

- WORKING: build klienta Vite poza Muse, backend 69 akcji, receipt +
  weryfikacja, Replay, rejestr, czat/Code/Termux-status (smoke PASS).
- GATED: podpis release i sklep (debug APK instaluje się ręcznie),
  wbudowany model i generowanie grafik wymagają endpointów z env,
  privileged Termux wymaga proxy Tailscale po stronie serwera.

## Logowanie social (GitHub / Google) — bez tokenu w APK

APK pokazuje ekran logowania; użytkownik loguje się w przeglądarce
systemowej, backend wymienia kod OAuth na sesję (PKCE polling, sesja
30 dni, hash w SQLite, rotacja przez `/auth/refresh`, wylogowanie
kasuje sesję). `OSA_API_TOKEN` zostaje wyłącznie jako awaryjny token
admina po stronie serwera (ustawienia zaawansowane w APK).

Role: `owner` = pełny dostęp; `member` = read-only (allowlista akcji
odczytu w `server/auth.ts`, m.in. Replay, rejestr, receipti; zapisy,
Termux, MCP, sekrety i export/import tylko właściciel). Właściciel:
`OSA_OWNER_GITHUB_LOGINS=<twoj-login-github> i/lub `OSA_OWNER_EMAILS=...`;
bez tego pierwsze logowanie social zostaje właścicielem
(`OSA_OWNER_BOOTSTRAP=0` wyłącza).

### Rejestracja aplikacji OAuth (jednorazowo, ręka właściciela)

GitHub (zalecane): github.com → Settings → Developer settings →
OAuth Apps → New OAuth App:
- Application name: `OSA Proof`
- Homepage URL: `https://<twoj-host>.ts.net:8788`
- Authorization callback URL:
  `https://<twoj-host>.ts.net:8788/auth/github/callback`
- Po utworzeniu: Generate a new client secret. Client ID i secret
  wpisać **tylko** w env backendu na S22:
  `OSA_GITHUB_CLIENT_ID=...`, `OSA_GITHUB_CLIENT_SECRET=...`,
  `OSA_PUBLIC_BASE_URL=https://<twoj-host>.ts.net:8788`,
  `OSA_OWNER_GITHUB_LOGINS=<twoj-login-github> restart backendu.

Google (opcjonalnie): console.cloud.google.com → APIs & Services →
Credentials → Create OAuth client ID (Web application), redirect URI:
`https://<twoj-host>.ts.net:8788/auth/google/callback`; env:
`OSA_GOOGLE_CLIENT_ID`, `OSA_GOOGLE_CLIENT_SECRET`,
`OSA_OWNER_EMAILS=<twój gmail>`.

Backend Node/Termux: `bun scripts/build-backend-node.ts` buduje
`dist-backend-node.mjs`; na S22 uruchamiaj z `OSA_ROOT` wskazującym
katalog z `drizzle/` i danymi.

## APK v4 — backend wbudowany (1:1 na klik)

Od v4 (versionCode 3) APK nie wymaga osobnego serwera: te same 69 akcji
biegną lokalnie w WebView aplikacji (`client/src/embedded/runtime.ts`),
SQLite (sql.js/WASM) + Drizzle, migracje z `drizzle/`, baza i bloby
trwałe w IndexedDB urządzenia. Instalujesz, klikasz, działa jak
przestrzeń — zero adresu backendu, zero tokenu, zero Termuxa.
Właściciel wchodzi od razu lokalnie (pełny dostęp na własnym urządzeniu).

- OFFLINE (49 akcji): receipti/weryfikacja/rejestr/replay/maskotki/czat
  CRUD/ustawienia/Code/integracje/pluginy/powiadomienia/export-import.
- GATED w trybie wbudowanym: panel Termux SSH (privileged wymaga proxy
  Tailscale backendu zdalnego), generowanie grafik, wbudowany model bez
  skonfigurowanego endpointu inference.
- Sieciowe przez fetch urządzenia (gdy jest sieć): MCP, anchor Solana
  Devnet, GitHub API, agenty fleet openai/webhook; offline prawdziwy
  błąd/UNKNOWN, nigdy udawany PASS.
- Import danych z przestrzeni/backendu: akcje `exportState`/`importState`
  w UI (JSON), tak jak wcześniej.
- Tryb zdalny (backend S22 + social login GitHub/Google, role
  owner/member read-only) zostaje jako opcja:
  `localStorage osa-proof-mode=remote`.

Test runtime wbudowanego poza WebView: `bun scripts/test-embedded.ts`
(akcje na sql.js, migracje, receipt+verify, rejestr, replay, GATED
Termux, persistencja bajtów SQLite).

## Parowanie kodem QR (APK v7, versionCode 7)

Łączenie telefonu z bazą na własnym komputerze bez przepisywania
tokenów. Kreator w aplikacji (MCP → „Połącz z komputerem”) mówi
prostym polskim: **1. Otwórz to na komputerze, 2. Zeskanuj kod QR
telefonem, 3. Gotowe — połączone.**

Na komputerze z bazą uruchom stronę parowania (backend standalone
serwuje ją pod `/pair`, albo osobny lekki proces):

```bash
OSA_PAIR_MCP_URL=https://twoj-komputer.tailXXXX.ts.net/mcp \
OSA_PAIR_TOKEN=<token bazy> \
OSA_PAIR_PUBLIC_URL=https://twoj-komputer.tailXXXX.ts.net \
bun scripts/pair-computer.ts
# otwórz http://127.0.0.1:8790/pair i kliknij „Pokaż kod QR”
```

Telefon musi dotrzeć do `OSA_PAIR_PUBLIC_URL` i `OSA_PAIR_MCP_URL`
(np. Tailscale Funnel). Strona i generowanie kodu działają tylko
z tego komputera (localhost).

Bezpieczeństwo: w kodzie QR jest tylko adres bazy, adres zgłoszenia
i jednorazowy kod ważny 10 minut — **tokenu w QR nie ma**. Po
zeskanowaniu telefon generuje jednorazową parę RSA-OAEP-256, wysyła
klucz publiczny z kodem na komputer, komputer odsyła token
zaszyfrowany tym kluczem, telefon odszyfrowuje go u siebie, sprawdza
bazę prawdziwym `initialize` + `tools/list` i dopiero po sukcesie
zapisuje adres i token (akcja `pairMcpFromQr`, 70. akcja). Kod jest
jednorazowy (po użyciu albo 5 błędnych próbach znika), klucz
prywatny nigdy nie opuszcza telefonu.

Skan: w kreatorze (kamera + BarcodeDetector, jeśli WebView wspiera),
zwykłym aparatem telefonu (link `osaproof://pair` otwiera aplikację
i kończy parowanie sam) albo wklejeniem linku. Dotychczasowe
parowanie agentowe/ręczne zostało jako „Inny sposób połączenia
(zaawansowane)”.

Test na mocku komputera i bazy: `bun scripts/test-pair-qr.ts`
(6 PASS: strona 3 kroków, QR bez tokenu, parowanie end-to-end,
ponowne użycie kodu odrzucone, zły kod odrzucony, claim bez kodu
bez szyfrogramu).


## OSA Guardian Mobile v1

Kontekstowy asystent w APK: TEACH/GUIDE offline, EXECUTE tylko przez istniejącą akcję `createReceipt` za Human Gate, VERIFY/RECOVERY i komendy 0–9. Dokumentacja: `docs/guardian/OSA_GUARDIAN_IMPLEMENTATION_v1.0.md`; testy: `bun run test:guardian`.

## Network Gate (APK v22, versionCode 22 / 1.20)

Koordynacja agentów w apce: sygnalizacja GO/WAIT/STOP per agent, budżety
tokenów/kosztów per agent i globalny (0 = bez limitu), kill switch
(globalny STOP blokuje commity), przepływ propose → bramka człowieka →
commit → receipt Ed25519 w istniejącym łańcuchu OSA Proof, audit log
(propose/approve/reject/commit/kill/budget-block). Propose bez bramki
nie commituje; odrzucenie nie pieczętuje receiptu. Wejście: ikona
Network Gate na pulpicie D + hub (sekcja Agent). Akcje ng* (120 akcji
razem), migracja `0012_network_gate.sql` (tabele ng_agents/ng_proposals/
ng_audit), export/import stanu obejmuje ng_*.

Koncepcja inspirowana Network-AI (MIT, autor: Jovan Marinovic,
github.com/Jovancoding/Network-AI) — implementacja w 100% własna OSA,
bez kopiowania kodu upstream. Test: `bun scripts/test-network-gate.ts`.

## Pomysły + Aktualności (APK v30, versionCode 30 / 1.28)

Sekcje jak dolne sekcje Muse, koniec GATED atrapy Pomysłów z v29.
Pomysły: własne (tytuł/opis) trwałe w embedded SQLite (tabela `ideas`,
migracja `0014_ideas_feed.sql`), statusy nowy/w toku/odrzucony/zrobiony,
mutacje za Gate 0 (confirm w apce + `gateApproved=true`), import z
lokalnej kolejki propozycji (`ng_proposals` pending + `fw_queue` queued,
dedup `sourceRef`) tylko z prawdziwych danych — brak propozycji = GATED
z powodem, findings Researcherów nie są wymyślane. Eksport/import razem
z konfiguracją (sekcja `ideasFeed`).
Aktualności (Feed): wpisy wyłącznie z prawdziwych zdarzeń embedded
(receipti, anchory, rejestr kontraktu, PR-y z cache GitHub, pluginy,
weryfikacje, powiadomienia, pomysły, system), źródło+czas per wpis,
filtry kategorii, klik = szczegóły/receipt/pomysł/link, status źródeł
UNKNOWN z powodem, pusta baza = uczciwy pusty stan. Dock:
Czat/Przestrzenie/Pomysły/Zadania/Agent, Aktualności konfigurowalne
w docku (moduł `feed`) + profil agenta/pulpit D; badge tylko prawdziwe
liczniki (nowe pomysły, nieprzeczytane aktualności). Akcje
`ideasList/ideasCreate/ideasUpdate/ideasDelete/ideasImportQueue/
feedList/feedMarkRead/ideasFeedBadges` (150 akcji razem),
`server/src/ideasFeed.ts`, klient `client/src/IdeasFeed.tsx`.
Test: `bun scripts/test-ideas-feed-v30.ts` (12 PASS).

## OSA IDE + SDK + parytet przestrzeni (APK v43, versionCode 43 / 1.41)

Port modułu IDE+SDK z przestrzeni osa-proof (E2E prod PASS 5/5) oraz
domknięcie luk parytetu (przestrzeń 176 akcji, standalone v42 202,
wspólne 93; nadwyżka APK fw*/Karczma/Docker zachowana). Razem
**285 akcji embedded** (176/176 nazw przestrzeni), pakiet `dev.osatechgpt.osaproof`, podpis debug
jak v42, bez nowej migracji (magazyny v43 w `settings`, upgrade bez
utraty danych/konfiguracji/podpinek).

- IDE+SDK (`server/src/ideSdk.ts`, UI `client/src/IdeSdk.tsx`, wejścia
  pulpit/hub Agent/Ustawienia Dev/mapa funkcji): 8 akcji
  `idesdkstate/runsdke2e/sdkseal/sdkverifyreceipt/sdkverifyexport/
  sdkexportreceipt/sdkpackage/osacli` na istniejącym proof-core
  (canonical JSON/SHA-256/Ed25519/prev_hash/Merkle, zero duplikacji
  krypto). E2E: seal → verify → verify eksportu bez bazy → tamper
  FAIL → wektor starszego receiptu, werdykt receiptem. Eksport
  receiptu: format `osa-proof-receipt.v0` 1:1 z przestrzenią
  (verify przyjmuje też starszy `osa-proof-receipt-export.v1`).
  Fale 1:1 z przestrzenią: S1 SDK core (seal/verify/verify eksportu
  offline), S2 klient HTTP + Gate (propose→bramka człowieka→commit,
  anchor, E2E przeciw standalone + 401 bez tokenu) GATED, S3
  publikacja npm (nazwa+licencja decyzja właściciela) GATED, I1
  edytor plików Context, I2 terminal + git za bramką GATED (komendy
  bramkami Docker Sandbox, merge tylko człowiek), I3 panel agenta
  (czat/Code/Network Gate/koszty/kill switch, dowód prompt→receipt)
  GATED, CLI. S1/I1/CLI WORKING tylko po dowodzie w łańcuchu tej
  bazy. Pakiet `osa-proof-sdk` core v0.1.0 (zero zależności, license
  UNLICENSED, main/exports `src/index.ts`, engines node>=20) do
  pobrania w apce; publikacja npm GATED (S3). IDE plików Context z zakładkami,
  podświetleniem i diffem, zapis za Gate 0 z receiptem, sekret
  BLOCKED. CLI `osa help/sdk e2e/receipt verify|seal/anchor status`
  (Devnet na żywo albo uczciwe UNKNOWN/OFFLINE).
- Parytet (`server/src/parityV43.ts`): 75 akcji P1/P2/aliasów na
  istniejących modułach (sesje skilli z odrębnym weryfikatorem,
  connect ack/agent-requests/pairing RSA-OAEP, rich blocks
  server-side, record hubu/audyty/testy frameworku i widgetów, flagi,
  cele Network Gate CRUD, aliasy nazw 1:1 API). GATED uczciwie:
  `generatecontentfromwork` bez inference = BLOCKED, native sync
  widgetów GATED, Meta tylko ręcznie, Termux privileged embedded
  GATED. Mapowanie nazw 176/176: 93 wspólne (baseline audytu
  koordynatora) + 8 IDE+SDK + 75 parytet v43 (62 P1/P2/aliasy + 13
  domykających: `callclaude/getclaudeframework/exportskill/
  exportskillmarketplace/exportskillpassport/importskill/
  importskillpassport/getskillreplay/rollbackskill/runskilltests/
  saveskillworkflow/setskillactive/ngsetbudget` — cienkie delegacje,
  Gate 0 przy mutacji/płatności, aktywacja skillu tylko po PASS
  testera). Nadwyżka APK zachowana poza mapowaniem.
- Testy: `bun scripts/test-ide-sdk-v43.ts`,
  `bun scripts/test-parity-v43.ts`, `bun run typecheck`,
  `bun scripts/tester-env.ts`.

## P0+P1 wg audytu 1:1 (APK v44, versionCode 44 / 1.42)

Claim „1:1" dla v43 WYCOFANY (parytet nazw akcji 176/176 ≠ ekrany).
v44 domyka P0+P1 z audytu `audyt-1do1-przestrzen-vs-apk-v43-2026-12-28.md`;
P2/P3 (Loops/Skills/Network/Podpinki w układzie przestrzeni, preset
Release 1, bundlowane fonty) OTWARTE. Werdykt wizualny należy do Osy;
runtime na Galaxy A56 5G UNKNOWN do jego testu.

- Wejście: ciemny splash OSA (logo/maskotka, tło #0a0a0c) we wszystkich
  gęstościach zamiast białego Capacitora; Guardian onboarding i
  pływający overlay zdjęte z domyślnej ścieżki — Guardian jest modułem
  siatki (embedded), nie nakładką na każdym ekranie.
- Pulpit główny: nagłówek ⚙ Ustawienia / 🔔 Powiadomienia z badge /
  View ikona (GraduationCap/Code2), maskotka 168 px ze stanami
  z prawdziwej roboty + badge + nazwa + linia statusu, sheet
  Potwierdzenia/Ruchy z decyzjami W SHEECIE (Zatwierdź/Odrzuć/+Wątek,
  chipy Gate 0/Network/Skill/Podpinka/Pomysł, pusty stan jak
  przestrzeń; sheet/edytor przez portal do body — fixed w animowanym
  widoku lądował poza viewportem), SOUL/MEMORY Edytuj + placeholder
  przestrzeni + edytor 6 wierszy bez natywnego confirm, czat główny
  (ostatnie 12 dymków + composer „Napisz do OSA…" w miejscu, Pełny
  czat/Odepnij, klik otwiera przypięty wątek), czaty poboczne max 8
  z pinezką i „+ Nowy", siatka 5 kolumn × 32 moduły w kolejności
  audytu (okrągła ikona 52 px + napis 11 px; samouczek: wiersze
  z podpowiedziami, dev schowane).
- Dock 6 ikon (Czat/Przestrzenie/Pomysły/Aktualności/Zadania/Agent)
  + badge z prawdziwych liczników, etykiety w samouczku i czytelne
  przy 390 px, konfiguracja z ustawień/importu. Domyślny layout
  muse-dock; android-pulpit („Coffee and OSA time?") tylko jawny
  wybór / moduł Pulpit D, nie domyślny czat.
- Import stanu: UI pierwszego startu przy pustej bazie + wejście
  w ustawieniach (plik eksportu przestrzeni, Gate 0, istniejące
  exportState/importState; eksport niesie desktop SOUL/MEMORY/View/pin
  i rozmowy z wiadomościami, import merge z dedupem). QR całego stanu
  nie przeniesie (parowanie QR = dane połączenia, eksport za duży) —
  ograniczenie nazwane w UI. Bez importu uczciwy pusty stan.
- Back stack: powrót do poprzedniego ekranu (historia widoków +
  natywny przycisk wstecz Androida), nie launcher/Settings.
- Czat domyślny jak przestrzeń: nagłówek awatar+nazwa+„OSA Proof"/
  tytuł wątku+status, menu …, pusty wątek maskotka 196 px „CLAIM ≠
  PROOF. Dawaj temat.", composer „Message OSA…", „Limit dziś: N wiad.
  · ok. N tok.", lista główny+poboczne z pinezką i nowym wątkiem
  (nowa akcja `createConversation`, razem 286 akcji).
- Hub Agent = ekran huba przestrzeni: karta agenta maskotka 172 px
  + ostatni receipt, 14 modułów Agent (dev siatka 4 kol.), Replay/
  Kontrakt/Ustawienia globalne 1 klik; stary hub ustawieniowy EN nie
  jest ekranem Agent (ustawienia agenta z huba/ustawień).
- IDE+SDK 1 klik z pulpitu, huba Agent i Ustawień Dev; zakładki
  „SDK S1 / IDE I1 / CLI", podtytuł „Jedna powierzchnia API, trzy
  twarze…", wiersze fal źródło/czas/receipt, linia łańcucha; E2E
  bez regresji.
- Testy: `bun scripts/test-1do1-v44.ts` (20 PASS) + tester-env;
  screenshoty klienta 390×844 w release `osa-v44-screenshots/`
  (przestrzeń: referencja opisowa z audytu, bez porównania
  obraz-obraz).

## v49 (01.01.2027) — naprawy + konsolidacja, zero nowych funkcji

- MCP: błąd transportu klasyfikowany po polsku (`mcpTransportErrorPl`):
  DNS `.ts.net` = instrukcja Tailscale (ten sam tailnet + MagicDNS,
  Prywatny DNS Automatyczny, PC online) + przycisk „Ponów test
  połączenia”; adres/token/tools bez zmian, bez auto-retry, bez
  fallbacku na IP. `mcp_error_kind` w settings, czyszczony przy
  WORKING/resetach. Suite: `scripts/test-mcp-dns.ts`.
- Docker Sandbox: usunięte powiadomienie o kwocie kredytu — kredyt
  i zużycie UNKNOWN bez dowodu API (`creditUsd: null`), scrub starego
  detailu przy odczycie, wspólna `DockerCreditLine`, panel
  `connect-compact` bez dubla sesji/exec (terminal SandboxView
  kanoniczny), helper statusu/PAT w `dockerSandbox.ts` dla
  connectGate/workspaceLoops. LIVE nadal GATED bez PAT Osy.
- Konsolidacja: `server/src/settings.ts` (getSetting ×8 / setSetting
  ×7, warianty null vs "" zachowane), martwe symbole i
  `guardian/Onboarding.tsx` usunięte, brak domyślnego endpointu
  tailnetu w bundlu (tylko embedded/parowanie/ustawienia).
- **Worker PC — DECYZJA OSY, nie wybrano transportu:** istnieją dwie
  drogi (`client/src/codespace/worker.ts` vs `scripts/remote-worker.ts`
  /v1). v49 żadnej nie kasuje ani nie promuje; wybór należy do Osy.
- **Niekasowane w v49 (decyzja produktowa):** Login/EndpointSettings
  oraz identity w `Code.tsx` — lista do osobnej decyzji Osy.

## v50 (01.01.2027) — maksymalny fix, zero nowych funkcji

- **Typecheck 2039 → 0 błędów** (`bun run typecheck` exit 0): `ActionsRef`
  łamie cykl inferencji rejestru akcji (parity woła rejestr, rejestr
  spreaduje parity — TS degradował `typeof Actions` do `any`, klient
  tracił typy), `defineAction` rozdziela `z.input` (klient) /
  `z.output` (handler), `ApiRequest`/`ApiResponse` obsługują rejestr
  i klienta. Ujawnione przy okazji prawdziwe bugi naprawione:
  `AgentProfile` czytał nieistniejące `mcp.statusDetail` (jest
  `detail`), `gateApproved` był w schematach, ale gubił go typ handlera.
- **Persystencja atomowa**: kolejka zapisów (mutex), IDB bytes+meta
  w jednej transakcji, meta z SHA-256 i długością, walidacja kopii
  przy starcie, fallback na starszą zdrową kopię, `integrity_check`,
  STOP zamiast nadpisania pustą bazą, bootstrap migracji dla bazy
  sprzed `__osa_migrations`, lustro małych blobów (≤256 KB)
  w Preferences, durable writerzy i klucze (widgety, onboarding,
  prefs czatu per rozmowa, Code mode/repo z usuwaniem lustra).
- **Fail-closed backendu**: bind poza loopback bez `OSA_API_TOKEN`
  i bez OAuth = STOP przy starcie; brak Bearera nie daje już ownera
  sam z siebie — loopback-dev bez logowania tylko przy jawnym
  `OSA_ALLOW_NO_AUTH_LOOPBACK=1`.
- **Scrub pakietu**: konkretny host tailnetu z README, prawdziwe
  IP/user Termuxa z testu, ID agenta ElevenLabs i ścieżki lokalne
  z garażu/rejestru, sufiks klucza i numer telefonu z CliAgent,
  stary `dist-backend-node.mjs` usunięty (+`.gitignore`).
- **Higiena hubu/docs**: rejestr 75 funkcji (56/9/2/8), WORKING bez
  gap (egzekwowane testem), baseline liczników w tester-env,
  liczniki w Docs zgodne z rejestrem.
- Dowód: `scripts/test-v50-max-fix.ts` 30/30, tester-env pełny,
  typecheck exit 0. Runtime/wygląd na Galaxy A56 nadal UNKNOWN;
  screenshot 390×844 BLOCKED (polityka przeglądarki w VM).
- **Nadal decyzja Osy (GATED, nie ruszane)**: identity w `Code.tsx`,
  persona/feed-prompt, kontakty garażu, Login/EndpointSettings +
  tryb remote, `allowBackup`/szyfrowanie sekretów at-rest, transport
  workera PC, podpis release (debug = NO-GO publiczny).

## Desktop 0.1.0 — Windows / Linux / macOS (01.01.2027, baza v50)

Ten sam klient i embedded runtime co APK, powłoka Electron
(`desktop/main.cjs`), UI tylko pod PC (`client/src/desktop.css`,
≥1024 px + mysz: dock→lewy rail 84 px, karty home 4 w rzędzie,
czat 860 px, ustawienia 2 kolumny; mobile bez zmian). Natywny fetch
z main process zastępuje CapacitorHttp (anchor/Docker bez CORS),
flush bazy przed zamknięciem, protokół `app://osa`, CSP, sandbox.
Pakiety: Win NSIS+portable x64, macOS dmg+zip arm64+x64 (unsigned,
Gatekeeper/SmartScreen — instrukcje w `desktop/README.md`), Linux
AppImage+deb x64. CI matrix: `.github/workflows/desktop.yml`.
Assety binarne w repo jako `desktop/assets-bundle.json`
(base64+SHA-256, snapshot GitHub jest UTF-8 only), odtwarzanie
`node desktop/scripts/restore-assets.mjs`. Hub: 77 funkcji
(57/9/2/9), desktop UNKNOWN do testu Win/Mac przez Osę.

## v52 / 1.50 (02.01.2027) — naprawa hardcoded PASS w APK

Punkt 3 niezależnego odbioru PR #103: Replay/maskotka bez dowodu =
UNKNOWN, węzły grafu dowodów biorą status z prawdziwej weryfikacji
receiptu (PASS/FAIL), brak weryfikacji = UNKNOWN. Zero
`status: "PASS"` na sztywno w `server/src/actions.ts` i w bundlu APK.
Bump 52/1.50, hub 77 (57/9/2/9), zero nowych funkcji.
APK debug: 12694308 B, SHA-256
`5772e3b62163fb97d29b1db8ff536427e286778185f354e1fcf8c1b4614a8ac9`,
allowBackup=false, native-bridge w APK, instalacja jako aktualizacja
v51 na Galaxy A56 (runtime UNKNOWN).

## v51 / 1.49 + Desktop 0.1.1 (01.01.2027) — Providers i dedup UX

Słowa Osy: sandbox providery zniknęły, kolory się rozjechały, te same
ustawienia w innych miejscach, dublowanie funkcji. Naprawa bez nowych
funkcji produktowych, dock 6 nietknięty, klucze danych bez zmian.

### Providers — zakładka pierwszej klasy (`view="providers"`)

Trzy sekcje: **Modele i routing** (kanoniczne karty-linki: Agent
primary, Fleet fallbacki, Pro/Console audyt routingu, CLI Agent +
lista 16 providerów CliAgent ze statusami migawki hosta — „HOST”
≠ połączone tutaj), **Sandbox providery** (pełny rejestr
osa-local-docker BLOCKED / osa-remote-worker CONFIGURED unverified /
e2b, vercel-sandbox, daytona DISABLED; routing SANDBOX nazwany
wprost; **AUTO nie claimuje ROUTED dla unverified/health UNKNOWN** —
kandydat GATED/UNKNOWN), **Sesja Sandbox** (osadzony SandboxScreen
embedded, bez własnego Wróć). Ścieżki klików: dock Agent → Providers
(2 kliki), drawer (☰) → Providers/Sandbox (2 kliki), Ustawienia →
Połączenia → Providers albo Sandbox. Desktop: ten sam rail 84 px,
te same ścieżki.

### Mapa dedup ustawień (stare → nowe)

| Było | Jest |
|---|---|
| Ustawienia klasyczne (drugi indeks) | scalone w SettingsHub; `settingsClassic` = alias → `settings` |
| Provider Hub w Połączeniach, Sandbox w Dev (ostatni) | Providers + Sandbox obok siebie w Połączeniach; Providers też w Agent i drawerze |
| Plugins tylko w classic | Ustawienia → Połączenia → Pluginy (per-plugin); globalnie: Ustawienia globalne → Pluginy globalnie |
| Runtime/Pro/CLI/Documentation tylko w classic | Ustawienia → Dev |
| Zakon tylko w classic | Ustawienia → Przestrzenie i moduły |
| ImportStatePanel w classic + Self-Hosted | jeden import: Self-Hosted / eksport (+ wpis „Import stanu” linkuje tam) |
| Contact SOON | usunięty |
| Notifications toggle w classic | kanoniczne Alerty i kanały (NotificationsScreen) |
| Security toggle w classic (martwy) | Bramka → Bezpieczeństwo — blokada, oznaczone NIEegzekwowane, klucz bez zmian |
| GlobalSettings: WYGLĄD/CZAT (kopie LookFeel/ChatSettings) | linki „przeniesione do Look & Feel / Ustawień czatu” |
| chatMode tylko w GlobalSettings | ChatSettings → Tryb czatu |
| motion/animateCharacters ×2 w LookFeel | jedna kontrolka w sekcji Motion |
| Ustawienia globalne w kategorii Wygląd | kategoria „Globalne i framework” |
| „3 ustawienia globalne” w Integracjach | „3 ustawienia integracji” (model/harness/profil MCP) |
| Sync legacy→global tylko dock | wszystkie wspólne pola (theme/home/layout/dock/motion/reduce/chatMode/chatStyle/stream/toolCalls); zapis globalny nie wskrzesza starej wartości |

### Mapa dedup funkcji

| Było | Jest |
|---|---|
| Routing w 5 miejscach bez wspólnego stanu | Providers → Modele i routing: linki kanoniczne, zero kopii ustawień |
| Docker: panel Connect + panel CodeSpace (drugi exec) + sesja Sandbox + CodingBackendCard | jedna kanoniczna sesja/exec w Providers → Sesja Sandbox; panele = krótki status + link; w CodeSpace jeden status (CodingBackendCard) |
| Login.tsx / EndpointSettings.tsx (zero importów) | MARTWE, pliki zostają (snapshot bez deletions), nie wpinać bez decyzji; kolor `#2b4bff` → `--accent` |
| MainDesktopScreen (importowany, nierenderowany) | MARTWY, oznaczony w App.tsx, plik zostaje |

### Kolory

Paleta bazowa bez zmian (`#190f0e/#211313/#261616/#e05a3a/#f3e9e2/#b08d84`).
Backdropy ciepłe `color-mix(--bg)` alpha ≤0,55 (koniec czarnego
screenshota ×0,3), czat tło `var(--bg)` + gradient color-mix + tekst
`var(--text)` + placeholder `var(--dim)`, SPACE_PALETTE na tokenach,
tokeny `--icon-inactive #cbb3aa` / `--dock-pill #d9c3ba` (wartości bez
zmian), statusy `--working/--soon/--broken` = tokeny motywu
(`#6ee7a0/#f2c14e/#e5484d`, theme.css = themeVars), ACCENTS + OSA
`#e05a3a`, `.bg-art` na accent, `.pill-primary` na tokenach, pigułka
maskotki surface-2/accent, `--on-accent` = `--bg` (kontrast ≥4,5).
CLI/codespace/docs cyan = świadoma tożsamość, allowlista.

Dowód: `scripts/test-nav-dedup.ts` (w tester-env), typecheck 0,
tester-env pełny, test-db-recovery-gate 9/9. Runtime Win/Mac/A56
nadal UNKNOWN do testu Osy.
