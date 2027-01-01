# OSA Proof Desktop 0.1.0 — Windows / Linux / macOS

Ten sam kod co APK v50, 1:1 funkcje, ekrany, teksty, motyw brązowy
`#190f0e` i maskotka. Zmienione tylko UI pod rozdzielczość PC.
Zero forka ekranów, zero nowych funkcji produktowych.

## Instalacja

Pobierz artefakt z GitHub Actions (workflow `desktop`) albo z Release
na tag `desktop-v*`:

| System | Plik | Uwagi |
|---|---|---|
| Windows x64 | `OSA-Proof-0.1.0-win-x64.exe` (NSIS) albo `-win-x64-portable` | **Unsigned** — SmartScreen: „Więcej informacji” → „Uruchom mimo to” |
| macOS Apple Silicon | `OSA-Proof-0.1.0-mac-arm64.dmg` / `.zip` | **Unsigned, bez notaryzacji** — Gatekeeper zablokuje; obejście niżej |
| macOS Intel | `OSA-Proof-0.1.0-mac-x64.dmg` / `.zip` | jw. |
| Linux x64 | `OSA-Proof-0.1.0-linux-x86_64.AppImage` | `chmod +x` i uruchom; wymaga FUSE (fallback `--appimage-extract-and-run`) |
| Linux x64 | `OSA-Proof-0.1.0-linux-amd64.deb` | `sudo apt install ./OSA-Proof-0.1.0-linux-amd64.deb` |

macOS Gatekeeper (tylko dla pobranego z naszego Release/Actions pliku):

```bash
xattr -dr com.apple.quarantine "/Applications/OSA Proof.app"
```

Podpis Windows/macOS i notaryzacja Apple są **GATED** — wymagają
płatnych certyfikatów/konta deweloperskiego, zero budżetu na start.
Auto-update wyłączony (unsigned i tak go psuje); aktualizacje ręcznie,
baza w `userData` przeżywa reinstalację (NSIS nie kasuje app data).

## Co jest 1:1, a co zmienione w UI

1:1: embedded runtime (SQLite/WASM + IndexedDB, atomowa persystencja
v50), 286 akcji, Gate 0, receipti, anchor, MCP, hub, onboarding,
drawer czatów, dock 6 ikon bez podpisów, powitanie, composer,
karty home, ustawienia, motyw i maskotka.

Tylko układ przy oknie ≥1024 px z myszą (`client/src/desktop.css`,
poniżej tego i na dotyku zachowanie mobilne bez zmian):

- dock dolny → **lewy rail 84 px** (te same 6 ikon),
- home: karty 2×2 → **4 w rzędzie**, treść max 1100 px,
- czat i composer: kolumna **860 px** wyśrodkowana,
- siatka modułów 3–4 kolumny, aplikacje 8 kolumn,
- ustawienia w **dwóch kolumnach** kategorii,
- drawer czatów jako szerszy panel 380 px przy railu,
- hover/focus, scrollbar desktopowy, menu natywne,
- okno start 1440×900, min 1024×640, pamięć rozmiaru/pozycji.

## Desktop a funkcje natywne APK — uczciwie

- **Anchor Solana / Docker API: WORKING jak w APK** — natywny fetch
  z main process Electrona zastępuje CapacitorHttp (bez CORS).
- **Widgety Androida: GATED** — na desktopie nie istnieją; ekran
  widgetów w apce pokazuje stan bez natywnego silnika.
- **Lustro Capacitor Preferences: zastąpione** localStorage/IDB
  w profilu Electrona (`userData`); to jedna kopia, nie dwie
  niezależne jak na Androidzie. Eksport stanu w ustawieniach działa.
- **Termux/privileged: GATED** jak w APK embedded.
- Teksty onboardingu mówią miejscami „ten telefon / backend w APK” —
  zostawione 1:1 świadomie; zmiana tekstów to osobna decyzja.

## Bezpieczeństwo powłoki

`contextIsolation`, `sandbox`, `nodeIntegration: false`, CSP
(`wasm-unsafe-eval` tylko dla sql.js), protokół `app://osa` ze
stabilnym originem i guardem ścieżek, linki zewnętrzne tylko https
przez systemową przeglądarkę, uprawnienia tylko powiadomienia /
mikrofon / kamera / schowek dla własnego originu, single instance,
deep link `osaproof://pair…`, flush bazy przed zamknięciem.

## Budowanie lokalnie

```bash
cd standalone
bun install
node desktop/scripts/restore-assets.mjs   # maskotka/karty/ikona z bundle
bun run desktop:dev                       # build klienta + Electron
bun run desktop:dist:linux                # AppImage + deb
bun run desktop:dist:win                  # NSIS + portable (na Windows)
bun run desktop:dist:mac                  # dmg + zip (na macOS)
bun scripts/test-desktop.ts               # dowód statyczny
OSA_DESKTOP_SMOKE=/tmp/shot.png ./node_modules/.bin/electron .  # screenshot+probe
```

Assety binarne jadą w repo jako `desktop/assets-bundle.json`
(base64 + SHA-256), bo snapshot GitHub jest UTF-8 only; restore
weryfikuje hashe przed zapisem. Po zmianie grafik:
`node desktop/scripts/make-assets-bundle.mjs`.

CI: matrix windows/macos/ubuntu buduje wszystkie artefakty; to jest
droga do prawdziwych binarek Win/Mac (cross-build z Linuxa nie jest
używany). **Aktywacja (jeden krok Osy):** GitHub App agenta nie ma
uprawnienia `workflows` (push `.github/workflows/*` = 403, zweryfikowane),
więc gotowy workflow leży w `desktop/ci/desktop.yml` — skopiuj go do
`.github/workflows/desktop.yml` (GitHub UI: Add file albo własny push)
i workflow ruszy na branchu/PR/tagu `desktop-v*`.

## Bramka bazy (wydanie 4 systemy)

Błąd odzyskiwania nigdy nie nadpisuje istniejących danych:
generacje A/B per magazyn, klasyfikacja kopii (hash/długość),
świeża baza tylko przy udowodnionym braku danych, korupcja obu
kopii = STOP z eksportem ratunkowym, kwarantanna uszkodzonych
bajtów przed nadpisaniem, snapshot przed migracją, starszy import
bez bramki replace odrzucany. Dowód: `scripts/test-db-recovery-gate.ts`
w tester-env i w CI matrix (windows/macos/ubuntu).
