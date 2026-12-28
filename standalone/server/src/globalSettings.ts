// Ustawienia globalne OSA (v29): JEDYNE źródło prawdy dla modułów APK
// (motywy, home, dock, motion, czat, widgety, pluginy, framework/Claude).
// Zapis: jeden JSON w tabeli settings pod kluczem global_settings_v1;
// legacy klucze per moduł są projekcją zapisywaną write-through, nie
// osobną prawdą. Nadpisania per widget/instancja żyją w silniku
// widgetów i są jawnie oznaczane jako nadpisanie względem globalnych.
//
// Framework pod Claude: manifest adaptera Anthropic, uprawnienia,
// Gate 0 + osobna zgoda na płatne wywołanie, limity CASH GUARD,
// receipt per wywołanie. Bez klucza/zgody: GATED, zero wywołań.
// Klucz nigdy nie wraca do UI/logów/bundla (tylko hasKey: boolean).

export interface GlobalSettingsV1 {
  version: 1;
  appearance: {
    themeId: string; layoutVariant: string; homeMode: string;
    dockItems: string[]; dockLabels: boolean;
    motionIntensity: string; motionTransition: string;
    motionDock: boolean; motionLists: boolean; reduceMotion: boolean;
    viewMode: "tutorial" | "dev";
  };
  agent: { soul: string; memory: string; pinnedConversationId: number | null };
  chat: { chatMode: string; chatStyle: string; chatStreamReplies: boolean; chatShowToolCalls: boolean };
  widgets: { defaultTheme: string; defaultProject: string; defaultAgent: string };
  plugins: { enabled: boolean; requireHttps: boolean; retryAttempts: number };
  harness: { detailLevel: "off" | "summary" | "full" };
  // Kontrakt contentu W ŚRODKU apki (v31, decyzja Osy 25.12.2026):
  // agent globalnie ma ustawione robić content Pomysły/Aktualności
  // z prawdziwej pracy. Zewnętrzny godzinowy cron usunięty.
  contentContract: {
    enabled: boolean; maxPendingIdeas: number; feedPrompt: string;
  };
  usage: { limitMessages: number };
  // Feature flags modułów (v40): preset Release 1 chowa moduły na
  // update'y; dane i akcje zostają, znika tylko nawigacja.
  modules: Record<string, boolean>;
  releasePreset: "full" | "release1";
  framework: {
    claude: {
      enabled: boolean; model: string; budgetCents: number;
      spentCents: number; maxTokens: number;
    };
  };
  updatedAt: string | null;
  source: string;
}

export const GLOBAL_SETTINGS_KEY = "global_settings_v1";
export const CONTENT_CONTRACT_ID = "OSA-CONTENT-CONTRACT-001";
export const DEFAULT_FEED_PROMPT =
  "Feed dla Bartosza Osy, po polsku, konkretnie i bez lania wody. " +
  "Tematy: weryfikowalne systemy agentowe i OSA Proof, bezpieczeństwo sandboxów i agentów, " +
  "automatyzacja produkcji i introligatornia, granty i monetyzacja małych produktów technicznych, " +
  "hip-hop i produkcja bitów drill/trap. Każda pozycja ma dawać jeden użyteczny wniosek albo ruch do wykonania. " +
  "Bez korporacyjnego języka, bez hype bez dowodu, CLAIM ≠ PROOF. " +
  "Monetyzacja promocje reflinki darmowe narzedzia itd";
export const MODULE_IDS = ["chat","feed","ideas","content","tasks","agent","code","guardian","tavern","order","framework","networkgate","skills","widgets","connect","sandbox","garage","testhub","docs","integrations"] as const;
// Release 1 PH: jedna pętla podpinka→bramka→receipt→weryfikacja.
export const RELEASE1_MODULES = ["chat","feed","ideas","content","tasks","agent","code","connect","sandbox","testhub","docs"] as const;
export const DOCK_IDS = ["chat", "spaces", "ideas", "feed", "tasks", "agent", "code", "guardian", "tavern", "networkgate", "skills", "widgets", "map", "settings"] as const;
export const WIDGET_THEMES = ["graffiti", "tokyo", "industrial", "cyberpunk"] as const;

