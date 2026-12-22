import type { MerkleProofV1 } from "../../contracts/src";
import { digest, sha256Hex } from "./canonical";
import {
  createMerkleProofFromDigests,
  merkleRootFromDigests,
  verifyMerkleProofV1,
} from "./merkle";

// Receipt provenance patterns, implemented on existing OSA primitives only
// (canonical JSON digest + Merkle inclusion proofs). No new dependency:
//  - informed_by handoff: a receiver verifies record hashes and Merkle
//    inclusion against an expected root before signing further work.
//    Only commitments travel in the reference; record payloads do not.
//  - worktree-bound check receipt: the fingerprint of the checked files is
//    sealed with the verdict, so editing a file after PASS makes the
//    verdict STALE instead of silently keeping the old PASS.

const DIGEST_RE = /^[0-9a-f]{64}$/;

// --- informed_by handoff ---------------------------------------------------

export interface InformedByRef {
  record_digest: string;
  proof: MerkleProofV1;
}

export interface InformedByHandoff {
  schema: "osa.informed_by_handoff.v1";
  merkle_root: string;
  informed_by: InformedByRef[];
}

export function handoffRecordDigest(record: unknown): string {
  return digest({ schema: "osa.handoff_record.v1", record });
}

/** Commitments for the records a next action claims to be informed by. */
export function createInformedByHandoff(records: unknown[]): InformedByHandoff {
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error("at least one handoff record is required");
  }
  const digests = records.map(handoffRecordDigest);
  if (new Set(digests).size !== digests.length) {
    throw new Error("duplicate handoff record digest");
  }
  return {
    schema: "osa.informed_by_handoff.v1",
    merkle_root: merkleRootFromDigests(digests),
    informed_by: digests.map((record_digest, index) => ({
      record_digest,
      proof: createMerkleProofFromDigests(digests, index),
    })),
  };
}

export interface HandoffVerification {
  ok: boolean;
  errors: string[];
}

/**
 * Receiver-side gate: every supplied record must hash to its reference and
 * carry a valid inclusion proof for the expected (trusted) Merkle root.
 * A substituted record, a forged proof, or a root the receiver did not
 * expect all fail closed.
 */
