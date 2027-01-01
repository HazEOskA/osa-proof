import { describe, expect, test } from "bun:test";
import { createPersonalWorkspace, snapshotHash } from "../packages/workspace-runtime/src/identity";
import { ProofEngine, redactSecrets, verifyChain } from "../packages/workspace-runtime/src/proof-engine";
import { assertReadyForPr, evaluateAndRecord, evaluatePrePrGate, type PrePrGateInput } from "../packages/builder-core/src/pre-pr-gate";

const ws = createPersonalWorkspace({
  agent_instance_id: "agt_ghost_1", owner_id: "own_osa", project_id: "prj_osa_proof",
  repository_ref: "HazEOskA/osa-proof", base_commit_sha: "f96a1e17a57f91b5300f6ad40f30907face81a09",
  branch_ref: "feat/osa-codespace-v1", executor_ref: "durable-executor",
  resource_limits: { cpu: 1, memoryMb: 1024, diskMb: 512, pids: 128, timeoutMs: 60000 },
  capability_scope: ["workspace.exec", "workspace.write"],
});

const files = { "src/app.ts": "export const x = 1;" };
const snap = snapshotHash(files);

function gateInput(over: Partial<PrePrGateInput> = {}): PrePrGateInput {
  return {
    workspace: ws,
    files,
    changed_files: ["src/app.ts"],
    diff: "--- a/src/app.ts\n+++ b/src/app.ts\n@@ -0,0 +1 @@\n+export const x = 1;",
    commands: [
      { command: "bun run build", exit_code: 0, log: "build ok" },
      { command: "bun test", exit_code: 0, log: "9 pass" },
    ],
    verification: { verdict: "PASS", snapshot_sha256: snap },
    receipt_ref: "rcp_39b908fc",
    risk: { level: "low" },
    approval: { approver_id: "own_osa", approver_kind: "human", granted: true, snapshot_sha256: snap },
    ...over,
  };
}

