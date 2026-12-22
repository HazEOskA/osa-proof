# OSA Guardian Mobile v1.0 — implementation

CLAIM ≠ PROOF. Guardian is integrated into the existing standalone OSA Proof
APK; it is not a separate chatbot and does not introduce a fake executor.

## Architecture

- `client/src/guardian/Guardian.tsx` — collapsible, draggable OSA mascot
  overlay mounted in the app shell and the direct Chat view. PL/EN, viewport-
  capped panel (`min(94vw, 390px)`, `min(86dvh, 650px)`), positioned above the
  bottom navigation. PairWizard QR overlay remains above Guardian.
- `client/src/guardian/context.ts` — offline allowlist registry of APK screens
  with PL/EN teach text, next step, guide steps and highlight target.
- `client/src/guardian/core.ts` — pure policy: numeric commands 0–9,
  capability allowlist, plan creation, Human Gate decision, idempotency,
  prompt-injection classification, progress sanitization, recovery advice and
  honest status. No React, network or LLM dependency.
- Existing proof layer — EXECUTE calls the existing `createReceipt` action
  only after a separate Human Gate. VERIFY calls `verifyReceipt`. AUDIT reads
  `getState`, `missionReplay` and `getContractRegistry`.

## Modes

- TEACH: offline screen explanation and next step.
- GUIDE: highlights `data-guardian-target`; the user clicks themselves.
  Guardian performs no synthetic clicks.
- EXECUTE: plan → exact scope → Human Gate → allowlisted existing action →
  receipt → verification. Network-agent delegation offline is BLOCKED.
- VERIFY: recomputes receipt checks. Integrity is not content truth.
- RECOVERY: maps chain conflict, GATED, auth, offline and FAIL errors to safe
  next steps inside approved scope.

## Numeric commands

`1` approve/execute prepared plan, `2` stop/no consent, `3` tests/verify,
`4` plan, `5` audit, `6` repair advice, `7` next task, `8` status,
`9` rollback pending plan, `0` immediate stop. Command `1` never replaces the
separate Human Gate checkbox. STOP cancels a pending plan and lists completed
operations; written receipts remain append-only history.

## Permissions and proof

- Deny-by-default allowlist: read `getState`, `verifyReceipt`,
  `missionReplay`, `getContractRegistry`; write `createReceipt` only.
- User/LLM text is untrusted. It cannot grant permissions, approve a gate or
  become execution proof. Prompt-injection patterns are blocked.
- Idempotency keys are stored in sanitized local progress; duplicates are
  blocked before execution.
- Progress is localStorage allowlist-only and secret-shaped fields are removed.
- No new Android permissions and no Accessibility access.
- Embedded mode is a local-owner device (`viewer.isOwner=true`). Roles and
  tenant isolation are enforced only in remote mode; Guardian discloses this
  in UI and G08 remains GATED until remote proof exists.
- Dashboard durable executor/adapters are not present in the APK. Guardian
  EXECUTE is limited to existing standalone actions; fleet/MCP network work is
  BLOCKED offline rather than simulated.

## Tests

Run:

```bash
bun scripts/test-guardian.ts --json docs/guardian/OSA_GUARDIAN_TEST_REPORT_v1.0.json
bun scripts/test-embedded.ts
bun scripts/test-import-replace.ts
bun scripts/test-pair-qr.ts
bun run build:client
```

G01–G16 use the mission enumeration. Unit, integration-embedded,
layout/static and regression checks are labelled; mocks are named. GATED is
excluded from the PASS denominator. Physical S22 layout/restart/WebView checks
remain gated subchecks until Osa tests the APK.

## Build APK

Requirements: Bun, JDK 17, Android SDK 35.

```bash
bun run build:client
bun x cap sync android
cd android
./gradlew assembleDebug
```

In the Muse sandbox, Java egress is blocked, so previous APKs were finished
with the repository's local Maven/finish scripts. The resulting debug APK must
be verified with `apksigner verify`, `zipalign -c` and `aapt2 dump badging`
before delivery. Runtime on a physical S22 is UNKNOWN until installed there.
