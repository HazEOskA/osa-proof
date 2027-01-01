// OSA Karczma (Tavern Dashboard) v1 — testy T01–T14, lokalnie, bez push/merge.
// Run: bun scripts/test-tavern.ts [--json <path>] [--strict]
//
// Źródło wymagań: ~/workspace/proactivity/osa-tavern-dashboard-discovery-2026-12-22.md
// CLAIM ≠ PROOF — podział uczciwy, per test i per subcheck:
//   REAL    = prawdziwy kod tego workspace: kontrakt shared/tavern-session.ts,
//             rejestr server/src/tavern.ts (TavernRegistry na MemoryTavernStore
//             z wstrzykniętym zegarem i cancel executorem — ta sama logika,
//             którą akcje tavern* wołają na drizzle store), statyka
//             frontendu client/src/tavern/, regresja suite'ów subprocessem.
//   MOCK    = tylko atrapy na granicy świata: cancel executor (zamiast żywego
//             Remote Workera) i store w pamięci (zamiast SQLite). PASS na
//             mocku granicy NIE dowodzi żywego workera/APK/CLI.
//   BLOCKED = nie da się zweryfikować lokalnie bez: CLI Bridge `osa tavern *`,
//             żywego executora, fizycznego S22/APK, izolacji tenantów.
//             BLOCKED nigdy nie jest PASS.
// --strict: exit 1 także przy BLOCKED (domyślnie exit 1 tylko przy FAIL).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  TAVERN_ACTIVITY_STATES, TAVERN_FORMAT, TAVERN_FORMAT_VERSION,
  TAVERN_ISOLATION_NOTE, TAVERN_LEASE_TTL_MS, acquireLease, canTransitionActivity,
  containsSecret, deriveConnection, deriveDisplayState, isActivityState,
  leaseAllowsCommand, redactSecrets, redactSecretsInText, validateEvidenceRef,
  validateTavernIds,
} from "../shared/tavern-session";
import { MemoryTavernStore, TavernRegistry } from "../server/src/tavern";

const root = join(import.meta.dir, "..");
const readIf = (p: string) => (existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : null);
const strict = process.argv.includes("--strict");
const jsonIdx = process.argv.indexOf("--json");
const jsonPath = jsonIdx >= 0 ? process.argv[jsonIdx + 1] : null;

const DISCOVERY_STATUSES = [
  "OFFLINE", "IDLE", "THINKING", "PLANNING", "EXECUTING", "TESTING",
  "VERIFYING", "WAITING_APPROVAL", "BLOCKED", "ERROR", "UNKNOWN",
];
const ROOMS = ["hall", "terminal", "workshop", "lab", "archive", "evidence", "council", "guardian"];

// ── Probe plików torów równoległych (REAL static) ───────────────────────────
const tavernTsx = readIf("client/src/tavern/Tavern.tsx");
const sessionTs = readIf("client/src/tavern/session.ts") ?? "";
const roomsTs = readIf("client/src/tavern/rooms.ts") ?? "";
const appSrc = readIf("client/src/App.tsx") ?? "";
const actionsSrc = readIf("server/src/actions.ts") ?? "";
const schemaSrc = readIf("server/src/schema.ts") ?? "";
const embeddedSrc = readIf("client/src/embedded/runtime.ts") ?? "";
const guardianCtxSrc = readIf("client/src/guardian/context.ts") ?? "";
const cliBridgeSrc = [appSrc, actionsSrc, tavernTsx ?? ""].join("\n");
console.log(
  `Karczma v1 T01–T14 | kontrakt: TAK | rejestr server/src/tavern.ts: TAK | ` +
  `Tavern.tsx: ${tavernTsx ? "TAK" : "NIE"} | widok tavern w App: ${/"tavern"/.test(appSrc) ? "TAK" : "NIE"} | ` +
  `akcje tavern w Actions: ${/tavernActions/.test(actionsSrc) ? "TAK" : "NIE"} | ` +
  `tabele: ${/tavern_sessions/.test(schemaSrc) ? "TAK" : "NIE"}\n`,
);

// ── Harness ─────────────────────────────────────────────────────────────────
type Kind = "REAL" | "MOCK" | "BLOCKED" | "MIXED";
type Status = "PASS" | "FAIL" | "BLOCKED";
interface Sub { name: string; kind: Kind; status: Status; detail: string }
interface Result { id: string; title: string; kind: Kind; status: Status; evidence: string; subchecks: Sub[] }
const results: Result[] = [];
function assert(c: unknown, m: string) { if (!c) throw new Error(m); }
async function throws(fn: () => Promise<unknown> | unknown, m: string) {
  try { await fn(); } catch { return; }
  throw new Error(m);
}
async function check(id: string, title: string, kind: Kind, fn: (sub: Sub[]) => Promise<string> | string) {
  const subchecks: Sub[] = [];
  try {
    const evidence = await fn(subchecks);
    const blockedOnly = evidence.startsWith("BLOCKED:");
    results.push({ id, title, kind: blockedOnly ? "BLOCKED" : kind, status: blockedOnly ? "BLOCKED" : "PASS", evidence, subchecks });
    console.log(`${blockedOnly ? "BLOCKED" : "PASS"} ${id} [${blockedOnly ? "BLOCKED" : kind}] ${title} — ${evidence}`);
  } catch (e) {
    const evidence = e instanceof Error ? e.message : String(e);
    results.push({ id, title, kind, status: "FAIL", evidence, subchecks });
    console.log(`FAIL ${id} [${kind}] ${title} — ${evidence}`);
  }
  for (const s of subchecks) console.log(`     ${s.status} [${s.kind}] ${s.name}: ${s.detail}`);
}

