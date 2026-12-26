# OSA CodeSpace etap D — raport, 22.12.2026

Lokalny MVP, bez push/merge/deployu, budżet 0. CLAIM ≠ PROOF.

## Co zbudowane
- `packages/workspace-runtime/src/proof-engine.ts` — Proof Engine: append-only dziennik
  13 typów zdarzeń (workspace.created/started/stopped, file.changed,
  command.started/completed, build.completed, test.completed, checkpoint.created,
  verification.completed, approval.required/granted, pr.prepared), hash-chain
  SHA-256 (seq + prev_hash + kanoniczny payload, genesis = 64 zera), `verifyChain`
  wykrywa tamper/usunięcie/przestawienie. Walidacja payloadów per typ
  (exit_code, snapshot_sha256, approver human). Redakcja sekretów przed zapisem
  i hashem: Bearer, sk-/ghp_/github_pat_/xox/AKIA, JWT, bloki PRIVATE KEY,
  pary password/secret/token/api_key=…, env `*_KEY/*_TOKEN/*_SECRET=…`;
  goły hash snapshotu celowo zostaje. Receipt wyłącznie jako ref
  (`rcp_…` / `receipt:…` / `#n`) do istniejącego systemu — silnik nie wystawia receiptów.
- `packages/builder-core/src/pre-pr-gate.ts` — Pre-PR Gate: base SHA, snapshot hash
  liczony z bieżących plików (nie z deklaracji), zmienione pliki + diff (pokrycie
  nagłówków `+++ b/`), komendy + exit codes + logi redagowane, receipt ref, ryzyko,
  Human Approval. Decyzja READY_FOR_PR / BLOCKED / FAIL z listą checks i reasons.
  `evaluateAndRecord` zapisuje approval.required przy braku zgody i pr.prepared
  wyłącznie przy READY; żadnego push/merge — wykonanie PR należy do człowieka/repo.

## Reguły twarde (udowodnione testami)
- Zmiana kodu po testach ⇒ STALE_VERIFICATION, PASS unieważniony, BLOCKED do retestu.
- Approval na inny snapshot ⇒ STALE_APPROVAL, BLOCKED.
- FAIL weryfikacji albo dowolnej komendy (exit ≠ 0) ⇒ FAIL, PR zablokowany.
- Agent nie zatwierdza własnego wyniku: self-approval (też podszyty pod human)
  i approver nie-człowiek ⇒ FAIL w bramce, odmowa także w dzienniku zdarzeń.
- Brak receipt ref / approval / diffu / komend, ryzyko critical ⇒ BLOCKED, nigdy ciche PASS.

## Testy: 13 PASS / 0 FAIL (bun test, etap B + D, 74 expect)
CS11 hash-chain 13 zdarzeń + tamper/usunięcie/przestawienie PASS ·
CS12 READY + stale verification + FAIL blokuje + brak receiptu PASS ·
CS13 approval.required / self-approval FAIL / stale approval PASS ·
CS17 redakcja w logach, payloadach i wyniku bramki PASS.
Etap B CS01–CS15 (9 testów) bez regresji.

## BLOCKED / UNKNOWN uczciwie
- Dziennik w pamięci procesu; trwała persystencja (SQLite/repo) i wpięcie
  w istniejący receipt OSA Proof poza diffem lokalnym — receipt tylko ref.
- Diff przekazywany przez wywołującego; generowanie diffu z gita i samo
  utworzenie PR poza zakresem (gate przygotowuje decyzję, nie pushuje).
- Ryzyko critical blokuje bez ścieżki override — celowo, do decyzji Osy.
