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
`OSA_OWNER_GITHUB_LOGINS=HazEOskA` i/lub `OSA_OWNER_EMAILS=...`;
bez tego pierwsze logowanie social zostaje właścicielem
(`OSA_OWNER_BOOTSTRAP=0` wyłącza).

### Rejestracja aplikacji OAuth (jednorazowo, ręka właściciela)

GitHub (zalecane): github.com → Settings → Developer settings →
OAuth Apps → New OAuth App:
- Application name: `OSA Proof`
- Homepage URL: `https://osa.taile05309.ts.net:8788`
- Authorization callback URL:
  `https://osa.taile05309.ts.net:8788/auth/github/callback`
- Po utworzeniu: Generate a new client secret. Client ID i secret
  wpisać **tylko** w env backendu na S22:
  `OSA_GITHUB_CLIENT_ID=...`, `OSA_GITHUB_CLIENT_SECRET=...`,
  `OSA_PUBLIC_BASE_URL=https://osa.taile05309.ts.net:8788`,
  `OSA_OWNER_GITHUB_LOGINS=HazEOskA`, restart backendu.

Google (opcjonalnie): console.cloud.google.com → APIs & Services →
Credentials → Create OAuth client ID (Web application), redirect URI:
`https://osa.taile05309.ts.net:8788/auth/google/callback`; env:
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