/** Prawdziwy rejestr na store w pamięci, z kontrolowanym zegarem. */
function makeRegistry(opts: { cancel?: (s: never) => Promise<{ ok: boolean; confirmedStopped: boolean; detail: string }> } = {}) {
  const store = new MemoryTavernStore();
  let now = Date.parse("2026-12-22T22:00:00Z");
  const reg = new TavernRegistry({
    store,
    now: () => now,
    ...(opts.cancel ? { cancelExecutor: opts.cancel as never } : {}),
  });
  return { store, reg, tick: (ms: number) => { now += ms; }, now: () => now };
}
const joinInput = (over: Record<string, unknown> = {}) => ({
  session_id: "ses-cli-1", agent_id: "agent-osa-cli", project_id: "osa-proof",
  mission_id: "mission-1", workspace_id: "ws-main", conversation_id: "conv-1",
  agent_name: "OSA CLI", host: "pc-osa", capabilities: ["exec", "test"],
  holder_id: "cli-pc", holder_kind: "cli" as const, ...over,
});

// T01 — rejestracja sesji CLI
await check("T01", "rejestracja sesji CLI", "MIXED", async (sub) => {
  const { reg, store } = makeRegistry();
  const { session, event_id } = await reg.join(joinInput());
  assert(session.format === TAVERN_FORMAT && session.format_version === TAVERN_FORMAT_VERSION, "format kontraktu");
  assert(session.activity === "IDLE" && session.connection === "connected" && session.lifecycle === "active", "stan po join");
  assert(session.lease?.holder_id === "cli-pc" && session.lease.fencing_token === 1, "lease holdera CLI, fencing=1");
  assert(event_id === 1 && store.events[0]?.type === "session.joined", "event session.joined w rejestrze zdarzeń");
  await throws(() => reg.join(joinInput({ session_id: "ses-x", agent_id: "" })), "brak agent_id musi być odrzucony");
  assert(validateTavernIds({ agent_id: "a", project_id: "p" }).ok && !validateTavernIds({ agent_id: "a b", project_id: "p" }).ok,
    "validateTavernIds kontraktu");
  sub.push({ name: "akcje tavern* w Actions + tabele tavern_sessions/events", kind: "REAL",
    status: /tavernActions/.test(actionsSrc) && /tavern_sessions/.test(schemaSrc) && /tavern_events/.test(schemaSrc) ? "PASS" : "FAIL",
    detail: "server/src/actions.ts spread + server/src/schema.ts" });
  assert(/tavernActions/.test(actionsSrc), "brak tavernActions w Actions");
  const hasCli = /osa tavern (join|leave|dashboard|status|sessions|attach|stop)/.test(cliBridgeSrc);
  sub.push(hasCli
    ? { name: "CLI Bridge osa tavern *", kind: "REAL", status: "PASS", detail: "komendy znalezione w kodzie" }
    : { name: "CLI Bridge osa tavern join|leave|dashboard|status|sessions|attach|stop", kind: "BLOCKED", status: "BLOCKED",
        detail: "brak implementacji CLI w workspace — join zweryfikowany na rejestrze, nie z żywego terminala" });
  return "join(agent/projekt/host/mission/workspace/conversation) na prawdziwym rejestrze, event+lease OK";
});

// T02 — sesja w dashboardzie (dane)
await check("T02", "sesja w dashboardzie (dane)", "MIXED", async (sub) => {
  const { reg } = makeRegistry();
  await reg.join(joinInput());
  const list = await reg.list("osa-proof");
  assert(list.sessions.length === 1, "1 sesja na liście dashboardu");
  const s = list.sessions[0] as unknown as Record<string, unknown>;
  for (const f of ["session_id", "agent_id", "agent_name", "project_id", "host", "workspace_id",
    "mission_id", "conversation_id", "activity", "connection", "lifecycle", "stop_state",
    "display", "executor", "capabilities", "lease", "evidence_refs", "last_seen_at"])
    assert(f in s, `brak pola sesji: ${f}`);
  assert(typeof list.cursor === "number" && list.poll_after_ms > 0 && list.isolation_note === TAVERN_ISOLATION_NOTE,
    "polling: cursor+poll_after_ms+isolation_note");
  const poll = await reg.poll({ after_id: 0, project_id: "osa-proof" });
  assert(poll.events.length === 1 && poll.next_cursor === 1, "poll zdarzeń z kursorem");
  if (sessionTs) {
    const missing = ["state", "stateSource", "model", "provider", "connection", "session", "mission", "workspace", "lastActivity", "capabilities", "evidence"]
      .filter((f) => !new RegExp(`\\b${f}\\b`).test(sessionTs));
    assert(!missing.length, `TavernAgentCard bez pól: ${missing.join(",")}`);
    assert(/session:\s*UNKNOWN/.test(sessionTs) && /mission:\s*UNKNOWN/.test(sessionTs),
      "frontend bez źródła sesji pokazuje UNKNOWN, nie wymyśla");
    sub.push({ name: "TavernAgentCard (session.ts)", kind: "REAL", status: "PASS", detail: "pola karty kompletne, session/mission=UNKNOWN bez runtime" });
  }
  const missingRooms = ROOMS.filter((r) => !roomsTs.includes(`"${r}"`));
  assert(!missingRooms.length, `brak pomieszczeń: ${missingRooms.join(",")}`);
  sub.push({ name: "8 pomieszczeń (rooms.ts) + widok tavern w App + Guardian context", kind: "REAL",
    status: /"tavern"/.test(appSrc) && /tavern/.test(guardianCtxSrc) ? "PASS" : "FAIL",
    detail: `${ROOMS.join("/")} | App view | guardian/context.ts` });
  const uiReadsRegistry = /tavernListSessions|tavernPollEvents/.test(tavernTsx ?? "");
  sub.push(uiReadsRegistry
    ? { name: "Tavern.tsx czyta rejestr sesji (tavernListSessions/Poll)", kind: "REAL", status: "PASS", detail: "UI spięte z rejestrem" }
    : { name: "Tavern.tsx czyta rejestr sesji (tavernListSessions/Poll)", kind: "BLOCKED", status: "BLOCKED",
        detail: "Tavern.tsx nie woła jeszcze akcji tavern* — karty z projekcji fleet (session.ts), sesje CLI w UI niezweryfikowane" });
  return "list/poll rejestru z pełnymi danymi karty; UI: pomieszczenia+karty REAL, spięcie z rejestrem = subcheck";
});

