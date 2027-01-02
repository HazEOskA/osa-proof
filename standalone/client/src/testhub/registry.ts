// HUB TESTOWY v50 — rejestr modułów/funkcji v3–v50 (audyt v36 +
// naprawy v39: tester-env, domyślny backend Docker Sandbox,
// coding framework, bramka sieciowa agenta).
// Rozkaz Osy 25.12.2026 16:08 CET: STOP nowe funkcje. Tylko lista
// co wprowadzaliśmy vs co faktycznie działa. Dopóki nie wszystkie
// możliwe funkcje działają: BLOCKED / czerwone światło do zmian.
//
// Status = stan funkcji wg dowodu, NIE deklaracji:
//  WORKING  — test suite PASS lokalnie 25.12.2026 16:11 CET (bun,
//             wszystkie 35 suite'ów exit 0) i/lub smoke read-only
//             akcji embedded. Runtime na fizycznym S22 nadal
//             UNKNOWN (osobny wiersz) — suite ≠ urządzenie.
//  GATED    — działa dopiero za bramką/sekretem/OAuth/PAT/zgodą.
//  BLOCKED  — brak warunku technicznego albo celowy zakaz.
//  UNKNOWN  — brak dowodu; nie udajemy, że działa.
// Sonda (probe) w apce jest WYŁĄCZNIE read-only: zero mutacji
// danych Osy. Pełne ścieżki mutujące pokrywają suite'y lokalne.

export type HubStatus = "WORKING" | "GATED" | "BLOCKED" | "UNKNOWN";

export type HubRow = {
  id: string;
  version: string; // wersja wprowadzenia, np. "v22"
  module: string;
  status: HubStatus;
  source: string; // źródło dowodu
  checkedAt: string; // czas sprawdzenia
  gap?: string; // czego brakuje / dlaczego nie WORKING
  probeAction?: string; // akcja embedded read-only do smoke w apce
  probeNote?: string;
};

export const HUB_CHECKED_AT = "01.01.2027 (tester-env v50)";
const S = (suite: string) =>
  `suite ${suite} PASS lokalnie (bun), ${HUB_CHECKED_AT}; urządzenie A56 UNKNOWN`;

