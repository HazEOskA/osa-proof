# OSA Studio

Nowy frontend agentowy dla `osa-proof` w stylistyce Claude / Cursor / Antigravity — bez zależności buildowych i bez wizualnego „AI slop”.

## Moduły
- **Czat agentowy** — streaming odpowiedzi, rozwijany ślad kroków narzędziowych, bloki kodu z przyciskiem „Otwórz w IDE”, propozycje łatek diff, autouzupełnianie `/` i `@file`, eksport do Markdown.
- **Codebase** — drzewo plików repozytorium z filtrowaniem, znacznikami Git (`M` / `A`), otwieraniem w IDE oraz szybkim dołączaniem `@` do czatu.
- **IDE i Diff** — edytor z numeracją linii, podświetlaniem składni, wskaźnikiem kursora i zapisu (`⌘S`), plus przegląd unified diff z zastosowaniem/odrzuceniem patcha.
- **Terminal CLI** — wysuwany panel (`⌘J`) z interaktywnym interpreterem (`help`, `ls`, `cat`, `git status`, `git log`, `git diff`, `npm run build`, `osa doctor`, `osa verify`, `osa memory list`), zakładką `Agent Log` i tabelą `Proof Receipts` z przeliczaniem `SHA-256`.
- **Memory Studio** — zarządzanie wpisami pamięci (`workspace`, `global`, `verified`), przypinanie do czatu, filtrowanie i **Symulator Recall** z deterministycznym skrótem `sha256`.
- **Opcje** — model i endpoint API (`window.OSA_API_BASE_URL`), temperatura, autonomia agenta, przełączniki narzędzi MCP, rozmiar czcionki edytora i motywy (`Obsidian`, `Graphite`, `Paper`).

## Skróty klawiszowe
- `⌘K` — paleta poleceń
- `⌘N` — nowy wątek
- `⌘B` — przełącz panel boczny (Wątki / Codebase)
- `⌘\` — przełącz panel IDE / Diff
- `⌘J` — przełącz Terminal CLI
- `⌘S` — zapisz aktywny plik w IDE
- `⌘,` — otwórz Opcje

## Podłączenie do backendu
Frontend automatycznie sprawdza `GET /api/memory/status` (same-origin lub `window.OSA_API_BASE_URL`). Gdy backend nie odpowiada (np. lokalny podgląd statyczny), działa w jawnie oznaczonym trybie offline z zapisem stanu w `localStorage`.