// T03 — statusy runtime
await check("T03", "statusy runtime", "REAL", async (sub) => {
  assert(JSON.stringify(TAVERN_ACTIVITY_STATES) === JSON.stringify(DISCOVERY_STATUSES), "11 statusów discovery w kontrakcie");
  assert(isActivityState("EXECUTING") && !isActivityState("ANIMATED_WALKING"), "status z animacji odrzucony");
  assert(canTransitionActivity("EXECUTING", "TESTING") && !canTransitionActivity("OFFLINE", "EXECUTING"), "przejścia pilnowane");
  assert(canTransitionActivity("ERROR", "IDLE") && !canTransitionActivity("ERROR", "EXECUTING"), "ERROR wraca przez IDLE");
  const { reg, tick, now } = makeRegistry();
  await reg.join(joinInput());
  await reg.heartbeat({ session_id: "ses-cli-1", project_id: "osa-proof", activity: "THINKING" });
  await reg.heartbeat({ session_id: "ses-cli-1", project_id: "osa-proof", activity: "EXECUTING" });
  await reg.join(joinInput({ session_id: "ses-off", agent_id: "agent-off", activity: "OFFLINE", holder_id: "cli-off" }));
  await throws(() => reg.heartbeat({ session_id: "ses-off", project_id: "osa-proof", activity: "EXECUTING" }),
    "heartbeat OFFLINE->EXECUTING musi być odrzucony przez rejestr");
  const mk = (over: object) => ({ lifecycle: "active", last_seen_at: new Date(now()).toISOString(), activity: "EXECUTING", stop_state: "none", ...over }) as never;
  assert(deriveConnection(mk({}), now()) === "connected", "świeży heartbeat = connected");
  assert(deriveConnection(mk({ last_seen_at: new Date(now() - 10 * 60_000).toISOString() }), now()) === "disconnected", "stale = disconnected");
  assert(deriveConnection(mk({ last_seen_at: null }), now()) === "unknown", "brak heartbeat = unknown");
  assert(deriveDisplayState(mk({ last_seen_at: new Date(now() - 10 * 60_000).toISOString() }), now()).label === "DISCONNECTED",
    "disconnected nie udaje STOPPED/OFFLINE");
  assert(deriveDisplayState(mk({ lifecycle: "stopped" }), now()).label === "STOPPED", "STOPPED tylko z lifecycle");
  assert(deriveDisplayState(mk({ stop_state: "requested" }), now()).label === "STOP_REQUESTED", "requested ≠ confirmed");
  tick(10 * 60_000);
  const stale = await reg.get("ses-cli-1", "osa-proof");
  assert(stale.session.connection === "disconnected" && stale.session.display === "DISCONNECTED" && stale.session.lifecycle === "active",
    "rejestr: stale heartbeat = DISCONNECTED, lifecycle nadal active");
  if (sessionTs) {
    assert(/status === "working"[\s\S]{0,200}state: "IDLE"/.test(sessionTs), "fleet working = IDLE, nie udawane THINKING");
    sub.push({ name: "projekcja frontendu working→IDLE / unverified→UNKNOWN", kind: "REAL", status: "PASS", detail: "session.ts fleetAgentState" });
  }
  return "11 statusów, przejścia, 3 osie activity/connection/lifecycle — kontrakt+rejestr+projekcja UI";
});

