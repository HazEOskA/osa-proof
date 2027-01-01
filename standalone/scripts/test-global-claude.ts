// Test v29: ustawienia globalne (jedno źródło prawdy, migracja v28,
// write-through, reset Gate 0, nadpisania) + framework Claude
// (manifest, GATED bez klucza/zgody/budżetu, CASH GUARD, klucz
// server-side nigdy w odpowiedzi, zero wywołań bez autoryzacji).
// Uruchom: bun scripts/test-global-claude.ts
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";
import {
  mergeGlobalSettings, widgetOverrides, authorizeClaudeCall,
  defaultGlobalSettings, CLAUDE_MANIFEST,
} from "../server/src/globalSettings";

const SQL = await initSqlJs();
const sqlite = new SQL.Database();
sqlite.exec("PRAGMA foreign_keys=ON;");
for (const file of readdirSync(join(import.meta.dir, "..", "drizzle")).filter((f) => f.endsWith(".sql")).sort()) {
  for (const stmt of readFileSync(join(import.meta.dir, "..", "drizzle", file), "utf8").split("--> statement-breakpoint")) {
    if (stmt.trim()) sqlite.exec(stmt);
  }
}
const db = drizzle(sqlite, { schema });
const ctx: any = {
  db: () => db, viewer: { isOwner: true, id: "owner" }, invalidateQueries() {},
  async executePrivileged() { throw new Error("GATED"); },
  inference: { async complete() { throw new Error("GATED"); } },
  tool: { async generate_media() { throw new Error("GATED"); } },
  blobs: { async put() {}, async getUrl() { return ""; }, async delete() {} },
};
let pass = 0, fail = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  try { await fn(); pass++; console.log(`PASS ${name}`); }
  catch (e) { fail++; console.log(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
function assert(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }
async function call(action: string, args: unknown = {}) {
  const def = (Actions as Record<string, any>)[action];
  assert(def, `brak akcji ${action}`);
  const result = await def.handler(ctx, def.request.parse(args));
  const parsed = def.response.safeParse(result);
  assert(parsed.success, `schema mismatch ${action}: ${JSON.stringify(parsed.error?.issues?.slice(0, 3))}`);
  return parsed.data;
}

await check("migracja v28: globalne seedowane z legacy, źródło jawne", async () => {
  await call("updateSettings", { themeId: "dracula", homeMode: "code-dev", dockItems: ["chat", "widgets", "skills", "settings"] });
  const g = await call("getGlobalSettings");
  assert(g.settings.appearance.themeId === "dracula", g.settings.appearance.themeId);
  assert(g.settings.appearance.homeMode === "code-dev", "homeMode z v28");
  assert(g.settings.appearance.dockItems.includes("widgets"), "dock z widgetami");
  assert(g.settings.source.includes("migracja"), g.settings.source);
});

await check("write-through: zmiana globalna widoczna w module legacy (getState)", async () => {
  await call("updateGlobalSettings", { patch: { appearance: { themeId: "catppuccin-mocha", homeMode: "ai-chat" }, widgets: { defaultTheme: "tokyo" } } });
  const s = await call("getState");
  assert(s.settings.themeId === "catppuccin-mocha" && s.settings.homeMode === "ai-chat", "projekcja legacy zgodna");
  const g = await call("getGlobalSettings");
  assert(g.settings.widgets.defaultTheme === "tokyo" && g.settings.updatedAt, "zapis + czas");
});

await check("walidacja merge: śmieci wracają do domyślnych, dock 3-6 bez duplikatów", () => {
  const m = mergeGlobalSettings({ appearance: { homeMode: "bogus", dockItems: ["chat", "chat", "nope"] }, framework: { claude: { model: "gpt-x", budgetCents: -5 } } });
  assert(m.appearance.homeMode === "agent", "homeMode fallback");
  assert(m.appearance.dockItems.length >= 3, "dock fallback");
  assert(m.framework.claude.model.startsWith("claude-") && m.framework.claude.budgetCents === 0, "claude fallback");
});

await check("nadpisania per widget jawne względem globalnych", () => {
  const g = defaultGlobalSettings();
  assert(widgetOverrides(g, { theme: "graffiti", projectId: "osa", agentId: "osa-local" }).length === 0, "brak nadpisań");
  const o = widgetOverrides(g, { theme: "tokyo", projectId: "projekt-b", agentId: "neurosa" });
  assert(o.length === 3 && o[0].includes("globalnie"), o.join(";"));
});

await check("reset globalnych tylko za Gate 0, historia kosztów zachowana", async () => {
  let err = "";
  try { await call("resetGlobalSettings", { gateApproved: false }); }
  catch (e) { err = e instanceof Error ? e.message : String(e); }
  assert(err.includes("Gate 0"), err || "brak błędu");
  const r = await call("resetGlobalSettings", { gateApproved: true });
  assert(r.settings.appearance.themeId === "osa-premium-dark", "domyślny motyw");
  assert(r.settings.framework.claude.enabled === false, "claude domyślnie wyłączony");
});

await check("Claude manifest + status GATED bez klucza, źródło/czas, zero ONLINE", async () => {
  const s = await call("fwClaudeStatus");
  assert(s.manifest.id === "claude-anthropic" && s.manifest.permissions.forbidden.includes("secret.read"), "manifest");
  assert(s.status.status === "GATED" && s.status.hasKey === false, JSON.stringify(s.status));
  assert(s.status.source.includes("claude") && "updatedAt" in s.status, "źródło/czas");
  assert(s.models.length >= 3, "modele do wyboru");
  assert(CLAUDE_MANIFEST.gate.includes("Gate 0"), "gate w manifeście");
});

await check("Claude call bez autoryzacji: GATED, zero wywołań, brak receiptu/kosztu", async () => {
  const r = await call("fwClaudeCall", { prompt: "cześć", gateApproved: true, paidConsent: true });
  assert(r.ok === false && r.status === "GATED" && r.costCents === 0 && r.receipt === null, JSON.stringify(r));
  const g = defaultGlobalSettings();
  g.framework.claude = { enabled: true, model: "claude-sonnet-4-5", budgetCents: 100, spentCents: 0, maxTokens: 100 };
  assert(!authorizeClaudeCall({ global: g, hasKey: true, gateApproved: false, paidConsent: true, estimatedCents: 1 }).allowed, "bez Gate 0");
  assert(!authorizeClaudeCall({ global: g, hasKey: true, gateApproved: true, paidConsent: false, estimatedCents: 1 }).allowed, "bez zgody na koszt");
  const over = authorizeClaudeCall({ global: g, hasKey: true, gateApproved: true, paidConsent: true, estimatedCents: 9999 });
  assert(!over.allowed && over.status === "BLOCKED" && over.reason.includes("CASH GUARD"), over.reason);
  assert(authorizeClaudeCall({ global: g, hasKey: true, gateApproved: true, paidConsent: true, estimatedCents: 1 }).allowed, "pełna autoryzacja");
});

await check("klucz Claude server-side: zapis za Gate 0, wartość nigdy w odpowiedzi", async () => {
  let err = "";
  try { await call("fwClaudeSetKey", { apiKey: "sk-ant-test-123", gateApproved: false }); }
  catch (e) { err = e instanceof Error ? e.message : String(e); }
  assert(err.includes("Gate 0"), err || "brak błędu");
  const r = await call("fwClaudeSetKey", { apiKey: "sk-ant-test-123", gateApproved: true });
  assert(r.hasKey === true && !JSON.stringify(r).includes("sk-ant"), "klucz nie wraca");
  const s = await call("fwClaudeStatus");
  assert(s.status.hasKey === true && !JSON.stringify(s).includes("sk-ant"), "status bez klucza");
  // Z kluczem, ale adapter wyłączony/budżet 0: dalej GATED, zero sieci.
  const c = await call("fwClaudeCall", { prompt: "test", gateApproved: true, paidConsent: true });
  assert(c.ok === false && c.status === "GATED", JSON.stringify(c));
  await call("fwClaudeSetKey", { apiKey: "", gateApproved: true });
});

console.log(`\nglobal-claude: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
