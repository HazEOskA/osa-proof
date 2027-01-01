# OSA CodeSpace etap B — raport, 22.12.2026

Lokalny MVP, bez push/merge/deployu, budżet 0. CLAIM ≠ PROOF.

## Co zbudowane (diff lokalny, ścieżki docelowe repo)
- `packages/workspace-runtime/src/identity.ts` — PersonalWorkspace (wszystkie pola misji), lifecycle CREATED/RUNNING/STOPPED/CHECKPOINTED/FAILED z walidacją przejść, capability_scope, checkpoint snapshot SHA-256 + verify, assertSafePath, Human Gate.
- `packages/workspace-runtime/src/local-executor.ts` — executor testowy: izolowany katalog, kontrola ścieżek, timeout, cleanup. Nie granica tenantów; produkcyjnie delegacja do docker.ts/remote.ts/durable-executor.
- `packages/builder-core/src/coding-loop.ts` — DISCOVERY→PLAN→CHANGE→BUILD→FUNCTION/FRONTEND/SMOKE/INTEGRATION/REGRESSION/SECURITY→PROOF, FAIL ⇒ FIX→RETEST z limitem, brak komendy ⇒ BLOCKED, evidence SHA-256 etapów.
- `tests/codespace-stage-b.test.ts` — CS01–CS06, CS08–CS10, CS15.

## Testy: 9 PASS / 0 FAIL (bun test, lokalny executor)
CS01 tożsamość PASS · CS02 izolacja katalogów+capability PASS · CS03 plik PASS ·
CS04 build PASS + CS05 smoke PASS (verdict BLOCKED przez nieskonfigurowane etapy — uczciwie) ·
CS06 FIX→RETEST PASS (2 próby) · CS08 timeout PASS · CS09 checkpoint/restore PASS ·
CS10 path escape + Human Gate PASS · CS15 cleanup PASS.

## BLOCKED / UNKNOWN uczciwie
- Żywy Docker: BLOCKED — brak docker CLI w środowisku Osmana; testy na lokalnym executorze, nie dowód izolacji kontenera.
- Świeży branch z main f96a1e1: BLOCKED — pobrana zawartość repo nie przeszła execution-risk check, więc bez checkoutu/uruchamiania jej kodu; diff leży lokalnie w ścieżkach docelowych do przeniesienia na branch feat/osa-codespace-v1 po zgodzie/weryfikacji. Brudne drzewo i praca Guardiana/Zakonu/standalone nietknięte.
- API endpointy workspace za autoryzacją: kontrakt gate'a gotowy (assertHumanGate), wpięcie w apps/api poza diffem lokalnym — etap C/D.
- Preview auth, krótkotrwałe credentiale git, kolejka zasobów: poza MVP.

## Następna bramka: etap C
Mini IDE zakładki mobilne w standalone Code + Guardian kontekst codespace + Zakon executor_ref, testy CS07/CS14/CS16; przedtem przeniesienie diffu na świeży branch i żywy Docker test CS01–CS15.