// T04 — CLI→APK continuity
await check("T04", "CLI→APK continuity", "MIXED", async (sub) => {
  // Dwie instancje rejestru na JEDNYM store = CLI pisze, dashboard/APK czyta
  // tę samą bazę (embedded runtime dispatchuje te same Actions).
  const store = new MemoryTavernStore();
  const now = Date.parse("2026-12-22T22:00:00Z");
  const cliSide = new TavernRegistry({ store, now: () => now });
  const apkSide = new TavernRegistry({ store, now: () => now });
  await cliSide.join(joinInput());
  await cliSide.heartbeat({ session_id: "ses-cli-1", project_id: "osa-proof", activity: "EXECUTING" });
  const seen = await apkSide.get("ses-cli-1", "osa-proof");
  for (const [f, v] of [["session_id", "ses-cli-1"], ["agent_id", "agent-osa-cli"], ["project_id", "osa-proof"],
    ["mission_id", "mission-1"], ["conversation_id", "conv-1"], ["workspace_id", "ws-main"], ["activity", "EXECUTING"]] as const)
    assert((seen.session as unknown as Record<string, unknown>)[f] === v, `continuity ${f}`);
  const eventsBefore = store.events.length;
  await apkSide.list("osa-proof"); await apkSide.poll({ after_id: 0 });
  assert(store.events.length === eventsBefore, "otwarcie dashboardu (list/poll) nie tworzy zdarzeń ani wykonania");
  // Snapshot JSON sesji (transport/persistencja) zachowuje tożsamość 1:1.
  const roundtrip = JSON.parse(JSON.stringify(seen.session)) as Record<string, unknown>;
  assert(roundtrip.session_id === "ses-cli-1" && roundtrip.mission_id === "mission-1", "JSON roundtrip sesji");
  sub.push({ name: "embedded APK dispatchuje te same Actions", kind: "REAL",
    status: /from "\.\.\/\.\.\/\.\.\/server\/src\/actions"/.test(embeddedSrc) ? "PASS" : "FAIL",
    detail: "client/src/embedded/runtime.ts importuje server/src/actions (w tym tavernActions)" });
  sub.push({ name: "żywy APK na S22 pokazuje sesję z CLI", kind: "BLOCKED", status: "BLOCKED",
    detail: "wymaga buildu APK + urządzenia + spięcia Tavern.tsx z tavernListSessions" });
  return "ten sam store: CLI join/heartbeat widoczne po stronie dashboardu 1:1, odczyt bez side-effectów";
});

// T05 — brak duplikacji
await check("T05", "brak duplikacji sesji", "REAL", async () => {
  const { reg, store } = makeRegistry();
  await reg.join(joinInput());
  const rejoin = await reg.join(joinInput()); // ten sam session_id+holder
  assert(rejoin.session.session_id === "ses-cli-1", "rejoin zwraca tę samą sesję");
  assert((await reg.list("osa-proof")).sessions.length === 1, "nadal 1 sesja po rejoin");
  assert(store.events.filter((e) => e.type === "session.joined").length === 2, "rejoin = event, nie duplikat sesji");
  await throws(() => reg.join(joinInput({ agent_id: "inny-agent" })),
    "ten sam session_id innego agenta odrzucony");
  await throws(() => reg.join(joinInput({ project_id: "inny-projekt" })),
    "ten sam session_id w innym projekcie odrzucony");
  await reg.join(joinInput({ session_id: "ses-2", workspace_id: "ws-inny" }));
  assert((await reg.list("osa-proof")).sessions.length === 2, "inny session_id = osobna sesja");
  return "dedup po session_id (rejoin idempotentny), kolizja agent/projekt odrzucona";
});

// T06 — ownership / przejęcie kontroli
await check("T06", "ownership i przejęcie kontroli", "REAL", async () => {
  const now = Date.parse("2026-12-22T22:00:00Z");
  const a = acquireLease(null, { holder_id: "cli-pc", holder_kind: "cli" }, now);
  if (!a.ok) throw new Error("lease a");
  assert(a.lease.fencing_token === 1, "acquire fencing=1");
  assert(!acquireLease(a.lease, { holder_id: "apk-s22", holder_kind: "dashboard" }, now + 1000).ok, "konflikt bez force");
  const renew = acquireLease(a.lease, { holder_id: "cli-pc", holder_kind: "cli" }, now + 1000);
  if (!renew.ok) throw new Error("lease renew");
  assert(renew.renewed && renew.lease.fencing_token === 1, "renew bez zmiany fencing");
  const takeover = acquireLease(a.lease, { holder_id: "apk-s22", holder_kind: "dashboard" }, now + 2000, { force: true });
  if (!takeover.ok) throw new Error("lease takeover");
  assert(takeover.takenOver && takeover.lease.fencing_token === 2, "takeover podbija fencing");
  assert(!leaseAllowsCommand(takeover.lease, "cli-pc", 1, now + 3000).ok, "stary holder+fencing odrzucony");
  assert(leaseAllowsCommand(takeover.lease, "apk-s22", 2, now + 3000).ok, "nowy holder OK");
  assert(!leaseAllowsCommand(null, "apk-s22", 2, now).ok, "brak lease = brak komend");
  assert(!leaseAllowsCommand(takeover.lease, "apk-s22", 2, now + TAVERN_LEASE_TTL_MS + 10_000).ok, "wygasła lease odrzuca");
  // Na rejestrze: attach konflikt, force bez gate, force z gate, detach starym fencing.
  const { reg, store } = makeRegistry();
  await reg.join(joinInput());
  await throws(() => reg.attach({ session_id: "ses-cli-1", project_id: "osa-proof", holder_id: "apk-s22" }),
    "attach przy zajętej lease odrzucony");
  await throws(() => reg.attach({ session_id: "ses-cli-1", project_id: "osa-proof", holder_id: "apk-s22", force: true }),
    "force bez Human Gate odrzucony");
  const taken = await reg.attach({ session_id: "ses-cli-1", project_id: "osa-proof", holder_id: "apk-s22", force: true, gate_approved: true });
  assert(taken.lease.fencing_token === 2, "przejęcie z gate: fencing=2");
  assert(store.events.some((e) => e.type === "lease.taken_over"), "event lease.taken_over");
  await throws(() => reg.detach({ session_id: "ses-cli-1", project_id: "osa-proof", holder_id: "cli-pc", fencing_token: 1 }),
    "detach starego właściciela odrzucony");
  await reg.detach({ session_id: "ses-cli-1", project_id: "osa-proof", holder_id: "apk-s22", fencing_token: 2 });
  return "lease+fencing kontraktu i rejestru: konflikt/gate/takeover/stary holder/wygaśnięcie";
});

