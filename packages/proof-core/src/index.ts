import { createHash, createPublicKey, verify as verifySignature } from "node:crypto";
import {
  AcceptanceRequirement,
  ClaimAttributionMode,
  ClaimEnforcement,
  EvidenceRecord,
  ExecutionBinding,
  Mission,
  ObservationCheck,
  ProofReceipt,
  RequirementVerdict,
  RunVerdict,
  TeamGraph,
  ToolCallRecord,
  VerifierObservation,
  VerifierProducer,
} from "../../contracts/src";
import { canonicalJson, digest, digestWithout } from "./canonical";
import { attributeExternalClaims, verifyRuntimeToolCall } from "./source-attribution";

export * from "./canonical";
export * from "./mission-verifier";
export * from "./artifact-content";
export * from "./source-attribution";
export * from "./claim-verification";
export * from "./escape-scanner";
export * from "./context-detector";
export * from "./poc-runner";
export * from "./deterministic-validators";
export * from "./handoff-provenance";

export const RUNTIME_EXECUTION_REQUIREMENT_ID = "__runtime_execution__";

const VERIFIER: VerifierProducer = { type: "verifier", name: "osa-proof-deterministic", version: "2" };

function readField(data: Record<string, unknown>, field: string): unknown {
  return field.split(".").reduce<unknown>((current, segment) => {
    if (current === null || typeof current !== "object") return undefined;
    return (current as Record<string, unknown>)[segment];
  }, data);
}

export function bindingFor(graph: TeamGraph, mission: Mission, runId: string, executionId: string): ExecutionBinding {
  return {
    organization_id: graph.organization_id,
    project_id: graph.project_id,
    team_id: graph.team_id,
    team_version: graph.version,
    mission_id: mission.mission_id,
    run_id: runId,
    execution_id: executionId,
  };
}

function safeDigest(value: unknown): string | null {
  try {
    return digest(value);
  } catch {
    return null;
  }
}

function canonicalOrString(value: unknown): unknown {
  return value === undefined || safeDigest(value) !== null ? value : String(value);
}

function bindingMatches(record: EvidenceRecord, expected: ExecutionBinding): boolean {
  const flat = {
    organization_id: record.organization_id,
    project_id: record.project_id,
    team_id: record.team_id,
    team_version: record.team_version,
    mission_id: record.mission_id,
    run_id: record.run_id,
    execution_id: record.execution_id,
  };
  if (safeDigest(expected) === null) return false;
  const want = canonicalJson(expected);
  return (
    safeDigest(record.binding) !== null &&
    canonicalJson(record.binding) === want &&
    canonicalJson(flat) === want &&
    record.provenance === "EXECUTOR_EVIDENCE" &&
    record.producer?.type === "executor" &&
    record.producer.agent_id === record.agent_id
  );
}

function evidenceDigestOf(record: EvidenceRecord): string | null {
  try {
    return digestWithout(record, "evidence_sha256");
  } catch {
    return null;
  }
}

function verifyRequirement(
  requirement: AcceptanceRequirement,
  evidence: EvidenceRecord[],
  rejected: Map<string, string>
): RequirementVerdict {
  const candidates = evidence.filter(
    (record) =>
      record.kind === requirement.evidence_kind &&
      (!requirement.agent_id || record.agent_id === requirement.agent_id)
  );

  if (candidates.length === 0) {
    return {
      requirement_id: requirement.requirement_id,
      verdict: "INCOMPLETE",
      evidence_ids: [],
      reason: "required evidence was not produced",
    };
  }

  const accepted = candidates.filter((record) => !rejected.has(record.evidence_id));
  const failedIntegrity = candidates.filter((record) => rejected.has(record.evidence_id));

  const matching = accepted.filter(
    (record) => Object.is(readField(record.data, requirement.field), requirement.expected)
  );

  if (failedIntegrity.length === 0 && matching.length > 0) {
    return {
      requirement_id: requirement.requirement_id,
      verdict: "VERIFIED",
      evidence_ids: matching.map((record) => record.evidence_id),
      reason: "evidence satisfied the explicit acceptance requirement",
    };
  }

  if (failedIntegrity.length > 0) {
    return {
      requirement_id: requirement.requirement_id,
      verdict: "FAILED",
      evidence_ids: failedIntegrity.map((record) => record.evidence_id),
      reason: `evidence failed integrity checks: ${failedIntegrity
        .map((record) => rejected.get(record.evidence_id))
        .join("; ")}`,
    };
  }

  return {
    requirement_id: requirement.requirement_id,
    verdict: "FAILED",
    evidence_ids: candidates.map((record) => record.evidence_id),
    reason: "evidence was produced but did not satisfy the expected value",
  };
}

