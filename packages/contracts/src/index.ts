export * from "./mission-kernel";
export * from "./brain";
export * from "./code";
export type RunVerdict = "VERIFIED" | "FAILED" | "INCOMPLETE";

export type EdgeKind = "handoff";

export interface AgentNode {
  // Optional UI asset reference; it does not alter the execution role.
  avatar_ref?: string;
  agent_id: string;
  role: string;
  executor_ref: string;
  model_ref?: string;
  tool_capabilities?: string[];
  memory_ref?: string;
  policy_ref?: string;
}

export interface TeamEdge {
  edge_id: string;
  from_agent_id: string;
  to_agent_id: string;
  kind: EdgeKind;
}

export interface TeamGraph {
  organization_id: string;
  project_id: string;
  team_id: string;
  version: string;
  agents: AgentNode[];
  edges: TeamEdge[];
  policy_refs?: string[];
}

export interface EvidenceFieldEqualsRequirement {
  requirement_id: string;
  type: "evidence_field_equals";
  evidence_kind: string;
  field: string;
  expected: unknown;
  agent_id?: string;
}

export type AcceptanceRequirement = EvidenceFieldEqualsRequirement;

export interface Mission {
  policy?: import("./mission-kernel").MissionPolicy;
  budget?: import("./mission-kernel").MissionBudget;
  organization_id: string;
  project_id: string;
  mission_id: string;
  team_id: string;
  team_version: string;
  objective: string;
  entry_agent_id: string;
  input: unknown;
  requirements: AcceptanceRequirement[];
  attempt?: number;
}

export type RuntimeEventType =
  | "RUN_CREATED"
  | "RUN_STARTED"
  | "AGENT_STARTED"
  | "AGENT_COMPLETED"
  | "AGENT_FAILED"
  | "HANDOFF_CREATED"
  | "EVIDENCE_RECORDED"
  | "VERIFICATION_STARTED"
  | "VERIFICATION_PASSED"
  | "TOOL_CALL_STARTED"
  | "TOOL_CALL_COMPLETED"
  | "TOOL_CALL_FAILED"
  | "CLAIM_ATTRIBUTION_CHECKED"
  | "VERIFICATION_FAILED"
  | "RUN_VERIFIED"
  | "RUN_FAILED"
  | "RUN_INCOMPLETE";

export interface RuntimeEvent {
  event_id: string;
  run_id: string;
  // Absent only on events persisted before proof receipt v2.
  execution_id?: string;
  sequence: number;
  type: RuntimeEventType;
  organization_id: string;
  project_id: string;
  team_id: string;
  team_version: string;
  mission_id: string;
  agent_id?: string;
  payload: Record<string, unknown>;
}

export type EvidenceProvenance = "EXECUTOR_EVIDENCE" | "VERIFIER_OBSERVATION";

// Identifies exactly one execution of one mission against one Team Graph version.
// run_id is deterministic per mission attempt; execution_id is unique per runtime.run().
export interface ExecutionBinding {
  organization_id: string;
  project_id: string;
  team_id: string;
  team_version: string;
  mission_id: string;
  run_id: string;
  execution_id: string;
}

export interface ExecutorProducer {
  type: "executor";
  agent_id: string;
  executor_ref: string;
  operation_id: string;
}

export interface VerifierProducer {
  type: "verifier";
  name: string;
  version: string;
}

export interface EvidenceInput {
  kind: string;
  data: Record<string, unknown>;
  // Raw artifact content. Core hashes it (content_sha256, content_bytes) and does not store it.
  content?: string;
}

export interface EvidenceRecord {
  evidence_id: string;
  run_id: string;
  execution_id: string;
  sequence: number;
  organization_id: string;
  project_id: string;
  team_id: string;
  team_version: string;
  mission_id: string;
  agent_id: string;
  provenance: "EXECUTOR_EVIDENCE";
  binding: ExecutionBinding;
  producer: ExecutorProducer;
  kind: string;
  data: Record<string, unknown>;
  content_sha256?: string;
  content_bytes?: number;
  // Computed by core over the canonical record (all fields except this one).
  evidence_sha256: string;
}

export type ObservationCheck = "binding" | "evidence_digest" | "content_digest";

// Produced by the verifier, never by an executor. Same process as the runtime:
// it separates provenance, it does not establish external trust by itself.
export interface VerifierObservation {
  observation_id: string;
  sequence: number;
  provenance: "VERIFIER_OBSERVATION";
  binding: ExecutionBinding;
  producer: VerifierProducer;
  evidence_id: string;
  check: ObservationCheck;
  ok: boolean;
  expected?: unknown;
  observed?: unknown;
  reason: string;
  observation_sha256: string;
}

export interface RequirementVerdict {
  requirement_id: string;
  verdict: RunVerdict;
  evidence_ids: string[];
  reason: string;
}

export interface EvidenceRef {
  evidence_id: string;
  evidence_sha256: string;
}

export interface ObservationRef {
  observation_id: string;
  observation_sha256: string;
}

/** Produced inside runtime, never copied from executor-supplied evidence. */
export interface ToolCallRecord {
  tool_call_id: string;
  run_id: string;
  execution_id: string;
  operation_id: string;
  agent_id: string;
  tool_ref: string;
  request_sha256: string;
  response_sha256: string;
  response: unknown;
  record_sha256: string;
}
/** Runtime-owned attribution mode, never sourced from mission input or an executor. */
export type ClaimAttributionMode = "DEFAULT_ON" | "CONTROL_PLANE_NO_EXTERNAL_FACTS";
/** Trusted runtime-host policy for enforcing vs reporting legacy heuristic findings. */
export type ClaimEnforcement = "ENFORCE" | "REPORT_ONLY";

