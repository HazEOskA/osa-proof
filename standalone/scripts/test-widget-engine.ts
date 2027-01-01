// Test OSA-WIDGET-ENGINE-001 REV 1: rejestr 10 widgetów+manifesty,
// szablon Dolina Krzemowa, izolacja per projekt/instancja, statusy
// OFFLINE/STALE/UNKNOWN/GATED (brak fikcyjnego ONLINE), Gate 0
// (brak autoryzacji z widgetu), Komenda 0 (brak potwierdzenia bez
// ack runtime'u), motywy, offline queue/sync, akcje P0/P1/P2,
// migracja z v28 (brak stanu), łańcuch zdarzeń.
// Uruchom: bun scripts/test-widget-engine.ts
import {
  WidgetEngine, WIDGET_MANIFESTS, DOLINA_TEMPLATE, THEMES,
  createEngineState, migrateState,
} from "../client/src/widgets/engine";

let pass = 0, fail = 0;
function check(name: string, fn: () => void) {
  try { fn(); pass++; console.log(`PASS ${name}`); }
  catch (e) { fail++; console.log(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
function assert(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }
function throws(fn: () => unknown, needle: string) {
  let msg = "";
  try { fn(); } catch (e) { msg = e instanceof Error ? e.message : String(e); }
  assert(msg.includes(needle), `oczekiwano błędu „${needle}”, jest: ${msg || "brak błędu"}`);
}
const T = 1_800_000_000_000;

check("rejestr: dokładnie 10 widgetów, manifesty kompletne, fazy P0/P1/P2", () => {
  assert(WIDGET_MANIFESTS.length === 10, "10 widgetów");
  const names = WIDGET_MANIFESTS.map((m) => m.name);
  for (const n of ["YARD", "TOKYO", "PIT STOP", "ZERO", "DOJO", "CAPSULE", "CASH GUARD", "KARCZMA", "BRAIN", "PROOF"])
    assert(names.includes(n), `brak ${n}`);
  for (const m of WIDGET_MANIFESTS) {
    assert(m.actions.length > 0 && Object.keys(m.stateSchema).length > 0, `${m.name} schemat/akcje`);
    assert(m.permissions.forbidden.includes("secret.read"), `${m.name} polityka`);
    assert(!m.permissions.widgetCan.includes("gate.approve"), `${m.name} widget nie autoryzuje`);
  }
  assert(WIDGET_MANIFESTS.filter((m) => m.phase === "P0").map((m) => m.id).join() === "yard,zero,cashguard", "P0 skład");
  assert(WIDGET_MANIFESTS.filter((m) => m.phase === "P1").length === 3, "P1=3");
  assert(WIDGET_MANIFESTS.filter((m) => m.phase === "P2").length === 4, "P2=4");
});

check("szablon Dolina Krzemowa: wpis kompatybilny, oryginał UNKNOWN", () => {
  assert(DOLINA_TEMPLATE.name === "Dolina Krzemowa", "nazwa");
  assert(DOLINA_TEMPLATE.originalStatus === "UNKNOWN", "nie udajemy oryginału");
});

check("motywy: graffiti/Tokyo/industrial/cyberpunk + konfiguracja instancji", () => {
  assert(Object.keys(THEMES).join() === "graffiti,tokyo,industrial,cyberpunk", "4 motywy");
  const e = new WidgetEngine(createEngineState(T));
  const inst = e.configureInstance("yard#panel", { theme: "tokyo", projectId: "projekt-a" }, T);
  assert(inst.theme === "tokyo" && inst.projectId === "projekt-a", "konfiguracja");
  throws(() => e.configureInstance("yard#panel", { theme: "neon" as never }, T), "UNKNOWN theme");
  throws(() => e.configureInstance("yard#panel", { agentId: "brak" }, T), "UNKNOWN agent");
});

check("izolacja per projekt i instancję", () => {
  const e = new WidgetEngine(createEngineState(T));
  e.addInstance("brain", 101, T); e.addInstance("brain", 102, T);
  e.configureInstance("brain#102", { projectId: "projekt-b" }, T);
  e.dispatch("brain.remember", { text: "sekret A" }, "app", "brain#101", T);
  const a = e.dispatch("brain.recall", {}, "widget", "brain#101", T) as any[];
  const b = e.dispatch("brain.recall", {}, "widget", "brain#102", T) as any[];
  assert(a.length === 1 && b.length === 0, "projekt B nie widzi danych A");
  assert(e.state.data["osa"]["brain#101"], "ścieżka projekt/instancja");
  assert(!e.state.data["projekt-b"]?.["brain#101"], "brak przecieku");
});

check("statusy: brak danych UNKNOWN, offline OFFLINE, stare STALE, adapter GATED, ONLINE tylko świeży heartbeat", () => {
  const e = new WidgetEngine(createEngineState(T));
  let s = e.widgetStatus("yard", T);
  assert(s.status === "UNKNOWN" && s.source && s.updatedAt === null, `UNKNOWN ze źródłem: ${s.status}`);
  e.heartbeat(T);
  s = e.widgetStatus("yard", T + 1000);
  assert(s.status === "ONLINE" && s.updatedAt === T, "świeży heartbeat ONLINE");
  s = e.widgetStatus("yard", T + 10 * 60_000);
  assert(s.status === "STALE", `STALE: ${s.status}`);
  e.setOnline(false, T + 2000);
  s = e.widgetStatus("yard", T + 3000);
  assert(s.status === "OFFLINE", `OFFLINE: ${s.status}`);
  e.configureInstance("yard#panel", { agentId: "neurosa" }, T);
  e.setOnline(true, T + 4000);
  s = e.widgetStatus("yard", T + 5000);
  assert(s.status === "GATED", `adapter GATED, nie ONLINE: ${s.status}`);
  for (const a of e.state.agents.filter((x) => x.kind === "adapter"))
    assert(a.status === "GATED" && a.updatedAt === null, `${a.id} GATED bez fikcyjnego czasu`);
});

check("Gate 0: widget prosi i otwiera apkę, autoryzuje tylko człowiek w apce", () => {
  const e = new WidgetEngine(createEngineState(T));
  const g = e.dispatch("gate.request", { title: "Deploy?" }, "widget", "zero#panel", T) as any;
  assert(g.status === "PENDING", "pending");
  const open = e.dispatch("gate.openApp", {}, "widget", "zero#panel", T) as any;
  assert(open.openApp === true, "widget prowadzi do apki");
  throws(() => e.decideGate(g.id, true, "widget", T), "tylko w aplikacji");
  throws(() => e.dispatch("gate.approve", {}, "widget", "zero#panel", T), "FORBIDDEN");
  const decided = e.decideGate(g.id, true, "app", T + 1);
  assert(decided.status === "APPROVED" && decided.decidedBy === "app", "decyzja w apce");
  throws(() => e.decideGate(g.id, false, "app", T + 2), "już rozstrzygnięta");
});

check("Komenda 0: lokalny ack CONFIRMED, zewnętrzne PENDING bez ack, ack tylko z runtime'u", () => {
  const e = new WidgetEngine(createEngineState(T));
  throws(() => e.issueCommand0("widget", T), "tylko człowiek w aplikacji");
  const rec = e.issueCommand0("app", T);
  const local = rec.confirmations.find((c) => c.runtimeId === "osa-local")!;
  assert(local.state === "CONFIRMED" && local.ackAt === T, "lokalny ack");
  for (const c of rec.confirmations.filter((c) => c.runtimeId !== "osa-local"))
    assert(c.state === "PENDING" && c.ackAt === null && c.source.includes("brak ack"), `${c.runtimeId} bez fikcyjnego zatrzymania`);
  throws(() => e.ackCommand0(rec.id, "neurosa", "app", T), "tylko z runtime'u");
  const acked = e.ackCommand0(rec.id, "neurosa", "adapter", T + 5);
  assert(acked.confirmations.find((c) => c.runtimeId === "neurosa")!.state === "CONFIRMED", "ack adaptera");
  assert(e.state.stoppedLocal === true, "lokalny STOP");
  throws(() => e.dispatch("tokyo.enqueue", { title: "x" }, "app", "tokyo#panel", T), "Komenda 0 aktywna");
  e.resumeLocal("app", T + 6);
  assert(e.state.stoppedLocal === false, "wznowienie w apce");
});

check("offline queue: kolejkuje offline, sync po połączeniu, adapter bez ack zostaje QUEUED", () => {
  const e = new WidgetEngine(createEngineState(T));
  e.setOnline(false, T);
  const msg = e.dispatch("karczma.send", { text: "siema" }, "app", "karczma#panel", T) as any;
  assert(msg.state === "QUEUED" && e.state.queue.length === 1, "kolejka offline");
  assert(e.syncQueue(T + 1) === 0 && e.state.queue[0].state === "QUEUED", "bez sieci brak sync");
  e.configureInstance("tokyo#panel", { agentId: "mcp-gate" }, T);
  e.dispatch("tokyo.enqueue", { title: "misja adapter" }, "widget", "tokyo#panel", T);
  e.setOnline(true, T + 2);
  const synced = e.state.queue.filter((q) => q.state === "SYNCED");
  const queued = e.state.queue.filter((q) => q.state === "QUEUED");
  assert(synced.length === 1 && queued.length === 1, `sync lokalny=1, adapter QUEUED=1 (${synced.length}/${queued.length})`);
});

check("P0 CASH GUARD: budżet, wydatki tylko z apki, przekroczenie wykryte", () => {
  const e = new WidgetEngine(createEngineState(T));
  throws(() => e.dispatch("cashguard.spend", { amountCents: 100 }, "widget", "cashguard#panel", T), "nie może wykonać");
  e.dispatch("cashguard.setBudget", { budgetCents: 10000, currency: "PLN" }, "app", "cashguard#panel", T);
  let s = e.dispatch("cashguard.spend", { amountCents: 2500 }, "app", "cashguard#panel", T) as any;
  assert(s.remainingCents === 7500 && !s.overBudget, "saldo");
  s = e.dispatch("cashguard.spend", { amountCents: 9000 }, "app", "cashguard#panel", T) as any;
  assert(s.overBudget === true && s.remainingCents === -1500, "przekroczenie");
  const w = e.dispatch("cashguard.status", {}, "widget", "cashguard#panel", T) as any;
  assert(w.source && "updatedAt" in w, "status ze źródłem i czasem");
});

check("P1 TOKYO/CAPSULE/KARCZMA: kolejka misji, notatka, komunikator offline", () => {
  const e = new WidgetEngine(createEngineState(T));
  e.setOnline(true, T);
  e.dispatch("tokyo.enqueue", { title: "Misja 1" }, "widget", "tokyo#panel", T);
  const next = e.dispatch("tokyo.next", {}, "widget", "tokyo#panel", T) as any;
  assert(next.state === "RUNNING", "next");
  const done = e.dispatch("tokyo.done", { id: next.id }, "app", "tokyo#panel", T) as any;
  assert(done.state === "DONE", "done z apki");
  e.dispatch("capsule.note", { note: "focus" }, "widget", "capsule#panel", T);
  assert(e.getData("capsule#panel", "note") === "focus", "notatka capsule");
  const ask = e.dispatch("capsule.ask", { question: "?" }, "widget", "capsule#panel", T) as any;
  assert(ask.status === "UNKNOWN", "brak modelu = UNKNOWN, nie fikcyjna odpowiedź");
});

check("P2 PIT STOP/DOJO/BRAIN/PROOF: diagnostyka uczciwa, benchmark, pamięć, weryfikacja łańcucha", () => {
  const e = new WidgetEngine(createEngineState(T));
  e.heartbeat(T);
  const checks = e.dispatch("pitstop.run", {}, "widget", "pitstop#panel", T) as any[];
  assert(checks.some((c) => c.name.includes("Adaptery") && c.ok === false), "adaptery GATED w diagnostyce");
  assert(checks.filter((c) => c.ok).length >= 4, "reszta OK");
  const run = e.dispatch("dojo.run", { iterations: 200 }, "widget", "dojo#panel", T) as any;
  assert(run.iterations === 200 && run.score > 0 && run.source === "local-runtime", "benchmark lokalny");
  e.dispatch("brain.remember", { text: "fakt" }, "app", "brain#panel", T);
  assert((e.dispatch("brain.recall", {}, "widget", "brain#panel", T) as any[]).length === 1, "brain recall");
  const proof = e.dispatch("proof.verify", {}, "widget", "proof#panel", T) as any;
  assert(proof.verified === true && proof.chainLength > 0 && proof.head !== "genesis", "proof chain");
  e.state.events[0].payload = { tampered: true };
  assert(e.verifyChain() === false, "manipulacja wykryta");
});

check("Event Bus + migracja v28: brak stanu = świeży silnik, stan v1 zachowany", () => {
  const e = new WidgetEngine(createEngineState(T));
  let seen = 0;
  e.on("gate.requested", () => seen++);
  e.requestGate("zero", "test", "widget", T);
  assert(seen === 1, "event bus");
  const fresh = migrateState(null, T);
  assert(fresh.migrated && Object.keys(fresh.state.instances).length === 10, "v28 bez stanu -> 10 instancji panelu");
  const kept = migrateState(JSON.parse(JSON.stringify(e.state)), T);
  assert(!kept.migrated && kept.state.gates.length === 1, "stan zachowany po upgrade");
  const corrupt = migrateState({ version: 99 }, T);
  assert(corrupt.migrated, "uszkodzony/nieznany stan -> świeży, bez crasha");
});

console.log(`\nwidget-engine: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