function aggregateVerdict(verdicts: RequirementVerdict[]): RunVerdict {
  if (verdicts.some((item) => item.verdict === "FAILED")) return "FAILED";
  if (verdicts.some((item) => item.verdict === "INCOMPLETE")) return "INCOMPLETE";
  return "VERIFIED";
}

export function evidenceRoot(refs: ProofReceipt["evidence_refs"]): string {
  return digest(refs);
}

export function sealProofReceipt(body: Omit<ProofReceipt, "proof_id" | "receipt_sha256" | "signature" | "anchor">): ProofReceipt {
  const receiptSha256 = digest(body);
  return { ...body, proof_id: `proof_${receiptSha256}`, receipt_sha256: receiptSha256 };
}

export interface VerifyParams {
  run_id: string;
  execution_id: string;
  graph: TeamGraph;
  mission: Mission;
  evidence: EvidenceRecord[];
  tool_calls?: ToolCallRecord[];
  /** Set only by the runtime host; not mission data. */
  attribution_mode?: ClaimAttributionMode;
  /** Trusted host only. REPORT_ONLY retains heuristic findings without blocking a chat. */
  claim_enforcement?: ClaimEnforcement;
  runtime_failure?: string;
  final_output: unknown;
  created_at: string;
  /** Trusted host only: Ed25519 signer for the sealed receipt. Never from mission/agent input. */
  receipt_signer?: ReceiptSigner;
  /** Re-verify path: signer identity committed in an existing signed receipt, without the private key. */
  receipt_signature_identity?: { key_id: string; public_key_pem: string };
}

export interface ReceiptSigner {
  key_id: string;
  public_key_pem: string;
  sign(payload: unknown): { alg: "Ed25519"; key_id: string; value: string };
}

export interface VerificationResult {
  proof: ProofReceipt;
  observations: VerifierObservation[];
}

