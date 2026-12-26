# OSA CodeSpace — Architektura v1.0 (etap F, 22.12.2026)

Lokalny MVP, bez push/merge/deployu, budżet 0. CLAIM ≠ PROOF: statusy
WORKING / BLOCKED / UNKNOWN przy każdej warstwie.

## Zasada nadrzędna

Telefon jest **klientem workera**, nigdy hostem. Docker, build, testy,
terminal, git i dev server żyją na workerze (PC/VPS). APK pokazuje wyłącznie
dane zwrócone przez workera albo lokalne dane embedded (łańcuch receiptów,
kolejka zadań Code). Brak workera = BLOCKED z przyczyną, zero fikcyjnych
wyników.

## Warstwy

| Warstwa | Lokalizacja | Status |
|---|---|---|
| Mini IDE (11 zakładek: Explorer, Editor, Terminal, Git Diff, Build, Test, Problems, Preview, Agent Chat, Checkpoints, Proof Center) | `osa-proof-standalone/client/src/codespace/` (CodeSpace.tsx, worker.ts, codespace.css) | WORKING (build klienta PASS, APK v12); wygląd na S22 UNKNOWN |
| Klient workera (kontrakt HTTP JSON, Bearer, timeouty health 6 s / exec+agent 120 s) | `client/src/codespace/worker.ts` | WORKING jako klient; żywy worker BLOCKED (nie istnieje) |
| PersonalWorkspace: tożsamość, lifecycle CREATED/RUNNING/STOPPED/CHECKPOINTED/FAILED, capability_scope, limity zasobów, checkpoint SHA-256, assertSafePath, Human Gate | `osa-codespace-v1/packages/workspace-runtime/src/identity.ts` | WORKING (testy lokalne) |
| Executor lokalny (izolowany katalog, kontrola ścieżek, timeout, cleanup) | `packages/workspace-runtime/src/local-executor.ts` | WORKING testowo; NIE granica tenantów |
| Coding loop DISCOVERY→PLAN→CHANGE→BUILD→FUNCTION/FRONTEND/SMOKE/INTEGRATION/REGRESSION/SECURITY→PROOF, FAIL⇒FIX→RETEST z limitem, brak komendy⇒BLOCKED | `packages/builder-core/src/coding-loop.ts` | WORKING (testy lokalne) |
| Proof Engine: append-only dziennik 13 typów zdarzeń, hash-chain SHA-256, redakcja sekretów, receipt tylko jako ref | `packages/workspace-runtime/src/proof-engine.ts` | WORKING w pamięci procesu; persystencja BLOCKED |
| Pre-PR Gate: READY_FOR_PR / BLOCKED / FAIL, snapshot liczony z plików, stale verification/approval, self-approval = FAIL | `packages/builder-core/src/pre-pr-gate.ts` | WORKING (testy lokalne); utworzenie PR poza zakresem (człowiek) |
| Guardian kontekst `codespace` + nawigacja | `osa-proof-standalone/client/src/guardian/` | WORKING (15 PASS / 1 GATED) |
| Docker executor | — | BLOCKED: brak docker CLI w środowisku Osmana |
| Remote worker (serwer kontraktu) | — | BLOCKED: nie zbudowany; klient gotowy |
| Preview | zakładka UI + `GET /preview` | BLOCKED bez workera |

## Przepływ

1. Agent dostaje PersonalWorkspace (tożsamość + capability_scope + limity).
2. Coding loop wykonuje etapy na executorze; każdy etap zostawia evidence
   SHA-256; FAIL wraca do FIX→RETEST (limit prób), brak komendy = BLOCKED.
3. Proof Engine zapisuje zdarzenia w hash-chainie (redakcja przed zapisem).
4. Pre-PR Gate liczy snapshot z bieżących plików; zmiana po testach
   unieważnia PASS (STALE_VERIFICATION); approval człowieka na ten sam
   snapshot; agent nie zatwierdza własnego wyniku.
5. READY_FOR_PR to decyzja, nie push — PR tworzy człowiek.

## Instrukcja uruchomienia (lokalnie)

```bash
# Testy etapów B+D (13 testów)
cd ~/workspace/proactivity/osa-codespace-v1 && bun test tests/

# Regresja standalone
cd ~/workspace/proactivity/osa-proof-standalone
bun scripts/test-guardian.ts   # 15 PASS / 1 GATED
bun scripts/test-order.ts      # 16 PASS
bun scripts/test-embedded.ts   # 9 PASS
bun scripts/test-pair-qr.ts    # 6 PASS

# Build klienta Mini IDE
bun run build:client
```

## Instrukcja Docker (docelowa, dziś BLOCKED)

Żywy Docker jest BLOCKED: brak docker CLI w środowisku Osmana, więc
izolacja kontenera nie ma dowodu. Docelowo executor produkcyjny deleguje
do docker.ts/remote.ts/durable-executor: jeden kontener na workspace,
limity z `resource_limits` (cpu/memoryMb/diskMb/pids/timeoutMs), sieć
domyślnie wyłączona, sekrety krótkotrwałe, cleanup po STOPPED. Do czasu
żywego testu na maszynie z Dockerem CS01/CS02 w wersji kontenerowej
pozostają BLOCKED — testy lokalne dowodzą logiki, nie izolacji kernela.

## Instrukcja Remote Worker (kontrakt, serwer BLOCKED)

Serwer workera nie istnieje — poniżej kontrakt, który klient już obsługuje
(pełny: OSA_CODESPACE_API_v1.0.yaml). Worker na PC/VPS wystawia HTTP JSON
z Bearer tokenem; adres wpisywany w APK trafia do
`localStorage["osa-codespace-worker-url"]`, token do sessionStorage
(nie przeżywa restartu apki). Po zapisie apka robi `GET /health`.
404 = kontrakt niezaimplementowany (BLOCKED), 401/403 = zły token.
Wystawienie workera na zewnątrz tylko przez tunel/VPN (np. Tailscale),
nigdy publiczny port bez auth.

## Instrukcja APK v12

- Plik: `~/workspace/proactivity/osa-proof-standalone-debug-v12.apk`
  (versionCode 12, versionName 1.10, debug-signed, apksigner verify PASS).
- Build: `bun run build:client` → `bun x cap sync android` → Gradle
  `assembleDebug` (offline, lokalne Maven; etap zasobów) →
  `python3 scripts/finish-apk.py` (javac+d8+zipalign+apksigner; Gradle
  worker daemon blokowany przez Sentinel w tym środowisku).
- Scrub sekretów przed pakowaniem: 0 trafień (ghp_/github_pat_/sk-/AKIA/
  xox*/materiał klucza prywatnego) w dist-client i assetach APK.
- Instalacja na S22: ręcznie przez Osę; wygląd Mini IDE na urządzeniu
  UNKNOWN do jego testu. Bez skonfigurowanego workera zakładki wykonawcze
  pokażą BLOCKED — to poprawne zachowanie, nie błąd.

## BLOCKED / UNKNOWN (uczciwie)

- Żywy Docker: BLOCKED (brak CLI) — izolacja kontenera bez dowodu.
- Remote worker + preview: BLOCKED (serwer niezbudowany).
- Persystencja dziennika Proof Engine: BLOCKED (pamięć procesu).
- Wygląd/działanie APK v12 na S22: UNKNOWN.
- Przeniesienie diffu na branch feat/osa-codespace-v1: poza etapem F,
  wymaga zgody Osy (bez push/merge).
