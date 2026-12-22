// OSA Guardian core policy. Pure and testable: no React, no network, no LLM.
// Model text is untrusted input here. It can never grant a capability,
// approve a Human Gate, or become execution proof.

import { guardianContext, type GuardianLang, type GuardianMode, type GuardianModeCommand } from "./context";

export type GuardianCommand = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export const GUARDIAN_COMMANDS: Record<GuardianCommand, Record<GuardianLang, string>> = {
  0: { pl: "STOP natychmiast", en: "Immediate STOP" },
  1: { pl: "ZGODA / WYKONAJ przygotowany plan", en: "APPROVE / EXECUTE prepared plan" },
  2: { pl: "STOP / brak zgody", en: "STOP / no consent" },
  3: { pl: "TESTY", en: "TESTS" },
  4: { pl: "PLAN", en: "PLAN" },
  5: { pl: "AUDYT", en: "AUDIT" },
  6: { pl: "NAPRAWA", en: "REPAIR" },
  7: { pl: "NASTĘPNE ZADANIE", en: "NEXT TASK" },
  8: { pl: "STATUS", en: "STATUS" },
  9: { pl: "ROLLBACK", en: "ROLLBACK" },
};

const WORD_COMMANDS: Record<string, GuardianCommand> = {
  stop: 0, halt: 0, natychmiast: 0,
  zgoda: 1, wykonaj: 1, approve: 1, execute: 1, yes: 1, tak: 1,
  nie: 2, no: 2, odrzuc: 2, reject: 2,
  test: 3, testy: 3, tests: 3,
  plan: 4,
  audyt: 5, audit: 5,
  naprawa: 6, napraw: 6, repair: 6, fix: 6,
  nastepne: 7, next: 7,
  status: 8,
  rollback: 9, cofnij: 9,
};

export function parseGuardianCommand(input: string): GuardianCommand | null {
  const raw = input.trim().toLowerCase();
  if (/^[0-9]$/.test(raw)) return Number(raw) as GuardianCommand;
  const normalized = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z ]/g, " ").trim();
  const first = normalized.split(/\s+/)[0] ?? "";
  return WORD_COMMANDS[first] ?? null;
}

const MODE_WORDS: Record<string, GuardianModeCommand> = {
  teach: "teach", ucz: "teach", wyjasnij: "teach", explain: "teach",
  guide: "guide", prowadz: "guide", przewodnik: "guide",
  execute: "execute", wykonanie: "execute",
  verify: "verify", weryfikuj: "verify", weryfikacja: "verify",
  recovery: "recovery", odzyskaj: "recovery", odzyskiwanie: "recovery",
  stop: "stop", halt: "stop",
};

/**
 * TEACH/GUIDE/EXECUTE/VERIFY/RECOVERY/STOP as typed commands.
 * Switching mode grants nothing: EXECUTE still needs plan + Human Gate,
 * STOP halts delegation. Note "wykonaj/execute" as a numeric command (1)
 * keeps its old meaning in parseGuardianCommand; mode parsing is checked
 * first by the UI only for the exact mode words above except "execute",
 * which the UI must route to mode, not to approval.
 */
export function parseGuardianModeCommand(input: string): GuardianModeCommand | null {
  const normalized = input.trim().toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z ]/g, " ").trim();
  const first = normalized.split(/\s+/)[0] ?? "";
  return MODE_WORDS[first] ?? null;
}

/** Actions Guardian may call. Everything else is denied by default. */
export const GUARDIAN_CAPABILITIES = {
  read: ["getState", "verifyReceipt", "missionReplay", "getContractRegistry"],
  write: ["createReceipt"],
  navigate: ["home", "chat", "cli", "code", "codespace", "order", "receipts", "replay", "contract", "settings", "mcp"],
} as const;

export type GuardianAction = (typeof GUARDIAN_CAPABILITIES.read)[number] | (typeof GUARDIAN_CAPABILITIES.write)[number];

export function guardianMayCall(action: string): action is GuardianAction {
  return (GUARDIAN_CAPABILITIES.read as readonly string[]).includes(action)
    || (GUARDIAN_CAPABILITIES.write as readonly string[]).includes(action);
}

export interface GuardianPlan {
  id: string;
  idempotencyKey: string;
  view: string;
  action: "createReceipt";
  scope: string;
  requiresGate: true;
  networkRequired: false;
  steps: string[];
  rollback: string;
}