export class DeterministicProofVerifier {
  verify(params: VerifyParams): VerificationResult {
    const binding = bindingFor(params.graph, params.mission, params.run_id, params.execution_id);
    const observations: VerifierObservation[] = [];
    const rejected = new Map<string, string>();

    const observe = (
      record: EvidenceRecord,
      check: ObservationCheck,
      ok: boolean,
      reason: string,
      expected?: unknown,
      observed?: unknown
    ): void => {
      const unsealed: VerifierObservation = {
        observation_id: `${binding.run_id}:${binding.execution_id}:observation:${observations.length + 1}`,
        sequence: observations.length + 1,
        provenance: "VERIFIER_OBSERVATION",
        binding: { ...binding },
        producer: { ...VERIFIER },
        evidence_id: String(record.evidence_id),
        check,
        ok,
        expected: canonicalOrString(expected),
        observed: canonicalOrString(observed),
        reason,
        observation_sha256: "",
      };
      unsealed.observation_sha256 = digestWithout(unsealed, "observation_sha256");
      observations.push(unsealed);
      if (!ok && !rejected.has(record.evidence_id)) rejected.set(record.evidence_id, `${check}: ${reason}`);
    };

    for (const record of params.evidence) {
      const bound = bindingMatches(record, binding);
      observe(record, "binding", bound, bound ? "evidence bound to this execution" : "evidence is bound to a different execution context");

      const recomputed = evidenceDigestOf(record);
      const digestOk = recomputed !== null && recomputed === record.evidence_sha256;
      observe(
        record,
        "evidence_digest",
        digestOk,
        digestOk ? "evidence digest recomputed" : "evidence was modified after hashing",
        record.evidence_sha256,
        recomputed
      );

      const claimed = record.data?.content_sha256;
      if (claimed !== undefined || record.content_sha256 !== undefined) {
        const contentOk = typeof claimed === "string"
          ? record.content_sha256 !== undefined && claimed === record.content_sha256
          : claimed === undefined && typeof record.content_sha256 === "string";
        observe(
          record,
          "content_digest",
          contentOk,
          contentOk
            ? "claimed content digest matches core-computed digest"
            : "claimed content digest does not match core-computed digest",
          claimed,
          record.content_sha256
        );
      }
    }

    const requirementVerdicts = params.mission.requirements.map((requirement) =>
      verifyRequirement(requirement, params.evidence, rejected)
    );

    const calls = params.tool_calls ?? [];
    const mode = params.attribution_mode ?? "DEFAULT_ON";
    const attribution = attributeExternalClaims(params.mission, params.final_output, calls, mode);
    if (attribution.active && attribution.claims.length > 0 && params.claim_enforcement!=="REPORT_ONLY") {
      requirementVerdicts.push({
        requirement_id: "__claim_attribution__",
        verdict: attribution.failure_code ? "FAILED" : "VERIFIED",
        evidence_ids: [],
        reason: attribution.failure_code ?? "SOURCE_ATTRIBUTION_VERIFIED",
      });
    }
    const finalOutputSha256 = safeDigest(params.final_output);
    let runtimeFailure = params.runtime_failure;
    if (finalOutputSha256 === null && runtimeFailure === undefined) {
      runtimeFailure = "final output is not canonicalizable";
    }
    if (runtimeFailure !== undefined) {
      requirementVerdicts.push({
        requirement_id: RUNTIME_EXECUTION_REQUIREMENT_ID,
        verdict: "FAILED",
        evidence_ids: [],
        reason: runtimeFailure,
      });
    }

    const evidenceRefs = params.evidence.map((record) => ({
      evidence_id: String(record.evidence_id),
      evidence_sha256: String(record.evidence_sha256),
    }));

    const proof = sealProofReceipt({
      schema: "osa.proof_receipt.v2",
      run_id: binding.run_id,
      execution_id: binding.execution_id,
      organization_id: binding.organization_id,
      project_id: binding.project_id,
      team_id: binding.team_id,
      team_version: binding.team_version,
      mission_id: binding.mission_id,
      binding,
      verdict: aggregateVerdict(requirementVerdicts),
      requirement_verdicts: requirementVerdicts,
      attribution_mode: mode,
      ...(params.claim_enforcement==="REPORT_ONLY" ? {claim_enforcement:"REPORT_ONLY" as const} : {}),
      ...(attribution.active ? {claim_attribution: attribution.claims} : {}),
      ...((attribution.active || calls.length > 0) ? {
        tool_call_refs: calls.map(c => ({tool_call_id:c.tool_call_id, record_sha256:c.record_sha256})),
        tool_call_root: digest(calls.map(c => ({tool_call_id:c.tool_call_id, record_sha256:c.record_sha256}))),
        egress_status: "NOT_ENFORCED" as const,
      } : {}),
      ...((params.receipt_signer || params.receipt_signature_identity) ? {
        signature_status: "SIGNED" as const,
        signature_key_id: (params.receipt_signer ?? params.receipt_signature_identity)!.key_id,
        signature_public_key_pem: (params.receipt_signer ?? params.receipt_signature_identity)!.public_key_pem,
      } : { signature_status: "UNAVAILABLE" as const }),
      anchor_status: "NOT_ANCHORED" as const,
      ...(runtimeFailure !== undefined ? { runtime_failure: runtimeFailure } : {}),
      evidence_ids: evidenceRefs.map((ref) => ref.evidence_id),
      evidence_refs: evidenceRefs,
      evidence_root: evidenceRoot(evidenceRefs),
      observation_refs: observations.map((observation) => ({
        observation_id: observation.observation_id,
        observation_sha256: observation.observation_sha256,
      })),
      final_output_sha256: finalOutputSha256,
      created_at: params.created_at,
      verifier: { name: "osa-proof-deterministic", version: "2" },
    });

    if (params.receipt_signer) {
      // Fail closed: a configured signer that cannot produce a valid signature
      // must never yield a receipt claiming SIGNED.
      const signature = params.receipt_signer.sign(receiptProvenancePayload(proof));
      if (signature.alg !== "Ed25519" || signature.key_id !== params.receipt_signer.key_id ||
          !/^[A-Za-z0-9_-]{86}$/.test(signature.value)) {
        throw new Error("RECEIPT_SIGNING_FAILED");
      }
      proof.signature = signature;
    }

    return { proof, observations };
  }
}

