// OSA CodeSpace etap D — Pre-PR Gate.
// Bramka przed przygotowaniem PR: base SHA, snapshot hash, zmienione pliki,
// diff, komendy + exit codes + logi (redagowane), receipt ref (tylko ref do
// istniejącego systemu — bramka nie wystawia receiptów), ryzyko, Human Approval.
// Reguły twarde:
//  - zmiana kodu po testach (inny snapshot) unieważnia PASS i approval,
//  - FAIL (weryfikacja albo dowolna komenda) blokuje PR,
//  - agent nie zatwierdza własnego wyniku; approval tylko od człowieka,
//  - brak receipt ref / approval / diffu = BLOCKED, nigdy ciche PASS.
import { assertSafePath, snapshotHash, type PersonalWorkspace } from "../../workspace-runtime/src/identity";
import { assertReceiptRef, redactSecrets, type ProofEngine } from "../../workspace-runtime/src/proof-engine";

export type RiskLevel = "low" | "medium" | "high" | "critical";
export type GateDecision = "READY_FOR_PR" | "BLOCKED" | "FAIL";

export interface GateCommand { command: string; exit_code: number; log?: string; }
export interface GateApproval {
  approver_id: string;
  approver_kind: "human" | "agent";
  granted: boolean;
  /** Snapshot, którego dotyczy zgoda; inny niż bieżący = zgoda nieważna. */
  snapshot_sha256: string;
}

export interface PrePrGateInput {
  workspace: PersonalWorkspace;
  /** Bieżące pliki workspace; snapshot liczony z nich, nie z deklaracji. */
  files: Record<string, string>;
  changed_files: string[];
  diff: string;
  commands: GateCommand[];
  verification: { verdict: "PASS" | "FAIL" | "BLOCKED"; snapshot_sha256: string };
  receipt_ref?: string;
  risk: { level: RiskLevel; notes?: string };
  approval?: GateApproval;
}

export interface GateCheck { name: string; status: "PASS" | "FAIL" | "BLOCKED"; detail: string; }

export interface PrePrGateResult {
  decision: GateDecision;
  workspace_id: string;
  base_commit_sha: string;
  snapshot_sha256: string;
  changed_files: string[];
  diff: string;
  commands: Array<{ command: string; exit_code: number; log: string }>;
  receipt_ref: string | null;
  risk: { level: RiskLevel; notes?: string };
  approval: GateApproval | null;
  checks: GateCheck[];
  reasons: string[];
}

