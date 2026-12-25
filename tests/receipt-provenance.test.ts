import assert from "node:assert/strict";
import { generateKeyPairSync, sign, verify } from "node:crypto";
import test from "node:test";
import {
  canonicalJson,
  createInformedByHandoff,
  digest,
  informedBySigningPayload,
  sealCheckReceipt,
  verifyCheckReceipt,
  verifyInformedByHandoff,
  worktreeFingerprint,
} from "../packages/proof-core/src";

// Provenance patterns only (informed_by handoff + worktree-bound check
// receipt), built on existing canonical/Merkle primitives. No new dependency.

const RECORDS = [
  { tool: "search", result_digest: "a".repeat(64) },
  { tool: "read_file", path: "src/index.ts", result_digest: "b".repeat(64) },
  { decision: "proceed", informed_by_count: 2 },
];

test("informed_by: receiver verifies record hashes and Merkle inclusion", () => {
  const handoff = createInformedByHandoff(RECORDS);
  // References carry commitments only, never the record payloads.
  assert.equal(JSON.stringify(handoff).includes("search"), false);
  const result = verifyInformedByHandoff({
    records: RECORDS,
    handoff,
    expected_merkle_root: handoff.merkle_root,
  });
  assert.deepEqual(result, { ok: true, errors: [] });
});

test("informed_by: substituted record is rejected before signing", () => {
  const handoff = createInformedByHandoff(RECORDS);
  const tampered = [RECORDS[0], { ...RECORDS[1], path: "src/evil.ts" }, RECORDS[2]];
  const result = verifyInformedByHandoff({
    records: tampered,
    handoff,
    expected_merkle_root: handoff.merkle_root,
  });
  assert.equal(result.ok, false);
  assert.throws(
    () => informedBySigningPayload({
      next_action_digest: digest({ action: "deploy" }),
      records: tampered,
      handoff,
      expected_merkle_root: handoff.merkle_root,
    }),
    /informed_by handoff rejected/,
  );
});

test("informed_by: forged proof step and unexpected root are rejected", () => {
  const handoff = createInformedByHandoff(RECORDS);
  const forged = structuredClone(handoff);
  forged.informed_by[0].proof.steps[0].hash = "0".repeat(64);
  assert.equal(verifyInformedByHandoff({
    records: RECORDS, handoff: forged, expected_merkle_root: handoff.merkle_root,
  }).ok, false);
  assert.equal(verifyInformedByHandoff({
    records: RECORDS, handoff, expected_merkle_root: "f".repeat(64),
  }).ok, false);
  // A self-consistent handoff over different records still fails the
  // receiver's expected root.
  const other = createInformedByHandoff([{ tool: "other" }]);
  assert.equal(verifyInformedByHandoff({
    records: [{ tool: "other" }], handoff: other, expected_merkle_root: handoff.merkle_root,
  }).ok, false);
});

test("informed_by: verified context can be signed with Ed25519", () => {
  const handoff = createInformedByHandoff(RECORDS);
  const payload = informedBySigningPayload({
    next_action_digest: digest({ action: "deploy" }),
    records: RECORDS,
    handoff,
    expected_merkle_root: handoff.merkle_root,
  });
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const bytes = Buffer.from(canonicalJson(payload), "utf8");
  const signature = sign(null, bytes, privateKey);
  assert.equal(verify(null, bytes, publicKey, signature), true);
  assert.equal(payload.informed_by.length, RECORDS.length);
});

const FILES = [
  { path: "src/index.ts", content: "export const answer = 42;\n" },
  { path: "src/check.ts", content: "assert(answer === 42);\n" },
];

test("check receipt: unchanged worktree keeps the sealed PASS", () => {
  const receipt = sealCheckReceipt({ check_id: "unit", verdict: "PASS", files: FILES });
  // File order does not matter; content does.
  assert.equal(verifyCheckReceipt(receipt, [...FILES].reverse()).status, "PASS");
  assert.equal(
    worktreeFingerprint(FILES).fingerprint,
    worktreeFingerprint([...FILES].reverse()).fingerprint,
  );
});

test("check receipt: editing a file after PASS makes the verdict STALE", () => {
  const receipt = sealCheckReceipt({ check_id: "unit", verdict: "PASS", files: FILES });
  const edited = [FILES[0], { path: "src/check.ts", content: "assert(true);\n" }];
  assert.equal(verifyCheckReceipt(receipt, edited).status, "STALE");
  // Added or removed files are stale too, not a silent PASS.
  assert.equal(verifyCheckReceipt(receipt, [...FILES, { path: "src/new.ts", content: "" }]).status, "STALE");
  assert.equal(verifyCheckReceipt(receipt, [FILES[0]]).status, "STALE");
  // Removing every checked file leaves a valid receipt whose worktree is gone.
  assert.equal(verifyCheckReceipt(receipt, []).status, "STALE");
});

test("check receipt: tampered receipt body is FAIL, sealed FAIL stays FAIL", () => {
  const receipt = sealCheckReceipt({ check_id: "unit", verdict: "FAIL", files: FILES });
  assert.equal(verifyCheckReceipt(receipt, FILES).status, "FAIL");
  const flipped = { ...receipt, verdict: "PASS" as const };
  assert.equal(verifyCheckReceipt(flipped, FILES).status, "FAIL");
});
