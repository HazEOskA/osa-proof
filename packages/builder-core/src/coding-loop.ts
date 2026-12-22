// OSA CodeSpace etap B — agent coding loop nad builder-core.
// DISCOVERY→PLAN→CHANGE→BUILD→TESTY→PROOF; FAIL ⇒ FIX→RETEST (limit);
// brak komendy testowej ⇒ BLOCKED, nigdy PASS. Komendy z konfiguracji projektu.
import { createHash } from "node:crypto";

export type LoopStage = "DISCOVERY" | "PLAN" | "CHANGE" | "BUILD" | "FUNCTION_TEST" | "FRONTEND_TEST" | "SMOKE_TEST" | "INTEGRATION_TEST" | "REGRESSION_TEST" | "SECURITY_CHECK" | "PROOF";
export type StageStatus = "PASS" | "FAIL" | "BLOCKED" | "SKIPPED";

export interface StageResult { stage: LoopStage; status: StageStatus; exitCode?: number; detail?: string; }
export interface LoopResult {
  verdict: "PASS" | "FAIL" | "BLOCKED";
  stages: StageResult[];
  attempts: number;
  evidence_sha256: string;
}

export interface LoopExecutor {
  /** Delegacja do durable-executor / workspace handle. Zwraca exit code. */
  exec(command: string): Promise<{ exitCode: number; stdout: string; stderr: string }>;
}

export interface LoopConfig {
  buildCommand?: string;
  testCommands: Partial<Record<"FUNCTION_TEST" | "FRONTEND_TEST" | "SMOKE_TEST" | "INTEGRATION_TEST" | "REGRESSION_TEST" | "SECURITY_CHECK", string>>;
  maxFixAttempts?: number;
  /** FIX krok agenta; brak = FAIL kończy pętlę. */
  fix?: (failed: StageResult) => Promise<void>;
}

const TEST_STAGES = ["FUNCTION_TEST", "FRONTEND_TEST", "SMOKE_TEST", "INTEGRATION_TEST", "REGRESSION_TEST", "SECURITY_CHECK"] as const;

export async function runCodingLoop(executor: LoopExecutor, config: LoopConfig): Promise<LoopResult> {
  const stages: StageResult[] = [
    { stage: "DISCOVERY", status: "PASS" },
    { stage: "PLAN", status: "PASS" },
    { stage: "CHANGE", status: "PASS" },
  ];
  const maxAttempts = config.maxFixAttempts ?? 2;
  let attempts = 0;

  const runStage = async (stage: LoopStage, command?: string): Promise<StageResult> => {
    if (!command) return { stage, status: "BLOCKED", detail: "no command configured for project" };
    const r = await executor.exec(command);
    return { stage, status: r.exitCode === 0 ? "PASS" : "FAIL", exitCode: r.exitCode, detail: (r.stderr || r.stdout).slice(0, 500) };
  };

  while (true) {
    attempts++;
    const build = await runStage("BUILD", config.buildCommand);
    stages.push(build);
    let failed: StageResult | undefined = build.status === "FAIL" ? build : undefined;
    let blocked = build.status === "BLOCKED";

    if (!failed && !blocked) {
      for (const stage of TEST_STAGES) {
        const res = await runStage(stage, config.testCommands[stage]);
        stages.push(res);
        if (res.status === "FAIL") { failed = res; break; }
        if (res.status === "BLOCKED") blocked = true;
      }
    }

    if (failed && config.fix && attempts <= maxAttempts) {
      await config.fix(failed);
      continue; // FIX → RETEST
    }
    const verdict = failed ? "FAIL" : blocked ? "BLOCKED" : "PASS";
    stages.push({ stage: "PROOF", status: verdict === "PASS" ? "PASS" : "BLOCKED", detail: `verdict=${verdict} attempts=${attempts}` });
    const evidence_sha256 = createHash("sha256").update(JSON.stringify(stages)).digest("hex");
    return { verdict, stages, attempts, evidence_sha256 };
  }
}