/** Attach a confirmed external anchor. ANCHORED is never set without a tx bound to this receipt. */
export function attachReceiptAnchor(receipt: ProofReceipt, anchor: NonNullable<ProofReceipt["anchor"]>): ProofReceipt {
  if (anchor.network !== "solana-devnet" || anchor.receipt_sha256 !== receipt.receipt_sha256 ||
      !anchor.transaction_ref?.trim() || !anchor.program_id?.trim() ||
      !Number.isSafeInteger(anchor.slot) || anchor.slot < 0) {
    throw new Error("RECEIPT_ANCHOR_INVALID");
  }
  return { ...receipt, anchor_status: "ANCHORED", anchor: { ...anchor } };
}

export interface ReceiptIntegrityResult {
  ok: boolean;
  errors: string[];
}

// Recomputes every digest a receipt commits to. Detects any change to the receipt,
// its evidence, its observations or the final output made after sealing, unless all
// of them are recomputed consistently; anchoring receipt_sha256 outside the process
// (signatures, transparency log) is future work.
export function verifyProofReceipt(params: {
  receipt: ProofReceipt;
  evidence: EvidenceRecord[];
  observations: VerifierObservation[];
  final_output: unknown;
  tool_calls?: ToolCallRecord[];
}): ReceiptIntegrityResult {
  const { receipt } = params;
  const errors: string[] = [];

  let recomputedReceipt: string | null = null;
  try {
    const { proof_id: _id, receipt_sha256: _sha, signature: _sig, anchor: _anchor, anchor_status: _anchorStatus, ...body } = receipt;
    // anchor_status is detached state (NOT_ANCHORED at seal, ANCHORED after
    // external confirmation); the sealed body commits to NOT_ANCHORED.
    recomputedReceipt = digest(receipt.anchor_status === undefined ? body : { ...body, anchor_status: "NOT_ANCHORED" });
  } catch {
    errors.push("receipt is not canonicalizable");
  }
  if (recomputedReceipt !== receipt.receipt_sha256) errors.push("receipt_sha256 does not match receipt contents");
  if (receipt.proof_id !== `proof_${receipt.receipt_sha256}`) errors.push("proof_id does not commit to receipt_sha256");

  const recomputedRefs = params.evidence.map((record) => ({
    evidence_id: record.evidence_id,
    evidence_sha256: evidenceDigestOf(record),
  }));
  if (safeDigest(recomputedRefs) !== safeDigest(receipt.evidence_refs)) {
    errors.push("evidence does not match receipt evidence_refs");
  }
  if (safeDigest(receipt.evidence_refs) !== receipt.evidence_root) errors.push("evidence_root does not match evidence_refs");
  for (const record of params.evidence) {
    if (!bindingMatches(record, receipt.binding)) errors.push(`evidence ${record.evidence_id} is not bound to this receipt`);
  }

  const recomputedObservations = params.observations.map((observation) => {
    let sha: string | null = null;
    try {
      sha = digestWithout(observation, "observation_sha256");
    } catch {
      sha = null;
    }
    return { observation_id: observation.observation_id, observation_sha256: sha };
  });
  if (safeDigest(recomputedObservations) !== safeDigest(receipt.observation_refs)) {
    errors.push("observations do not match receipt observation_refs");
  }

  if (receipt.tool_call_refs !== undefined || receipt.tool_call_root !== undefined) {
    const calls = params.tool_calls ?? [];
    const refs = calls.map(c => ({tool_call_id:c.tool_call_id, record_sha256:c.record_sha256}));
    if (!calls.every(c => verifyRuntimeToolCall(c) &&
      c.run_id === receipt.run_id && c.execution_id === receipt.execution_id &&
      c.operation_id.startsWith(receipt.execution_id + ":op:"))) {
      errors.push("tool call response or execution binding rejected");
    }
    if (safeDigest(refs) !== safeDigest(receipt.tool_call_refs) ||
        safeDigest(refs) !== receipt.tool_call_root) {
      errors.push("tool call evidence does not match receipt");
    }
  }
  if (safeDigest(params.final_output) !== receipt.final_output_sha256) {
    errors.push("final output does not match final_output_sha256");
  }
  if (receipt.signature_status === "SIGNED") {
    const sig = receipt.signature;
    if (!sig || !receipt.signature_public_key_pem || !receipt.signature_key_id) {
      errors.push("receipt claims SIGNED without a signature");
    } else {
      try {
        const key = createPublicKey(receipt.signature_public_key_pem);
        const keyId = `ed25519:${createHash("sha256").update(key.export({ type: "spki", format: "der" })).digest("hex").slice(0, 32)}`;
        const bytes = Buffer.from(sig.value, "base64url");
        if (key.asymmetricKeyType !== "ed25519" || sig.alg !== "Ed25519" ||
            sig.key_id !== receipt.signature_key_id || sig.key_id !== keyId ||
            bytes.length !== 64 || bytes.toString("base64url") !== sig.value ||
            !verifySignature(null, Buffer.from(canonicalJson(receiptProvenancePayload(receipt)), "utf8"), key, bytes)) {
          errors.push("receipt signature verification failed");
        }
      } catch {
        errors.push("receipt signature verification failed");
      }
    }
  } else if (receipt.signature !== undefined) {
    errors.push("unsigned receipt carries a signature");
  }
  if (receipt.anchor_status === "ANCHORED") {
    const anchor = receipt.anchor;
    if (!anchor || anchor.network !== "solana-devnet" || anchor.receipt_sha256 !== receipt.receipt_sha256 ||
        !anchor.transaction_ref?.trim() || !anchor.program_id?.trim() ||
        !Number.isSafeInteger(anchor.slot) || anchor.slot < 0) {
      errors.push("receipt claims ANCHORED without a bound anchor record");
    }
  } else if (receipt.anchor !== undefined) {
    errors.push("unanchored receipt carries an anchor record");
  }

  return { ok: errors.length === 0, errors };
}
export * from "./merkle";