export interface ClaimAttribution {
  claim: string;
  claim_sha256: string;
  kind: "api_operation" | "temperature" | "external_number" | "unclassified";
  value?: number;
  status: "SUPPORTED" | "UNSUPPORTED";
  reason_code?: "CLAIM_UNSUPPORTED" | "CLAIM_VALUE_MISMATCH" | "CLAIM_COVERAGE_INCOMPLETE";
  tool_call_id?: string;
  response_sha256?: string;
}

export interface ProofReceipt {
  schema: "osa.proof_receipt.v2";
  // "proof_" + receipt_sha256; derived only after the final verdict is known.
  proof_id: string;
  // sha256 of the canonical receipt without proof_id and receipt_sha256.
  receipt_sha256: string;
  run_id: string;
  execution_id: string;
  organization_id: string;
  project_id: string;
  team_id: string;
  team_version: string;
  mission_id: string;
  binding: ExecutionBinding;
  verdict: RunVerdict;
  requirement_verdicts: RequirementVerdict[];
  /** Default-on claim checking. Opt-out is only from a trusted host constructor. */
  attribution_mode?: ClaimAttributionMode;
  /** REPORT_ONLY records findings without treating heuristic matches as failed execution. */
  claim_enforcement?: ClaimEnforcement;
  claim_attribution?: ClaimAttribution[];
  tool_call_refs?: Array<{tool_call_id: string; record_sha256: string}>;
  tool_call_root?: string;
  /** Node-only runtime cannot promise OS/container-level egress isolation. */
  egress_status?: "NOT_ENFORCED";
  /** SIGNED only after a real Ed25519 signature over the sealed receipt. */
  signature_status?: "UNAVAILABLE" | "SIGNED";
  /** Self-asserted signer identity committed in the receipt body; trust comes from pinning this key externally. */
  signature_key_id?: string;
  signature_public_key_pem?: string;
  /** Detached Ed25519 signature over osa.receipt_provenance.v1; excluded from receipt_sha256. */
  signature?: { alg: "Ed25519"; key_id: string; value: string };
  /** ANCHORED only with a confirmed external anchor record bound to receipt_sha256. */
  anchor_status?: "NOT_ANCHORED" | "ANCHORED";
  /** Detached anchor record; excluded from receipt_sha256. On-chain truth is verified by the chain verifier, not here. */
  anchor?: {
    network: "solana-devnet";
    receipt_sha256: string;
    transaction_ref: string;
    slot: number;
    program_id: string;
  };
  runtime_failure?: string;
  evidence_ids: string[];
  evidence_refs: EvidenceRef[];
  evidence_root: string;
  observation_refs: ObservationRef[];
  final_output_sha256: string | null;
  created_at: string;
  verifier: {
    name: "osa-proof-deterministic";
    version: "2";
  };
}

export interface AgentExecutionContext {
  /** Runtime-controlled tool callback. This callback is not a network sandbox. */
  callTool?: (toolRef: string, args: unknown) => Promise<unknown>;
  // Validated, pinned control-plane plan. Executors receive an isolated copy.
  mission_plan?: import("./brain").MissionPlan;
  run_id: string;
  execution_id: string;
  operation_id: string;
  mission: Mission;
  agent: AgentNode;
  input: unknown;
}

export interface AgentExecutionResult {
  output: unknown;
  evidence: EvidenceInput[];
}

export type AgentExecutor = (
  context: AgentExecutionContext
) => Promise<AgentExecutionResult> | AgentExecutionResult;

export interface RunResult {
  run_id: string;
  execution_id: string;
  verdict: RunVerdict;
  final_output: unknown;
  events: RuntimeEvent[];
  evidence: EvidenceRecord[];
  observations: VerifierObservation[];
  tool_calls?: ToolCallRecord[];
  proof: ProofReceipt;
}

export type OsaLayerId =
  | "school"
  | "dev"
  | "bank"
  | "financial"
  | "cybersecurity"
  | "army";

export type OsaProductLayer = "ACADEMY" | "BUILDER" | "REGULATED";

export type IdentityProvider = "local-dev" | "github" | "google" | "microsoft" | "vercel-preview" | "local-operator";

export interface Identity {
  identity_id: string;
  provider: IdentityProvider;
  subject: string;
  display_name: string;
  email?: string;
  organization_id?: string;
  // Membership asserted by a trusted identity provider, never by dev-login input.
  project_ids?: string[];
  roles: string[];
  verified: boolean;
}

export interface SessionRecord {
  session_id: string;
  token: string;
  identity: Identity;
  created_at: string;
  expires_at: string;
}

export type LayerAccessMode = "PUBLIC" | "AUTHENTICATED" | "REGULATED";
export type LayerEntryDecision = "ALLOWED" | "GATED";

export interface LayerProfile {
  layer_id: OsaLayerId;
  label: string;
  product_layer: OsaProductLayer;
  access_mode: LayerAccessMode;
  route: string;
  proof_required: boolean;
  requirements: string[];
}

export interface LayerAccessGate {
  code: "AUTHENTICATED_SESSION_REQUIRED" | "VERIFIED_ORGANIZATION_REQUIRED";
  requirements: string[];
  authoritative: true;
}

export interface LayerEnterResult {
  decision: LayerEntryDecision;
  layer: LayerProfile;
  gate?: LayerAccessGate;
}

export * from "./web3";
export * from "./trust";