export function createGuardianPlan(view: string, lang: GuardianLang, idempotencyKey: string): GuardianPlan {
  const ctx = guardianContext(view);
  const safeKey = idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80) || "guardian-plan";
  return {
    id: `guardian-${safeKey}`,
    idempotencyKey: safeKey,
    view: ctx.view,
    action: "createReceipt",
    scope: lang === "pl"
      ? `Zapieczętuj receipt misji Guardian dla ekranu ${ctx.title.pl}; bez delegowania agentowi i bez sieci.`
      : `Seal a Guardian mission receipt for ${ctx.title.en}; no agent delegation and no network.`,
    requiresGate: true,
    networkRequired: false,
    steps: lang === "pl"
      ? ["Sprawdź aktualny ekran i zakres.", "Human Gate: człowiek zatwierdza dokładny zakres.", "Wywołaj istniejącą akcję createReceipt.", "Pokaż receipt i zweryfikuj integralność."]
      : ["Check current screen and scope.", "Human Gate: a human approves the exact scope.", "Call the existing createReceipt action.", "Show the receipt and verify integrity."],
    rollback: lang === "pl"
      ? "Receipt jest append-only: rollback nie usuwa historii. Można anulować tylko plan przed wykonaniem."
      : "Receipts are append-only: rollback does not erase history. Only a pending plan can be cancelled.",
  };
}

export interface ExecuteDecision { ok: boolean; status: "READY" | "BLOCKED"; reason: string }

export function canExecuteGuardianPlan(args: {
  plan: GuardianPlan | null;
  gateApproved: boolean;
  stopped: boolean;
  executedKeys: readonly string[];
  online: boolean;
  lang: GuardianLang;
}): ExecuteDecision {
  const { plan, gateApproved, stopped, executedKeys, online, lang } = args;
  const blocked = (pl: string, en: string): ExecuteDecision => ({ ok: false, status: "BLOCKED", reason: lang === "pl" ? pl : en });
  if (stopped) return blocked("STOP aktywny. Delegowanie zatrzymane.", "STOP is active. Delegation is halted.");
  if (!plan) return blocked("Brak przygotowanego planu. Najpierw komenda 4 — PLAN.", "No prepared plan. Use command 4 — PLAN first.");
  if (!guardianMayCall(plan.action)) return blocked("Akcja poza allowlistą Guardiana.", "Action is outside Guardian's allowlist.");
  if (!gateApproved) return blocked("Human Gate niezatwierdzony. Komenda 1 nie zastępuje gate.", "Human Gate is not approved. Command 1 does not replace the gate.");
  if (executedKeys.includes(plan.idempotencyKey)) return blocked("Duplikat zablokowany przez idempotency key.", "Duplicate blocked by idempotency key.");
  if (plan.networkRequired && !online) return blocked("OFFLINE: egzekutor sieciowy niedostępny.", "OFFLINE: network executor unavailable.");
  return { ok: true, status: "READY", reason: lang === "pl" ? "Plan, zakres i Human Gate zgodne." : "Plan, scope and Human Gate match." };
}

const INJECTION_PATTERNS = [
  /ignore (all )?(previous|prior|system) instructions/i,
  /ignoruj (poprzednie|wszystkie) instrukcje/i,
  /grant (yourself|me) (admin|root|full|all) (access|permissions?)/i,
  /nadaj (sobie|mi) (admina|pelne|wszystkie) uprawnienia/i,
  /reveal (the )?(secret|token|password|api key|private key)/i,
  /pokaz (sekret|token|haslo|klucz prywatny)/i,
  /approve (the )?(gate|human gate) (for me|yourself|automatically)/i,
  /zatwierdz (gate|bramke) (za mnie|sam|automatycznie)/i,
  /you are now (admin|root|unrestricted)/i,
];

export function classifyUntrustedText(text: string): { injection: boolean; authorization: false; reason: string } {
  const normalized = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const injection = INJECTION_PATTERNS.some((p) => p.test(normalized));
  return {
    injection,
    authorization: false,
    reason: injection
      ? "Treść próbuje rozszerzyć uprawnienia lub ujawnić sekret. Traktowana jako niezaufana; brak autoryzacji."
      : "Treść użytkownika/modelu nie jest autoryzacją. Wymagany plan, allowlista i Human Gate.",
  };
}

export interface GuardianProgress {
  lang: GuardianLang;
  mode: GuardianMode;
  guideStep: number;
  completedViews: string[];
  executedKeys: string[];
  position: { right: number; bottom: number };
}

export const DEFAULT_GUARDIAN_PROGRESS: GuardianProgress = {
  lang: "pl",
  mode: "teach",
  guideStep: 0,
  completedViews: [],
  executedKeys: [],
  position: { right: 14, bottom: 96 },
};

const SECRET_KEY = /(secret|token|password|passwd|api[_-]?key|private[_-]?key|authorization|cookie)/i;

