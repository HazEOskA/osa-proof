// KARCZMA / THE TAVERN v1 — ekran Zakonu na istniejących modułach.
// Design: dark/graffiti Zakonu, czytelny hero (przyciemniony mural,
// tekst na ciemnym panelu — lekcja v10/v11), karty postaci pełne bez
// cropu w 2 kolumnach, oryginalne maskotki z assets/order.
// Stany wyłącznie z runtime (session.ts); brak danych = UNKNOWN.
// Live control: plan (4) -> osobny Human Gate -> komenda 1 pieczętuje
// prawdziwy receipt; STOP (0) kasuje plan i blokuje delegowanie
// Karczmy. Sesje CLI: prawdziwy rejestr przez tavernListSessions +
// polling zdarzeń tavernPollEvents (kursor id, poll_after_ms z
// serwera); brak danych/błąd = UNKNOWN, pusty rejestr = 0 sesji.
// Dashboard czyta rejestr read-only — STOP per sesja idzie przez CLI
// `osa tavern stop` za gate człowieka (lease/fencing po stronie
// rejestru), nie udajemy globalnego kill-switcha.

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, OctagonX, ShieldCheck } from "lucide-react";
import { api, type ApiResponse } from "../api";
import { CliAgentScreen, type CliTarget } from "../CliAgent";
import { TermuxPanel } from "../TermuxPanel";
import { CodeSpaceScreen } from "../codespace";
import { MissionReplayScreen } from "../MissionReplay";
import { OrderSection } from "../order/OrderSection";
import { guardianContext } from "../guardian/context";
import { GUARDIAN_COMMANDS, type GuardianCommand } from "../guardian/core";
import { TAVERN_ROOMS, roomById, type TavernRoomId } from "./rooms";
import {
  buildTavernCards,
  STATE_COLOR,
  UNKNOWN,
  type TavernAgentCard,
  type TavernState,
} from "./session";

import cardOsa from "../assets/order/card-osa.webp";
import cardOsaGhost from "../assets/order/card-osa-ghost.webp";
import cardHermes from "../assets/order/card-hermes.webp";
import cardGuardian from "../assets/order/card-guardian.webp";
import cardNeurosa from "../assets/order/card-neurosa-baba-jaga.webp";
import cardOsaProof from "../assets/order/card-osa-proof.webp";
import cardOsaGate from "../assets/order/card-osa-gate.webp";
import cardSandbox from "../assets/order/card-sandbox.webp";
import cardOsaTower from "../assets/order/card-osa-tower.webp";
import cardOldFriends from "../assets/order/card-old-friends.webp";
import orderCircle from "../assets/order/order-circle.webp";
import osaLogo from "../assets/order/osa-logo.webp";
import orderWall from "../assets/order/wall.webp";
import neurosaCauldron from "../assets/order/neurosa-cauldron.webp";

/** avatar.asset z DNA -> oryginalny plik Zakonu (jak OrderSection). */
const ASSET_BY_KEY: Record<string, string> = {
  "order-card-osa": cardOsa,
  "order-card-osa-ghost": cardOsaGhost,
  "order-card-hermes": cardHermes,
  "order-card-guardian": cardGuardian,
  "order-card-neurosa-baba-jaga": cardNeurosa,
  "order-card-osa-proof": cardOsaProof,
  "order-card-osa-gate": cardOsaGate,
  "order-card-sandbox": cardSandbox,
  "order-card-osa-tower": cardOsaTower,
  "order-card-old-friends": cardOldFriends,
  "order-circle": orderCircle,
};

export interface TavernProps {
  data: TavernState;
  repo: ApiResponse<typeof api, "repoStatus"> | undefined;
  wallet: ApiResponse<typeof api, "anchorWalletStatus"> | undefined;
  runtime: ApiResponse<typeof api, "runtimeStatus"> | undefined;
  conversations: number;
  go: (view: string) => void;
  onBack: () => void;
  onOpenReceipt: (id: number) => void;
  notice: (msg: string) => void;
  sealDraft: (draft: { title: string; intent: string; payloadText: string }) => void;
}

const panel = {
  background: "var(--surface)",
  border: "1px solid var(--border)",
} as const;

function StateChip({ card }: { card: TavernAgentCard }) {
  const color = STATE_COLOR[card.state];
  return (
    <span
      className="mono shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide"
      style={{ color, border: `1px solid ${color}` }}
      title={card.stateSource}
    >
      {card.state}
    </span>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="mono text-[10px] font-bold tracking-widest text-[var(--dim)] uppercase">{label}</dt>
      <dd className="break-words text-[13px] font-semibold">{value}</dd>
    </div>
  );
}