export const CLAUDE_MODELS = [
  { id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", inputCentsPerMTok: 300, outputCentsPerMTok: 1500 },
  { id: "claude-haiku-4-5", name: "Claude Haiku 4.5", inputCentsPerMTok: 100, outputCentsPerMTok: 500 },
  { id: "claude-opus-4-5", name: "Claude Opus 4.5", inputCentsPerMTok: 500, outputCentsPerMTok: 2500 },
] as const;

export const CLAUDE_MANIFEST = {
  id: "claude-anthropic",
  name: "Claude (Anthropic)",
  kind: "agent-adapter",
  provider: "anthropic",
  version: "1.0.0",
  permissions: {
    requested: ["model.call", "receipt.create"],
    appOnly: ["gate.approve", "paid.consent", "key.set"],
    forbidden: ["secret.read", "payment.execute", "mutation.withoutGate"],
  },
  gate: "Gate 0 przed mutacją i przed płatnym wywołaniem; osobna zgoda na koszt",
  receipt: "receipt per wywołanie (model, tokeny, koszt, hash promptu — bez treści sekretów)",
  costGuard: "CASH GUARD: budgetCents/spentCents w ustawieniach globalnych, przekroczenie = BLOCKED",
  plugins: "zdarzenia przez pluginy webhookowe (claude.call.done) po włączeniu pluginu",
  mcpGate: "narzędzia/mutacje wyłącznie przez MCP Gate z bramką człowieka",
  secretStorage: "server-side (settings) / Android Keystore; nigdy UI, logi ani bundle",
} as const;

export function defaultGlobalSettings(): GlobalSettingsV1 {
  return {
    version: 1,
    appearance: {
      themeId: "osa-premium-dark", layoutVariant: "muse-dock", homeMode: "agent",
      dockItems: ["chat", "spaces", "ideas", "feed", "tasks", "agent"], dockLabels: true,
      motionIntensity: "normal", motionTransition: "fade",
      motionDock: true, motionLists: true, reduceMotion: false, viewMode: "dev",
    },
    agent: { soul: "", memory: "", pinnedConversationId: null },
    chat: { chatMode: "standard", chatStyle: "standard", chatStreamReplies: true, chatShowToolCalls: true },
    widgets: { defaultTheme: "graffiti", defaultProject: "osa", defaultAgent: "osa-local" },
    plugins: { enabled: true, requireHttps: true, retryAttempts: 3 },
    harness: { detailLevel: "full" },
    contentContract: { enabled: true, maxPendingIdeas: 3, feedPrompt: DEFAULT_FEED_PROMPT },
    usage: { limitMessages: 0 },
    modules: Object.fromEntries(MODULE_IDS.map((m) => [m, true])),
    releasePreset: "full",
    framework: { claude: { enabled: false, model: "claude-sonnet-4-5", budgetCents: 0, spentCents: 0, maxTokens: 1024 } },
    updatedAt: null,
    source: "global-settings (domyślne v29)",
  };
}

const str = (v: unknown, fallback: string, allowed?: readonly string[]) =>
  typeof v === "string" && v && (!allowed || allowed.includes(v)) ? v : fallback;
const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
const num = (v: unknown, fallback: number, min: number, max: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;

/** Migracja/merge: nieznane/uszkodzone pola wracają do domyślnych,
 *  znane wartości użytkownika (też z v28) są zachowane. */
export function mergeGlobalSettings(raw: unknown, base = defaultGlobalSettings()): GlobalSettingsV1 {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const a = (r.appearance ?? {}) as Record<string, any>;
  const c = (r.chat ?? {}) as Record<string, any>;
  const w = (r.widgets ?? {}) as Record<string, any>;
  const p = (r.plugins ?? {}) as Record<string, any>;
  const cl = ((r.framework ?? {}).claude ?? {}) as Record<string, any>;
  const h = (r.harness ?? {}) as Record<string, any>;
  const u = (r.usage ?? {}) as Record<string, any>;
  const cc = (r.contentContract ?? {}) as Record<string, any>;
  const mods = (r.modules ?? {}) as Record<string, any>;
  const ag = (r.agent ?? {}) as Record<string, any>;
  const dockRaw = Array.isArray(a.dockItems) ? a.dockItems : base.appearance.dockItems;
  const dock = [...new Set(dockRaw.filter((x: unknown): x is string =>
    typeof x === "string" && (DOCK_IDS as readonly string[]).includes(x)))].slice(0, 6);
  return {
    version: 1,
    appearance: {
      themeId: str(a.themeId, base.appearance.themeId),
      layoutVariant: str(a.layoutVariant, base.appearance.layoutVariant, ["claude", "muse-dock", "osa-premium", "android-pulpit"]),
      homeMode: str(a.homeMode, base.appearance.homeMode, ["agent", "code-dev", "ai-chat"]),
      dockItems: dock.length >= 3 ? dock : base.appearance.dockItems,
      dockLabels: bool(a.dockLabels, base.appearance.dockLabels),
      motionIntensity: str(a.motionIntensity, base.appearance.motionIntensity, ["off", "subtle", "normal", "full"]),
      motionTransition: str(a.motionTransition, base.appearance.motionTransition, ["fade", "slide", "scale", "none"]),
      motionDock: bool(a.motionDock, base.appearance.motionDock),
      motionLists: bool(a.motionLists, base.appearance.motionLists),
      reduceMotion: bool(a.reduceMotion, base.appearance.reduceMotion),
      viewMode: str(a.viewMode, base.appearance.viewMode, ["tutorial", "dev"]) as "tutorial" | "dev",
    },
    agent: {
      soul: typeof ag.soul === "string" ? ag.soul.slice(0, 20000) : base.agent.soul,
      memory: typeof ag.memory === "string" ? ag.memory.slice(0, 20000) : base.agent.memory,
      pinnedConversationId: typeof ag.pinnedConversationId === "number" && ag.pinnedConversationId > 0 ? Math.round(ag.pinnedConversationId) : null,
    },
    chat: {
      chatMode: str(c.chatMode, base.chat.chatMode, ["standard", "compact"]),
      chatStyle: str(c.chatStyle, base.chat.chatStyle, ["standard", "bubbles"]),
      chatStreamReplies: bool(c.chatStreamReplies, base.chat.chatStreamReplies),
      chatShowToolCalls: bool(c.chatShowToolCalls, base.chat.chatShowToolCalls),
    },
    widgets: {
      defaultTheme: str(w.defaultTheme, base.widgets.defaultTheme, WIDGET_THEMES),
      defaultProject: str(w.defaultProject, base.widgets.defaultProject),
      defaultAgent: str(w.defaultAgent, base.widgets.defaultAgent),
    },
    plugins: {
      enabled: bool(p.enabled, base.plugins.enabled),
      requireHttps: bool(p.requireHttps, base.plugins.requireHttps),
      retryAttempts: num(p.retryAttempts, base.plugins.retryAttempts, 1, 5),
    },
    harness: {
      detailLevel: str(h.detailLevel, base.harness.detailLevel, ["off", "summary", "full"]) as GlobalSettingsV1["harness"]["detailLevel"],
    },
    usage: { limitMessages: num(u.limitMessages, base.usage.limitMessages, 0, 100000) },
    contentContract: {
      enabled: bool(cc.enabled, base.contentContract.enabled),
      maxPendingIdeas: num(cc.maxPendingIdeas, base.contentContract.maxPendingIdeas, 0, 50),
      feedPrompt: typeof cc.feedPrompt === "string" && cc.feedPrompt.trim()
        ? cc.feedPrompt.slice(0, 4000) : base.contentContract.feedPrompt,
    },
    framework: {
      claude: {
        enabled: bool(cl.enabled, base.framework.claude.enabled),
        model: str(cl.model, base.framework.claude.model, CLAUDE_MODELS.map((m) => m.id)),
        budgetCents: num(cl.budgetCents, base.framework.claude.budgetCents, 0, 10_000_000),
        spentCents: num(cl.spentCents, base.framework.claude.spentCents, 0, 10_000_000),
        maxTokens: num(cl.maxTokens, base.framework.claude.maxTokens, 1, 64000),
      },
    },
    modules: Object.fromEntries(MODULE_IDS.map((m) => [m, bool(mods[m], base.modules[m] ?? true)])),
    releasePreset: str(r.releasePreset, base.releasePreset, ["full", "release1"]) as GlobalSettingsV1["releasePreset"],
    updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : base.updatedAt,
    source: typeof r.source === "string" && r.source ? r.source : base.source,
  };
}

/** Jawne nadpisania instancji względem globalnych (widoczne w UI). */
export function widgetOverrides(
  global: GlobalSettingsV1,
  instance: { theme: string; projectId: string; agentId: string },
): string[] {
  const out: string[] = [];
  if (instance.theme !== global.widgets.defaultTheme) out.push(`motyw: ${instance.theme} (globalnie ${global.widgets.defaultTheme})`);
  if (instance.projectId !== global.widgets.defaultProject) out.push(`projekt: ${instance.projectId} (globalnie ${global.widgets.defaultProject})`);
  if (instance.agentId !== global.widgets.defaultAgent) out.push(`agent: ${instance.agentId} (globalnie ${global.widgets.defaultAgent})`);
  return out;
}

export function estimateClaudeCostCents(model: string, inputTokens: number, outputTokens: number): number {
  const m = CLAUDE_MODELS.find((x) => x.id === model) ?? CLAUDE_MODELS[0];
  return Math.ceil((inputTokens * m.inputCentsPerMTok + outputTokens * m.outputCentsPerMTok) / 1_000_000);
}

export interface ClaudeStatus {
  status: "GATED" | "OFFLINE" | "UNKNOWN" | "READY";
  source: string; updatedAt: string | null; detail: string;
  model: string; hasKey: boolean; enabled: boolean;
  budgetCents: number; spentCents: number; remainingCents: number;
}

export function claudeStatus(global: GlobalSettingsV1, hasKey: boolean, now = new Date()): ClaudeStatus {
  const cl = global.framework.claude;
  const base = {
    source: "framework:claude-adapter (ustawienia globalne)",
    updatedAt: global.updatedAt,
    model: cl.model, hasKey, enabled: cl.enabled,
    budgetCents: cl.budgetCents, spentCents: cl.spentCents,
    remainingCents: cl.budgetCents - cl.spentCents,
  };
  if (!cl.enabled) return { ...base, status: "GATED", detail: "Adapter Claude wyłączony w ustawieniach globalnych" };
  if (!hasKey) return { ...base, status: "GATED", detail: "Brak klucza Anthropic server-side — zero wywołań, status nie ONLINE" };
  if (cl.budgetCents <= 0) return { ...base, status: "GATED", detail: "Budżet CASH GUARD = 0 — płatne wywołania zablokowane" };
  if (base.remainingCents <= 0) return { ...base, status: "GATED", detail: "Budżet CASH GUARD wyczerpany" };
  return { ...base, status: "READY", updatedAt: now.toISOString(), detail: "Gotowy; każde wywołanie wymaga Gate 0 + osobnej zgody na koszt" };
}

/** Fail-closed autoryzacja płatnego wywołania Claude. */
export function authorizeClaudeCall(args: {
  global: GlobalSettingsV1; hasKey: boolean;
  gateApproved: boolean; paidConsent: boolean; estimatedCents: number;
}): { allowed: boolean; status: string; reason: string } {
  const st = claudeStatus(args.global, args.hasKey);
  if (st.status !== "READY") return { allowed: false, status: st.status, reason: st.detail };
  if (!args.gateApproved) return { allowed: false, status: "GATED", reason: "Gate 0: brak autoryzacji człowieka" };
  if (!args.paidConsent) return { allowed: false, status: "GATED", reason: "Brak osobnej zgody na płatne wywołanie" };
  if (args.estimatedCents > st.remainingCents)
    return { allowed: false, status: "BLOCKED", reason: `CASH GUARD: koszt ~${args.estimatedCents} gr > pozostały budżet ${st.remainingCents} gr` };
  return { allowed: true, status: "READY", reason: "Gate 0 + zgoda na koszt + budżet OK" };
}
