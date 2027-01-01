// Skill Engine Faza 4 — executory S22–S25 (lokalne, deterministyczne).
// Pełne operacje DB (Composer/Passport/Replay/Genome/Dojo/Marketplace)
// są akcjami w skillEngine.ts na Runtime Fazy 1; executory tutaj dają
// RUN kartom katalogu i czyste transformacje z kryteriami odbioru.
const str = (v: unknown) => (typeof v === "string" ? v : "");
const arr = (v: unknown) => (Array.isArray(v) ? v : []);

export const PHASE4_EXECUTORS: Record<string, {
  id: string;
  requiredPermissions: string[];
  run: (input: Record<string, unknown>) => Promise<Record<string, unknown>>;
}> = {
  S22: {
    id: "builtin:s22-skill-passport",
    requiredPermissions: ["read:project", "write:artifact"],
    async run(input) {
      const agentName = str(input.agentName) || "UNKNOWN";
      const skills = arr(input.skills).map((s) => {
        const r = (s ?? {}) as Record<string, unknown>;
        return { code: str(r.code) || "UNKNOWN", version: str(r.version) || "UNKNOWN",
          permissions: arr(r.permissions).filter((p) => typeof p === "string") };
      });
      return {
        kind: "skill-passport-draft", agentName, skills,
        verifiedExecutions: typeof input.verifiedExecutions === "number" ? input.verifiedExecutions : 0,
        note: "Pełny eksport/import paszportu z historią i integralnością: akcje skPassportExport/skPassportImport. Sekrety nigdy w pakiecie.",
        acceptance: ["agentName podany", "wersje skilli wypisane", "brak sekretów"],
      };
    },
  },
  S23: {
    id: "builtin:s23-skill-replay",
    requiredPermissions: ["read:project", "write:artifact"],
    async run(input) {
      const executionId = str(input.executionId);
      if (!executionId) throw new Error("S23: brak executionId — replay wymaga zapisanego wykonania.");
      const mode = input.mode === "reexecute" ? "reexecute" : "replay";
      return {
        kind: "skill-replay-plan", executionId, mode,
        distinction: mode === "replay"
          ? "REPLAY = odtworzenie zapisu (artefakt/zdarzenia/receipt), bez nowego wykonania."
          : "RE-EXECUTE = ponowne rzeczywiste wykonanie skillu, nowe execution i receipt, za bramką.",
        note: "Wykonanie operacji: akcja skReplayExecution.",
        acceptance: ["tryb jawnie oznaczony", "replay nie tworzy wykonania"],
      };
    },
  },
  S24: {
    id: "builtin:s24-skill-genome",
    requiredPermissions: ["read:project", "write:artifact"],
    async run(input) {
      const components = arr(input.components).map((c) => {
        const r = (c ?? {}) as Record<string, unknown>;
        return { code: str(r.code) || "UNKNOWN",
          permissions: arr(r.permissions).filter((p): p is string => typeof p === "string"),
          maxCost: typeof r.maxCost === "number" ? r.maxCost : 0,
          timeout: typeof r.timeout === "number" ? r.timeout : 30,
          retries: typeof r.retries === "number" ? r.retries : 0 };
      });
      if (components.length < 2) throw new Error("S24: Genome wymaga min. 2 komponentów.");
      const union = [...new Set(components.flatMap((c) => c.permissions))];
      const requested = arr(input.requestedPermissions).filter((p): p is string => typeof p === "string");
      const escalation = requested.filter((p) => !union.includes(p));
      if (escalation.length)
        throw new Error(`BLOCKED: eskalacja uprawnień Genome (${escalation.join(", ")}) poza sumą komponentów — zakaz automatycznej eskalacji.`);
      const intersection = union.filter((p) => components.every((c) => c.permissions.includes(p)));
      return {
        kind: "skill-genome", components: components.map((c) => c.code),
        inherited: {
          requestedPermissions: requested.length ? requested : union,
          grantedCeiling: intersection,
          maxCost: Math.min(...components.map((c) => c.maxCost)),
          executionTimeout: Math.min(...components.map((c) => c.timeout)),
          maxRetries: Math.min(...components.map((c) => c.retries)),
          approvalPolicy: "human_gate",
        },
        acceptance: ["brak eskalacji", "limity = minimum komponentów", "bramka człowieka"],
      };
    },
  },
  S25: {
    id: "builtin:s25-skill-dojo",
    requiredPermissions: ["read:project", "write:artifact"],
    async run(input) {
      const results = arr(input.results).map((r) => {
        const x = (r ?? {}) as Record<string, unknown>;
        return { agent: str(x.agent) || "UNKNOWN", skill: str(x.skill) || "UNKNOWN",
          score: typeof x.score === "number" ? x.score : 0,
          passed: x.passed === true };
      });
      if (!results.length) throw new Error("S25: brak wyników benchmarku — Dojo nie zgaduje wyników.");
      const ranking = [...results].sort((a, b) => b.score - a.score)
        .map((r, i) => ({ rank: i + 1, ...r }));
      return {
        kind: "skill-dojo-report", ranking,
        passRate: results.filter((r) => r.passed).length / results.length,
        note: "Benchmark na kontrolowanych zadaniach przez Runtime: akcja skDojoBenchmark.",
        acceptance: ["ranking z podanych wyników", "passRate policzony"],
      };
    },
  },
};