// T07 — izolacja projektów
await check("T07", "izolacja projektów", "MIXED", async (sub) => {
  const { reg } = makeRegistry();
  await reg.join(joinInput());
  await reg.join(joinInput({ session_id: "ses-b", agent_id: "agent-b", project_id: "inny-projekt", workspace_id: "ws-b", holder_id: "cli-b" }));
  assert((await reg.list("osa-proof")).sessions.length === 1, "lista projektu widzi tylko swoje");
  assert((await reg.list("inny-projekt")).sessions.length === 1, "drugi projekt tylko swoje");
  await throws(() => reg.get("ses-cli-1", "inny-projekt"), "get cross-project = nie znaleziono");
  await throws(() => reg.heartbeat({ session_id: "ses-cli-1", project_id: "inny-projekt", activity: "IDLE" }),
    "heartbeat cross-project odrzucony");
  await throws(() => reg.stop({ session_id: "ses-cli-1", project_id: "inny-projekt", gate_approved: true, force: true }),
    "STOP cross-project odrzucony");
  const pollB = await reg.poll({ after_id: 0, project_id: "inny-projekt" });
  assert(pollB.events.every((e) => e.project_id === "inny-projekt"), "poll zdarzeń scope'owany projektem");
  assert(/logiczna/.test(TAVERN_ISOLATION_NOTE) && /NIE jest granica tenantów/.test(TAVERN_ISOLATION_NOTE),
    "kontrakt nazywa izolację logiczną, nie tenantową");
  sub.push({ name: "izolacja tenantów w embedded owner (jak G08)", kind: "BLOCKED", status: "BLOCKED",
    detail: "jeden właściciel na urządzeniu — project_id to scope logiczny, nie granica bezpieczeństwa" });
  return "list/get/heartbeat/STOP/poll scope'owane project_id na prawdziwym rejestrze";
});

// T08 — handoff
await check("T08", "handoff misji między agentami", "MIXED", async (sub) => {
  const { reg, store } = makeRegistry();
  store.receipts.set(25, { id: 25, hash: "25c1e2f4b1c032758161330fa35b548c0df2a4019f5bc7bbf4e512b0418dd4a2", title: "E2E receipt" });
  await reg.join(joinInput());
  await reg.linkReceipt({ session_id: "ses-cli-1", project_id: "osa-proof", receipt_id: 25 });
  const left = await reg.leave({ session_id: "ses-cli-1", project_id: "osa-proof", detail: "handoff do reviewera" });
  assert(left.session.lifecycle === "left" && left.session.lease === null, "źródło: left, lease zwolniona");
  // Odbiorca przejmuje tę samą misję/rozmowę/evidence przez join.
  const taken = await reg.join(joinInput({
    session_id: "ses-reviewer", agent_id: "agent-reviewer", agent_name: "Reviewer",
    holder_id: "cli-reviewer",
    evidence_refs: [{ kind: "receipt", ref: "receipt:25", label: "E2E receipt", receipt_id: 25, receipt_hash: "25c1e2f4b1c032758161330fa35b548c0df2a4019f5bc7bbf4e512b0418dd4a2" }],
  }));
  assert(taken.session.mission_id === "mission-1" && taken.session.conversation_id === "conv-1", "misja+rozmowa przechodzą");
  assert(taken.session.evidence_refs.some((e) => e.receipt_id === 25), "evidence przechodzi");
  const types = store.events.map((e) => e.type);
  assert(types.includes("session.left") && types.filter((t) => t === "session.joined").length === 2,
    "ślad zdarzeń left→joined w pollu");
  sub.push({ name: "dedykowane atomowe handoff API w rejestrze", kind: "BLOCKED", status: "BLOCKED",
    detail: "brak metody handoff w TavernRegistry — przekazanie to leave+join ręcznie, bez atomowości i bez blokady dwóch aktywnych sesji tej samej misji" });
  return "leave→join zachowuje mission/conversation/evidence na rejestrze; atomowy handoff = BLOCKED subcheck";
});