export function verifyInformedByHandoff(params: {
  records: unknown[];
  handoff: InformedByHandoff;
  expected_merkle_root: string;
}): HandoffVerification {
  const errors: string[] = [];
  try {
    const { records, handoff, expected_merkle_root } = params;
    if (!handoff || handoff.schema !== "osa.informed_by_handoff.v1") {
      return { ok: false, errors: ["unknown handoff schema"] };
    }
    if (!DIGEST_RE.test(expected_merkle_root ?? "") || handoff.merkle_root !== expected_merkle_root) {
      errors.push("handoff merkle root does not match the expected root");
    }
    if (!Array.isArray(records) || !Array.isArray(handoff.informed_by) ||
        records.length === 0 || records.length !== handoff.informed_by.length) {
      errors.push("record count does not match informed_by references");
      return { ok: false, errors };
    }
    const seen = new Set<string>();
    records.forEach((record, index) => {
      const ref = handoff.informed_by[index];
      const recordDigest = handoffRecordDigest(record);
      if (!ref || ref.record_digest !== recordDigest) {
        errors.push(`record ${index} digest does not match its informed_by reference`);
        return;
      }
      if (seen.has(recordDigest)) errors.push(`record ${index} is a duplicate`);
      seen.add(recordDigest);
      if (!ref.proof || ref.proof.leaf_digest !== recordDigest ||
          ref.proof.leaf_index !== index ||
          ref.proof.merkle_root !== expected_merkle_root ||
          !verifyMerkleProofV1(ref.proof)) {
        errors.push(`record ${index} merkle inclusion proof rejected`);
      }
    });
  } catch {
    errors.push("invalid handoff input");
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Domain-separated payload binding the next action to the verified context.
 * Sign this digest with the existing Ed25519 signer only after
 * verifyInformedByHandoff passes; this helper refuses unverified context.
 */
export function informedBySigningPayload(params: {
  next_action_digest: string;
  records: unknown[];
  handoff: InformedByHandoff;
  expected_merkle_root: string;
}): { schema: "osa.informed_by_signing.v1"; next_action_digest: string; merkle_root: string; informed_by: string[] } {
  if (!DIGEST_RE.test(params.next_action_digest ?? "")) {
    throw new Error("next_action_digest must be a lowercase sha256 hex digest");
  }
  const verification = verifyInformedByHandoff(params);
  if (!verification.ok) {
    throw new Error(`informed_by handoff rejected: ${verification.errors.join("; ")}`);
  }
  return {
    schema: "osa.informed_by_signing.v1",
    next_action_digest: params.next_action_digest,
    merkle_root: params.expected_merkle_root,
    informed_by: params.handoff.informed_by.map((ref) => ref.record_digest),
  };
}

// --- worktree-bound check receipt ------------------------------------------

export interface WorktreeFile {
  path: string;
  content: string | Buffer;
}

export interface WorktreeFingerprint {
  fingerprint: string;
  file_digests: { path: string; sha256: string }[];
}

/** Order-independent fingerprint of the exact file contents that were checked. */
export function worktreeFingerprint(files: WorktreeFile[]): WorktreeFingerprint {
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error("at least one worktree file is required");
  }
  const file_digests = files.map((file) => {
    if (!file || typeof file.path !== "string" || file.path.length === 0 ||
        file.path.startsWith("/") || file.path.split("/").includes("..")) {
      throw new Error("worktree file path must be a non-empty relative path");
    }
    return { path: file.path, sha256: sha256Hex(file.content) };
  }).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  if (new Set(file_digests.map((f) => f.path)).size !== file_digests.length) {
    throw new Error("duplicate worktree file path");
  }
  return {
    fingerprint: digest({ schema: "osa.worktree_fingerprint.v1", file_digests }),
    file_digests,
  };
}

export interface CheckReceipt {
  schema: "osa.check_receipt.v1";
  check_id: string;
  verdict: "PASS" | "FAIL";
  worktree_fingerprint: string;
  file_digests: { path: string; sha256: string }[];
  receipt_digest: string;
}

/** Seal a check verdict together with the fingerprint of what was checked. */
export function sealCheckReceipt(params: {
  check_id: string;
  verdict: "PASS" | "FAIL";
  files: WorktreeFile[];
}): CheckReceipt {
  if (typeof params.check_id !== "string" || params.check_id.length === 0) {
    throw new Error("check_id is required");
  }
  if (params.verdict !== "PASS" && params.verdict !== "FAIL") {
    throw new Error("verdict must be PASS or FAIL");
  }
  const { fingerprint, file_digests } = worktreeFingerprint(params.files);
  const body = {
    schema: "osa.check_receipt.v1" as const,
    check_id: params.check_id,
    verdict: params.verdict,
    worktree_fingerprint: fingerprint,
    file_digests,
  };
  return { ...body, receipt_digest: digest(body) };
}

export type CheckReceiptStatus = "PASS" | "FAIL" | "STALE";

/**
 * Re-verify against the current files. A tampered receipt is FAIL; any
 * edit, addition, or removal after sealing is STALE — never the old PASS.
 */
export function verifyCheckReceipt(
  receipt: CheckReceipt,
  currentFiles: WorktreeFile[],
): { status: CheckReceiptStatus; reason: string } {
  try {
    if (!receipt || receipt.schema !== "osa.check_receipt.v1" ||
        (receipt.verdict !== "PASS" && receipt.verdict !== "FAIL") ||
        !DIGEST_RE.test(receipt.worktree_fingerprint ?? "") ||
        !DIGEST_RE.test(receipt.receipt_digest ?? "")) {
      return { status: "FAIL", reason: "unknown or malformed check receipt" };
    }
    const { receipt_digest, ...body } = receipt;
    if (digest(body) !== receipt_digest) {
      return { status: "FAIL", reason: "check receipt digest does not match its body" };
    }
    // The sealed fingerprint must commit to exactly the sealed file digests.
    const expectedFingerprint = digest({
      schema: "osa.worktree_fingerprint.v1",
      file_digests: [...receipt.file_digests].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
    });
    if (expectedFingerprint !== receipt.worktree_fingerprint) {
      return { status: "FAIL", reason: "sealed fingerprint does not match sealed file digests" };
    }
    // An empty current set means every checked file was removed. That is a
    // worktree change, not a malformed receipt, so the sealed verdict is STALE.
    if (!Array.isArray(currentFiles)) {
      return { status: "FAIL", reason: "invalid check receipt input" };
    }
    if (currentFiles.length === 0) {
      return { status: "STALE", reason: "worktree changed after the check was sealed" };
    }
    const current = worktreeFingerprint(currentFiles);
    if (current.fingerprint !== receipt.worktree_fingerprint) {
      return { status: "STALE", reason: "worktree changed after the check was sealed" };
    }
    return { status: receipt.verdict, reason: "worktree fingerprint matches the sealed check" };
  } catch {
    return { status: "FAIL", reason: "invalid check receipt input" };
  }
}