/** Detached attestation; the public key and expected binding must come from the trusted caller. */
export interface ReceiptProvenanceSignature {
  alg: "Ed25519";
  key_id: string;
  value: string;
}

const provenanceBindingFields: (keyof ExecutionBinding)[] = [
  "organization_id", "project_id", "team_id", "team_version", "mission_id", "run_id", "execution_id",
];

/** Construct the domain-separated payload to sign using the existing Trust Fabric signer. */
export function receiptProvenancePayload(receipt: ProofReceipt) {
  return {
    schema: "osa.receipt_provenance.v1" as const,
    receipt_sha256: receipt.receipt_sha256,
    binding: Object.fromEntries(provenanceBindingFields.map(field => [field, receipt.binding[field]])),
  };
}

/** Verifies an issuer signature, not execution authenticity, freshness or key ownership. */
export function verifyTrustedReceiptProvenance(params: Parameters<typeof verifyProofReceipt>[0] & {
  signature?: ReceiptProvenanceSignature;
  trusted_public_key_pem?: string;
  expected_binding: ExecutionBinding;
}): { status: "PASS" | "FAIL" | "UNKNOWN"; reason: string } {
  if (!params.signature || !params.trusted_public_key_pem) return { status: "UNKNOWN", reason: "signature or trusted key unavailable" };
  try {
    const receipt = params.receipt;
    if (receipt.schema !== "osa.proof_receipt.v2" || !/^[0-9a-f]{64}$/.test(receipt.receipt_sha256) ||
        !params.expected_binding || !receipt.binding || provenanceBindingFields.some(field =>
          typeof params.expected_binding[field] !== "string" || !params.expected_binding[field] ||
          receipt.binding[field] !== params.expected_binding[field] || receipt[field] !== receipt.binding[field])) {
      return { status: "FAIL", reason: "receipt binding rejected" };
    }
    if (!verifyProofReceipt(params).ok) return { status: "FAIL", reason: "receipt integrity rejected" };
    const sig = params.signature;
    const key = createPublicKey(params.trusted_public_key_pem);
    const keyId = `ed25519:${createHash("sha256").update(key.export({ type: "spki", format: "der" })).digest("hex").slice(0, 32)}`;
    if (key.asymmetricKeyType !== "ed25519" || sig.alg !== "Ed25519" || sig.key_id !== keyId ||
        typeof sig.value !== "string" || !/^[A-Za-z0-9_-]{86}$/.test(sig.value)) {
      return { status: "FAIL", reason: "signature or trusted key rejected" };
    }
    const bytes = Buffer.from(sig.value, "base64url");
    if (bytes.length !== 64 || bytes.toString("base64url") !== sig.value ||
        !verifySignature(null, Buffer.from(canonicalJson(receiptProvenancePayload(receipt)), "utf8"), key, bytes)) {
      return { status: "FAIL", reason: "signature verification failed" };
    }
    return { status: "PASS", reason: "receipt integrity and trusted issuer signature verified" };
  } catch {
    return { status: "FAIL", reason: "invalid provenance input" };
  }
}
