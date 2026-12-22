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