export const HUB_ROWS: HubRow[] = [
  // ---- v1–v7: fundament ----
  { id: "v3-oauth", version: "v3", module: "Social login GitHub/Google, role owner/demo, 401 niezalogowany", status: "GATED", source: "OAuth mock 27/27 PASS (mapa v1–v35)", checkedAt: HUB_CHECKED_AT, gap: "Żywy OAuth GATED: rejestracja aplikacji OAuth + logowanie Osy." },
  { id: "v4-embedded", version: "v4", module: "Backend w środku APK: akcje embedded, SQLite/WASM+IndexedDB, receipti Ed25519/hash-chain", status: "WORKING", source: `${S("test-embedded 9/9")}; v4 potwierdzone 1:1 na S22`, checkedAt: HUB_CHECKED_AT, probeAction: "getState", probeNote: "getState: receipti + przeliczony łańcuch" },
  { id: "v4-verify-replay", version: "v4", module: "Weryfikacja receiptów + Mission Replay", status: "WORKING", source: S("test-embedded 9/9 (verifyReceipt checks PASS)"), checkedAt: HUB_CHECKED_AT, probeAction: "missionReplay" },
  { id: "v6-import", version: "v6", module: "Import/eksport stanu z bramką zastąpienia łańcucha receiptów", status: "WORKING", source: S("test-import-replace PASS (26 receiptów z gate)"), checkedAt: HUB_CHECKED_AT, probeAction: "getState", probeNote: "getState read-only (exportState zapisuje status Self-Hosted — sonda go nie rusza); import tylko za Gate 0" },
  { id: "v7-pair-qr", version: "v7", module: "Parowanie MCP kodem QR, deep link osaproof://pair, token RSA-OAEP", status: "WORKING", source: `${S("test-pair-qr 6/6")}; live E2E PASS na S22 23.12.2026 01:51 CET (6 narzędzi)`, checkedAt: HUB_CHECKED_AT, probeAction: "getIntegrations" },

  // ---- v8–v16 ----
  { id: "v8-guardian", version: "v8", module: "Guardian: maskotka, tryby TEACH/GUIDE/EXECUTE/VERIFY/RECOVERY, komendy 0–9, STOP", status: "WORKING", source: S("test-guardian 15 PASS + test-guardian-ui 7 PASS"), checkedAt: HUB_CHECKED_AT, probeAction: "getMascots" },
  { id: "v8-g08", version: "v8", module: "Guardian G08: izolacja tenantów embedded", status: "GATED", source: "test-guardian: 15 PASS, 1 GATED (G08)", checkedAt: HUB_CHECKED_AT, gap: "G08 GATED w embedded; brak dowodu izolacji tenantów." },
  { id: "v9-zakon", version: "v9", module: "Zakon / Agent DNA: 11 postaci, import/eksport bez sekretów", status: "WORKING", source: S("test-order 16/16"), checkedAt: HUB_CHECKED_AT, probeAction: "getState" },
  { id: "v10-zakon-grafiki", version: "v10", module: "Oryginalne grafiki Zakonu 1:1 (10 kart, logo, murale)", status: "WORKING", source: S("test-order 16/16"), checkedAt: HUB_CHECKED_AT /* uwaga: wygląd na urządzeniu UNKNOWN (x-a56-runtime) */ },
  { id: "v12-codespace", version: "v12", module: "CodeSpace Mini IDE: 11 zakładek, Proof Engine, Pre-PR Gate, checkpointy", status: "WORKING", source: S("test-sandbox-providers 13 PASS + test-routing-cost 15 PASS"), checkedAt: HUB_CHECKED_AT, probeAction: "listCodeTasks" },
  { id: "v12-docker-live", version: "v12→v39", module: "Docker live w CodeSpace: domyślnie Docker Sandbox API (lokalny CLI niedostępny w APK, preview/ports z API)", status: "GATED", source: "test-coding-v39 9/9 (mock transportu) + test-docker-sandbox-v33 11/11 (mock); lokalny CLI nadal brak (C14)", checkedAt: HUB_CHECKED_AT, gap: "Prawdziwe połączenie za PAT Osy w apce + 2xx (v33-docker-live); preview/ports UNKNOWN do odpowiedzi API (v34-spec-ssh)." },
  { id: "v13-routing", version: "v13", module: "Routing Engine + Cost Control 0 EUR + Provider Hub", status: "WORKING", source: S("test-routing-cost 15/15 + test-provider-registry 10/10"), checkedAt: HUB_CHECKED_AT, probeAction: "getCodeGlobals" },
  { id: "v14-karczma", version: "v14", module: "Karczma: 8 pomieszczeń, CLI Bridge, ciągłość sesji, ownership lease", status: "WORKING", source: S("test-tavern 14/14 + test-tavern-backend 18/18"), checkedAt: HUB_CHECKED_AT, probeAction: "tavernListSessions" },
  { id: "v14-karczma-live", version: "v14", module: "Żywa sesja CLI Karczmy w APK na S22", status: "UNKNOWN", source: "test-tavern: BLOCKED subchecki m.in. żywy APK na S22", checkedAt: HUB_CHECKED_AT, gap: "Brak dowodu żywej sesji CLI z urządzenia." },
  { id: "v15-nawigacja", version: "v15", module: "Nawigacja: Guardian kafelek, personalizacja pływającego agenta, onboarding", status: "WORKING", source: S("test-guardian-ui 7/7"), checkedAt: HUB_CHECKED_AT, probeAction: "getState" },
  { id: "v15-czat-chmura", version: "v15", module: "Czat chmurowy Guardiana bez podpiętego agenta", status: "BLOCKED", source: "mapa v1–v35: czat chmurowy bez agenta BLOCKED", checkedAt: HUB_CHECKED_AT, gap: "Brak podpiętego agenta/modelu; czat lokalny OFFLINE/LOCAL działa (v31)." },
  { id: "v16-rebuild", version: "v16", module: "Rebuild v15 (versionCode 16) + parowanie QR live", status: "WORKING", source: `${S("test-pair-qr 6/6")}; QR live E2E S22 23.12.2026`, checkedAt: HUB_CHECKED_AT, probeAction: "runtimeStatus" },

  // ---- v17–v24 ----
  { id: "v17-framework", version: "v17", module: "Framework hub 11 zakładek (mission/run/proof, layers, knowledge BM25, control plane)", status: "WORKING", source: S("test-framework 13/13 + test-framework-export PASS"), checkedAt: HUB_CHECKED_AT, probeAction: "fwApiCatalog" },
  { id: "v17-docs", version: "v17→v38", module: "Docs mobilne offline (osa.mobile_docs.v1): 23 sekcje PL, zero fetchy; desktopowy eksport 27/93 zastąpiony w v38", status: "WORKING", source: S("test-docs ALL PASS"), checkedAt: HUB_CHECKED_AT },
  { id: "v17-trwalosc", version: "v17", module: "Trwałość konfiguracji: Capacitor Preferences, token workera, flush bazy", status: "WORKING", source: S("test-upgrade-persistence ALL PASS"), checkedAt: HUB_CHECKED_AT, probeAction: "getGlobalSettings" },
  { id: "v17-regulated", version: "v17", module: "Framework regulated layers + NeurOSA LIVE (MCP)", status: "GATED", source: "test-framework: memory/auth/catalog BLOCKED z warunkami (fail-closed)", checkedAt: HUB_CHECKED_AT, gap: "Regulated layers fail-closed; NeurOSA LIVE wymaga podpięcia MCP." },
  { id: "v18-anchor", version: "v18", module: "Anchor Solana Devnet: RPC natywnym CapacitorHttp, NOT FUNDED tylko po saldzie; v48 naprawa pakowania native-bridge.js (brak mostu = nativePromise padł, saldo UNKNOWN)", status: "WORKING", source: S("test-devnet-rpc 12/12 + test-native-bridge-v48"), checkedAt: HUB_CHECKED_AT, probeAction: "anchorWalletStatus", probeNote: "status portfela; sonda nic nie wysyła on-chain" },
  { id: "v18-anchor-a56", version: "v18→v48", module: "Anchor wykonany z fizycznego Galaxy A56 (przycisk Anchor przy receipcie, gate człowieka)", status: "UNKNOWN", source: "diagnoza 01.01.2027: APK do v47 bez assets/native-bridge.js (finish-apk.py nie pakował assetów bibliotek), naprawa w v48", checkedAt: HUB_CHECKED_AT, gap: "Osa: zainstaluj v48 na A56, Anchory → saldo ma być liczbą (nie UNKNOWN), potem Anchor przy receipcie → tx w Explorerze Devnet." },
  { id: "v19-plugins", version: "v19", module: "Plugins: example.com niewłączalny, dostawy CapacitorHttp, WORKING po 2xx", status: "WORKING", source: S("test-plugins 17/17"), checkedAt: HUB_CHECKED_AT, probeAction: "getIntegrations" },
  { id: "v20-motywy", version: "v20", module: "Motyw premium: OSA Premium Dark + 11 motywów, trwały wybór", status: "WORKING", source: S("test-theme-v20 4/4"), checkedAt: HUB_CHECKED_AT, probeAction: "getGlobalSettings" },
  { id: "v21-uklady", version: "v21", module: "Układy ekranu A/B/C/D (domyślnie D Pulpit), composer 1:1", status: "WORKING", source: S("test-layout-v21 7/7"), checkedAt: HUB_CHECKED_AT, probeAction: "getGlobalSettings" },
  { id: "v22-networkgate", version: "v22", module: "Network Gate: GO/WAIT/STOP, budżety, kill switch, propose→bramka→commit→receipt", status: "WORKING", source: S("test-network-gate 9/9"), checkedAt: HUB_CHECKED_AT, probeAction: "ngGetState" },
  { id: "v23-webhooki", version: "v23", module: "Webhooki/ntfy: natywny transport, retry 3× backoff, nagłówki X-OSA-*", status: "WORKING", source: S("test-plugins 17/17 (mock transportu)"), checkedAt: HUB_CHECKED_AT, probeAction: "getState" },
  { id: "v23-webhook-live", version: "v23", module: "Dostawa webhooków na prawdziwy endpoint Osy", status: "UNKNOWN", source: "mapa v1–v35: prawdziwy endpoint UNKNOWN", checkedAt: HUB_CHECKED_AT, gap: "Brak dowodu dostawy 2xx na endpoint właściciela." },
  { id: "v24-home-dock-motion", version: "v24", module: "Ekran 1/2/3, edytowalny dock 3–6, Motion, brak FAB", status: "WORKING", source: S("test-home-modes-v24 9/9"), checkedAt: HUB_CHECKED_AT, probeAction: "getGlobalSettings" },

  // ---- v25–v31: Skill/Widget Engine, Pomysły/Feed, trwałość ----
  { id: "v25-skill-f1", version: "v25", module: "Skill Engine Faza 1: katalog S01–S25, Loader, Runtime fail-closed, Evidence", status: "WORKING", source: S("test-skill-engine 14/14"), checkedAt: HUB_CHECKED_AT, probeAction: "skGetState" },
  { id: "v26-skill-f2", version: "v26", module: "Skill Engine Faza 2: S05/S13 Council/S18 Loop/S21 Forge/S20 Document", status: "WORKING", source: S("test-skill-engine-phase2 8/8"), checkedAt: HUB_CHECKED_AT, probeAction: "skGetState" },
  { id: "v27-skill-f3", version: "v27", module: "Skill Engine Faza 3: S01–S17 executory lokalne (Voice/Design/Cinema/SEO/Web…)", status: "WORKING", source: S("test-skill-engine-phase3 16/16"), checkedAt: HUB_CHECKED_AT, probeAction: "skGetState" },
  { id: "v27-s04-publikacja", version: "v27", module: "S04 Ad: publikacja na Meta/IG/FB", status: "BLOCKED", source: "mapa v1–v35: S04 publikacja BLOCKED; zasada Osy 19.12.2026", checkedAt: HUB_CHECKED_AT, gap: "Celowy zakaz: żadnej automatyzacji Meta, publikuje tylko Osa ręcznie." },
  { id: "v27-dostawcy", version: "v27", module: "Płatni dostawcy skilli (modele/media) — provider mode", status: "GATED", source: "README-v27/v28: dostawcy GATED; test-harness 6/6 (limit blokuje płatność)", checkedAt: HUB_CHECKED_AT, gap: "Klucz + zgoda + budżet Osy; CASH GUARD fail-closed." },
  { id: "v28-skill-f4", version: "v28", module: "Skill Engine Faza 4: Composer/Passport/Replay/Genome/Dojo/Marketplace (S01–S25 komplet)", status: "WORKING", source: S("test-skill-engine-phase4 9/9"), checkedAt: HUB_CHECKED_AT, probeAction: "skGetState" },
  { id: "v29-widgety", version: "v29", module: "Widget Engine: 10 widgetów + Dolina Krzemowa, silnik SQLite+Keystore, Gate 0", status: "WORKING", source: S("test-widget-engine 12/12"), checkedAt: HUB_CHECKED_AT, probeAction: "getGlobalSettings" },
  { id: "v29-glance", version: "v29", module: "Natywne widgety Android (AppWidget/RemoteViews/SQLite/Keystore w Javie; Glance/Room nieużywane)", status: "UNKNOWN", source: "android/.../widgets/WidgetCatalog.java + 11 receiverów w AndroidManifest; most pluginu naprawiony w v48 (native-bridge.js)", checkedAt: HUB_CHECKED_AT, gap: "Brak dowodu z urządzenia: dodaj widget OSA na ekranie głównym A56 po instalacji v48 i sprawdź dane/Gate 0." },
  { id: "v29-claude", version: "v29", module: "Framework Claude + Answer Harness/rich blocks + limit UI", status: "GATED", source: "test-global-claude 8/8 + test-harness 6/6: GATED bez klucza/zgody/budżetu", checkedAt: HUB_CHECKED_AT, gap: "Klucz Claude w apce + zgoda + budżet; harness/limit działają lokalnie.", probeAction: "fwClaudeStatus" },
  { id: "v29-profil", version: "v29", module: "Profil agenta 1:1 + Aktualności w profilu", status: "WORKING", source: S("test-harness 6/6"), checkedAt: HUB_CHECKED_AT, probeAction: "getState" },
  { id: "v30-pomysly", version: "v30", module: "Pomysły trwałe w SQLite: statusy za Gate 0, import kolejki, eksport/import", status: "WORKING", source: S("test-ideas-feed-v30 12/12"), checkedAt: HUB_CHECKED_AT, probeAction: "ideasList" },
  { id: "v30-feed", version: "v30", module: "Aktualności (Feed) z prawdziwych zdarzeń embedded, źródło+czas, filtry", status: "WORKING", source: S("test-ideas-feed-v30 12/12"), checkedAt: HUB_CHECKED_AT, probeAction: "feedList" },
  { id: "v31-content", version: "v31", module: "Kontrakt contentu OSA-CONTENT-CONTRACT-001 (prompt feedu, limit pending 3)", status: "WORKING", source: S("test-content-contract-v31 7/7"), checkedAt: HUB_CHECKED_AT, probeAction: "contentContractStatus" },
  { id: "v31-garaz", version: "v31", module: "Sieć agentów / garaż EXPERIMENTAL (kontakty, cele, obserwowalność)", status: "WORKING", source: S("test-content-contract-v31 7/7"), checkedAt: HUB_CHECKED_AT /* uwaga: żywe statusy kontaktów UNKNOWN, zero fikcyjnego ONLINE */, probeAction: "agentNetworkGarage" },
  { id: "v31-trwalosc", version: "v31", module: "Trwałość lustrzana SQLite (IDB+Preferences) + OFFLINE/LOCAL bez API", status: "WORKING", source: S("test-persistence-v31 3/3 (zapis→restart→dane są)"), checkedAt: HUB_CHECKED_AT, probeAction: "getState" },
  { id: "v31-uboj-s22", version: "v31", module: "Trwałość na A56 po uboju procesu przez Androida", status: "UNKNOWN", source: "README-v31: runtime/trwałość na S22 UNKNOWN", checkedAt: HUB_CHECKED_AT, gap: "Osa na A56: utwórz Pomysł → wymuś zatrzymanie apki → otwórz → Pomysł jest." },

  // ---- v32–v35: Podpinki / Docker Sandbox ----
  { id: "v32-podpinki", version: "v32", module: "Podpinki (Connect Gate): 10 kart, status źródło+czas, kreator QR/login→test→receipt", status: "WORKING", source: S("test-connect-gate-v32 8/8"), checkedAt: HUB_CHECKED_AT, probeAction: "connectGateState" },
  { id: "v32-oauth-live", version: "v32", module: "OAuth live Podpinek (GitHub/Google/Meta/ElevenLabs/Shopify) + deploy QR na Vercel", status: "GATED", source: "README-v32: OAuth live/deploy GATED", checkedAt: HUB_CHECKED_AT, gap: "Logowanie Osy per usługa; Meta celowo tylko ręczna publikacja.", probeAction: "connectGateState" },
  { id: "v33-docker", version: "v33", module: "Docker Sandbox: karta, kreator PAT, test API, CodeSpace live sesja/exec z receiptem", status: "WORKING", source: S("test-docker-sandbox-v33 11/11 (MOCK transportu)"), checkedAt: HUB_CHECKED_AT, probeAction: "dockerSandboxState", probeNote: "stan bez PAT = uczciwe GATED, nie fikcyjne POŁĄCZONE" },
  { id: "v33-docker-live", version: "v33", module: "Prawdziwe połączenie Docker API (PAT Osy + 2xx); kredyt i zużycie UNKNOWN bez dowodu API", status: "GATED", source: "README-v33: GATED do PAT; zużycie UNKNOWN", checkedAt: HUB_CHECKED_AT, gap: "PAT wklejany tylko w apce przez Osę + test 2xx; zużycie kredytu UNKNOWN.", probeAction: "dockerSandboxState" },
  { id: "v34-sandbox-view", version: "v34", module: "Widok Sandbox 1:1: status/spec/koszt tylko z API, Pause/Delete/Start za bramką, terminal", status: "WORKING", source: S("test-sandbox-view-v34 11/11 (MOCK transportu)"), checkedAt: HUB_CHECKED_AT, probeAction: "dockerSandboxState" },
  { id: "v34-spec-ssh", version: "v34", module: "Spec/koszt/SSH/ports sandboxa z prawdziwego API", status: "UNKNOWN", source: "README-v34: UNKNOWN dopóki API nie zwróci", checkedAt: HUB_CHECKED_AT, gap: "Zależy od odpowiedzi Docker API po podpięciu PAT." },
  { id: "v35-polecenie", version: "v35", module: "Polecenie dla agenta: ludzkie PL → czat Gate 0 → kroki/pieczęć Ed25519/test/receipt", status: "WORKING", source: S("test-connect-agent-v35 9/9"), checkedAt: HUB_CHECKED_AT, probeAction: "connectGateState" },


  // ---- v39: naprawy + środowisko testerskie (STOP nowych funkcji) ----
  { id: "v39-tester-env", version: "v39", module: "Środowisko testerskie: scripts/tester-env.ts przeklikuje każdą zmianę (wszystkie suite'y + smoke embedded + probe bundla, raport JSON+MD, liczniki hubu z wyników)", status: "WORKING", source: "tester-env v39: raport w raport lokalny (exit 0 = PASS)", checkedAt: HUB_CHECKED_AT },
  { id: "v39-codespace-default", version: "v39", module: "Mini IDE samo-spięcie: Docker Sandbox domyślny backend, zero pól adres/token w głównym przepływie, status źródło+czas, jeden klik Podłącz", status: "WORKING", source: S("test-coding-v39 9/9 (mock transportu; UI: pola tylko w opcjach zaawansowanych)"), checkedAt: HUB_CHECKED_AT, probeAction: "codingBackendState", probeNote: "bez PAT = uczciwe GATED" },
  { id: "v39-coding-framework", version: "v39", module: "Coding framework: zadanie → Skill Engine S05 (mode=sandbox) → Answer Harness → Gate 0 → exec Docker Sandbox → receipt, zadanie w kolejce Code", status: "WORKING", source: S("test-coding-v39 9/9 (mock Docker: PASS+receipt, bez PAT GATED)"), checkedAt: HUB_CHECKED_AT, probeAction: "codingBackendState" },
  { id: "v39-agent-net", version: "v39", module: "Bramka sieciowa agenta: allowlista domen dev (github/api.github/registry.npmjs/docs.docker…), receipt każdego wywołania, Komenda 0 zatrzymuje, zero sekretów w logach", status: "WORKING", source: S("test-coding-v39 9/9 (mock: dozwolona PASS, niedozwolona/redirect/Komenda 0 BLOCKED)"), checkedAt: HUB_CHECKED_AT, probeAction: "agentNetState" },

  // ---- v40: content workflow, addons self-hosted, fale wdrażania ----
  { id: "v40-content-workflow", version: "v40", module: "Kącik contentowo-workflow: brief→scenariusz→produkcja→review→gotowe→opublikowane ręcznie, checklista, paczka publikacji manual-only", status: "WORKING", source: S("test-content-addons-v40 6/6"), checkedAt: HUB_CHECKED_AT, probeAction: "contentList" },
  { id: "v40-addons-selfhosted", version: "v40", module: "Dodatki self-hosted: katalog skille/pluginy/integracje z ryzykiem przed instalacją, eksport JSON osa-addon-catalog.v1, zero obcego kodu", status: "WORKING", source: S("test-content-addons-v40 6/6"), checkedAt: HUB_CHECKED_AT, probeAction: "addonsCatalog" },
  { id: "v40-feature-flags", version: "v40", module: "Feature flags modułów + preset Release 1 PH (schowane na update'y) + naprawa duplikatu updateGlobalSettings/updateCodeGlobals", status: "WORKING", source: S("test-content-addons-v40 6/6"), checkedAt: HUB_CHECKED_AT, probeAction: "getGlobalSettings" },

  // ---- v41: Workspace Loops ----
  { id: "v41-workspace-loops", version: "v41", module: "Workspace Loops: CodeSpace przebudowane na Workspace (przełącznik workspace, Loops/Context/Skills, karty loopów ze sparkline z prawdziwych metryk, szczegóły loopa z wykresem/deltą/Tasks/Skills/Activity, skill .md, czat z chipem kontekstu i sugestiami za Gate 0, migracja 0016, eksport/import)", status: "WORKING", source: S("test-workspace-loops-v41 9/9"), checkedAt: HUB_CHECKED_AT, probeAction: "loopsList", probeNote: "loopy z prawdziwych tabel; pusty stan uczciwy" },

  { id: "v42-main-desktop", version: "v42", module: "Pulpit główny jak Muse: maskotka z badge'em → sheet Potwierdzenia/Ruchy, czat główny przypięty + poboczne, SOUL/MEMORY na wierzchu (prompt agenta), ikona+1 napis, View samouczek/dev, settings w jednym miejscu", status: "WORKING", source: S("test-main-desktop-v42"), checkedAt: HUB_CHECKED_AT, probeAction: "getMainDesktop" },
  { id: "v42-easy-wpinka", version: "v42", module: "Łatwiejsza wpinka: jeden duży przycisk Wpinka per karta → agent pyta o zgodę (Gate 0) → buduje i pieczętuje klucze → test/receipt; QR/Testuj/Odłącz drugorzędne, zero pól technicznych", status: "WORKING", source: S("test-main-desktop-v42 + test-connect-agent-v35 9/9"), checkedAt: HUB_CHECKED_AT, probeAction: "connectGateState" },

  { id: "v43-ide-sdk", version: "v43", module: "OSA IDE + SDK: 8 akcji (state/E2E/seal/verify/eksport/pakiet/CLI), E2E 5 kroków z werdyktem receiptem, pakiet osa-proof-sdk v0.1.0, IDE Context z diffem, CLI osa; fale S1/I1/CLI z dowodu w łańcuchu, S2/S3/I2/I3 GATED", status: "WORKING", source: S("test-ide-sdk-v43"), checkedAt: "28.12.2026 (v43)", probeAction: "idesdkstate" },
  { id: "v43-parity", version: "v43", module: "Parytet przestrzeni 176/176 nazw: 75 akcje P1/P2/aliasy (sesje skilli Gate 0, connect ack/agent/pairing RSA, rich blocks server-side, audyty/hub record, cele Network Gate, aliasy 1:1 + 13 domykających callclaude/skill export-import-passport-replay-rollback-tests-workflow-active/ngsetbudget, widgety/generate GATED-uczciwie); 286 akcji embedded", status: "WORKING", source: S("test-parity-v43"), checkedAt: "28.12.2026 (v43)", probeAction: "parityaudit" },

  { id: "v44-1do1-p0p1", version: "v44", module: "P0+P1 audytu 1:1: splash OSA, Guardian z drogi domyślnej, pulpit 32 moduły/5 kolumn + sheet z decyzjami + czat główny dymki/composer, dock 6, import stanu przy pustej bazie, back-stack, czat jak przestrzeń (Message OSA…), hub Agent, IDE+SDK 1 klik; 286 akcji. P2/P3 otwarte, wizualny 1:1 bez screenshotów nieclaimowany", status: "WORKING", source: S("test-1do1-v44"), checkedAt: "28.12.2026 (v44)", probeAction: "getMainDesktop" },

  // ---- v45–v48: layout/1:1 + naprawa mostu natywnego ----
  { id: "v45-home", version: "v45", module: "Ekran główny czatbot + drawer czatów + ustawienia w jednym miejscu + onboarding (suite layoutu; wygląd na urządzeniu w x-runtime)", status: "WORKING", source: S("test-v45-home"), checkedAt: "29.12.2026 (v45)", probeAction: "getMainDesktop" },
  { id: "v46-1do1", version: "v46", module: "Parytet 1:1 ekranów wg suite (nie claim wizualny — screenshot BLOCKED, werdykt Osy na A56)", status: "WORKING", source: S("test-v46-1do1"), checkedAt: "29.12.2026 (v46)", probeAction: "getMainDesktop" },
  { id: "v47-layout", version: "v47", module: "Dock 6 ikon bez podpisów + composer/pigułka/maskotka wg suite; dock wisiał na A56 (screen Osy) — naprawa insets w v48", status: "WORKING", source: S("test-v47-layout 10/10"), checkedAt: "29.12.2026 (v47)", probeAction: "getMainDesktop" },
  { id: "v48-bridge-dock", version: "v48", module: "Naprawa mostu natywnego: finish-apk pakuje assets/native-bridge.js (anchor/wallet/Preferences/App/widgety), guard nativePromise w runtime, padding dołu 0 (dock przy dolnej krawędzi)", status: "WORKING", source: S("test-native-bridge-v48 + test-v48-layout"), checkedAt: HUB_CHECKED_AT, probeAction: "anchorWalletStatus", probeNote: "saldo liczbą = most działa; UNKNOWN z przyczyną = nadal źle" },

  { id: "v49-mcp-dns-sandbox", version: "v49", module: "Naprawa MCP e2e: błąd DNS Tailscale (.ts.net) klasyfikowany po polsku z krokami (Tailscale ten sam tailnet+MagicDNS, Prywatny DNS Automatyczny, PC online) i przyciskiem Ponów test; adres/token/tools bez zmian, bez auto-retry i bez fallbacku IP. Docker Sandbox: usunięte powiadomienie o kwocie kredytu (kredyt/zużycie UNKNOWN, scrub starego detailu), wspólna linia kredytu, panel connect-compact bez dubla exec. Konsolidacja: settings.ts, martwe symbole, brak domyślnego endpointu tailnetu w bundlu", status: "WORKING", source: S("test-mcp-dns + test-docker-sandbox-v33 + test-sandbox-view-v34 (mock transportu)"), checkedAt: HUB_CHECKED_AT /* uwaga: żywy dowód MCP na A56 UNKNOWN (x-a56-runtime), Docker live GATED do PAT */, probeAction: "dockerSandboxState" },

  { id: "v50-max-fix", version: "v50", module: "Maksymalny fix bez nowych funkcji: typecheck 2039→0 (ActionsRef łamie cykl inferencji, defineAction z.input/z.output, ApiRequest/ApiResponse dual-shape), atomowa persystencja (mutex, IDB bytes+meta w jednej tx, meta SHA-256+długość, fallback na zdrową kopię, integrity_check, bootstrap migracji pre-tracking, lustro małych blobów, durable writerzy+klucze), fail-closed backendu poza loopback bez auth, scrub hosta/IP/ID agenta/sufiksu klucza z pakietu, higiena rejestru/docs", status: "WORKING", source: S("test-v50-max-fix + typecheck exit 0"), checkedAt: HUB_CHECKED_AT, probeAction: "getState" },

  { id: "desktop-0.1.0", version: "desktop 0.1.0", module: "OSA Proof Desktop Win/Linux/macOS z kodu v50 (Electron, ten sam klient+embedded runtime, UI tylko >=1024px+mysz: rail 84px, karty 4, czat 860, ustawienia 2 kolumny; natywny fetch = CapacitorHttp odpowiednik dla anchora/Docker; widgety Androida GATED, podpis/notaryzacja GATED)", status: "UNKNOWN", source: "test-desktop 9/9 + test-db-recovery-gate 9/9 (bramka bazy 4 systemy) + smoke Electron Linux 1440×900 + pakiety Linux lokalnie; Win/Mac tylko CI matrix", checkedAt: HUB_CHECKED_AT, gap: "Osa: instalacja na Windows i macOS z artefaktów CI (SmartScreen/Gatekeeper unsigned), start → receipt → restart → dane są, anchor saldo. Linux AppImage/deb do testu na własnym PC." },

  { id: "v52-pass-fix", version: "v52", module: "Naprawa hardcoded PASS (niezależny odbiór PR #103, punkt 3): Replay/maskotka bez dowodu = UNKNOWN, węzły grafu dowodów biorą status z prawdziwej weryfikacji receiptu (PASS/FAIL), brak weryfikacji = UNKNOWN; zero status PASS na sztywno w actions.ts. Zero nowych funkcji", status: "WORKING", source: S("test-secure-store 25/25 (grep zero hardcoded PASS) + tester-env"), checkedAt: "02.01.2027 (v52)", probeAction: "getState" },

  // ---- przekrojowe braki ----
  { id: "x-codespace-worker", version: "v12–v35", module: "Połączenie apki z workerem CodeSpace na PC (Tailscale + token) — opcja zaawansowana od v39", status: "UNKNOWN", source: "mapa v1–v35: połączenie apki z workerem UNKNOWN", checkedAt: HUB_CHECKED_AT, gap: "Od v39 tylko opcja zaawansowana (główny przepływ = Docker Sandbox, zero pól technicznych). Żywy test: token z pliku na PC w opcjach zaawansowanych + połączenie." },
  { id: "x-termux", version: "v4–v35", module: "Panel Termux SSH w APK embedded", status: "GATED", source: "test-embedded: probeTermux GATED uczciwie (brak proxy Tailscale w embedded)", checkedAt: HUB_CHECKED_AT, gap: "Wymaga backendu z proxy Tailscale (tryb zdalny), w embedded niedostępny.", probeAction: "getTermuxStatus" },
  { id: "x-a56-runtime", version: "v20–v52", module: "Runtime/wygląd na fizycznym Galaxy A56 5G (telefon testowy; S22 to backend, nie testowy) — obejmuje insets v5 i UI Zakonu v11", status: "UNKNOWN", source: "screeny Osy z A56 (v47 dock) = dowód defektu, nie PASS v48; suite lokalny ≠ urządzenie", checkedAt: HUB_CHECKED_AT, gap: "Osa: instalacja v52 jako aktualizacja (bez odinstalowania) + ekrany P0/P1, dock przy dole, Zakon 2 kolumny, Anchor, kill-process, widget — jedna sesja zamyka kilka bramek." },
];

export function hubCounts(rows: HubRow[] = HUB_ROWS) {
  const c: Record<HubStatus, number> = { WORKING: 0, GATED: 0, BLOCKED: 0, UNKNOWN: 0 };
  for (const r of rows) c[r.status]++;
  return c;
}

// Czerwone światło: dopóki cokolwiek nie jest WORKING, zmiany
// funkcji są BLOCKED (rozkaz Osy 25.12.2026 16:08 CET).
export function hubRedLight(rows: HubRow[] = HUB_ROWS) {
  return rows.some((r) => r.status !== "WORKING");
}