type TavernSessionRow = ApiResponse<typeof api, "tavernListSessions">["sessions"][number];
type TavernEventRow = ApiResponse<typeof api, "tavernPollEvents">["events"][number];

const orUnknown = (v: string | null | undefined) => (v && v.trim() ? v : UNKNOWN);

function SessionCard({ s }: { s: TavernSessionRow }) {
  const color = STATE_COLOR[s.activity] ?? STATE_COLOR.UNKNOWN;
  return (
    <article className="min-w-0 rounded-[24px] p-4" style={panel} aria-label={`Sesja CLI ${s.agent_name}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="min-w-0 truncate text-[15px] font-black">{s.agent_name}</h4>
        <span
          className="mono shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide"
          style={{ color, border: `1px solid ${color}` }}
          title={`activity=${s.activity} connection=${s.connection} lifecycle=${s.lifecycle} stop=${s.stop_state}`}
        >
          {s.display}
        </span>
      </div>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-3 pt-3 sm:grid-cols-2">
        <Field label="Session / agent" value={`${s.session_id} · ${s.agent_id}`} />
        <Field label="Projekt / misja" value={`${s.project_id} · ${orUnknown(s.mission_id)}`} />
        <Field label="Workspace / rozmowa" value={`${orUnknown(s.workspace_id)} · ${orUnknown(s.conversation_id)}`} />
        <Field label="Host / połączenie" value={`${orUnknown(s.host)} · ${s.connection}`} />
        <Field label="Lifecycle / stop" value={`${s.lifecycle} · stop: ${s.stop_state}`} />
        <Field
          label="Executor"
          value={`${s.executor.kind} · ws ${orUnknown(s.executor.workspace_id)} · proc ${orUnknown(s.executor.process_id)} · cancel ${s.executor.supports_cancel ? "TAK" : "NIE"}`}
        />
        <Field
          label="Lease (holder)"
          value={s.lease ? `${s.lease.holder_id} (${s.lease.holder_kind}) do ${s.lease.expires_at}` : "brak"}
        />
        <Field label="Ostatni heartbeat" value={s.last_seen_at ?? UNKNOWN} />
        <Field label="Capabilities" value={s.capabilities.length ? s.capabilities.join(", ") : UNKNOWN} />
        <Field
          label="Evidence"
          value={
            s.evidence_refs.length
              ? s.evidence_refs.map((e) => `${e.kind}:${e.ref}`).join(", ")
              : UNKNOWN
          }
        />
        <Field label="Detail" value={orUnknown(s.detail)} />
        <Field label="Aktualizacja" value={s.updated_at} />
      </dl>
    </article>
  );
}

export function TavernScreen(props: TavernProps) {
  const { data, go, onBack } = props;
  const queryClient = useQueryClient();
  const [room, setRoom] = useState<TavernRoomId>("hall");
  const [terminalTab, setTerminalTab] = useState<"termux" | "cli">("termux");
  const cards = useMemo(() => buildTavernCards(data), [data]);

  // --- rejestr sesji CLI (prawdziwe dane, polling) ------------------------
  const sessionsQ = useQuery({
    queryKey: ["tavern-sessions"],
    queryFn: () => api.tavernListSessions({}),
    refetchInterval: (q) => q.state.data?.poll_after_ms ?? 2_000,
  });
  const [eventCursor, setEventCursor] = useState(0);
  const [tavernEvents, setTavernEvents] = useState<TavernEventRow[]>([]);
  const eventsQ = useQuery({
    queryKey: ["tavern-events", eventCursor],
    queryFn: () => api.tavernPollEvents({ after_id: eventCursor, limit: 100 }),
    refetchInterval: (q) => q.state.data?.poll_after_ms ?? 2_000,
  });
  useEffect(() => {
    const page = eventsQ.data;
    if (!page) return;
    if (page.events.length) {
      setTavernEvents((prev) => {
        const seen = new Set(prev.map((e) => e.id));
        return [...prev, ...page.events.filter((e) => !seen.has(e.id))].slice(-50);
      });
    }
    if (page.next_cursor > eventCursor) setEventCursor(page.next_cursor);
  }, [eventsQ.data, eventCursor]);
  const cliSessions = sessionsQ.data?.sessions;
  const cliSummary = cliSessions
    ? `${cliSessions.length} sesji (aktywne ${cliSessions.filter((x: TavernSessionRow) => x.lifecycle === "active").length}, disconnected ${cliSessions.filter((x: TavernSessionRow) => x.connection === "disconnected").length})`
    : UNKNOWN;
  const [selectedKey, setSelectedKey] = useState("osa");
  const selected = cards.find((c) => c.key === selectedKey) ?? cards[0]!;

  // --- live control -------------------------------------------------------
  const [goal, setGoal] = useState("");
  const [plan, setPlan] = useState<string | null>(null);
  const [gate, setGate] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [log, setLog] = useState<string[]>([
    "Karczma otwarta. Otwarcie dashboardu nie uruchamia wykonania.",
  ]);
  const say = (line: string) => setLog((l) => [line, ...l].slice(0, 8));

  const seal = useMutation({
    mutationFn: () =>
      api.createReceipt({
        title: `Karczma: ${roomById(room).label} · ${selected.name}`.slice(0, 120),
        intent: (goal.trim() || "Plan Karczmy zatwierdzony Human Gate").slice(0, 300),
        payloadText: JSON.stringify({
          tavern: "v1",
          room,
          agent: selected.key,
          fleetId: selected.fleetId,
          stateAtPlan: selected.state,
          plan,
        }),
        gateApproved: true,
        agentName: selected.name.slice(0, 40),
      }),
    onSuccess: ({ receipt }) => {
      say(`WYKONANO za Human Gate: receipt #${receipt.id} zapieczętowany (hash ${receipt.receiptHash.slice(0, 12)}…).`);
      setPlan(null);
      setGate(false);
      void queryClient.invalidateQueries({ queryKey: ["state"] });
    },
    onError: (e) => say(`FAIL pieczęci: ${e instanceof Error ? e.message : String(e)}`),
  });

  const verifyLast = useMutation({
    mutationFn: (id: number) => api.verifyReceipt({ id }),
    onSuccess: (r) => {
      say(`TESTY (3): weryfikacja ostatniego receiptu ${r.result.toUpperCase()} (${r.checks.filter((c) => c.ok).length}/${r.checks.length} checków).`);
      void queryClient.invalidateQueries({ queryKey: ["state"] });
    },
    onError: (e) => say(`TESTY FAIL: ${e instanceof Error ? e.message : String(e)}`),
  });

  const statusLine = () =>
    `STATUS (8): fleet ${data.fleet.agents.length} agentów (aktywny ${data.settings.agentName}), ` +
    `łańcuch ${data.chain.count} receiptów integralność ${data.chain.integrity ? "PASS" : "FAIL"}, ` +
    `MCP ${data.mcp.status}, sesje CLI ${cliSummary}, STOP ${stopped ? "AKTYWNY" : "nie"}.`;

  const command = (n: GuardianCommand) => {
    if (n === 0) {
      setStopped(true);
      setPlan(null);
      setGate(false);
      say("STOP (0): delegowanie Karczmy zatrzymane, plan i gate skasowane. Receipti zostają (append-only). STOP konkretnej sesji CLI: `osa tavern stop` za gate (rejestr: requested do stop_ack albo cancel executora) — dashboard nie udaje globalnego killa.");
      return;
    }
    if (stopped && n !== 8) {
      say(`BLOCKED: STOP aktywny — komenda ${n} odrzucona. Wznów świadomie przyciskiem człowieka.`);
      return;
    }
    switch (n) {
      case 1:
        if (!plan) say("BLOCKED (1): brak planu. Najpierw 4 — PLAN. Komenda 1 nie zastępuje Human Gate.");
        else if (!gate) say("BLOCKED (1): Human Gate niezatwierdzony. Zaznacz gate osobno, potem 1.");
        else seal.mutate();
        break;
      case 2:
        setPlan(null);
        setGate(false);
        say("BRAK ZGODY (2): plan i gate skasowane, nic nie wykonano.");
        break;
      case 3: {
        const last = data.receipts[0];
        if (!last) say("TESTY (3): BLOCKED — łańcuch pusty, nie ma receiptu do weryfikacji.");
        else verifyLast.mutate(last.id);
        break;
      }
      case 4: {
        const text =
          `Pomieszczenie: ${roomById(room).label} (${roomById(room).module}). ` +
          `Agent: ${selected.name} [${selected.state} — ${selected.stateSource}]. ` +
          `Cel: ${goal.trim() || "(wpisz cel powyżej)"}. ` +
          `Zakres v1: zapieczętować ten plan jako receipt za Human Gate; ` +
          `wykonanie w module tylko jego własnym gate/cancel. Dowód: receipt + weryfikacja.`;
        setPlan(text);
        setGate(false);
        say("PLAN (4) przygotowany. Przeczytaj zakres, zaznacz Human Gate, potem 1 — ZGODA/WYKONAJ.");
        break;
      }
      case 5:
        say(`AUDYT (5): ${statusLine()} Karty UNKNOWN/BLOCKED: ${cards.filter((c) => c.state === "UNKNOWN" || c.state === "BLOCKED").map((c) => `${c.name}=${c.state}`).join(", ") || "brak"}.`);
        break;
      case 6:
        say("NAPRAWA (6): brak automatycznej naprawy. Zatrzymaj się na dowodzie: STATUS (8), sprawdź źródło stanu karty, naprawiaj tylko w zatwierdzonym zakresie modułu.");
        break;
      case 7: {
        const idx = TAVERN_ROOMS.findIndex((r) => r.id === room);
        const next = TAVERN_ROOMS[(idx + 1) % TAVERN_ROOMS.length]!;
        setRoom(next.id);
        say(`NASTĘPNE (7): pomieszczenie ${next.n}. ${next.label}.`);
        break;
      }
      case 8:
        say(statusLine());
        break;
      case 9:
        setPlan(null);
        setGate(false);
        say("ROLLBACK (9): oczekujący plan anulowany. Zapieczętowanych receiptów rollback nie usuwa (append-only).");
        break;
    }
  };

  // --- pomieszczenia ------------------------------------------------------
  const roomBody = () => {
    switch (room) {
      case "hall":
        return (
          <>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {cards.map((card) => {
                const img = card.assetKey ? ASSET_BY_KEY[card.assetKey] : undefined;
                const isSel = card.key === selected.key;
                return (
                  <article
                    key={card.key}
                    className="min-w-0 overflow-hidden rounded-[24px]"
                    style={{ ...panel, border: `1px solid ${isSel ? "#e11d2e" : "var(--border)"}` }}
                  >
                    <button
                      type="button"
                      aria-pressed={isSel}
                      aria-label={`Wybierz agenta ${card.name}, stan ${card.state}`}
                      onClick={() => setSelectedKey(card.key)}
                      className="block w-full bg-black text-left"
                    >
                      {img ? (
                        <img
                          src={img}
                          alt={`${card.name} — oryginalna karta Zakonu`}
                          className="aspect-[301/506] w-full object-contain"
                          loading="lazy"
                        />
                      ) : (
                        <span className="flex aspect-[301/506] w-full flex-col items-center justify-center gap-1 px-3 text-center">
                          <span className="text-3xl font-black" style={{ color: "#e11d2e" }}>
                            {card.name.slice(0, 1)}
                          </span>
                          <span className="text-[11px] text-zinc-400">
                            brak oryginalnej karty — pusty slot, bez podmiany
                          </span>
                        </span>
                      )}
                    </button>
                    <div className="min-w-0 p-2.5">
                      <div className="flex min-w-0 items-center justify-between gap-1.5">
                        <p className="truncate text-[14px] font-extrabold">{card.name}</p>
                        <StateChip card={card} />
                      </div>
                      <p className="truncate text-[12px] font-semibold text-[var(--dim)]">
                        {card.role}
                        {card.active ? " · aktywny fleet" : ""}
                      </p>
                      <p className="truncate text-[12px] text-[var(--dim)]">
                        {card.model} · {card.provider}
                      </p>
                    </div>
                  </article>
                );
              })}
            </div>

            <section aria-label={`Szczegóły: ${selected.name}`} className="mt-4 rounded-[24px] p-4" style={panel}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-black">{selected.name}</h3>
                <StateChip card={selected} />
              </div>
              <p className="pt-1 text-[13px] text-[var(--dim)]">Źródło stanu: {selected.stateSource}</p>
              <dl className="grid grid-cols-1 gap-x-4 gap-y-3 pt-3 sm:grid-cols-2">
                <Field label="Rola / kind" value={`${selected.role} · ${selected.kind}`} />
                <Field label="Model" value={selected.model} />
                <Field label="Provider" value={selected.provider} />
                <Field label="Połączenie" value={selected.connection} />
                <Field label="Sesja" value={selected.session} />
                <Field label="Misja" value={selected.mission} />
                <Field label="Workspace" value={selected.workspace} />
                <Field label="Ostatnia aktywność" value={selected.lastActivity} />
                <Field label="Executor" value={selected.executor} />
                <Field label="Evidence / receipt" value={selected.evidence} />
                <Field
                  label="Capabilities"
                  value={selected.capabilities.length ? selected.capabilities.join(", ") : UNKNOWN}
                />
                <Field label="Fleet id" value={selected.fleetId ? String(selected.fleetId) : UNKNOWN} />
              </dl>
              <div className="flex flex-wrap gap-2 pt-4">
                <button
                  type="button"
                  onClick={() => go("chat")}
                  className="rounded-full px-4 py-2 text-[14px] font-extrabold text-white"
                  style={{ background: "#e11d2e" }}
                >
                  Rozmowa (Czat) <ChevronRight size={15} className="inline" />
                </button>
                <button
                  type="button"
                  onClick={() => go("order")}
                  className="rounded-full px-4 py-2 text-[14px] font-extrabold"
                  style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
                >
                  Karta w Zakonie
                </button>
                <button
                  type="button"
                  onClick={() => setRoom("council")}
                  className="rounded-full px-4 py-2 text-[14px] font-extrabold"
                  style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
                >
                  Zaproś do misji (Sala narad)
                </button>
              </div>
            </section>

            <section aria-label="Sesje CLI z rejestru Karczmy" className="mt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <h3 className="text-lg font-black">Sesje CLI — rejestr Karczmy</h3>
                <span className="mono text-[11px] font-bold text-[var(--dim)]">
                  {sessionsQ.data
                    ? `polling co ${sessionsQ.data.poll_after_ms} ms · serwer ${sessionsQ.data.server_time}`
                    : `stan: ${UNKNOWN}`}
                </span>
              </div>
              {sessionsQ.isPending ? (
                <p className="mt-2 rounded-[24px] p-4 text-[14px] text-[var(--dim)]" style={panel}>
                  {UNKNOWN} — rejestr sesji jeszcze się ładuje, nie zgadujemy stanu agentów CLI.
                </p>
              ) : sessionsQ.isError ? (
                <p className="mt-2 rounded-[24px] p-4 text-[14px] text-[var(--dim)]" style={panel}>
                  {UNKNOWN} — tavernListSessions nie odpowiada
                  {sessionsQ.error instanceof Error ? `: ${sessionsQ.error.message}` : ""}.
                  Brak danych to nie OFFLINE ani STOPPED.
                </p>
              ) : cliSessions && cliSessions.length === 0 ? (
                <p className="mt-2 rounded-[24px] p-4 text-[14px] text-[var(--dim)]" style={panel}>
                  Rejestr pusty: 0 sesji. Nikt nie zrobił jeszcze{" "}
                  <span className="mono">osa tavern join</span> do tej bazy — stan agentów
                  poza Karczmą to {UNKNOWN}, nie OFFLINE.
                </p>
              ) : (
                <div className="mt-2 grid grid-cols-1 gap-2.5 lg:grid-cols-2">
                  {(cliSessions ?? []).map((sess) => (
                    <SessionCard key={sess.session_id} s={sess} />
                  ))}
                </div>
              )}
              {sessionsQ.data && (
                <p className="px-1 pt-2 text-[12px] text-[var(--dim)]">{sessionsQ.data.isolation_note}</p>
              )}

              <h4 className="px-1 pt-4 text-[15px] font-black">
                Zdarzenia rejestru (polling, kursor #{eventCursor})
              </h4>
              {eventsQ.isError ? (
                <p className="mt-2 rounded-[24px] p-4 text-[14px] text-[var(--dim)]" style={panel}>
                  {UNKNOWN} — tavernPollEvents nie odpowiada
                  {eventsQ.error instanceof Error ? `: ${eventsQ.error.message}` : ""}.
                </p>
              ) : tavernEvents.length === 0 ? (
                <p className="mt-2 rounded-[24px] p-4 text-[14px] text-[var(--dim)]" style={panel}>
                  {eventsQ.isPending
                    ? `${UNKNOWN} — strumień zdarzeń się ładuje.`
                    : "Brak zdarzeń w rejestrze (kursor na końcu strumienia)."}
                </p>
              ) : (
                <ol className="mt-2 space-y-1.5" aria-label="Ostatnie zdarzenia Karczmy">
                  {[...tavernEvents].reverse().slice(0, 20).map((e) => (
                    <li key={e.id} className="mono rounded-2xl px-3 py-2 text-[11px] leading-relaxed break-words" style={panel}>
                      #{e.id} · {e.type} · {e.session_id} · {e.project_id} · {e.created_at}
                      <span className="block text-[var(--dim)]">
                        {JSON.stringify(e.payload).slice(0, 200)}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </>
        );
      case "terminal":
        return (
          <>
            <div className="mb-3 grid grid-cols-2 gap-2" role="tablist" aria-label="Terminal Room">
              {(
                [
                  ["termux", "TermuxPanel"],
                  ["cli", "CLI Agent"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={terminalTab === id}
                  onClick={() => setTerminalTab(id)}
                  className="min-h-11 rounded-full px-4 py-2 text-[14px] font-extrabold"
                  style={
                    terminalTab === id
                      ? { background: "#e11d2e", color: "#fff" }
                      : { background: "var(--surface-2)", border: "1px solid var(--border)" }
                  }
                >
                  {label}
                </button>
              ))}
            </div>
            {terminalTab === "termux" ? (
              <TermuxPanel />
            ) : (
              <CliAgentScreen
                data={data}
                repo={props.repo}
                wallet={props.wallet}
                runtime={props.runtime}
                conversations={props.conversations}
                go={(v: CliTarget) => go(v)}
                onBack={() => setTerminalTab("termux")}
              />
            )}
          </>
        );
      case "workshop":
        return (
          <CodeSpaceScreen
            chain={data.chain}
            receipts={data.receipts}
            agentName={data.settings.agentName}
            go={go}
            notice={props.notice}
            sealDraft={props.sealDraft}
            onBack={() => setRoom("hall")}
          />
        );
      case "lab": {
        const sandbox = cards.find((c) => c.key === "sandbox")!;
        return (
          <section className="rounded-[24px] p-4" style={panel} aria-label="Laboratorium">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-lg font-black">Sandbox — testy izolowane</h3>
              <StateChip card={sandbox} />
            </div>
            <p className="pt-2 text-[14px] leading-relaxed text-[var(--dim)]">
              Źródło stanu: {sandbox.stateSource}. Prototyp Karczma Sandbox (graf
              PR→worker→test→dowód, bwrap bez sieci/sekretów, testy 12/12) żyje poza APK —
              jego żywy status tutaj to {UNKNOWN}, nie PASS. Warsztat CodeSpace pokaże
              ten sam BLOCKED na etapie testów, dopóki worker nie wstanie.
            </p>
            <div className="flex flex-wrap gap-2 pt-4">
              <button type="button" onClick={() => setRoom("workshop")} className="rounded-full px-4 py-2 text-[14px] font-extrabold text-white" style={{ background: "#e11d2e" }}>
                Warsztat (CodeSpace)
              </button>
              <button type="button" onClick={() => go("code")} className="rounded-full px-4 py-2 text-[14px] font-extrabold" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                Code / PR-y
              </button>
            </div>
          </section>
        );
      }
      case "archive":
        return (
          <section className="overflow-hidden rounded-[24px]" style={panel} aria-label="Archiwum NeurOSA">
            <img src={neurosaCauldron} alt="Kocioł NeurOSA — oryginalna grafika Zakonu" className="max-h-56 w-full bg-black object-contain" loading="lazy" />
            <div className="p-4">
              <h3 className="text-lg font-black">NeurOSA przez MCP</h3>
              <dl className="grid grid-cols-1 gap-x-4 gap-y-3 pt-3 sm:grid-cols-2">
                <Field label="Status MCP" value={data.mcp.status} />
                <Field label="Serwer" value={data.mcp.serverName || UNKNOWN} />
                <Field label="Narzędzia" value={data.mcp.tools.length ? String(data.mcp.tools.length) : UNKNOWN} />
                <Field label="Ostatni test" value={data.mcp.checkedAt ?? UNKNOWN} />
                <Field label="Token" value={data.mcp.tokenSet ? `ustawiony (fp ${data.mcp.tokenFingerprint || UNKNOWN})` : "brak"} />
                <Field label="Szczegół" value={data.mcp.detail || UNKNOWN} />
              </dl>
              <p className="pt-3 text-[13px] text-[var(--dim)]">
                remember/recall tylko przez istniejący panel MCP za Human Gate; Karczma
                czyta status, nie duplikuje narzędzi i nie pokazuje sekretów.
              </p>
              <button type="button" onClick={() => go("mcp")} className="mt-4 rounded-full px-4 py-2 text-[14px] font-extrabold text-white" style={{ background: "#e11d2e" }}>
                Otwórz MCP / NeurOSA <ChevronRight size={15} className="inline" />
              </button>
            </div>
          </section>
        );
      case "evidence":
        return (
          <MissionReplayScreen
            onBack={() => setRoom("hall")}
            onOpenReceipt={props.onOpenReceipt}
            go={go}
          />
        );
      case "council":
        return <OrderSection onNavigate={go} />;
      case "guardian": {
        const ctx = guardianContext("tavern");
        return (
          <section className="rounded-[24px] p-4" style={panel} aria-label="Guardian">
            <h3 className="text-lg font-black">{ctx.title.pl}</h3>
            <p className="pt-2 text-[14px] leading-relaxed text-[var(--dim)]">{ctx.teach.pl}</p>
            <p className="pt-2 text-[14px] font-bold">Następny krok: {ctx.next.pl}</p>
            <ol className="list-decimal space-y-1 pt-3 pl-5 text-[14px] text-[var(--dim)]">
              {ctx.guide.pl.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <p className="pt-3 text-[13px] text-[var(--dim)]">
              Pływający Guardian (przycisk na ekranie) działa na tym widoku z kontekstem
              tavern. Komendy 0–9 masz też w panelu live control powyżej — ta sama
              semantyka co guardian/core, STOP zawsze.
            </p>
          </section>
        );
      }
    }
  };

  const activeRoom = roomById(room);

  return (
    <section className="w-full min-w-0 overflow-x-hidden" aria-label="Karczma — The Tavern">
      {/* Hero: mural przyciemniony, tekst na ciemnym — czytelność najpierw */}
      <div className="relative overflow-hidden rounded-[28px]" style={{ background: "#000", border: "1px solid var(--border)" }}>
        <img src={orderWall} alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover object-[50%_20%] opacity-30" />
        <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(0,0,0,0.84) 0%, rgba(0,0,0,0.9) 55%, rgba(0,0,0,0.97) 100%)" }} />
        <div className="relative min-w-0 p-5">
          <button
            type="button"
            onClick={onBack}
            aria-label="Wróć na Start"
            className="mb-3 flex min-h-11 items-center gap-1 rounded-full px-3 py-2 text-[13px] font-extrabold text-white"
            style={{ background: "rgba(0,0,0,0.65)", border: "1px solid rgba(255,255,255,0.35)" }}
          >
            <ArrowLeft size={16} /> Start
          </button>
          <div className="flex items-center gap-3">
            <img src={osaLogo} alt="Logo OSA" className="h-14 w-14 shrink-0 object-contain" />
            <p className="mono text-[11px] font-bold tracking-[0.25em] uppercase" style={{ color: "#e11d2e" }}>
              Zakon / The Order
            </p>
          </div>
          <h2 className="mt-1 text-4xl font-black tracking-tight text-white">
            KARCZMA
            <span className="block text-xl tracking-[0.2em] text-zinc-300">THE TAVERN</span>
          </h2>
          <p className="mt-2 max-w-prose text-sm leading-relaxed text-zinc-200">
            Osiem pomieszczeń na istniejących modułach. Stan agenta tylko z runtime —
            brak danych to {UNKNOWN}, animacja nie jest statusem, a wykonanie idzie
            wyłącznie za Human Gate z receiptem.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {[
              `FLEET: ${data.fleet.agents.length}`,
              `RECEIPTY: ${data.chain.count} · ${data.chain.integrity ? "PASS" : "FAIL"}`,
              `MCP: ${data.mcp.status.toUpperCase()}`,
              `SESJE CLI: ${cliSessions ? cliSessions.length : UNKNOWN}`,
            ].map((chip) => (
              <span key={chip} className="mono rounded-full px-2.5 py-1 text-[10px] font-bold tracking-wide text-white" style={{ background: "rgba(0,0,0,0.65)", border: "1px solid rgba(255,255,255,0.35)" }}>
                {chip}
              </span>
            ))}
            <span className="mono rounded-full px-2.5 py-1 text-[10px] font-bold tracking-wide" style={{ color: stopped ? "#fff" : "#e11d2e", background: stopped ? "#e11d2e" : "transparent", border: "1px solid #e11d2e" }}>
              {stopped ? "STOP AKTYWNY" : "HUMAN GATE WYMAGANY"}
            </span>
          </div>
        </div>
      </div>

      {/* Zakładki pomieszczeń — mobile, przewijane, cele dotykowe 44px+ */}
      <div className="scrollbar-none -mx-1 mt-4 flex snap-x gap-2 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Pomieszczenia Karczmy">
        {TAVERN_ROOMS.map((r) => (
          <button
            key={r.id}
            type="button"
            role="tab"
            aria-selected={room === r.id}
            onClick={() => setRoom(r.id)}
            className="min-h-11 shrink-0 snap-start rounded-full px-4 py-2 text-[13px] font-extrabold whitespace-nowrap"
            style={
              room === r.id
                ? { background: "#e11d2e", color: "#fff", border: "1px solid #e11d2e" }
                : { background: "var(--surface)", color: "var(--text)", border: "1px solid var(--border)" }
            }
          >
            {r.n}. {r.label}
          </button>
        ))}
      </div>
      <p className="px-1 pt-2 text-[13px] text-[var(--dim)]">
        <strong className="text-[var(--text)]">{activeRoom.label} · {activeRoom.en}</strong> —{" "}
        {activeRoom.desc} <span className="mono text-[11px]">[{activeRoom.module}]</span>
      </p>

      {/* Live control: Human Gate / numeric / STOP */}
      <section aria-label="Live control Karczmy" className="mt-4 rounded-[24px] p-4" style={{ background: "#0a0a0b", border: `1px solid ${stopped ? "#e11d2e" : "#26262a"}` }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-[15px] font-black tracking-wide text-white">
            <ShieldCheck size={18} style={{ color: "#e11d2e" }} /> LIVE CONTROL · {selected.name}
          </h3>
          {stopped ? (
            <button type="button" onClick={() => { setStopped(false); say("STOP zdjęty decyzją człowieka. Plan trzeba przygotować od nowa (4)."); }} className="min-h-11 rounded-full bg-white px-4 py-2 text-[13px] font-black text-black">
              Wznów (człowiek)
            </button>
          ) : (
            <button type="button" onClick={() => command(0)} aria-label="STOP natychmiast (komenda 0)" className="flex min-h-11 items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-black text-white" style={{ background: "#e11d2e" }}>
              <OctagonX size={16} /> STOP (0)
            </button>
          )}
        </div>
        <label className="mt-3 block text-[12px] font-bold text-zinc-400">
          Cel / misja (trafia do planu i receiptu)
          <input
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="np. zweryfikować ostatni receipt i raport"
            className="mt-1 min-h-11 w-full rounded-2xl px-3 py-2 text-[14px] font-semibold text-white"
            style={{ background: "#17171a", border: "1px solid #333336" }}
          />
        </label>
        {plan && (
          <p className="mt-3 rounded-2xl p-3 text-[13px] leading-relaxed text-zinc-200" style={{ background: "#17171a", border: "1px solid #333336" }}>
            <strong className="text-white">PLAN:</strong> {plan}
          </p>
        )}
        <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2.5 text-[14px] font-bold text-zinc-100">
          <input
            type="checkbox"
            checked={gate}
            disabled={!plan || stopped}
            onChange={(e) => setGate(e.target.checked)}
            className="h-5 w-5 shrink-0 accent-[#e11d2e]"
          />
          Human Gate: zatwierdzam dokładny zakres planu powyżej
        </label>
        <div className="mt-2 grid grid-cols-5 gap-2" aria-label="Komendy numeryczne Guardiana">
          {([0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as GuardianCommand[]).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => command(n)}
              aria-label={`Komenda ${n}: ${GUARDIAN_COMMANDS[n].pl}`}
              title={GUARDIAN_COMMANDS[n].pl}
              className="min-h-11 rounded-2xl px-1 py-2 text-center"
              style={
                n === 0
                  ? { background: "#e11d2e", color: "#fff" }
                  : n === 1
                    ? { background: gate && plan && !stopped ? "#22c55e" : "#26262a", color: "#fff", border: "1px solid #333336" }
                    : { background: "#17171a", color: "#e4e4e7", border: "1px solid #333336" }
              }
            >
              <span className="block text-[16px] leading-none font-black">{n}</span>
              <span className="mt-1 block truncate text-[9px] font-bold tracking-wide uppercase">
                {GUARDIAN_COMMANDS[n].pl.split(" /")[0]}
              </span>
            </button>
          ))}
        </div>
        <div aria-live="polite" className="mt-3 space-y-1">
          {log.map((line, i) => (
            <p key={`${i}-${line.slice(0, 24)}`} className="mono text-[11px] leading-relaxed break-words" style={{ color: i === 0 ? "#fafafa" : "#a1a1aa" }}>
              {line}
            </p>
          ))}
        </div>
      </section>

      <div className="mt-4 min-w-0">{roomBody()}</div>
    </section>
  );
}