// T09 — STOP cancel
await check("T09", "STOP z rzeczywistym cancel", "MIXED", async (sub) => {
  // Executor wspierający cancel: atrapa na granicy (żywy Remote Worker = BLOCKED).
  let cancels = 0;
  const ok = makeRegistry({ cancel: async () => { cancels++; return { ok: true, confirmedStopped: true, detail: "worker cancel OK" }; } });
  await ok.reg.join(joinInput({ executor: { kind: "remote-worker", workspace_id: "ws-rw-1", process_id: "proc-1", supports_cancel: true } }));
  await ok.reg.heartbeat({ session_id: "ses-cli-1", project_id: "osa-proof", activity: "EXECUTING" });
  await throws(() => ok.reg.stop({ session_id: "ses-cli-1", project_id: "osa-proof", holder_id: "cli-pc", fencing_token: 1 }),
    "STOP bez Human Gate odrzucony");
  const stopped = await ok.reg.stop({ session_id: "ses-cli-1", project_id: "osa-proof", holder_id: "cli-pc", fencing_token: 1, gate_approved: true });
  assert(stopped.confirmed && cancels === 1, "cancel executora wywołany raz, confirmed");
  assert(stopped.session.lifecycle === "stopped" && stopped.session.stop_state === "confirmed" && stopped.session.display === "STOPPED", "stan po STOP");
  const again = await ok.reg.stop({ session_id: "ses-cli-1", project_id: "osa-proof", gate_approved: true, force: true });
  assert(again.confirmed && cancels === 1, "drugi STOP idempotentny, bez drugiego cancel");
  await throws(() => ok.reg.join(joinInput()), "join sesji stopped odrzucony (terminalna)");
  // Executor bez cancel: STOP requested, nie udawany stopped; potwierdza stop_ack.
  const noCancel = makeRegistry();
  await noCancel.reg.join(joinInput());
  const req = await noCancel.reg.stop({ session_id: "ses-cli-1", project_id: "osa-proof", holder_id: "cli-pc", fencing_token: 1, gate_approved: true });
  assert(!req.confirmed && req.session.stop_state === "requested" && req.session.lifecycle === "active" && req.session.display === "STOP_REQUESTED",
    "bez cancel: requested, lifecycle nadal active");
  const ack = await noCancel.reg.heartbeat({ session_id: "ses-cli-1", project_id: "osa-proof", stop_ack: true });
  assert(ack.session.lifecycle === "stopped" && ack.session.stop_state === "confirmed", "stop_ack heartbeatem potwierdza STOP");
  // Cancel, który się nie udał: stop_state=failed, sesja NIE stopped.
  const failing = makeRegistry({ cancel: async () => ({ ok: false, confirmedStopped: false, detail: "BLOCKED: worker nieosiągalny" }) });
  await failing.reg.join(joinInput({ executor: { kind: "remote-worker", workspace_id: "ws-rw-1", supports_cancel: true } }));
  await throws(() => failing.reg.stop({ session_id: "ses-cli-1", project_id: "osa-proof", holder_id: "cli-pc", fencing_token: 1, gate_approved: true }),
    "nieudany cancel zgłasza błąd");
  const afterFail = await failing.reg.get("ses-cli-1", "osa-proof");
  assert(afterFail.session.stop_state === "failed" && afterFail.session.lifecycle === "active", "failed ≠ stopped");
  sub.push({ name: "żywy Remote Worker cancel (HTTP+token server-side)", kind: "BLOCKED", status: "BLOCKED",
    detail: "cancelExecutor to atrapa granicy; remoteWorkerCancel wymaga workera i OSA_REMOTE_WORKER_TOKEN" });
  return "gate+cancel raz+idempotencja; bez cancel requested→stop_ack; failed cancel nie udaje stopped";
});

// T10 — reconnect
await check("T10", "reconnect bez utraty sesji", "REAL", async () => {
  const { reg, store, tick } = makeRegistry();
  await reg.join(joinInput());
  await reg.heartbeat({ session_id: "ses-cli-1", project_id: "osa-proof", activity: "EXECUTING" });
  tick(10 * 60_000); // heartbeat zamilkł
  const stale = await reg.get("ses-cli-1", "osa-proof");
  assert(stale.session.display === "DISCONNECTED" && stale.session.lifecycle === "active" && stale.session.mission_id === "mission-1",
    "disconnected ≠ stopped, misja zachowana");
  await reg.heartbeat({ session_id: "ses-cli-1", project_id: "osa-proof" });
  assert(store.events.some((e) => e.type === "session.reconnected"), "event session.reconnected");
  const back = await reg.get("ses-cli-1", "osa-proof");
  assert(back.session.connection === "connected" && back.session.activity === "EXECUTING", "status wraca po reconnect");
  assert((await reg.list("osa-proof")).sessions.length === 1, "reconnect bez duplikatu");
  // leave ≠ stopped: ponowny join tej samej sesji działa; stopped nie.
  await reg.leave({ session_id: "ses-cli-1", project_id: "osa-proof" });
  await throws(() => reg.heartbeat({ session_id: "ses-cli-1", project_id: "osa-proof" }), "heartbeat po leave odrzucony");
  const rejoined = await reg.join(joinInput());
  assert(rejoined.session.lifecycle === "active" && rejoined.session.mission_id === "mission-1", "rejoin po leave zachowuje misję");
  return "disconnected/left/stopped rozróżnione, reconnect i rejoin bez duplikatu, misja zachowana";
});