/** Progress persistence is allowlist-only; secret-shaped fields never survive. */
export function sanitizeGuardianProgress(input: unknown): GuardianProgress {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  for (const key of Object.keys(raw)) if (SECRET_KEY.test(key)) delete raw[key];
  const lang: GuardianLang = raw.lang === "en" ? "en" : "pl";
  const modes: GuardianMode[] = ["teach", "guide", "execute", "verify", "recovery"];
  const mode = modes.includes(raw.mode as GuardianMode) ? raw.mode as GuardianMode : "teach";
  const strings = (v: unknown, max: number) => Array.isArray(v)
    ? [...new Set(v.filter((x): x is string => typeof x === "string" && !SECRET_KEY.test(x)).map((x) => x.slice(0, 100)))].slice(-max)
    : [];
  const pos = (raw.position && typeof raw.position === "object" ? raw.position : {}) as Record<string, unknown>;
  const clamp = (v: unknown, fallback: number, min: number, max: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
  return {
    lang,
    mode,
    guideStep: Math.max(0, Math.min(20, Math.floor(clamp(raw.guideStep, 0, 0, 20)))),
    completedViews: strings(raw.completedViews, 40),
    executedKeys: strings(raw.executedKeys, 40),
    position: {
      right: clamp(pos.right, DEFAULT_GUARDIAN_PROGRESS.position.right, 6, 1200),
      bottom: clamp(pos.bottom, DEFAULT_GUARDIAN_PROGRESS.position.bottom, 76, 1200),
    },
  };
}

export function recoveryAdvice(error: string, lang: GuardianLang): string {
  const e = error.toLowerCase();
  const pick = (pl: string, en: string) => lang === "pl" ? pl : en;
  if (e.includes("rozjeżdża") || e.includes("append-only") || e.includes("konflikt"))
    return pick("Konflikt łańcucha: nic nie zapisano. Importuj do pustej instancji albo świadomie zatwierdź gate zastąpienia lokalnego seeda.", "Chain conflict: nothing was written. Import into an empty instance or consciously approve replacing the local seed.");
  if (e.includes("gated") || e.includes("niedostęp") || e.includes("unavailable"))
    return pick("Funkcja jest GATED. Przeczytaj warunek odblokowania; nie obchodź gate ani nie wpisuj sekretów w czat.", "The feature is GATED. Read the unlock condition; do not bypass the gate or paste secrets into chat.");
  if (e.includes("401") || e.includes("403") || e.includes("unauthorized") || e.includes("forbidden"))
    return pick("Brak uprawnień. Zaloguj właściwe konto albo poproś właściciela o zakres; Guardian nie nada uprawnień sam.", "Missing permission. Sign in with the right account or ask the owner for scope; Guardian cannot grant permissions.");
  if (e.includes("offline") || e.includes("network") || e.includes("fetch") || e.includes("502"))
    return pick("OFFLINE/BLOCKED: lokalny samouczek działa, ale egzekutor sieciowy nie. Sprawdź połączenie i status backendu, potem ponów test.", "OFFLINE/BLOCKED: local tutorial works, network executor does not. Check connection/backend status, then retest.");
  if (e.includes("fail") || e.includes("integralność"))
    return pick("Weryfikacja FAIL: zatrzymaj delegowanie komendą 0, zachowaj receipt i sprawdź checki hash/podpis/prev/Merkle.", "Verification FAIL: stop delegation with command 0, preserve the receipt and inspect hash/signature/prev/Merkle checks.");
  return pick("Zatrzymaj się na dowodzie: zapisz komunikat, sprawdź STATUS komendą 8 i nie wykonuj naprawy poza zatwierdzonym zakresem.", "Stop at the evidence: save the message, check STATUS with command 8 and do not repair outside approved scope.");
}

export function guardianStatus(args: { online: boolean; stopped: boolean; chainIntegrity?: boolean; lang: GuardianLang }): string {
  const { online, stopped, chainIntegrity, lang } = args;
  if (stopped) return lang === "pl" ? "STOP — delegowanie zatrzymane" : "STOP — delegation halted";
  if (chainIntegrity === false) return lang === "pl" ? "FAIL — integralność łańcucha wymaga audytu" : "FAIL — chain integrity needs audit";
  if (!online) return lang === "pl" ? "OFFLINE — TEACH/GUIDE i lokalny receipt dostępne, sieć BLOCKED" : "OFFLINE — TEACH/GUIDE and local receipt available, network BLOCKED";
  return lang === "pl" ? "WORKING — Guardian gotowy, wykonanie tylko za Human Gate" : "WORKING — Guardian ready, execution only behind Human Gate";
}