describe("OSA CodeSpace etap D", () => {
  test("CS11 Proof Engine: hash-chain zdarzeń, tamper wykrywany", () => {
    const eng = new ProofEngine(ws.workspace_id, ws.agent_instance_id);
    eng.record("workspace.created", { base_commit_sha: ws.base_commit_sha });
    eng.record("workspace.started");
    eng.record("file.changed", { path: "src/app.ts" });
    eng.record("command.started", { command: "bun test" });
    eng.record("command.completed", { command: "bun test", exit_code: 0, log: "9 pass" });
    eng.record("build.completed", { status: "PASS", exit_code: 0 });
    eng.record("test.completed", { status: "PASS", exit_code: 0 });
    eng.record("checkpoint.created", { snapshot_sha256: snap });
    eng.record("verification.completed", { verdict: "PASS", snapshot_sha256: snap });
    eng.record("approval.required", { snapshot_sha256: snap });
    eng.record("approval.granted", { approver_id: "own_osa", approver_kind: "human" }, "own_osa");
    eng.record("pr.prepared", { base_commit_sha: ws.base_commit_sha, snapshot_sha256: snap, receipt_ref: "rcp_39b908fc" });
    eng.record("workspace.stopped");

    const events = eng.events();
    expect(events.length).toBe(13);
    expect(eng.verify()).toBe(true);
    expect(verifyChain(events)).toBe(true);
    expect(events[0].prev_hash).toBe("0".repeat(64));
    expect(events[1].prev_hash).toBe(events[0].event_hash);

    // Tamper: zmiana payloadu / usunięcie / przestawienie łamie łańcuch.
    const tampered = eng.events();
    (tampered[4].payload as Record<string, unknown>).exit_code = 1;
    expect(verifyChain(tampered)).toBe(false);
    expect(verifyChain(events.filter((_, i) => i !== 3))).toBe(false);
    expect(verifyChain([events[1], events[0], ...events.slice(2)])).toBe(false);

    // Nieznany typ i niepełny payload odrzucane; dziennik nietknięty.
    expect(() => eng.record("workspace.exploded" as never)).toThrow("PROOF_EVENT_UNKNOWN");
    expect(() => eng.record("command.completed", { command: "x" })).toThrow("PROOF_EVENT_INVALID");
    expect(eng.events().length).toBe(13);
  });

  test("CS12 Pre-PR Gate: zmiana kodu po testach unieważnia PASS, FAIL blokuje PR", () => {
    // Szczęśliwa ścieżka: komplet dowodów = READY, pr.prepared w dzienniku.
    const eng = new ProofEngine(ws.workspace_id, ws.agent_instance_id);
    const ok = evaluateAndRecord(eng, gateInput());
    expect(ok.decision).toBe("READY_FOR_PR");
    expect(ok.snapshot_sha256).toBe(snap);
    expect(ok.base_commit_sha).toBe(ws.base_commit_sha);
    expect(ok.receipt_ref).toBe("rcp_39b908fc");
    expect(() => assertReadyForPr(ok)).not.toThrow();
    expect(eng.events().map((e) => e.type)).toEqual(["pr.prepared"]);
    expect(eng.verify()).toBe(true);

    // Zmiana kodu po testach: verification PASS dotyczy starego snapshotu.
    const changed = gateInput({ files: { "src/app.ts": "export const x = 2;" } });
    const stale = evaluatePrePrGate(changed);
    expect(stale.decision).toBe("BLOCKED");
    expect(stale.reasons.join(" ")).toContain("STALE_VERIFICATION");
    expect(() => assertReadyForPr(stale)).toThrow("PRE_PR_GATE_BLOCKED");

    // FAIL weryfikacji albo komendy blokuje PR twardo (FAIL, nie BLOCKED).
    const failVerdict = evaluatePrePrGate(gateInput({ verification: { verdict: "FAIL", snapshot_sha256: snap } }));
    expect(failVerdict.decision).toBe("FAIL");
    const failCmd = evaluatePrePrGate(gateInput({
      commands: [{ command: "bun test", exit_code: 1, log: "1 fail" }],
    }));
    expect(failCmd.decision).toBe("FAIL");
    expect(failCmd.reasons.join(" ")).toContain("bun test -> 1");

    // Brak receipt ref = BLOCKED (bramka nie wymyśla receiptu); zły format też.
    expect(evaluatePrePrGate(gateInput({ receipt_ref: undefined })).decision).toBe("BLOCKED");
    expect(evaluatePrePrGate(gateInput({ receipt_ref: "made-up" })).decision).toBe("BLOCKED");

    // Pusty diff / brak komend / ryzyko critical = BLOCKED.
    expect(evaluatePrePrGate(gateInput({ diff: "" })).decision).toBe("BLOCKED");
    expect(evaluatePrePrGate(gateInput({ commands: [] })).decision).toBe("BLOCKED");
    expect(evaluatePrePrGate(gateInput({ risk: { level: "critical" } })).decision).toBe("BLOCKED");
  });

  test("CS13 Human Approval: agent nie zatwierdza własnego wyniku", () => {
    // Brak approval = BLOCKED + zdarzenie approval.required, bez pr.prepared.
    const eng = new ProofEngine(ws.workspace_id, ws.agent_instance_id);
    const noApproval = evaluateAndRecord(eng, gateInput({ approval: undefined }));
    expect(noApproval.decision).toBe("BLOCKED");
    expect(noApproval.reasons.join(" ")).toContain("APPROVAL_REQUIRED");
    expect(eng.events().map((e) => e.type)).toEqual(["approval.required"]);

    // Self-approval agenta-autora = FAIL, także gdy podszywa się pod człowieka.
    const selfHuman = evaluatePrePrGate(gateInput({
      approval: { approver_id: ws.agent_instance_id, approver_kind: "human", granted: true, snapshot_sha256: snap },
    }));
    expect(selfHuman.decision).toBe("FAIL");
    expect(selfHuman.reasons.join(" ")).toContain("SELF_APPROVAL_DENIED");
    const selfAgent = evaluatePrePrGate(gateInput({
      approval: { approver_id: "agt_other", approver_kind: "agent", granted: true, snapshot_sha256: snap },
    }));
    expect(selfAgent.decision).toBe("FAIL");

    // Approval na stary snapshot nie przechodzi po zmianie kodu.
    const staleApproval = evaluatePrePrGate(gateInput({
      approval: { approver_id: "own_osa", approver_kind: "human", granted: true, snapshot_sha256: "a".repeat(64) },
    }));
    expect(staleApproval.decision).toBe("BLOCKED");
    expect(staleApproval.reasons.join(" ")).toContain("STALE_APPROVAL");

    // Dziennik też odmawia self-approval i approval nie-człowieka.
    expect(() => eng.record("approval.granted", { approver_id: ws.agent_instance_id, approver_kind: "human" }))
      .toThrow("SELF_APPROVAL_DENIED");
    expect(() => eng.record("approval.granted", { approver_id: "agt_other", approver_kind: "agent" }))
      .toThrow("PROOF_EVENT_INVALID");
  });

  test("CS17 redakcja sekretów w logach i zdarzeniach", () => {
    const dirty = [
      "Authorization: Bearer abcdef1234567890token",
      "OPENAI_API_KEY=sk-1234567890abcdefghij",
      "ghp_1234567890abcdefghijklmnopqrstuv",
      "password=hunter2 secret: s3cr3t-value",
      "jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturepart123",
      "-----BEGIN PRIVATE KEY-----\nMIIBsecret\n-----END PRIVATE KEY-----",
      `snapshot ${snap} build ok`,
    ].join("\n");
    const clean = redactSecrets(dirty);
    for (const leaked of ["abcdef1234567890token", "sk-1234567890", "ghp_1234", "hunter2", "s3cr3t-value", "eyJhbGci", "MIIBsecret"]) {
      expect(clean).not.toContain(leaked);
    }
    expect(clean).toContain("[REDACTED]");
    expect(clean).toContain(snap); // hash dowodowy zostaje

    // Sekret w payloadzie zdarzenia redagowany przed zapisem i hashem.
    const eng = new ProofEngine(ws.workspace_id, ws.agent_instance_id);
    const ev = eng.record("command.completed", {
      command: "deploy --token=supersecretvalue", exit_code: 0,
      log: "API_KEY=sk-1234567890abcdefghij done", api_key: "raw-secret",
    });
    expect(JSON.stringify(ev)).not.toContain("supersecretvalue");
    expect(JSON.stringify(ev)).not.toContain("sk-1234567890");
    expect(JSON.stringify(ev)).not.toContain("raw-secret");
    expect(eng.verify()).toBe(true);

    // Logi komend w wyniku bramki też redagowane.
    const r = evaluatePrePrGate(gateInput({
      commands: [{ command: "bun test", exit_code: 0, log: "token=leaked-value 9 pass" }],
    }));
    expect(r.commands[0].log).not.toContain("leaked-value");
    expect(r.decision).toBe("READY_FOR_PR");
  });
});