// T11 — brak sekretów w logach i payloadzie
await check("T11", "brak sekretów w logach", "REAL", async (sub) => {
  const secret = "sk-1234567890abcdef";
  const dirty = { api_key: secret, log: `Bearer abcdef1234567890 i ${secret}`, url: "https://user:pass123@example.com/x", nested: { cookie: "session=abc" } };
  const { value, redacted } = redactSecrets(dirty);
  const clean = JSON.stringify(value);
  assert(redacted && !clean.includes(secret) && !clean.includes("abcdef1234567890") && !clean.includes("pass123") && !clean.includes("session=abc"),
    "redactSecrets: klucze/Bearer/sk-/URL-password/cookie");
  assert(containsSecret(dirty) && !containsSecret({ note: "receipt:25 ok" }), "containsSecret rozróżnia");
  assert(redactSecretsInText("ghp_1234567890abcdef").redacted, "token GitHub redagowany");
  // Na rejestrze: sekret w detail/logu zdarzenia nie ląduje w store ani w payloadzie.
  const { reg, store } = makeRegistry();
  await reg.join(joinInput({ detail: `start ${secret}`, agent_name: `OSA ${secret}` }));
  await reg.appendEvent({
    session_id: "ses-cli-1", project_id: "osa-proof", type: "agent.log",
    payload: { api_key: secret, msg: `Authorization: Bearer abcdef1234567890` },
  });
  const dump = JSON.stringify({ sessions: await reg.list(), events: store.events });
  assert(!dump.includes(secret) && !dump.includes("abcdef1234567890"), "store+payload dashboardu bez sekretów");
  assert(dump.includes("[REDACTED]"), "redakcja jawna w payloadzie");
  const tavernSrc = (tavernTsx ?? "") + sessionTs + roomsTs;
  const leaky = /console\.(log|info|warn|error)\([^)]*(api[_-]?key|secret|token|password)/i.test(tavernSrc);
  sub.push({ name: "grep console.* z polami sekretów w client/src/tavern/", kind: "REAL",
    status: leaky ? "FAIL" : "PASS", detail: leaky ? "znaleziono logowanie sekretu" : "brak" });
  assert(!leaky, "logowanie sekretu w UI Karczmy");
  return "redakcja kontraktu + ingest rejestru (detail/agent_name/event payload), payload czysty";
});

// T12 — receipt linkage
await check("T12", "receipt linkage (evidence_refs)", "MIXED", async (sub) => {
  assert(validateEvidenceRef({ kind: "receipt", ref: "receipt:25", receipt_id: 25 }).ok, "receipt z id OK");
  assert(!validateEvidenceRef({ kind: "receipt", ref: "receipt:25" }).ok, "receipt bez id/hash odrzucony");
  assert(!validateEvidenceRef({ kind: "note", ref: "sk-1234567890abcdef" }).ok, "sekret w evidence odrzucony");
  const { reg, store } = makeRegistry();
  store.receipts.set(25, { id: 25, hash: "25c1e2f4b1c032758161330fa35b548c0df2a4019f5bc7bbf4e512b0418dd4a2", title: "E2E receipt" });
  await reg.join(joinInput());
  const linked = await reg.linkReceipt({ session_id: "ses-cli-1", project_id: "osa-proof", receipt_id: 25 });
  assert(linked.evidence.receipt_id === 25 && linked.evidence.receipt_hash?.startsWith("25c1e2f4"), "linkage id+hash z łańcucha");
  await reg.linkReceipt({ session_id: "ses-cli-1", project_id: "osa-proof", receipt_id: 25 });
  const after = await reg.get("ses-cli-1", "osa-proof");
  assert(after.session.evidence_refs.filter((e) => e.receipt_id === 25).length === 1, "dedup evidence");
  await throws(() => reg.linkReceipt({ session_id: "ses-cli-1", project_id: "osa-proof", receipt_id: 999 }),
    "linkage do nieistniejącego receiptu odrzucony (CLAIM ≠ PROOF)");
  assert(store.events.some((e) => e.type === "evidence.linked"), "event evidence.linked");
  sub.push({ name: "łańcuch receiptów w server/src/actions.ts", kind: "REAL",
    status: /receiptHash/.test(actionsSrc) && /merkleRoot/.test(actionsSrc) ? "PASS" : "FAIL",
    detail: "receiptHash+merkleRoot — jest do czego linkować" });
  sub.push({ name: "linkage na żywej bazie SQLite (drizzle store + migracja 0010)", kind: "BLOCKED", status: "BLOCKED",
    detail: "test na MemoryTavernStore z zasianym receiptem; drizzleTavernStore/findReceipt na prawdziwej bazie niezweryfikowane tym suite" });
  return "validateEvidenceRef + linkReceipt z weryfikacją istnienia receiptu, dedup, event";
});

