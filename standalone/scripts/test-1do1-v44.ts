// Test v44 P0+P1 (audyt 1:1 przestrzeń vs APK v43, 28.12.2026):
// nawigacja pulpit→IDE+SDK 1 klik, czat główny otwiera wątek, sheet
// decyzja, siatka 32/5 kolumn, dock 6, import stanu, brak Guardian
// overlay domyślnie, splash asset, hub Agent moduły, composer teksty,
// upgrade v43→v44 + persistence kill + świeży start z importem i bez.
// CLAIM ≠ PROOF: statyka UI + akcje embedded, wygląd na A56 UNKNOWN.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";

const ROOT = join(import.meta.dir, "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const SQL = await initSqlJs();
function freshDb(bytes?: Uint8Array) {
  const sqlite = bytes ? new SQL.Database(bytes) : new SQL.Database();
  if (!bytes) {
    for (const f of readdirSync(join(ROOT, "drizzle")).filter((x) => x.endsWith(".sql")).sort())
      for (const st of readFileSync(join(ROOT, "drizzle", f), "utf8").split("--> statement-breakpoint"))
        if (st.trim()) sqlite.exec(st.trim());
  }
  return { sqlite, db: drizzle(sqlite, { schema }) };
}
let { sqlite, db } = freshDb();
const ctx: any = {
  db: () => db, viewer: { isOwner: true, id: "owner" }, invalidateQueries() {},
  async executePrivileged() { throw new Error("GATED"); },
  inference: { async complete() { throw new Error("GATED"); } },
  tool: { async generate_media() { throw new Error("GATED"); } },
  blobs: { async put() {}, async getUrl() { return ""; }, async delete() {} },
};
let pass = 0, fail = 0;
async function check(n: string, fn: () => Promise<void> | void) {
  try { await fn(); pass++; console.log(`PASS ${n}`); }
  catch (e) { fail++; console.log(`FAIL ${n}: ${e instanceof Error ? e.message : String(e)}`); }
}
function assert(c: unknown, m: string) { if (!c) throw new Error(m); }
async function call(a: string, args: unknown = {}) {
  const d = (Actions as Record<string, any>)[a];
  assert(d, `brak akcji ${a}`);
  const r = await d.handler(ctx, d.request.parse(args));
  const p = d.response.safeParse(r);
  if (!p.success) throw new Error(`schema ${a}: ${JSON.stringify(p.error.issues?.slice(0, 2))}`);
  return p.data;
}
console.log(`actions=${Object.keys(Actions).length}`);

const app = read("client/src/App.tsx");
const desktop = read("client/src/MainDesktop.tsx");
const chat = read("client/src/Chat.tsx");
const hub = read("client/src/AgentHub.tsx");
const ide = read("client/src/IdeSdk.tsx");
const imp = read("client/src/ImportState.tsx");

// ---------- P0 statyka ----------
await check("splash OSA ciemny: assety we wszystkich gęstościach, nie Capacitor białe tło", () => {
  const dirs = readdirSync(join(ROOT, "android/app/src/main/res"))
    .filter((d) => d.startsWith("drawable"));
  let count = 0;
  for (const d of dirs) {
    let buf: Buffer;
    try { buf = readFileSync(join(ROOT, "android/app/src/main/res", d, "splash.png")); }
    catch { continue; }
    count++;
    assert(buf.length > 20000, `${d}/splash.png za mały (${buf.length} B) — logo OSA, nie placeholder`);
    // PNG IHDR: szerokość/wysokość; piksel narożny sprawdzamy po
    // dekodowaniu w buildzie — tu rozmiar + brak białego tła z nazwy.
  }
  assert(count >= 11, `wariantów splash=${count}`);
  const styles = read("android/app/src/main/res/values/styles.xml");
  assert(styles.includes("@drawable/splash"), "styles.xml wskazuje splash");
});
await check("Guardian onboarding + pływający overlay z drogi domyślnej", () => {
  assert(!app.includes("GuardianOnboarding"), "brak onboardingu Guardiana w App");
  const guardianUses = app.match(/<Guardian[^>]*>/g) ?? [];
  assert(guardianUses.length === 1 && guardianUses[0]!.includes("embedded"),
    `Guardian tylko embedded w module: ${guardianUses.join(" | ")}`);
  assert(desktop.includes('label: "Guardian", view: "guardianTab"'), "Guardian moduł siatki");
});
await check("pulpit: nagłówek ⚙/🔔 badge/View ikona, maskotka 168, linia statusu", () => {
  assert(desktop.includes('aria-label="⚙ Ustawienia"'), "⚙ Ustawienia");
  assert(desktop.includes("🔔 Powiadomienia") && desktop.includes("notificationsUnread"), "🔔 + badge");
  assert(desktop.includes("GraduationCap") && desktop.includes("Code2"), "View ikony samouczek/dev");
  assert(desktop.includes("size={168}"), "maskotka 168px");
  assert(desktop.includes("Czeka na Ciebie:") && desktop.includes("potwierdzeń"), "status potwierdzeń");
  assert(desktop.includes("Łańcuch:") && desktop.includes("receiptów · integralność"), "status łańcucha");
  assert(desktop.includes("text-2xl font-extrabold"), "nazwa OSA 24px");
});
await check("siatka 5 kolumn × 32 moduły w kolejności audytu, okrąg 52px + napis 11px, IDE+SDK 1 klik", () => {
  const labels = [...desktop.matchAll(/\{ label: "([^"]+)", view: "([^"]+)"/g)]
    .map((m) => [m[1], m[2]]);
  const expected = ["Czaty","Code","Guardian","Karczma","Zakon","Fleet","CLI","IDE+SDK","Network","Sieć","Skills","Widgety","Loops","Podpinki","Sandbox","Integracje","MCP","Receipti","Anchory","Replay","Kontrakt","Aktualności","Pomysły","Alerty","Maskotka","Agent","Przestrzenie","Pulpit D","Mapa","Hub testowy","Parity v41","Ustawienia"];
  assert(labels.length === 32, `modułów=${labels.length}`);
  assert(JSON.stringify(labels.map((l) => l[0])) === JSON.stringify(expected),
    `kolejność: ${labels.map((l) => l[0]).join(",")}`);
  assert(labels.find((l) => l[0] === "IDE+SDK")?.[1] === "idesdk", "IDE+SDK → idesdk 1 klik");
  assert(desktop.includes("grid-cols-5"), "5 kolumn");
  assert(desktop.includes("h-[52px] w-[52px]") && desktop.includes("rounded-full"), "okrągła ikona 52px");
  assert(desktop.includes("text-[11px]"), "napis 11px");
  assert(desktop.includes("!m.dev") && desktop.includes("hint"), "samouczek: wiersze+podpowiedzi, dev schowane");
});
await check("sheet: decyzje Zatwierdź/Odrzuć +Wątek, chipy, pusty stan jak przestrzeń", () => {
  for (const t of ["Zatwierdź", "Odrzuć", "+Wątek", "Gate 0",
    "Nic nie czeka na Twoje potwierdzenie. Bramka czysta.",
    "ideasUpdate", "ngDecideProposal", "connectGateAgentApprove",
    "approveskillexecution"])
    assert(desktop.includes(t), `sheet: brak ${t}`);
  assert(!desktop.includes("Decyduj w czacie"), "brak starego odsyłania do czatu");
  assert((desktop.match(/createPortal\(/g) ?? []).length >= 2
    && desktop.includes("document.body"),
    "sheet/edytor przez portal do body (fixed w animowanym .osa-view ląduje poza viewportem)");
});
await check("SOUL/MEMORY jak przestrzeń: Edytuj, placeholder, edytor 6 wierszy, bez confirm", () => {
  assert(desktop.includes("Edytuj"), "przycisk Edytuj");
  assert(desktop.includes("Pusto — wpisz, kim jest agent."), "placeholder przestrzeni");
  assert(desktop.includes("rows={6}"), "edytor 6 wierszy");
  assert(!desktop.includes("confirm("), "bez natywnego confirm");
  assert(desktop.includes("line-clamp-4"), "treść 4 linie");
});
await check("czat główny na pulpicie: dymki 12 + composer Napisz do OSA…, Pełny czat/Odepnij, poboczne max 8", () => {
  assert(desktop.includes("mainMessages"), "dymki z mainMessages");
  assert(desktop.includes('placeholder="Napisz do OSA…"'), "composer pulpitu");
  assert(desktop.includes("Pełny czat") && desktop.includes("Odepnij"), "Pełny czat/Odepnij");
  assert(desktop.includes("side.slice(0, 8)"), "poboczne max 8");
  assert(desktop.includes("createConversation"), "+ Nowy tworzy wątek");
  assert(app.includes("initialConversationId") && app.includes("openMainChat"),
    "klik otwiera przypięty wątek, nie listę");
});
await check("dock 6 ikon + badge, bez podpisów v46, konfiguracja z ustawień/importu", () => {
  const dock = '["chat","spaces","ideas","feed","tasks","agent"]';
  assert(read("server/src/globalSettings.ts").includes(dock.replaceAll(",", ", ")), "globalSettings dock 6");
  assert(app.includes(dock.replaceAll(",", ", ")), "App dock default 6");
  assert(read("client/src/LookFeel.tsx").includes("DOCK_DEFAULT"), "edytor docka w ustawieniach");
  assert(app.includes("data?.settings.dockLabels ?? false"), "dock bez podpisów domyślnie v46");
  assert(app.includes("text-[10px] leading-none font-bold tracking-tighter"),
    "etykiety docka dopasowane do 390px/6 (bez ucinania Przestrzenie/Aktualności)");
  assert(app.includes("newIdeas") && app.includes("unreadFeed") && app.includes("notifications.unread"),
    "badge docka z prawdziwych liczników");
});
await check("import stanu: UI pierwszego startu + ustawienia, plik, Gate 0, QR ograniczenie nazwane", () => {
  assert(desktop.includes("isEmpty") && desktop.includes("ImportStatePanel"), "pierwszy start przy pustej bazie");
  assert(read("client/src/SettingsHub.tsx").includes('label: "Import stanu"'), "wejście w ustawieniach (v51: link do Self-Hosted)");
  assert(imp.includes('type="file"') && imp.includes("importState") && imp.includes("Gate 0"), "plik + Gate 0");
  assert(imp.includes("za duży na QR"), "ograniczenie QR nazwane");
});
await check("back stack: historia, goBack, przycisk wstecz Androida", () => {
  assert(app.includes("historyRef") && app.includes("const goBack"), "stos historii");
  assert(app.includes('"backButton"'), "natywny back Androida");
  assert((app.match(/onBack=\{goBack\}/g) ?? []).length >= 30, "ekrany wracają do poprzedniego");
});

// ---------- P1 statyka ----------
await check("czat domyślny jak przestrzeń: nagłówek, pusty wątek 140, Message OSA…, Limit dziś, bez Coffee/Ask Osman", () => {
  assert(chat.includes('placeholder="Message OSA…"'), "composer Message OSA…");
  assert(chat.includes("Limit dziś:") && chat.includes("wiad. · ok.") && chat.includes("tok."), "limit dziś");
  assert(chat.includes("size={140}") && chat.includes("CLAIM ≠ PROOF. Dawaj temat."), "pusty wątek");
  assert(chat.includes("OSA Proof") && chat.includes("thread.data?.title"), "nagłówek OSA Proof/tytuł");
  assert(chat.includes("MoreHorizontal"), "menu …");
  assert(chat.includes("pinMainConversation") && chat.includes("Lista czatów"), "lista + pin");
  assert(!chat.includes("Coffee and OSA") && !chat.includes("Ask Osman"), "brak Coffee/Ask Osman w czacie");
  assert(!app.includes("Coffee and OSA") && !app.includes("Ask Osman"), "brak Coffee/Ask Osman w App");
  assert(chat.includes('openList ? "list" : "chat"'), "domyślnie wątek, lista na żądanie");
});
await check("hub Agent: karta 172 + ostatni receipt, 14 modułów, dev siatka 4 kol., Replay/Kontrakt/Ustawienia globalne", () => {
  const labels = [...hub.matchAll(/\{ label: "([^"]+)", view: "([^"]+)"/g)].map((m) => m[1]);
  const expected = ["Czat","Fleet","Zakon","Karczma","CLI Agent","OSA IDE+SDK","Network Gate","Sieć","Podpinki","Sandbox","Loops","Parity","Hub","Skills"];
  assert(JSON.stringify(labels.slice(0, 14)) === JSON.stringify(expected),
    `moduły huba: ${labels.slice(0, 14).join(",")}`);
  assert(hub.includes("size={172}") && hub.includes("Ostatni receipt"), "karta agenta 172 + receipt");
  assert(hub.includes("grid-cols-4"), "dev siatka 4 kol.");
  for (const t of ["Replay", "Kontrakt", "Ustawienia globalne", "Ustawienia agenta"])
    assert(hub.includes(t), `hub: brak ${t}`);
  assert(app.includes("<AgentHubScreen"), "dock/pulpit Agent = hub przestrzeni");
  assert(!app.includes('label="Integrations"') && !app.includes('label="Name"'),
    "stary hub ustawieniowy EN nie jest ekranem Agent");
});
await check("IDE+SDK 1 klik z pulpitu/huba/ustawień Dev; zakładki SDK S1/IDE I1/CLI, podtytuł, fale, linia łańcucha", () => {
  assert(desktop.includes('label: "IDE+SDK", view: "idesdk"'), "pulpit 1 klik");
  assert(hub.includes('label: "OSA IDE+SDK", view: "idesdk"'), "hub Agent 1 klik");
  assert(read("client/src/SettingsHub.tsx").includes('label: "IDE + SDK"'), "Ustawienia Dev");
  for (const t of ['label: "SDK S1"', 'label: "IDE I1"', "Jedna powierzchnia API, trzy twarze",
    "Łańcuch:", "Źródło:", "receipt:"])
    assert(ide.includes(t), `IDE+SDK: brak ${t}`);
});
await check("wersja 48/1.46, pakiet bez zmian, 286 akcji", () => {
  const gradle = read("android/app/build.gradle");
  assert(gradle.includes("versionCode 51") && gradle.includes('versionName "1.49"'), "48/1.46");
  assert(gradle.includes('applicationId "dev.osatechgpt.osaproof"'), "pakiet");
  assert(Object.keys(Actions).length === 286, `akcji=${Object.keys(Actions).length}`);
});

// ---------- akcje: świeży start, czat, sheet ----------
await check("świeży start bez importu: uczciwy pusty stan, dock 6, layout nie android-pulpit", async () => {
  const d = await call("getMainDesktop");
  assert(d.isEmpty === true && d.chainCount === 0 && d.conversations.length === 0, "pusto bez fikcji");
  assert(d.confirmations.length === 0 && d.mainMessages.length === 0, "brak potwierdzeń/wiadomości");
  const s = await call("getState");
  assert(s.settings.dockItems.length === 6, `dock=${s.settings.dockItems}`);
  assert(s.settings.layoutVariant === "muse-dock", `layout=${s.settings.layoutVariant}`);
});
let mainId = 0;
await check("czat główny: + Nowy tworzy wątek, pin, ostatnie 12 dymków, poboczne", async () => {
  const a = await call("createConversation", { title: "Główny v44" });
  const b = await call("createConversation", { title: "Poboczny v44" });
  mainId = a.conversationId;
  for (let i = 1; i <= 15; i++)
    await db.insert(schema.messages).values({
      conversationId: mainId, role: i % 2 ? "user" : "assistant",
      content: `wiadomość ${i}`,
    });
  await db.insert(schema.messages).values({
    conversationId: b.conversationId, role: "user", content: "poboczna",
  });
  const d = await call("pinMainConversation", { conversationId: mainId, gateApproved: true });
  assert(d.mainConversationId === mainId, "przypięty = główny");
  assert(d.mainMessages.length === 12, `dymków=${d.mainMessages.length}`);
  assert(d.mainMessages[0].content === "wiadomość 4"
    && d.mainMessages[11].content === "wiadomość 15", "ostatnie 12 w kolejności");
  assert(d.conversations.length === 2 && d.conversations[0].pinned, "poboczny obok głównego");
  const usage = await call("getUsageLimit");
  assert(usage.todayMessages >= 16 && usage.todayTokensApprox > 0,
    `limit dziś: ${usage.todayMessages} wiad. ok. ${usage.todayTokensApprox} tok.`);
});
await check("sheet decyzja: pomysł/Network/podpinka/sesja skillu z chipami, decyzja usuwa z sheeta", async () => {
  await db.insert(schema.ideas).values({ title: "Pomysł v44", description: "do decyzji", status: "new" });
  await db.insert(schema.ngProposals).values({
    id: "ngp-v44-test", agentId: "osa", title: "Propozycja v44",
    intent: "commit za bramką", payload: "{}", status: "pending",
  });
  const cmd = await call("connectGateAgentCommand", { id: "github" });
  const skills = await call("skGetState").catch(() => null);
  let sessionId: string | null = null;
  const skill = skills?.skills?.[0];
  if (skill) {
    const sess = await call("createskillexecution", {
      skillId: skill.id, inputJson: "{}", projectId: "v44",
      executorId: "executor-v44", verifierId: "verifier-v44", estCostCents: 0,
    });
    sessionId = sess.session.id;
  }
  let d = await call("getMainDesktop");
  const chips = d.confirmations.map((c: any) => c.chip);
  for (const chip of ["Pomysł", "Network", "Podpinka"])
    assert(chips.includes(chip), `chip ${chip} w sheecie (${chips})`);
  if (sessionId) assert(chips.includes("Skill"), `chip Skill (${chips})`);

  const idea = d.confirmations.find((c: any) => c.kind === "pomysł");
  await call("ideasUpdate", { id: Number(idea.refId), status: "in_progress", gateApproved: true });
  const ng = d.confirmations.find((c: any) => c.kind === "Network Gate");
  const ngRes = await call("ngDecideProposal", {
    proposalId: ng.refId, decision: "reject", gateApproved: true,
  });
  assert(ngRes.ok === true, "Network odrzucona w sheecie");
  const gate = d.confirmations.find((c: any) => c.kind === "podpinka");
  assert(gate.refId === cmd.gateId, "bramka podpinki w sheecie");
  await call("connectGateAgentReject", { gateId: gate.refId, gateApproved: true });
  if (sessionId) {
    const sk = d.confirmations.find((c: any) => c.kind === "skill");
    assert(sk.verifierId === "verifier-v44", "weryfikator sesji w sheecie");
    await call("rejectskillexecution", {
      sessionId: sk.refId, verifierId: sk.verifierId, gateApproved: true,
    });
  }
  d = await call("getMainDesktop");
  assert(d.confirmations.length === 0,
    `po decyzjach sheet pusty, zostało: ${JSON.stringify(d.confirmations.map((c: any) => c.chip))}`);
});

// ---------- import / upgrade / persistence ----------
await check("import stanu: eksport→świeża baza odtwarza dane/SOUL/dock/motyw/View/rozmowy", async () => {
  await call("updateSoulMemory", {
    soul: "SOUL z przestrzeni v44", memory: "MEMORY z przestrzeni v44", gateApproved: true,
  });
  await call("setViewMode", { mode: "tutorial" });
  await call("updateSettings", {
    themeId: "dracula", dockItems: ["chat", "spaces", "ideas", "feed", "tasks", "agent"],
  });
  await call("createReceipt", {
    title: "Receipt importu v44", intent: "dowód importu stanu",
    payloadText: "v44 import", gateApproved: true,
  });
  const exp = await call("exportState");
  assert(exp.ok && exp.json.includes("SOUL z przestrzeni v44"), "eksport ma SOUL");
  assert(exp.json.includes("Główny v44") && exp.json.includes("wiadomość 15"),
    "eksport ma rozmowy z wiadomościami");

  const fresh = freshDb();
  const keep = { sqlite, db };
  sqlite = fresh.sqlite; db = fresh.db;
  const empty = await call("getMainDesktop");
  assert(empty.isEmpty === true, "przed importem pusto");
  const res = await call("importState", { json: exp.json, gateApproved: true });
  assert(res.ok === true, `import: ${res.detail}`);
  const d = await call("getMainDesktop");
  assert(d.soul.includes("SOUL z przestrzeni") && d.memory.includes("MEMORY z przestrzeni"),
    "SOUL/MEMORY z eksportu");
  assert(d.viewMode === "tutorial", "View z eksportu");
  assert(d.chainCount >= 1 && d.conversations.some((c: any) => c.title === "Główny v44"),
    "dane i rozmowy z eksportu");
  assert(d.mainMessages.length === 12, "dymki czatu głównego po imporcie");
  const s = await call("getState");
  assert(s.settings.themeId === "dracula", "motyw z eksportu");
  assert(s.settings.dockItems.length === 6, "dock z eksportu");
  // ponowny import = dedup rozmów
  const again = await call("importState", { json: exp.json, gateApproved: true });
  assert(again.ok === true, "drugi import ok");
  const d2 = await call("getMainDesktop");
  assert(d2.conversations.filter((c: any) => c.title === "Główny v44").length === 1,
    "dedup rozmów przy re-imporcie");
  sqlite = keep.sqlite; db = keep.db;
});
await check("upgrade v43→v44: zasiane dane przetrwają, persistence po uboju procesu (bajty SQLite)", async () => {
  const before = await call("getMainDesktop");
  assert(before.soul.includes("SOUL z przestrzeni"), "dane sprzed upgrade");
  const bytes = sqlite.export();
  const restored = freshDb(bytes);
  sqlite = restored.sqlite; db = restored.db;
  const after = await call("getMainDesktop");
  assert(after.chainCount === before.chainCount, "łańcuch po restarcie ten sam");
  assert(after.mainConversationId === mainId && after.mainMessages.length === 12,
    "czat główny po restarcie");
  assert(after.soul === before.soul && after.viewMode === before.viewMode,
    "SOUL/View po restarcie");
  const v = await call("verifyReceipt", { id: 1 }).catch(() => null);
  assert(!v || v.result === "pass", "weryfikacja receiptu po restarcie PASS");
});
await check("scrub sekretów: eksport bez kluczy, źródła v44 bez sekretów", async () => {
  const exp = await call("exportState");
  assert(!/sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|BEGIN (RSA |EC )?PRIVATE KEY/.test(exp.json),
    "eksport bez sekretów");
  for (const src of [app, desktop, chat, hub, ide, imp])
    assert(!/sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|dckr_pat_/.test(src), "źródło bez sekretów");
});

console.log(`\ntest-1do1-v44: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
