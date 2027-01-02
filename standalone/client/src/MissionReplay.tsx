import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Anchor,
  ArrowLeft,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CirclePause,
  GitBranch,
  ListTree,
  MessageSquare,
  Network,
  Pause,
  Play,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  SquareTerminal,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { api, type ApiResponse } from "./api";

type Replay = ApiResponse<typeof api, "missionReplay">;
type Step = Replay["steps"][number];
type Node = Replay["nodes"][number];
type Workflow = Replay["workflows"][number];

const STATUS_COLOR: Record<string, string> = {
  PASS: "var(--working)",
  WORKING: "var(--working)",
  FAIL: "var(--broken)",
  BLOCKED: "var(--soon)",
  GATED: "var(--soon)",
  UNKNOWN: "var(--dim)",
  SOON: "var(--soon)",
};

function fmtClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
    : `${m}:${String(sec).padStart(2, "0")}`;
}

function fmtAt(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("pl-PL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function KindIcon({ kind }: { kind: Step["kind"] }) {
  const size = 19;
  switch (kind) {
    case "command":
      return <SquareTerminal size={size} />;
    case "seal":
      return <Receipt size={size} />;
    case "verify":
      return <ShieldCheck size={size} />;
    case "anchor":
      return <Anchor size={size} />;
    case "notification":
      return <Bell size={size} />;
    case "intent":
    case "thinking":
      return <MessageSquare size={size} />;
    case "mascot":
      return <Sparkles size={size} />;
    default:
      return <Wrench size={size} />;
  }
}

function StatusChip({ status }: { status: string }) {
  const color = STATUS_COLOR[status] ?? "var(--dim)";
  return (
    <span
      className="mono shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide"
      style={{ color, border: `1px solid ${color}` }}
    >
      {status}
    </span>
  );
}

const WORKFLOW_TARGET: Record<string, string> = {
  "proof-core": "receipts",
  fleet: "fleet",
  "mcp-neurosa": "mcp",
  termux: "cli",
  contract: "contract",
  plugins: "plugins",
  notifications: "notifications",
  "code-queue": "code",
  mascot: "mascot",
};

export function MissionReplayScreen({
  onBack,
  onOpenReceipt,
  go,
}: {
  onBack: () => void;
  onOpenReceipt: (id: number) => void;
  go: (view: string) => void;
}) {
  const queryClient = useQueryClient();
  const replay = useQuery({ queryKey: ["missionReplay"], queryFn: () => api.missionReplay({}) });
  const [tab, setTab] = useState<"replay" | "graph" | "workflows">("replay");
  const [filter, setFilter] = useState<"all" | "PASS" | "FAIL" | "BLOCKED" | "command" | "tool">("all");
  const [cursor, setCursor] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [groupOpen, setGroupOpen] = useState(true);
  const [openStep, setOpenStep] = useState<string | null>(null);
  const [thinkingOpen, setThinkingOpen] = useState(false);
  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const [queue, setQueue] = useState<string[]>([]);
  const [queueText, setQueueText] = useState("");
  const [verifyResult, setVerifyResult] = useState<{ receiptId: number; text: string } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const verify = useMutation({
    mutationFn: (id: number) => api.verifyReceipt({ id }),
    onSuccess: (r, id) => {
      setVerifyResult({
        receiptId: id,
        text: `${r.result.toUpperCase()} · ${r.checks.map((c) => `${c.ok ? "✓" : "✗"} ${c.name}`).join(" · ")}`,
      });
      void queryClient.invalidateQueries({ queryKey: ["missionReplay"] });
      void queryClient.invalidateQueries({ queryKey: ["state"] });
    },
    onError: (e, id) => setVerifyResult({ receiptId: id, text: `FAIL · ${String(e)}` }),
  });

  const data = replay.data;
  const steps = useMemo(() => {
    const all = data?.steps ?? [];
    if (filter === "all") return all;
    if (filter === "command") return all.filter((s) => s.kind === "command");
    if (filter === "tool")
      return all.filter((s) => ["tool", "plugin", "verify", "anchor"].includes(s.kind));
    return all.filter((s) => s.status === filter);
  }, [data, filter]);

  const tally = (status: Step["status"]) => steps.filter((s) => s.status === status).length;
  const allPass = steps.length > 0 && tally("PASS") === steps.length;

  const shown = cursor === null ? steps.length : Math.min(cursor, steps.length);
  const current = shown > 0 ? steps[shown - 1] : undefined;
  const firstAt = steps[0] ? new Date(steps[0].at).getTime() : 0;
  const elapsed = current ? new Date(current.at).getTime() - firstAt : 0;
  const lastThinking = [...steps].slice(0, shown).reverse().find((s) => s.kind === "thinking" && s.input);

  useEffect(() => {
    if (!playing) return;
    if (shown >= steps.length) {
      setPlaying(false);
      return;
    }
    const t = window.setTimeout(() => setCursor(shown + 1), 900 / speed);
    return () => window.clearTimeout(t);
  }, [playing, shown, steps.length, speed]);

  useEffect(() => {
    if (!playing) return;
    listRef.current?.lastElementChild?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [shown, playing]);

  const nodeById = useMemo(() => new Map((data?.nodes ?? []).map((n) => [n.id, n])), [data]);
  const selected: Node | undefined =
    (selectedNode ? nodeById.get(selectedNode) : undefined) ??
    [...(data?.nodes ?? [])].reverse().find((n) => n.kind === "receipt");

  // Pozycje grafu: kolumny task → evidence → receipt → anchor/weryfikacja,
  // wiersz per receipt (kolejność łańcucha).
  const graph = useMemo(() => {
    const nodes = data?.nodes ?? [];
    const receiptIds = [...new Set(nodes.map((n) => n.receiptId).filter((x): x is number => x !== null))].sort(
      (a, b) => a - b,
    );
    const colX: Record<Node["kind"], number> = { task: 8, evidence: 196, receipt: 384, anchor: 572, verify: 572 };
    const pos = new Map<string, { x: number; y: number }>();
    for (const n of nodes) {
      const row = n.receiptId ? receiptIds.indexOf(n.receiptId) : 0;
      const y = 12 + row * 76 + (n.kind === "verify" ? 38 : 0);
      pos.set(n.id, { x: colX[n.kind], y });
    }
    return { pos, height: Math.max(120, receiptIds.length * 76 + 24), width: 748 };
  }, [data]);

  return (
    <div className="pb-4">
      <div className="flex items-center gap-3 pt-2">
        <button
          type="button"
          aria-label="Wróć"
          onClick={onBack}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
        >
          <ArrowLeft size={22} />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-extrabold">Replay misji · graf · workflowy</h1>
          <p className="truncate text-[13px] font-bold text-[var(--dim)]">
            {data
              ? `${data.totalSteps} kroków z bazy · łańcuch ${data.chain.count} receiptów · integralność ${data.chain.integrity ? "PASS" : `FAIL #${data.chain.brokenAt ?? "?"}`}`
              : "Ładuję prawdziwe zdarzenia przestrzeni…"}
          </p>
        </div>
        <button
          type="button"
          aria-label="Odśwież replay"
          onClick={() => void replay.refetch()}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
        >
          <RefreshCw size={20} className={replay.isFetching ? "animate-spin" : undefined} />
        </button>
      </div>

      <div
        className="mt-4 rounded-[28px] px-5 py-4"
        style={{
          background: "color-mix(in srgb, var(--broken) 16%, var(--surface))",
          border: "1px solid color-mix(in srgb, var(--broken) 45%, var(--border))",
        }}
      >
        <p className="text-2xl font-black tracking-tight">CLAIM ≠ PROOF.</p>
        <p className="text-2xl font-black tracking-tight">STOP = 0.</p>
        <p className="pt-1 text-[13px] font-bold text-[var(--dim)]">
          Każdy krok poniżej to wiersz z bazy tej przestrzeni: receipt, weryfikacja, czat, plugin,
          Termux, zadanie Code albo maskotka. Brak wiersza = brak kroku, nie wymyślona misja.
        </p>
      </div>

      <div
        className="mt-4 grid grid-cols-3 gap-1 rounded-full p-1"
        style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
        role="tablist"
        aria-label="Widoki replay"
      >
        {(
          [
            { id: "replay", label: "Replay", icon: <ListTree size={17} /> },
            { id: "graph", label: "Graf dowodów", icon: <Network size={17} /> },
            { id: "workflows", label: "Workflowy", icon: <GitBranch size={17} /> },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-label={`Zakładka ${t.label}`}
            onClick={() => setTab(t.id)}
            className="flex items-center justify-center gap-1 rounded-full px-1 py-2.5 text-[12px] font-extrabold"
            style={
              tab === t.id
                ? { background: "var(--surface-2)", color: "var(--text)", border: "1px solid var(--border)" }
                : { color: "var(--dim)", border: "1px solid transparent" }
            }
          >
            {t.icon}
            <span className="truncate">{t.label}</span>
          </button>
        ))}
      </div>

      {replay.isPending && (
        <p className="pt-10 text-center font-bold text-[var(--dim)]">Odtwarzam kroki z bazy…</p>
      )}
      {replay.error && (
        <div className="pt-10 text-center">
          <p className="font-extrabold">Replay nie wczytał się z serwera.</p>
          <p className="pt-1 text-sm text-[var(--dim)]">{String(replay.error)}</p>
          <button
            type="button"
            onClick={() => void replay.refetch()}
            className="mt-4 rounded-full px-5 py-2.5 font-extrabold text-[var(--on-accent)]"
            style={{ background: "var(--accent)" }}
          >
            Spróbuj jeszcze raz
          </button>
        </div>
      )}

      {data && tab === "replay" && (
        <>
          {data.steps.length === 0 ? (
            <div
              className="mt-5 rounded-[28px] px-5 py-6 text-center"
              style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
            >
              <p className="text-lg font-extrabold">Brak kroków do odtworzenia.</p>
              <p className="pt-2 text-sm font-semibold text-[var(--dim)]">
                Replay buduje się z prawdziwych zdarzeń: zapieczętuj receipt gate'em człowieka,
                wyślij wiadomość w czacie, zweryfikuj dowód albo wykonaj komendę Termux z
                allowlisty — każdy taki krok pojawi się tutaj z hashem i statusem.
              </p>
              <button
                type="button"
                onClick={() => go("create")}
                className="mt-4 rounded-full px-5 py-2.5 font-extrabold text-[var(--on-accent)]"
                style={{ background: "var(--accent)" }}
              >
                Zapieczętuj pierwszy receipt
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-2 pt-4" aria-label="Filtry kroków">
                {(
                  [
                    ["all", `Wszystkie ${data.steps.length}`],
                    ["PASS", `PASS ${data.pass}`],
                    ["FAIL", `FAIL ${data.fail}`],
                    ["BLOCKED", `BLOCKED ${data.blocked}`],
                    ["command", `Komendy ${data.commands}`],
                    ["tool", `Tool calle ${data.toolCalls}`],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-label={`Filtr ${label}`}
                    aria-pressed={filter === id}
                    onClick={() => {
                      setFilter(id);
                      setCursor(null);
                      setPlaying(false);
                    }}
                    className="rounded-full px-3.5 py-2 text-[13px] font-extrabold"
                    style={
                      filter === id
                        ? { background: "var(--accent)", color: "var(--on-accent)" }
                        : { background: "var(--surface)", border: "1px solid var(--border)", color: "var(--dim)" }
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>

              {lastThinking && (
                <div className="pt-4">
                  <button
                    type="button"
                    aria-label="Pokaż Thinking agenta"
                    aria-expanded={thinkingOpen}
                    onClick={() => setThinkingOpen(!thinkingOpen)}
                    className="flex items-center gap-1 text-[15px] font-extrabold text-[var(--dim)]"
                  >
                    Thinking {thinkingOpen ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
                  </button>
                  <p className="pt-1 text-[14px] font-semibold text-[var(--dim)] italic">
                    {thinkingOpen ? lastThinking.input : `${lastThinking.input.slice(0, 110)}…`}
                  </p>
                  <p className="pt-0.5 text-[12px] font-bold text-[var(--dim)]">
                    {lastThinking.agent} · {fmtAt(lastThinking.at)}
                    {lastThinking.durationMs ? ` · ${(lastThinking.durationMs / 1000).toFixed(1)} s` : ""}
                  </p>
                </div>
              )}

              <button
                type="button"
                aria-label="Zwiń lub rozwiń listę kroków"
                aria-expanded={groupOpen}
                onClick={() => setGroupOpen(!groupOpen)}
                className="mt-4 flex w-full items-center gap-2.5 rounded-full px-4 py-3 text-left"
                style={{
                  background: `color-mix(in srgb, var(${allPass ? "--working" : "--dim"}) 18%, var(--surface))`,
                  border: `1px solid color-mix(in srgb, var(${allPass ? "--working" : "--dim"}) 55%, var(--border))`,
                }}
              >
                {allPass ? (
                  <CheckCircle2 size={22} style={{ color: "var(--working)" }} />
                ) : (
                  <ListTree size={22} style={{ color: "var(--dim)" }} />
                )}
                <span className="min-w-0 flex-1 truncate text-[15px] font-extrabold">
                  Ran {data.commands} commands i made {data.toolCalls} tool calls
                </span>
                <span className="mono text-[12px] font-bold text-[var(--dim)]">
                  {shown}/{steps.length}
                </span>
                {groupOpen ? <ChevronDown size={19} /> : <ChevronRight size={19} />}
              </button>

              {groupOpen && (
                <div ref={listRef} className="relative ml-5 border-l pt-2 pl-4" style={{ borderColor: "var(--border)" }}>
                  {steps.slice(0, shown).map((s, i) => {
                    const color = STATUS_COLOR[s.status] ?? "var(--dim)";
                    const open = openStep === s.id;
                    return (
                      <div key={s.id} className="pb-2">
                        <button
                          type="button"
                          aria-label={`Krok ${i + 1}: ${s.title}, status ${s.status}`}
                          aria-expanded={open}
                          onClick={() => setOpenStep(open ? null : s.id)}
                          className="flex w-full items-center gap-2.5 rounded-full px-4 py-2.5 text-left"
                          style={{
                            background: `color-mix(in srgb, ${color} ${i === shown - 1 ? 26 : 15}%, var(--surface))`,
                            border: `1px solid color-mix(in srgb, ${color} 55%, var(--border))`,
                          }}
                        >
                          <span style={{ color }}>
                            <KindIcon kind={s.kind} />
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[14px]">
                            <span className="font-extrabold">
                              {s.kind === "command" ? "Ran command" : s.title}
                            </span>{" "}
                            <span className="mono text-[12px] font-semibold text-[var(--dim)]">
                              {s.kind === "command" ? s.tool.replace(/^ssh · /, "") : s.tool}
                            </span>
                          </span>
                          <StatusChip status={s.status} />
                          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                        </button>
                        {open && (
                          <div
                            className="mt-2 ml-2 rounded-3xl px-4 py-3 text-[13px]"
                            style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
                          >
                            <p className="font-bold text-[var(--dim)]">
                              {s.agent} · {fmtAt(s.at)} · +{fmtClock(new Date(s.at).getTime() - firstAt)}
                              {s.durationMs ? ` · ${(s.durationMs / 1000).toFixed(1)} s` : ""}
                            </p>
                            {s.input && (
                              <>
                                <p className="pt-2 font-extrabold">Wejście</p>
                                <pre className="mono pt-0.5 break-words whitespace-pre-wrap">{s.input}</pre>
                              </>
                            )}
                            {s.output && (
                              <>
                                <p className="pt-2 font-extrabold">Wynik</p>
                                <pre className="mono pt-0.5 break-words whitespace-pre-wrap">{s.output}</pre>
                              </>
                            )}
                            {s.hash && (
                              <p className="mono pt-2 break-all text-[12px] text-[var(--dim)]">hash {s.hash}</p>
                            )}
                            {s.receiptId && (
                              <button
                                type="button"
                                aria-label={`Otwórz receipt ${s.receiptId}`}
                                onClick={() => onOpenReceipt(s.receiptId as number)}
                                className="mt-3 rounded-full px-4 py-2 text-[13px] font-extrabold"
                                style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
                              >
                                Otwórz receipt #{s.receiptId}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {shown === 0 && (
                    <p className="pb-3 font-bold text-[var(--dim)]">
                      Replay na starcie — naciśnij Play albo przesuń suwak czasu.
                    </p>
                  )}
                </div>
              )}

              <div
                className="mt-3 flex items-center gap-3 rounded-full px-4 py-3"
                style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
                aria-live="polite"
              >
                {playing ? (
                  <CirclePause size={24} style={{ color: "var(--soon)" }} />
                ) : shown >= steps.length && allPass ? (
                  <CheckCircle2 size={24} style={{ color: "var(--working)" }} />
                ) : (
                  <CircleAlert size={24} style={{ color: "var(--dim)" }} />
                )}
                <span className="min-w-0 flex-1 truncate font-extrabold">
                  {playing
                    ? `Odtwarzam… ${current?.title ?? ""}`
                    : shown >= steps.length
                      ? allPass
                        ? "Replay zakończony — wszystkie kroki PASS"
                        : `Koniec: ${tally("PASS")} PASS · ${tally("FAIL")} FAIL · ${tally("BLOCKED")} BLOCKED · ${tally("UNKNOWN")} UNKNOWN`
                      : `Pauza na kroku ${shown}/${steps.length}`}
                </span>
                <span className="mono font-bold text-[var(--dim)]">{fmtClock(elapsed)}</span>
              </div>

              <div className="flex items-center gap-2 pt-3">
                <button
                  type="button"
                  aria-label="Od początku replay"
                  onClick={() => {
                    setCursor(0);
                    setPlaying(false);
                  }}
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full"
                  style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
                >
                  <RotateCcw size={20} />
                </button>
                <button
                  type="button"
                  aria-label={playing ? "Pauza replay" : "Play replay"}
                  onClick={() => {
                    if (!playing && shown >= steps.length) setCursor(0);
                    setPlaying(!playing);
                  }}
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[var(--on-accent)]"
                  style={{ background: "var(--accent)" }}
                >
                  {playing ? <Pause size={21} /> : <Play size={21} />}
                </button>
                <input
                  type="range"
                  aria-label="Suwak czasu replay"
                  min={0}
                  max={steps.length}
                  value={shown}
                  onChange={(e) => {
                    setCursor(Number(e.target.value));
                    setPlaying(false);
                  }}
                  className="lf-range min-w-0 flex-1"
                />
                <button
                  type="button"
                  aria-label="Prędkość replay"
                  onClick={() => setSpeed(speed >= 4 ? 0.5 : speed * 2)}
                  className="mono h-12 shrink-0 rounded-full px-3.5 font-extrabold"
                  style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
                >
                  {speed}×
                </button>
              </div>
            </>
          )}

          <div className="pt-5">
            <p className="px-1 pb-2 text-[13px] font-extrabold tracking-wide text-[var(--dim)]">
              KOLEJKA WIADOMOŚCI
            </p>
            {queue.map((q, i) => (
              <div
                key={`${i}-${q}`}
                className="mb-2 flex items-center gap-2 rounded-full px-4 py-2.5"
                style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
              >
                <span className="min-w-0 flex-1 truncate text-[14px] font-bold">{q}</span>
                <button
                  type="button"
                  aria-label={`Wyślij z kolejki do czatu: ${q}`}
                  onClick={() => go("chat")}
                  className="shrink-0 rounded-full px-3 py-1.5 text-[12px] font-extrabold text-[var(--on-accent)]"
                  style={{ background: "var(--accent)" }}
                >
                  Do czatu
                </button>
                <button
                  type="button"
                  aria-label={`Usuń z kolejki: ${q}`}
                  onClick={() => setQueue(queue.filter((_, j) => j !== i))}
                  className="shrink-0"
                >
                  <Trash2 size={17} />
                </button>
              </div>
            ))}
            <form
              className="flex items-center gap-2 rounded-full p-1.5 pl-4"
              style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
              onSubmit={(e) => {
                e.preventDefault();
                if (!queueText.trim()) return;
                setQueue([...queue, queueText.trim()]);
                setQueueText("");
              }}
            >
              <Plus size={20} className="shrink-0 text-[var(--dim)]" />
              <input
                aria-label="Queue a message"
                value={queueText}
                onChange={(e) => setQueueText(e.target.value)}
                placeholder="Queue a message…"
                maxLength={500}
                className="min-w-0 flex-1 bg-transparent font-semibold outline-none"
              />
              <button
                type="submit"
                aria-label="Dodaj wiadomość do kolejki"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--on-accent)]"
                style={{ background: "var(--accent)" }}
              >
                <Plus size={20} />
              </button>
            </form>
            <p className="px-2 pt-2 text-[12px] font-bold text-[var(--dim)]">
              Kolejka lokalna tego widoku; wysyłka i pieczętowanie odpowiedzi dzieją się w czacie
              gate'em człowieka.
            </p>
          </div>
        </>
      )}

      {data && tab === "graph" && (
        <>
          <p className="pt-4 text-[13px] font-bold text-[var(--dim)]">
            Task → evidence → receipt → anchor / weryfikacja. Krawędzie prev_hash spinają łańcuch;
            kliknij węzeł, żeby zobaczyć dowód. Head {data.chain.headHash.slice(0, 16)}… · Merkle{" "}
            {data.chain.merkleRoot.slice(0, 16)}…
          </p>
          {data.nodes.length === 0 ? (
            <div
              className="mt-4 rounded-[28px] px-5 py-6 text-center"
              style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
            >
              <p className="font-extrabold">Graf pusty — brak receiptów.</p>
              <p className="pt-1 text-sm font-semibold text-[var(--dim)]">
                Pierwszy zapieczętowany receipt utworzy węzły task, evidence i receipt.
              </p>
            </div>
          ) : (
            <div
              className="mt-3 overflow-x-auto rounded-[28px]"
              style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
            >
              <svg
                width={graph.width}
                height={graph.height}
                viewBox={`0 0 ${graph.width} ${graph.height}`}
                role="img"
                aria-label="Graf dowodów: task, evidence, receipt, anchor i weryfikacja"
              >
                {data.edges.map((e, i) => {
                  const a = graph.pos.get(e.from);
                  const b = graph.pos.get(e.to);
                  if (!a || !b) return null;
                  const vertical = e.label === "prev_hash";
                  return (
                    <g key={i}>
                      <line
                        x1={vertical ? a.x + 84 : a.x + 168}
                        y1={vertical ? a.y + 34 : a.y + 17}
                        x2={vertical ? b.x + 84 : b.x}
                        y2={vertical ? b.y : b.y + 17}
                        stroke="var(--dim)"
                        strokeWidth={vertical ? 1.6 : 1.2}
                        strokeDasharray={vertical ? undefined : "4 3"}
                        opacity={0.75}
                      />
                      <text
                        x={(a.x + b.x) / 2 + (vertical ? 92 : 84)}
                        y={(a.y + b.y) / 2 + 14}
                        fontSize={9}
                        fill="var(--dim)"
                        textAnchor="middle"
                      >
                        {e.label}
                      </text>
                    </g>
                  );
                })}
                {data.nodes.map((n) => {
                  const p = graph.pos.get(n.id);
                  if (!p) return null;
                  const color = STATUS_COLOR[n.status] ?? "var(--dim)";
                  const active = selected?.id === n.id;
                  return (
                    <g
                      key={n.id}
                      onClick={() => setSelectedNode(n.id)}
                      style={{ cursor: "pointer" }}
                      role="button"
                      aria-label={`Węzeł ${n.label}`}
                    >
                      <rect
                        x={p.x}
                        y={p.y}
                        width={168}
                        height={34}
                        rx={17}
                        fill={`color-mix(in srgb, ${color} ${active ? 34 : 18}%, var(--surface))`}
                        stroke={color}
                        strokeWidth={active ? 2.2 : 1.2}
                      />
                      <text x={p.x + 12} y={p.y + 15} fontSize={10.5} fontWeight={800} fill="var(--text)">
                        {n.label.length > 27 ? `${n.label.slice(0, 27)}…` : n.label}
                      </text>
                      <text x={p.x + 12} y={p.y + 28} fontSize={9} fill="var(--dim)">
                        {n.kind} · {n.status} · {n.sub.length > 30 ? `${n.sub.slice(0, 30)}…` : n.sub}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}

          {selected && (
            <div
              className="mt-4 rounded-[28px] px-5 py-4"
              style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
            >
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="font-extrabold break-words">{selected.label}</p>
                  <p className="pt-0.5 text-[13px] font-bold text-[var(--dim)]">
                    {selected.kind} · {fmtAt(selected.at)} · {selected.sub}
                  </p>
                </div>
                <StatusChip status={selected.status} />
              </div>
              <pre className="mono pt-3 text-[12px] break-words whitespace-pre-wrap">{selected.detail}</pre>
              {selected.hash && (
                <p className="mono pt-2 text-[12px] break-all text-[var(--dim)]">hash {selected.hash}</p>
              )}
              <div className="flex flex-wrap gap-2 pt-4">
                {selected.receiptId && (
                  <>
                    <button
                      type="button"
                      aria-label={`Otwórz receipt ${selected.receiptId}`}
                      onClick={() => onOpenReceipt(selected.receiptId as number)}
                      className="rounded-full px-4 py-2 text-[13px] font-extrabold"
                      style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
                    >
                      Receipt #{selected.receiptId}
                    </button>
                    <button
                      type="button"
                      aria-label={`Zweryfikuj receipt ${selected.receiptId}`}
                      disabled={verify.isPending}
                      onClick={() => verify.mutate(selected.receiptId as number)}
                      className="rounded-full px-4 py-2 text-[13px] font-extrabold text-[var(--on-accent)] disabled:opacity-50"
                      style={{ background: "var(--accent)" }}
                    >
                      {verify.isPending ? "Weryfikuję…" : "Zweryfikuj dowód"}
                    </button>
                  </>
                )}
                {selected.kind === "anchor" && selected.status === "PASS" && selected.hash.length > 60 && (
                  <a
                    href={`https://explorer.solana.com/tx/${selected.hash}?cluster=devnet`}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-full px-4 py-2 text-[13px] font-extrabold"
                    style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
                  >
                    Solana Explorer
                  </a>
                )}
              </div>
              {verifyResult && selected.receiptId === verifyResult.receiptId && (
                <p className="pt-3 text-[13px] font-bold" aria-live="polite">
                  {verifyResult.text}
                </p>
              )}
              <p className="pt-3 text-[12px] font-bold text-[var(--dim)]">
                Integralność ≠ prawdziwość treści: graf dowodzi, że zapis nie został podmieniony po
                zapieczętowaniu gate'em człowieka.
              </p>
            </div>
          )}
        </>
      )}

      {data && tab === "workflows" && (
        <div className="grid gap-3 pt-4 sm:grid-cols-2">
          {data.workflows.map((w: Workflow) => (
            <div
              key={w.id}
              className="rounded-[28px] px-5 py-4"
              style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
            >
              <div className="flex items-start gap-2">
                <p className="min-w-0 flex-1 font-extrabold break-words">{w.name}</p>
                <StatusChip status={w.status} />
              </div>
              <p className="pt-1.5 text-[13px] font-semibold break-words text-[var(--dim)]">{w.detail}</p>
              <div className="flex flex-wrap items-center gap-1.5 pt-3">
                {w.steps.map((s, i) => (
                  <span key={`${s.label}-${i}`} className="flex items-center gap-1.5">
                    <span
                      className="rounded-full px-2.5 py-1 text-[11px] font-extrabold"
                      style={{
                        color: STATUS_COLOR[s.status] ?? "var(--dim)",
                        border: `1px solid ${STATUS_COLOR[s.status] ?? "var(--border)"}`,
                        background: `color-mix(in srgb, ${STATUS_COLOR[s.status] ?? "var(--dim)"} 12%, var(--surface))`,
                      }}
                    >
                      {s.label}
                    </span>
                    {i < w.steps.length - 1 && <ChevronRight size={13} className="text-[var(--dim)]" />}
                  </span>
                ))}
              </div>
              <p className="pt-3 text-[12px] font-bold text-[var(--dim)]">Bramka: {w.gate}</p>
              {w.dependsOn.length > 0 && (
                <p className="pt-0.5 text-[12px] font-bold text-[var(--dim)]">
                  Zależności: {w.dependsOn.join(" · ")}
                </p>
              )}
              {w.lastAt && (
                <p className="pt-0.5 text-[12px] font-bold text-[var(--dim)]">
                  Ostatnie zdarzenie: {fmtAt(w.lastAt)}
                </p>
              )}
              <button
                type="button"
                aria-label={`Otwórz workflow ${w.name}`}
                onClick={() => go(WORKFLOW_TARGET[w.id] ?? "home")}
                className="mt-3 flex items-center gap-1 rounded-full px-4 py-2 text-[13px] font-extrabold"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
              >
                Otwórz moduł <ChevronRight size={15} />
              </button>
            </div>
          ))}
          <p className="px-2 text-center text-[12px] font-bold text-[var(--dim)] sm:col-span-2">
            Statusy liczone server-side z prawdziwego stanu modułów w chwili odczytu (
            {fmtAt(data.generatedAt)}). WORKING dopiero po dowodzie — reszta GATED / UNKNOWN / FAIL.
          </p>
        </div>
      )}

      {queue.length > 0 && tab !== "replay" && (
        <button
          type="button"
          aria-label="Wróć do kolejki wiadomości w Replay"
          onClick={() => setTab("replay")}
          className="mx-auto mt-4 flex items-center gap-2 rounded-full px-4 py-3 font-extrabold"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
        >
          <MessageSquare size={18} /> Kolejka {queue.length} <X size={14} className="hidden" />
        </button>
      )}
    </div>
  );
}