// T13 — layout mobile (geometrycznie / klasy)
await check("T13", "layout mobile (geometria/klasy)", "REAL", (sub) => {
  if (!tavernTsx)
    return "BLOCKED: brak client/src/tavern/Tavern.tsx — geometrii nieistniejącego UI nie da się uczciwie PASS-ować";
  const src = tavernTsx;
  const fixedWidths = [...src.matchAll(/(?:^|[\s"'`])w-\[(\d+)px\]/g)].map((m) => Number(m[1]));
  const tooWide = fixedWidths.filter((w) => w > 360);
  assert(!tooWide.length, `sztywne szerokości >360px: ${tooWide.join(",")}`);
  assert(!/min-w-\[(3[7-9]\d|[4-9]\d\d|\d{4,})px\]/.test(src), "min-w >360px wymusiłby poziomy scroll");
  // Geometria siatki kart przy 360px: grid-cols-1 => pełna szerokość;
  // grid-cols-2 z gap-2.5 (10px) i paddingiem strony ~32px => ~159px/karta.
  const mobileCols = /grid-cols-2/.test(src) ? 2 : /grid-cols-1/.test(src) ? 1 : 0;
  assert(mobileCols >= 1, "brak mobilnej siatki kart grid-cols-1/2");
  const cardPx = Math.floor((360 - 32 - (mobileCols - 1) * 10) / mobileCols);
  assert(cardPx >= 140, `karta ${cardPx}px przy 360px za wąska`);
  const checks: [string, boolean][] = [
    [`siatka kart mobile grid-cols-${mobileCols} (karta ~${cardPx}px @360px)`, true],
    ["breakpoint większego ekranu (sm:/md:/lg:grid-cols-)", /(sm|md|lg):grid-cols-/.test(src)],
    ["zakładki pomieszczeń scrollowalne (overflow-x-auto)", /overflow-x-auto/.test(src)],
    ["długie identyfikatory ucinane (truncate/break-words)", /truncate|break-words|break-all/.test(src)],
    ["kontener bez przepełnienia (min-w-0)", /min-w-0/.test(src)],
    ["cele dotykowe >=44px (h-11/min-h-[44px])", /h-11|min-h-\[44px\]/.test(src)],
  ];
  for (const [name, ok] of checks)
    sub.push({ name, kind: "REAL", status: ok ? "PASS" : "FAIL", detail: ok ? "klasa obecna w Tavern.tsx" : "klasy brak w Tavern.tsx" });
  const failed = checks.filter(([, ok]) => !ok).map(([n]) => n);
  assert(!failed.length, `braki layoutu mobile: ${failed.join("; ")}`);
  sub.push({ name: "render na fizycznym S22 / APK", kind: "BLOCKED", status: "BLOCKED",
    detail: "statyka klas+geometria ≠ dowód na urządzeniu; wygląd do testu Osy" });
  return `brak sztywnych szerokości >360px (znalezione: ${fixedWidths.join(",") || "brak"}), siatka ${mobileCols} kol. ~${cardPx}px/karta, klasy mobile kompletne`;
});

// T14 — regresja istniejących widoków i suite'ów
await check("T14", "regresja", "REAL", async (sub) => {
  for (const view of ["chat", "cli", "order", "replay", "receipts", "codespace", "providers", "tavern"])
    assert(appSrc.includes(`"${view}"`), `widok ${view} zniknął z App.tsx`);
  sub.push({ name: "widoki w App.tsx (w tym nowy tavern)", kind: "REAL", status: "PASS",
    detail: "chat/cli/order/replay/receipts/codespace/providers/tavern" });
  for (const suite of ["scripts/test-provider-registry.ts", "scripts/test-routing-cost.ts"]) {
    const proc = Bun.spawnSync(["bun", suite], { cwd: root });
    const tail = (proc.stdout.toString() + proc.stderr.toString()).trim().split("\n").slice(-1)[0] ?? "";
    sub.push({ name: suite, kind: "REAL", status: proc.exitCode === 0 ? "PASS" : "FAIL", detail: `exit=${proc.exitCode} ${tail}` });
    assert(proc.exitCode === 0, `${suite} FAIL: ${tail}`);
  }
  sub.push({ name: "pełny typecheck/build/APK + suite guardian/order", kind: "BLOCKED", status: "BLOCKED",
    detail: "poza zakresem tego toru (tory równoległe); do uruchomienia po integracji, przed buildem APK" });
  return "widoki nienaruszone + test-provider-registry i test-routing-cost PASS subprocessem";
});

// ── Podsumowanie ────────────────────────────────────────────────────────────
const pass = results.filter((r) => r.status === "PASS").length;
const fail = results.filter((r) => r.status === "FAIL").length;
const blocked = results.filter((r) => r.status === "BLOCKED").length;
const byKind = (k: Kind) => results.filter((r) => r.kind === k).map((r) => r.id).join(",") || "—";
const blockedSubs = results.flatMap((r) => r.subchecks.filter((s) => s.status === "BLOCKED").map((s) => `${r.id}:${s.name}`));
console.log(`\nKarczma v1: ${pass} PASS / ${fail} FAIL / ${blocked} BLOCKED (z ${results.length})`);
console.log(`  REAL: ${byKind("REAL")} | MOCK: ${byKind("MOCK")} | MIXED: ${byKind("MIXED")} | BLOCKED: ${byKind("BLOCKED")}`);
console.log(`  BLOCKED subchecki (${blockedSubs.length}): ${blockedSubs.join("; ") || "brak"}`);
if (jsonPath) {
  writeFileSync(jsonPath, JSON.stringify({
    suite: "osa-tavern-v1", generated_at: new Date().toISOString(),
    summary: { pass, fail, blocked, total: results.length }, results,
  }, null, 2));
  console.log(`  raport JSON: ${jsonPath}`);
}
if (fail || (strict && (blocked || blockedSubs.length))) process.exit(1);