export function evaluatePrePrGate(input: PrePrGateInput): PrePrGateResult {
  const { workspace: ws } = input;
  const checks: GateCheck[] = [];
  const add = (name: string, status: GateCheck["status"], detail: string) => checks.push({ name, status, detail });

  // Snapshot zawsze liczony z bieżących plików.
  let snapshot = "";
  try {
    snapshot = snapshotHash(input.files);
    add("snapshot", "PASS", snapshot);
  } catch (e) {
    add("snapshot", "FAIL", String((e as Error).message));
  }

  add("base_sha",
    /^[0-9a-f]{7,64}$/i.test(ws.base_commit_sha) ? "PASS" : "FAIL",
    `base_commit_sha=${ws.base_commit_sha}`);

  // Zmienione pliki + diff
  if (!input.changed_files.length) add("changed_files", "BLOCKED", "no changed files");
  else {
    try {
      input.changed_files.forEach(assertSafePath);
      const missing = input.changed_files.filter((f) => !(f in input.files));
      add("changed_files", missing.length ? "BLOCKED" : "PASS",
        missing.length ? `not in snapshot: ${missing.join(", ")}` : input.changed_files.join(", "));
    } catch (e) {
      add("changed_files", "FAIL", String((e as Error).message));
    }
  }
  if (!input.diff.trim()) add("diff", "BLOCKED", "empty diff");
  else {
    const headers = [...input.diff.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1].trim());
    const uncovered = headers.length ? input.changed_files.filter((f) => !headers.includes(f)) : [];
    add("diff", uncovered.length ? "BLOCKED" : "PASS",
      uncovered.length ? `diff does not cover: ${uncovered.join(", ")}` : `${input.diff.length} bytes`);
  }

  // Komendy: każda musi mieć exit 0; FAIL blokuje PR.
  if (!input.commands.length) add("commands", "BLOCKED", "no commands recorded");
  else {
    const failed = input.commands.filter((c) => c.exit_code !== 0);
    add("commands", failed.length ? "FAIL" : "PASS",
      failed.length ? failed.map((c) => `${c.command} -> ${c.exit_code}`).join("; ")
                    : `${input.commands.length} command(s), all exit 0`);
  }

  // Weryfikacja: PASS tylko dla dokładnie tego snapshotu.
  if (input.verification.verdict === "FAIL") add("verification", "FAIL", "verification verdict FAIL");
  else if (input.verification.verdict === "BLOCKED") add("verification", "BLOCKED", "verification verdict BLOCKED");
  else if (input.verification.snapshot_sha256 !== snapshot) {
    add("verification", "BLOCKED",
      `STALE_VERIFICATION: code changed after tests (verified ${input.verification.snapshot_sha256} != current ${snapshot}); PASS invalidated, retest required`);
  } else add("verification", "PASS", `PASS on snapshot ${snapshot}`);

  // Receipt: wyłącznie ref do istniejącego systemu.
  let receiptRef: string | null = null;
  try {
    receiptRef = assertReceiptRef(input.receipt_ref);
    add("receipt_ref", "PASS", receiptRef);
  } catch (e) {
    add("receipt_ref", "BLOCKED", String((e as Error).message));
  }

  // Ryzyko: critical blokuje niezależnie od approval (osobna ścieżka poza MVP).
  add("risk", input.risk.level === "critical" ? "BLOCKED" : "PASS",
    `level=${input.risk.level}${input.risk.notes ? ` ${redactSecrets(input.risk.notes)}` : ""}`);

  // Human Approval: człowiek, nie autor-agent, na bieżący snapshot.
  const a = input.approval;
  if (!a || !a.granted) add("human_approval", "BLOCKED", "APPROVAL_REQUIRED: no human approval");
  else if (a.approver_kind !== "human") add("human_approval", "FAIL", "SELF_APPROVAL_DENIED: approver is not human");
  else if (a.approver_id === ws.agent_instance_id) add("human_approval", "FAIL", "SELF_APPROVAL_DENIED: agent cannot approve its own result");
  else if (a.snapshot_sha256 !== snapshot) add("human_approval", "BLOCKED", "STALE_APPROVAL: approval covers a different snapshot; code changed after approval");
  else add("human_approval", "PASS", `approved by ${a.approver_id}`);

  const decision: GateDecision = checks.some((c) => c.status === "FAIL") ? "FAIL"
    : checks.some((c) => c.status === "BLOCKED") ? "BLOCKED" : "READY_FOR_PR";

  return {
    decision,
    workspace_id: ws.workspace_id,
    base_commit_sha: ws.base_commit_sha,
    snapshot_sha256: snapshot,
    changed_files: [...input.changed_files],
    diff: redactSecrets(input.diff),
    commands: input.commands.map((c) => ({
      command: redactSecrets(c.command),
      exit_code: c.exit_code,
      log: redactSecrets(c.log ?? ""),
    })),
    receipt_ref: receiptRef,
    risk: input.risk,
    approval: a ?? null,
    checks,
    reasons: checks.filter((c) => c.status !== "PASS").map((c) => `${c.name}: ${c.detail}`),
  };
}

/**
 * Ocena + zapis do Proof Engine. pr.prepared emitowane WYŁĄCZNIE przy
 * READY_FOR_PR; brak approval zapisuje approval.required. Żadnego push/merge —
 * przygotowanie PR to decyzja bramki, wykonanie należy do człowieka/repo.
 */
export function evaluateAndRecord(engine: ProofEngine, input: PrePrGateInput): PrePrGateResult {
  if (engine.workspace_id !== input.workspace.workspace_id) {
    throw new Error("WORKSPACE_MISMATCH: proof engine bound to a different workspace");
  }
  const result = evaluatePrePrGate(input);
  if (!input.approval?.granted) {
    engine.record("approval.required", {
      snapshot_sha256: result.snapshot_sha256,
      base_commit_sha: result.base_commit_sha,
      reasons: result.reasons,
    });
  }
  if (result.decision === "READY_FOR_PR") {
    engine.record("pr.prepared", {
      base_commit_sha: result.base_commit_sha,
      snapshot_sha256: result.snapshot_sha256,
      changed_files: result.changed_files,
      receipt_ref: result.receipt_ref,
      risk_level: result.risk.level,
      approver_id: result.approval!.approver_id,
    });
  }
  return result;
}

/** Twarda bramka dla wywołującego: rzuca, gdy PR nie może powstać. */
export function assertReadyForPr(result: PrePrGateResult): void {
  if (result.decision !== "READY_FOR_PR") {
    throw new Error(`PRE_PR_GATE_${result.decision}: ${result.reasons.join(" | ")}`);
  }
}
