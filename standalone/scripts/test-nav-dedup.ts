// Test v51: Providers zakładka pierwszej klasy + dedup ustawień/funkcji
// + kolory na tokenach. Statyka kodu + runtime sync legacy<->global
// + routing AUTO uczciwie + kontrast tokenów. Run: bun scripts/test-nav-dedup.ts
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";
import { routeProvider } from "../shared/routing-cost";

const ROOT = join(import.meta.dir, "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
let pass = 0, fail = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  try { await fn(); pass++; console.log(`PASS ${name}`); }
  catch (e) { fail++; console.log(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
function assert(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }
const count = (s: string, needle: string) => s.split(needle).length - 1;

const app = read("client/src/App.tsx");
const hub = read("client/src/SettingsHub.tsx");
const agentHub = read("client/src/AgentHub.tsx");
const home = read("client/src/HomeV46.tsx");
const providers = read("client/src/ProviderHub.tsx");
const global = read("client/src/GlobalSettings.tsx");
const chatSettings = read("client/src/ChatSettings.tsx");
const lookFeel = read("client/src/LookFeel.tsx");
const themeCss = read("client/src/theme.css");
const desktopCss = read("client/src/desktop.css");
const chat = read("client/src/Chat.tsx");
const docker = read("client/src/DockerSandbox.tsx");
const codespace = read("client/src/codespace/CodeSpace.tsx");

await check("Providers osiągalne: AgentHub + drawer + SettingsHub (etykieta pełna)", () => {
  assert(agentHub.includes('label: "Providers — modele, sandbox, sesja", view: "providers"'), "AgentHub wiersz Providers");
  assert(home.includes('go("providers")') && home.includes("Providers — modele, sandbox, sesja"), "drawer Providers");
  assert(home.includes('go("sandbox")') && home.includes("Sandbox — sesja Docker"), "drawer Sandbox");
  assert(hub.includes('label: "Providers — modele, sandbox, sesja"'), "SettingsHub etykieta");
  const polaczenia = hub.indexOf('title: "Połączenia i podpinki"');
  const sandboxEntry = hub.indexOf('label: "Sandbox"');
  const dev = hub.indexOf('title: "Dev"');
  assert(polaczenia >= 0 && sandboxEntry > polaczenia && sandboxEntry < dev, "Sandbox w Połączeniach, nie w Dev");
  assert(hub.includes('label: "Pluginy (per-plugin)"') && hub.includes('view: "plugins"'), "plugins w hubie");
});

await check("Providers: 3 sekcje + kanoniczne linki routingu + CLI providery", () => {
  for (const t of ["Modele i routing", "Sandbox providery", "Sesja Sandbox"])
    assert(providers.includes(t), `sekcja ${t}`);
  for (const v of ['"agentSettings"', '"fleet"', '"pro"', '"cli"'])
    assert(providers.includes(v), `link kanoniczny ${v}`);
  assert(providers.includes("CLI_PROVIDERS") && providers.includes("HOST: CONNECTED (migawka)"), "lista CliAgent ze statusami migawki");
  assert(providers.includes("<SandboxScreen embedded"), "sesja osadzona bez własnego Wróć");
  for (const id of ["osa-local-docker", "osa-remote-worker", "e2b", "vercel-sandbox", "daytona"])
    assert(providers.includes(id), `rejestr sandbox: ${id}`);
  assert(providers.includes("Routing SANDBOX"), "routing SANDBOX nazwany wprost");
});

await check("AUTO nie ROUTED dla unverified/health UNKNOWN; MANUAL to decyzja człowieka", () => {
  const seed: any[] = [
    { provider_id: "osa-local-docker", provider_type: "SANDBOX", version: "1", capabilities: [], authentication_ref: null, supported_runtimes: [], resource_limits: {}, isolation_level: "container", supported_regions: ["local"], data_policy: "local-only", pricing_policy: "free", health_status: "BLOCKED", verification_status: "unverified", enabled: true, priority: 1 },
    { provider_id: "osa-remote-worker", provider_type: "SANDBOX", version: "1", capabilities: [], authentication_ref: null, supported_runtimes: [], resource_limits: {}, isolation_level: "process", supported_regions: ["local"], data_policy: "local-only", pricing_policy: "free", health_status: "UNKNOWN", verification_status: "unverified", enabled: true, priority: 2 },
  ];
  const auto = routeProvider(seed, "AUTO", { provider_type: "SANDBOX", budget_eur: 0 });
  assert(auto.status === "BLOCKED" && auto.provider_id === null, JSON.stringify(auto));
  assert(auto.rejected.some((r) => r.reason.includes("GATED/UNKNOWN")), "kandydat GATED/UNKNOWN uczciwie");
  const manual = routeProvider(seed, "MANUAL", { provider_type: "SANDBOX", budget_eur: 0, manual_provider_id: "osa-remote-worker" });
  assert(manual.status === "ROUTED", "MANUAL = świadomy wybór człowieka");
});

await check("dedup ustawień: zero classic w hubie, alias działa, Global bez WYGLĄD/CZAT, chatMode w ChatSettings", () => {
  assert(!hub.includes('view: "settingsClassic"') && !hub.includes('label: "Ustawienia klasyczne"'), "brak wpisu classic");
  assert(app.includes('rawV === "settingsClassic" ? "settings"'), "alias setView");
  assert(app.includes('view === "settings" || view === "settingsClassic"'), "alias render");
  assert(!app.includes("ImportStatePanel") && !app.includes('label="Contact"'), "classic block usunięty (ImportState/Contact)");
  assert(!global.includes('title="WYGLĄD') && !global.includes('title="CZAT"'), "Global bez sekcji WYGLĄD/CZAT");
  assert(global.includes("przeniesione do Look") && global.includes("przeniesione do Ustawień czatu"), "linki przeniesione");
  assert(chatSettings.includes("chatMode") && chatSettings.includes("Tryb czatu"), "chatMode w ChatSettings");
  assert(count(lookFeel, "onChange({ animateCharacters: v })") === 1, "jeden toggle animateCharacters");
  assert(count(lookFeel, "onChange({ reduceMotion: v })") === 1, "jeden toggle reduceMotion");
  assert(hub.includes('view: "security"') && app.includes("NIEegzekwowane"), "security oznaczone nieegzekwowane");
  assert(global.includes("PLUGINY GLOBALNIE") && hub.includes("Pluginy (per-plugin)"), "nazwy plugins global vs per-plugin");
});

await check("dedup funkcji Docker: jeden exec kanonicznie, panele linkują do Providers", () => {
  assert(docker.includes('mode !== "connect-compact"') && docker.includes("Otwórz Providers — sesja Sandbox"), "panel skrócony + link");
  assert(!docker.includes("Sesja CodeSpace live"), "brak drugiego formularza sesji/exec w panelu");
  assert(codespace.includes('props.go("providers")'), "CodeSpace -> Providers");
  assert(app.includes('onOpenSandbox={() => setView("providers")}'), "ConnectGate -> Providers");
  assert(app.includes('view === "sandbox"') || read("client/src/SandboxView.tsx").includes("SandboxScreen"), "deep-link sandbox zostaje");
});

await check("dock nietknięty: maks. 6, domyślne 6 bez podpisów", () => {
  assert(app.includes('["chat", "spaces", "ideas", "feed", "tasks", "agent"]'), "dock default 6");
  assert(lookFeel.includes("s.dockItems.length >= 6"), "limit docka 6 w LookFeel");
});

await check("kolory: tokeny palety, zakazy, desktop.css nie nadpisuje tokenów", () => {
  for (const t of ["--bg: #190f0e", "--surface: #211313", "--surface-2: #261616", "--text: #f3e9e2",
    "--dim: #b08d84", "--accent: #e05a3a", "--icon-inactive: #cbb3aa", "--dock-pill: #d9c3ba",
    "--working: #6ee7a0", "--soon: #f2c14e", "--broken: #e5484d"])
    assert(themeCss.includes(t), `token ${t}`);
  assert(lookFeel.includes('"--working": tk.green!') && lookFeel.includes('"--soon": tk.amber!') && lookFeel.includes('"--broken": tk["osa-red"]!'),
    "themeVars statusy = tokeny motywu");
  assert(lookFeel.includes('{ name: "OSA", hex: "#e05a3a" }'), "ACCENTS zawiera #e05a3a");
  assert(themeCss.includes(".pill-primary { background: var(--text); color: var(--bg)"), "pill-primary na tokenach");
  assert(themeCss.includes("color-mix(in srgb, var(--accent)"), "bg-art na accent");
  for (const [name, src] of [["HomeV46", home], ["Chat", chat], ["App", app]] as const) {
    assert(!src.includes("#05050f"), `${name}: zakaz granatowej czerni czatu`);
    assert(!src.includes("bg-black/70"), `${name}: zakaz czarnego backdropu 70%`);
  }
  assert(home.includes('bg: "var(--bg)"') && !home.includes('"#190f0e"'), "SPACE_PALETTE na tokenach");
  assert(chat.includes('const chatBg = "var(--bg)"') && chat.includes("placeholder:text-[var(--dim)]"), "czat tło/placeholder tokeny");
  assert(!desktopCss.includes("--bg:") && !desktopCss.includes("--surface:") && !desktopCss.includes("--accent:"),
    "desktop.css nie nadpisuje tokenów kolorów");
  for (const rel of ["client/src/Login.tsx", "client/src/EndpointSettings.tsx", "client/src/MainDesktop.tsx"])
    assert(existsSync(join(ROOT, rel)), `martwy plik zostaje: ${rel}`);
  assert(!read("client/src/Login.tsx").toLowerCase().includes("#2b4bff"), "Login bez #2b4bff");
});

await check("kontrast par tokenów >= 4,5", () => {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  };
  const ratio = (a: string, b: string) => {
    const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
    return (x! + 0.05) / (y! + 0.05);
  };
  const pairs: [string, string, string][] = [
    ["text/bg", "#f3e9e2", "#190f0e"], ["dim/bg", "#b08d84", "#190f0e"],
    ["dim/surface", "#b08d84", "#211313"], ["text/surface", "#f3e9e2", "#211313"],
    ["accent/bg", "#e05a3a", "#190f0e"], ["on-accent/accent", "#190f0e", "#e05a3a"],
    ["icon-inactive/bg", "#cbb3aa", "#190f0e"], ["bg/dock-pill", "#190f0e", "#d9c3ba"],
    ["working/bg", "#6ee7a0", "#190f0e"], ["soon/bg", "#f2c14e", "#190f0e"],
    ["broken/bg", "#e5484d", "#190f0e"],
  ];
  for (const [name, fg, bg] of pairs) {
    const r = ratio(fg, bg);
    assert(r >= 4.5, `${name} kontrast ${r.toFixed(2)} < 4,5`);
  }
});

// --- runtime: sync legacy <-> global ---
const SQL = await initSqlJs();
const sqlite = new SQL.Database();
sqlite.exec("PRAGMA foreign_keys=ON;");
for (const file of readdirSync(join(ROOT, "drizzle")).filter((f) => f.endsWith(".sql")).sort()) {
  for (const stmt of readFileSync(join(ROOT, "drizzle", file), "utf8").split("--> statement-breakpoint")) {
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
async function call(action: string, args: unknown = {}) {
  const def = (Actions as Record<string, any>)[action];
  assert(def, `brak akcji ${action}`);
  const result = await def.handler(ctx, def.request.parse(args));
  const parsed = def.response.safeParse(result);
  assert(parsed.success, `schema mismatch ${action}`);
  return parsed.data;
}

await check("sync legacy->global: LookFeel/ChatSettings trafiają do JSON globalnego", async () => {
  await call("getGlobalSettings"); // JSON istnieje (jak u użytkownika)
  await call("updateSettings", {
    themeId: "dracula", homeMode: "code-dev", layoutVariant: "claude",
    motionIntensity: "full", motionTransition: "slide", motionDock: false,
    motionLists: false, reduceMotion: true,
    chatMode: "compact", chatStyle: "bubbles",
    chatStreamReplies: false, chatShowToolCalls: false,
    dockItems: ["chat", "spaces", "ideas", "feed", "tasks", "agent"], dockLabels: true,
  });
  const g = (await call("getGlobalSettings")).settings;
  assert(g.appearance.themeId === "dracula", `theme ${g.appearance.themeId}`);
  assert(g.appearance.homeMode === "code-dev" && g.appearance.layoutVariant === "claude", "home/layout");
  assert(g.appearance.motionIntensity === "full" && g.appearance.motionTransition === "slide", "motion");
  assert(g.appearance.motionDock === false && g.appearance.motionLists === false && g.appearance.reduceMotion === true, "motion/reduce");
  assert(g.appearance.dockLabels === true, "dock labels");
  assert(g.chat.chatMode === "compact" && g.chat.chatStyle === "bubbles", "chat mode/style");
  assert(g.chat.chatStreamReplies === false && g.chat.chatShowToolCalls === false, "stream/toolCalls");
});

await check("sync global->legacy: zapis globalny nie wskrzesza starej wartości", async () => {
  await call("updateGlobalSettings", { patch: { widgets: { defaultTheme: "tokyo" } } });
  const s = (await call("getState")).settings;
  assert(s.themeId === "dracula" && s.homeMode === "code-dev" && s.chatMode === "compact",
    `legacy po zapisie globalnym: ${s.themeId}/${s.homeMode}/${s.chatMode}`);
  await call("updateGlobalSettings", { patch: { appearance: { themeId: "gruvbox-dark" }, chat: { chatStyle: "standard" } } });
  const s2 = (await call("getState")).settings;
  assert(s2.themeId === "gruvbox-dark" && s2.chatStyle === "standard", "write-through global->legacy");
  const g = (await call("getGlobalSettings")).settings;
  assert(g.appearance.themeId === s2.themeId && g.chat.chatMode === s2.chatMode, "oba magazyny zgodne");
});

console.log(`\ntest-nav-dedup: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
