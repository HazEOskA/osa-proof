# OSA CodeSpace — Etap C: Mini IDE UI (standalone APK)

Telefon jest **klientem workera**. Docker, build, testy, terminal, git i dev
server żyją na workerze (PC/VPS — etap B), **nigdy w APK**. UI pokazuje
wyłącznie dane zwrócone przez workera albo lokalne dane embedded apki
(łańcuch receiptów, kolejka zadań Code). Brak workera / offline / odpowiedź
spoza kontraktu = **BLOCKED z przyczyną**, zero fikcyjnych wyników.

## Zakładki

Explorer · Editor · Terminal · Git Diff · Build · Test · Problems · Preview ·
Agent Chat · Checkpoints · Proof Center.
Portrait: przewijalny pasek zakładek (cele dotykowe ≥48px). Landscape ≥640px:
szyna zakładek po lewej, treść obok.

- **Agent Chat bez workera**: wiadomość ląduje jako zadanie w lokalnej
  kolejce Code (`createCodeTask`, embedded) — bez udawanej odpowiedzi.
- **Checkpoints / Proof Center**: sekcja lokalna z receiptów działa offline;
  sekcja workera jest BLOCKED bez workera.
- **Zapis pliku**: dwustopniowy gate człowieka; sukces tylko po `{ok:true}`.
- **Wynik exec/checkpoint → draft receiptu** (pieczęć zawsze gate'em człowieka).

## Konfiguracja workera

Adres w `localStorage["osa-codespace-worker-url"]`, token Bearer tylko w
`sessionStorage["osa-codespace-worker-token"]` (nie przeżywa restartu apki).
Po zapisie apka robi `GET /health` i pokazuje wynik uczciwie.

## Kontrakt workera (HTTP JSON)

| Endpoint | Odpowiedź |
|---|---|
| `GET /health` | `{ ok:true, service?, version?, docker? }` |
| `GET /tree` | `{ root, entries:[{path, kind:"file"\|"dir", size?}] }` |
| `GET /file?path=` | `{ path, content, language? }` |
| `PUT /file` `{path, content}` | `{ ok:true }` |
| `GET /diff` | `{ diff, branch?, filesChanged? }` |
| `GET /problems` | `{ problems:[{path, line?, severity, message, source?}] }` |
| `GET /checkpoints` | `{ checkpoints:[{id, label, createdAt?, receiptHash?}] }` |
| `POST /exec` `{kind:"terminal"\|"build"\|"test", command?}` | `{ exitCode, stdout, stderr, durationMs? }` |
| `POST /agent` `{prompt}` | `{ reply }` |
| `GET /preview` | `{ url }` |

404 = kontrakt niezaimplementowany po stronie workera (BLOCKED z tą
informacją). 401/403 = zły token. Timeout health 6 s, exec/agent 120 s.

## Pliki

- `CodeSpace.tsx` — ekran + `CodeSpaceEntryButton`
- `worker.ts` — konfiguracja, probe `/health`, typowany klient kontraktu
- `codespace.css` — dark/graffiti, dotyk + landscape
- `index.ts` — eksport

Wpięcie: `App.tsx` — widok `codespace` (kategoria Code), przycisk wejścia
nad `CodeScreen`, propsy z istniejącego stanu (`chain`, `receipts`,
`sealDraft`, `go`, `notice`). `guardian/` i `order/` nietknięte.
