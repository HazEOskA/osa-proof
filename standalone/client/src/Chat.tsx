// Czat z agentem użytkownika — część OSA Proof, nie osobna przestrzeń.
// Agent ma dowolną nazwę i połączenie z Settings → Agent (wbudowany model /
// własny endpoint / webhook); status połączenia widoczny w nagłówku.
// Układ ze screenshotów: lista wątków z maskotką agenta i „teraz”, Thought, zielone
// pigułki kroków, pasek Working..., pole Message. Tło: postać w kapturze
// bez twarzy. Odpowiedź można zapieczętować jako receipt (gate człowieka) —
// czat i łańcuch dowodowy żyją w jednej bazie.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import {
  ArrowLeft,
  ArrowUp,
  AudioLines,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Folder,
  Globe,
  ListFilter,
  MessageSquareText,
  Mic,
  MoreHorizontal,
  Pencil,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Trash2,
  Users,
  X,
  XCircle,
} from "lucide-react";
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import hoodedBg from "./assets/hooded-bg.webp";
import { Mascot, type MascotState } from "./Mascot";
import { LoadingIndicator, type Settings } from "./LookFeel";
import { agentStatusColor, agentStatusLabel, connectionShortLabel } from "./AgentSettings";
import { buildTrace, classifyIntent, type DetailLevel } from "./harness";
import { RichBlocks } from "./RichBlocks";
import { clearPendingConnect, readPendingConnect, type PendingConnect } from "./connectAgent";

const FIELDS = actionFields<typeof Actions>();

type Conv = ApiResponse<typeof api, "listConversations">["conversations"][number];
type Msg = ApiResponse<typeof api, "getConversation">["messages"][number];

function CircleBtn({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-white/10 bg-[#101024]/85 text-white backdrop-blur active:bg-[#1c1c3d]"
    >
      {children}
    </button>
  );
}

function timeLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  if (now.getTime() - d.getTime() < 5 * 60_000) return "teraz";
  if (d.toDateString() === now.toDateString())
    return d.toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString("pl-PL", { day: "numeric", month: "short" });
}

/* Ustawienia czatu (Settings → Chat, sekcja In New Chats) — domyślne
   globalne, nadpisywalne per wątek w menu czatu. */
type ChatPrefs = {
  toolCalls: boolean;
  thinking: boolean;
  fold: boolean;
  linkPreviews: boolean;
  memoryUpdates: boolean;
};

const URL_RE = /https?:\/\/[^\s<>"')\]]+/g;
function extractUrls(text: string): string[] {
  return [...new Set(text.match(URL_RE) ?? [])].slice(0, 4);
}

/* --- markdown-lite: **bold**, `code`, linki, listy, nagłówki --- */
function inline(
  text: string,
  keyBase: string,
  onOpenLink?: (url: string) => void,
): ReactNode[] {
  const parts = text
    .split(/(\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s<>"')\]]+)/g)
    .filter(Boolean);
  return parts.map((p, i) => {
    if (p.startsWith("**"))
      return (
        <strong key={`${keyBase}-${i}`} className="font-black">
          {p.slice(2, -2)}
        </strong>
      );
    if (p.startsWith("`"))
      return (
        <code
          key={`${keyBase}-${i}`}
          className="rounded bg-white/12 px-1.5 py-0.5 font-mono text-[0.85em] font-semibold"
        >
          {p.slice(1, -1)}
        </code>
      );
    if (/^https?:\/\//.test(p))
      return (
        <a
          key={`${keyBase}-${i}`}
          href={p}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Otwórz link: ${p}`}
          onClick={(e) => {
            if (onOpenLink) {
              e.preventDefault();
              onOpenLink(p);
            }
          }}
          className="font-extrabold break-all underline decoration-2 underline-offset-2"
          style={{ color: "var(--accent)" }}
        >
          {p}
        </a>
      );
    return <span key={`${keyBase}-${i}`}>{p}</span>;
  });
}
function RichText({
  text,
  onOpenLink,
}: {
  text: string;
  onOpenLink?: (url: string) => void;
}) {
  const lines = text.split("\n");
  return (
    <div className="space-y-1.5">
      {lines.map((line, i) => {
        const t = line.trim();
        if (!t) return <div key={i} className="h-1.5" />;
        if (/^#{1,3}\s/.test(t))
          return (
            <p key={i} className="pt-1 text-[1.05em] font-black">
              {inline(t.replace(/^#{1,3}\s/, ""), `h${i}`, onOpenLink)}
            </p>
          );
        if (/^[-*]\s/.test(t))
          return (
            <p key={i} className="-indent-3 pl-4">
              • {inline(t.replace(/^[-*]\s/, ""), `l${i}`, onOpenLink)}
            </p>
          );
        if (/^\d+[.)]\s/.test(t))
          return (
            <p key={i} className="-indent-3 pl-4">
              {inline(t, `n${i}`, onOpenLink)}
            </p>
          );
        return <p key={i}>{inline(line, `p${i}`, onOpenLink)}</p>;
      })}
    </div>
  );
}

/** Karty podglądu linków (Link previews): domena + ścieżka z samego URL-a,
 * bez pobierania strony — klik otwiera link wedle ustawienia Links. */
function LinkPreviews({
  text,
  onOpenLink,
}: {
  text: string;
  onOpenLink: (url: string) => void;
}) {
  const urls = extractUrls(text);
  if (urls.length === 0) return null;
  return (
    <div className="mt-2 space-y-2">
      {urls.map((url) => {
        let host = url;
        let path = "";
        try {
          const u = new URL(url);
          host = u.hostname;
          path = `${u.pathname}${u.search}` === "/" ? "" : `${u.pathname}${u.search}`;
        } catch {
          /* zostaje surowy URL */
        }
        return (
          <button
            key={url}
            type="button"
            aria-label={`Podgląd linku: ${host}${path}`}
            onClick={() => onOpenLink(url)}
            className="flex w-full items-center gap-3 rounded-[20px] border border-white/10 bg-[#101024]/90 px-4 py-3 text-left backdrop-blur"
          >
            <span
              aria-hidden
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white"
              style={{ background: "var(--accent)" }}
            >
              <Globe size={19} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-extrabold text-white">{host}</span>
              <span className="block truncate text-[13px] font-bold text-white/50">
                {path || url}
              </span>
            </span>
            <ExternalLink size={17} className="shrink-0 text-white/45" aria-hidden />
          </button>
        );
      })}
    </div>
  );
}

// Answer Harness: kroki prawdziwe (zapis/kontekst/generowanie/zapis),
// intencja i trasa klasyfikowane z promptu — zero fabrykowanego CoT.
const STEPS = ["Zapis wiadomości", "Kontekst wątku + łańcuch + repo + portfel Devnet", "Generowanie odpowiedzi", "Zapis odpowiedzi"];

function WorkingBar({
  failed,
  onRetry,
  expanded,
  setExpanded,
  indicator,
  agentName,
  mascotState,
  activity,
  showToolCalls,
}: {
  failed: boolean;
  onRetry: () => void;
  expanded: boolean;
  setExpanded: (v: boolean) => void;
  indicator: number;
  agentName: string;
  mascotState: MascotState;
  activity: string;
  showToolCalls: boolean;
}) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (failed) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [failed]);
  const doneCount = failed ? 2 : elapsed < 1 ? 1 : 2;
  return (
    <div className="working-bar mx-3 mb-2 overflow-hidden rounded-[26px] border border-white/8 bg-[#160d0c]/95 backdrop-blur">
      <button
        type="button"
        aria-label={expanded ? "Zwiń kroki pracy" : "Rozwiń kroki pracy"}
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center gap-3 px-4 py-3 text-left"
      >
        <Mascot size={52} state={failed ? "error" : mascotState} label={`Maskotka agenta ${agentName}`} />
        {!failed && <LoadingIndicator variant={indicator} size={36} />}
        <span className="flex-1 text-[17px] font-extrabold text-white">{failed ? "Failed" : activity}</span>
        <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-sm font-extrabold text-white/85">
          {doneCount}/4
        </span>
        <ChevronDown size={20} className={`text-white/70 transition-transform ${expanded ? "rotate-180" : ""}`} />
      </button>
      {expanded && (showToolCalls || failed) && (
        <div className="space-y-3 px-4 pb-4">
          {showToolCalls && STEPS.map((s, i) => {
            const state =
              failed && i === 2 ? "failed" : i < doneCount ? "done" : i === doneCount ? "running" : "waiting";
            return (
              <div key={s} className="flex items-start gap-3">
                {state === "done" ? (
                  <CheckCircle2 size={22} className="mt-0.5 shrink-0 text-[#2ee06f]" />
                ) : state === "failed" ? (
                  <XCircle size={22} className="mt-0.5 shrink-0 text-[#ff4d4d]" />
                ) : (
                  <span aria-hidden className="mt-0.5 shrink-0" style={{ opacity: state === "waiting" ? 0.3 : 1 }}>
                    <LoadingIndicator variant={indicator} size={22} />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[16px] font-extrabold text-white">{s}</p>
                  <p className="text-sm font-bold text-white/55">
                    {state === "done" ? "Done" : state === "failed" ? "Failed" : state === "running" ? "Running" : "Waiting"}
                  </p>
                </div>
                <ChevronRight size={18} className="mt-1 shrink-0 text-white/40" />
              </div>
            );
          })}
          {failed && (
            <button
              type="button"
              onClick={onRetry}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-[color-mix(in_srgb,var(--accent)_55%,black)] py-2.5 font-extrabold text-white"
            >
              <RotateCcw size={18} /> Ponów odpowiedź
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function AssistantMsg({
  m,
  prompt,
  detailLevel,
  onCopy,
  onSeal,
  sealing,
  connectionText,
  prefs,
  chatStyle,
  stream,
  onOpenLink,
}: {
  m: Msg;
  prompt: string;
  detailLevel: DetailLevel;
  onCopy: (t: string) => void;
  onSeal: (m: Msg) => void;
  sealing: boolean;
  connectionText: string;
  prefs: ChatPrefs;
  chatStyle: Settings["chatStyle"];
  stream: boolean;
  onOpenLink: (url: string) => void;
}) {
  // Fold finished turns: zwinięte Thought + pigułka; off = rozwinięte.
  const [thoughtOpen, setThoughtOpen] = useState(!prefs.fold);
  const [pillOpen, setPillOpen] = useState(!prefs.fold);
  const secs = m.durationMs != null ? Math.max(1, Math.round(m.durationMs / 1000)) : null;
  // Stream replies: odpowiedź z serwera odsłaniana stopniowo po odebraniu.
  const [revealed, setRevealed] = useState(stream ? 0 : m.content.length);
  useEffect(() => {
    if (!stream || revealed >= m.content.length) return;
    const step = Math.max(2, Math.ceil(m.content.length / 90));
    const t = setInterval(
      () => setRevealed((r) => Math.min(m.content.length, r + step)),
      24,
    );
    return () => clearInterval(t);
  }, [stream, revealed, m.content.length]);
  const streaming = stream && revealed < m.content.length;
  const shown = streaming ? m.content.slice(0, revealed) : m.content;
  return (
    <div className="max-w-[92%]">
      {prefs.thinking && m.thought && (
        <div className="mb-2 px-1">
          <button
            type="button"
            aria-label={thoughtOpen ? "Zwiń Thought" : "Rozwiń Thought"}
            onClick={() => setThoughtOpen(!thoughtOpen)}
            className="flex items-center gap-1.5 font-extrabold text-white"
          >
            Reasoning summary providera{" "}
            <ChevronRight
              size={18}
              className={`text-white/60 transition-transform ${thoughtOpen ? "rotate-90" : ""}`}
            />
          </button>
          <p
            className={`mt-1 text-[15px] leading-snug font-bold text-white/60 italic ${thoughtOpen ? "" : "line-clamp-2"}`}
          >
            {m.thought}
          </p>
        </div>
      )}
      {chatStyle === "bubbles" ? (
        <div className="rounded-[26px] bg-[#232323]/95 px-5 py-4 text-[17px] leading-snug font-bold text-[#f5f2ea] shadow-lg">
          <RichText text={shown} onOpenLink={onOpenLink} />
          {streaming && <span aria-hidden className="mascot-dot">▍</span>}
        </div>
      ) : (
        <div className="px-1 py-1 text-[17px] leading-snug font-bold text-white">
          <RichText text={shown} onOpenLink={onOpenLink} />
          {streaming && <span aria-hidden className="mascot-dot">▍</span>}
        </div>
      )}
      {!streaming && prefs.linkPreviews && (
        <LinkPreviews text={m.content} onOpenLink={onOpenLink} />
      )}
      {!streaming && <RichBlocks prompt={prompt} answer={m.content} messageId={m.id} />}
      {!streaming && prefs.memoryUpdates && m.contextCount != null && (
        <p className="mt-2 flex items-center gap-1.5 px-1 text-[13px] font-bold text-white/45">
          <Brain size={15} aria-hidden /> Memory updated · wątek i kontekst zapisane
          server-side (kontekst: {m.contextCount})
        </p>
      )}
      {prefs.toolCalls && (
      <>
      <button
        type="button"
        aria-label={pillOpen ? "Zwiń szczegóły odpowiedzi" : "Rozwiń szczegóły odpowiedzi"}
        onClick={() => setPillOpen(!pillOpen)}
        className="mt-2 flex w-full items-center gap-2.5 rounded-full border border-[#2ee06f]/25 bg-[#123d24]/90 px-4 py-2.5 text-left backdrop-blur"
      >
        <CheckCircle2 size={22} className="shrink-0 text-[#2ee06f]" />
        <span className="min-w-0 flex-1 truncate text-[15px] font-extrabold text-white/90">
          Odpowiedź{secs ? ` · ${secs} s` : ""}
          {m.contextCount ? ` · kontekst ${m.contextCount}` : ""}
        </span>
        <ChevronDown size={18} className={`shrink-0 text-white/60 transition-transform ${pillOpen ? "rotate-180" : ""}`} />
      </button>
      {pillOpen && (
        <div className="mt-2 space-y-1.5 rounded-[22px] bg-[#101024]/90 px-4 py-3 backdrop-blur">
          {buildTrace({
            prompt, agentName: m.agentName ?? "agent", connection: connectionText,
            durationMs: m.durationMs, contextCount: m.contextCount,
            thought: m.thought, detailLevel, finishedAt: m.createdAt,
          }).map((step) => (
            <p key={step.id} className="flex items-start gap-2 text-sm font-bold text-white/75">
              <CheckCircle2 size={16} className={step.status === "done" ? "mt-0.5 shrink-0 text-[#2ee06f]" : "mt-0.5 shrink-0 text-[#FF9F0A]"} />
              <span>{step.label}: {step.detail}
                <span className="block text-[11px] font-semibold text-white/40">
                  {step.status} · źródło: {step.source}{step.at ? ` · ${new Date(step.at).toLocaleTimeString("pl-PL")}` : ""}
                </span>
              </span>
            </p>
          ))}
          <p className="pt-1 text-[13px] font-semibold text-white/45">
            Answer Harness: tylko prawdziwe kroki; reasoning summary tylko od providera i oznaczone. Poziom szczegółowości: Ustawienia globalne → Harness.
          </p>
        </div>
      )}
      </>
      )}
      <div className="mt-1.5 flex items-center gap-4 px-2">
        <button type="button" aria-label="Kopiuj odpowiedź" onClick={() => onCopy(m.content)} className="p-1 text-white/55">
          <Copy size={18} />
        </button>
        <button
          type="button"
          aria-label="Zapieczętuj odpowiedź jako receipt (gate człowieka)"
          disabled={sealing}
          onClick={() => onSeal(m)}
          className="flex items-center gap-1.5 rounded-full border border-white/15 bg-[#14142e]/85 px-3 py-1.5 text-[13px] font-extrabold text-white/85 backdrop-blur disabled:opacity-40"
        >
          <Receipt size={16} /> {sealing ? "Pieczętuję…" : "Zapieczętuj jako receipt"}
        </button>
      </div>
    </div>
  );
}

const SUGGESTIONS = [
  "Jaki jest stan łańcucha, repo i portfela Devnet? Tylko fakty, CLAIM ≠ PROOF.",
  "Kim jesteś i co umiesz w tym czacie? Bez lania wody.",
  "Rozpisz TARGET / SCOPE / ACTION dla: ",
  "Audyt READ_ONLY tego pomysłu: ",
];
const TEMPLATES = [
  { label: "Szablon TARGET / SCOPE / ACTION", text: "TARGET: \nSCOPE: \nACTION: \n→ AWAITING APPROVAL" },
  {
    label: "Audyt READ_ONLY",
    text: "Audyt READ_ONLY: najpierw fakty z dowodem, potem hipotezy, na końcu rekomendacja. Temat: ",
  },
  { label: "Wniosek max 3 zdania", text: "WNIOSEK max 3 zdania, bez przepisywania pytania: " },
];

export function ChatScreen({
  agentName,
  fleet,
  settings,
  dark,
  textZoom,
  onExit,
  onAgent,
  onOpenReceipt,
  bottomNav,
  homeModeSwitch,
  forceCoffee,
}: {
  agentName: string;
  fleet: ApiResponse<typeof api, "getState">["fleet"];
  settings: Settings;
  dark: boolean;
  textZoom: number;
  onExit: () => void;
  onAgent: () => void;
  onOpenReceipt: (id: number) => void;
  bottomNav?: ReactNode;
  homeModeSwitch?: ReactNode;
  forceCoffee?: boolean;
}) {
  const qc = useQueryClient();
  const [view, setView] = useState<"list" | "chat">("list");
  const [convId, setConvId] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [threadsOpen, setThreadsOpen] = useState(false);
  const [onlyAnswered, setOnlyAnswered] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [workingOpen, setWorkingOpen] = useState(true);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<{ text: string; receiptId?: number } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [sealingId, setSealingId] = useState<number | null>(null);
  // Settings → Chat: nadpisania per wątek (In New Chats), podgląd linku
  // w agencie, stream nowej odpowiedzi, Live voice.
  const [overrides, setOverrides] = useState<Partial<ChatPrefs>>({});
  const [linkViewer, setLinkViewer] = useState<string | null>(null);
  const [streamAfterId, setStreamAfterId] = useState<number | null>(null);
  const [liveListening, setLiveListening] = useState(false);
  // v35: pending „Polecenie dla agenta” z Podpinek → karta Gate 0.
  const [pendingConnect, setPendingConnect] = useState<PendingConnect | null>(null);
  const [gateBusy, setGateBusy] = useState(false);
  const [gateResult, setGateResult] = useState<ApiResponse<typeof api, "connectGateAgentApprove"> | null>(null);
  const [gateShownSteps, setGateShownSteps] = useState(0);
  useEffect(() => {
    const pending = readPendingConnect();
    if (pending) {
      setPendingConnect(pending);
      setDraft(pending.command);
      setConvId(null);
      setView("chat");
    }
    // tylko przy wejściu do czatu z karty Podpinki
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!gateResult) return;
    setGateShownSteps(0);
    const t = setInterval(() => {
      setGateShownSteps((n) => {
        if (n >= gateResult.steps.length) {
          clearInterval(t);
          return n;
        }
        return n + 1;
      });
    }, 650);
    return () => clearInterval(t);
  }, [gateResult]);
  async function decideConnectGate(approve: boolean) {
    if (!pendingConnect || gateBusy) return;
    setGateBusy(true);
    try {
      const r = approve
        ? await api.connectGateAgentApprove({ gateId: pendingConnect.gateId, gateApproved: true })
        : await api.connectGateAgentReject({ gateId: pendingConnect.gateId, gateApproved: true });
      setGateResult(r);
      setPendingConnect(null);
      clearPendingConnect();
      void qc.invalidateQueries({ queryKey: ["connectGate"] });
      void qc.invalidateQueries({ queryKey: ["dockerSandbox"] });
      void qc.invalidateQueries({ queryKey: ["state"] });
    } catch (e) {
      setNotice({ text: `UNKNOWN: Gate 0 padła (${e instanceof Error ? e.message : String(e)}). Nic nie wykonano.` });
    } finally {
      setGateBusy(false);
    }
  }
  const recRef = useRef<{ stop: () => void } | null>(null);
  // Harness detail + limit z ustawień globalnych (jedyne źródło prawdy).
  const globalQ = useQuery({ queryKey: ["globalSettings"], queryFn: () => api.getGlobalSettings({}) });
  const usageQ = useQuery({ queryKey: ["usageLimit"], queryFn: () => api.getUsageLimit({}) });
  const harnessDetail: DetailLevel = globalQ.data?.settings.harness.detailLevel ?? "full";
  const prefs: ChatPrefs = {
    toolCalls: overrides.toolCalls ?? settings.chatShowToolCalls,
    thinking: overrides.thinking ?? settings.chatShowThinking,
    fold: overrides.fold ?? settings.chatFoldFinishedTurns,
    linkPreviews: overrides.linkPreviews ?? settings.chatLinkPreviews,
    memoryUpdates: overrides.memoryUpdates ?? settings.chatMemoryUpdates,
  };
  function prefsKey(id: number | null) {
    return `osa-proof-chat-prefs-${id ?? "new"}`;
  }
  function loadOverrides(id: number | null): Partial<ChatPrefs> {
    try {
      const raw = localStorage.getItem(prefsKey(id));
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const out: Partial<ChatPrefs> = {};
      for (const k of ["toolCalls", "thinking", "fold", "linkPreviews", "memoryUpdates"] as const)
        if (typeof parsed[k] === "boolean") out[k] = parsed[k] as boolean;
      return out;
    } catch {
      return {};
    }
  }
  function updateOverride(key: keyof ChatPrefs, value: boolean) {
    const next = { ...overrides, [key]: value };
    setOverrides(next);
    try {
      localStorage.setItem(prefsKey(convId), JSON.stringify(next));
    } catch {
      /* nadpisanie działa w tej sesji, zapis lokalny niedostępny */
    }
  }
  function openLink(url: string) {
    if (settings.chatOpenLinksInAgent) setLinkViewer(url);
    else window.open(url, "_blank", "noopener,noreferrer");
  }
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const convs = useQuery({ queryKey: ["conversations"], queryFn: () => api.listConversations({}) });
  const thread = useQuery({
    queryKey: ["thread", convId],
    queryFn: () => api.getConversation({ conversationId: convId as number }),
    enabled: convId != null && view === "chat",
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["conversations"] });
    void qc.invalidateQueries({ queryKey: ["thread"] });
    void qc.invalidateQueries({ queryKey: ["state"] });
  };

  const setActive = useMutation({
    mutationFn: (id: number) => api.setActiveAgent({ id }),
    onSuccess: (r) => {
      setNotice({ text: `Aktywny agent: ${r.name}. Nowe wątki pójdą do niego; istniejące zostają przy swoim.` });
      invalidate();
    },
    onError: () => setNotice({ text: "Nie udało się przełączyć aktywnego agenta." }),
  });
  const send = useMutation({
    mutationFn: (text: string) =>
      api.sendMessage({ conversationId: convId, text, agentId: fleet.activeAgentId }),
    onSuccess: (r) => {
      if (convId == null && Object.keys(overrides).length > 0) {
        try {
          localStorage.setItem(prefsKey(r.conversationId), JSON.stringify(overrides));
        } catch {
          /* jak wyżej */
        }
      }
      setConvId(r.conversationId);
      setFailed(!r.ok);
      if (r.error) setNotice({ text: r.error });
      invalidate();
    },
    onError: () => {
      setFailed(true);
      setNotice({ text: "Wysyłka padła. Sprawdź połączenie i spróbuj ponownie." });
    },
  });
  const retry = useMutation({
    mutationFn: () => api.retryLast({ conversationId: convId as number }),
    onSuccess: (r) => {
      setFailed(!r.ok);
      setNotice(r.error ? { text: r.error } : null);
      invalidate();
    },
    onError: () => setNotice({ text: "Ponowienie padło. Spróbuj za chwilę." }),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.deleteConversation({ conversationId: id }),
    onSuccess: (_r, id) => {
      setConfirmDelete(null);
      if (convId === id) {
        setConvId(null);
        setView("list");
      }
      invalidate();
    },
    onError: () => setNotice({ text: "Nie udało się usunąć wątku." }),
  });
  const seal = useMutation({
    mutationFn: (m: Msg) =>
      api.createReceipt({
        title: `Czat: ${(thread.data?.title ?? agentName).slice(0, 100)}`,
        intent: `Odpowiedź agenta ${thread.data?.agentName ?? m.agentName ?? agentName} zapieczętowana gate'em człowieka w czacie OSA Proof`,
        agentName: thread.data?.agentName ?? m.agentName ?? agentName,
        payloadText: JSON.stringify({
          source: "osa-proof-chat",
          agent: thread.data?.agentName ?? m.agentName ?? agentName,
          connection: settings.agentConnection,
          conversationId: convId,
          messageId: m.id,
          thought: m.thought,
          reply: m.content,
        }),
        gateApproved: true,
      }),
    onSuccess: ({ receipt }) => {
      setNotice({
        text: `Receipt #${receipt.id} zapieczętowany. Hash ${receipt.receiptHash.slice(0, 10)}…`,
        receiptId: receipt.id,
      });
      invalidate();
    },
    onError: (e) =>
      setNotice({ text: e instanceof Error ? e.message : "Pieczętowanie padło. Spróbuj jeszcze raz." }),
    onSettled: () => setSealingId(null),
  });

  const busy = send.isPending || retry.isPending;
  const messages = thread.data?.messages ?? [];
  // Czynność maskotki z prawdziwej roboty czatu: najpierw planowanie
  // odpowiedzi (Thought), potem analiza/generowanie; pieczęć = analiza.
  const [busyMs, setBusyMs] = useState(0);
  useEffect(() => {
    if (!busy) {
      setBusyMs(0);
      return;
    }
    const start = Date.now();
    const t = setInterval(() => setBusyMs(Date.now() - start), 400);
    return () => clearInterval(t);
  }, [busy]);
  const chatActivity: { state: MascotState; label: string } = seal.isPending
    ? { state: "analyzing", label: "Pieczętuję odpowiedź…" }
    : busy && busyMs < 2200
      ? { state: "planning", label: "Planuję odpowiedź…" }
      : busy
        ? { state: "analyzing", label: "Analizuję i generuję odpowiedź…" }
        : { state: "idle", label: "" };

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, busy, view]);

  function openChat(id: number | null) {
    setConvId(id);
    setOverrides(loadOverrides(id));
    setStreamAfterId(null);
    setLinkViewer(null);
    setView("chat");
    setFailed(false);
    setMenuOpen(false);
    setThreadsOpen(false);
  }
  function submit(textRaw?: string) {
    const text = (textRaw ?? draft).trim();
    if (!text || busy) return;
    const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
    setStreamAfterId(settings.chatStreamReplies ? (lastAssistant?.id ?? 0) : null);
    setDraft("");
    setFailed(false);
    setWorkingOpen(true);
    if (settings.chatDismissKeyboard) inputRef.current?.blur();
    if (view === "list") { setConvId(null); setView("chat"); setThreadsOpen(false); }
    send.mutate(text);
  }
  function copyText(t: string) {
    void navigator.clipboard?.writeText(t).then(
      () => setNotice({ text: "Skopiowane." }),
      () => setNotice({ text: "Kopiowanie niedostępne w tej przeglądarce." }),
    );
  }
  function dictate() {
    // Dictation → OSA: brak endpointu transkrypcji server-side, mówimy
    // wprost zamiast udawać (Settings → Chat → Dictation).
    if (settings.chatDictation === "osa") {
      setNotice({
        text: `Dyktowanie przez ${agentName} nie jest podpięte (brak endpointu transkrypcji server-side). Przełącz Dictation na „On this phone" w Settings → Chat albo pisz z klawiatury.`,
      });
      return;
    }
    if (liveListening) {
      recRef.current?.stop();
      setLiveListening(false);
      return;
    }
    type RecResult = ArrayLike<{ transcript: string }> & { isFinal?: boolean };
    const w = window as unknown as {
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        continuous: boolean;
        onresult:
          | ((e: { resultIndex: number; results: ArrayLike<RecResult> }) => void)
          | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    if (!w.webkitSpeechRecognition) {
      setNotice({ text: "Dyktowanie niedostępne w tej przeglądarce — pisz z klawiatury." });
      return;
    }
    const live = settings.chatCollapsedVoiceButton === "live-voice";
    const rec = new w.webkitSpeechRecognition();
    recRef.current = rec;
    rec.lang = "pl-PL";
    rec.interimResults = live;
    rec.continuous = live;
    let base = draft ? `${draft} ` : "";
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const t = r?.[0]?.transcript ?? "";
        if (!t) continue;
        if (r?.isFinal) base = `${base}${t.trim()} `;
        else interim += t;
      }
      setDraft(`${base}${interim}`.trimStart());
    };
    rec.onerror = () => {
      setLiveListening(false);
      setNotice({ text: "Dyktowanie padło — spróbuj jeszcze raz." });
    };
    rec.onend = () => setLiveListening(false);
    setLiveListening(live);
    setNotice({
      text: live
        ? "Live voice: słucham na żywo, słowa wpadają do pola. Dotknij mikrofon jeszcze raz, żeby skończyć."
        : "Słucham… mów po polsku.",
    });
    rec.start();
  }

  const threadAgentName = thread.data?.agentName ?? null;
  const fleetSelector = (compact: boolean) => (
    <div className="px-4 pt-3">
      <p className="px-1 pb-2 text-[13px] font-extrabold tracking-wide text-white/50 uppercase">
        Fleet · aktywny agent
      </p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Aktywny agent fleet">
        {fleet.agents.map((a) => (
          <button
            key={a.id}
            type="button"
            role="radio"
            aria-checked={a.active}
            aria-label={`Aktywny agent: ${a.name} (${connectionShortLabel(a.connection)}, ${agentStatusLabel(a.status)})`}
            disabled={setActive.isPending}
            onClick={() => {
              if (!a.active) setActive.mutate(a.id);
            }}
            className={`flex items-center gap-2 rounded-full border px-3.5 ${compact ? "py-1.5" : "py-2"} text-sm font-extrabold backdrop-blur disabled:opacity-50 ${
              a.active
                ? "border-transparent text-white"
                : "border-white/15 bg-[#14142e]/85 text-white/75"
            }`}
            style={a.active ? { background: "var(--accent)" } : undefined}
          >
            <span
              aria-hidden
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ background: agentStatusColor(a.status) }}
            />
            {a.name}
            <span className="text-[11px] font-bold opacity-75">{connectionShortLabel(a.connection)}</span>
          </button>
        ))}
      </div>
    </div>
  );

  const list = (convs.data?.conversations ?? []).filter(
    (c: Conv) =>
      (!onlyAnswered || c.messageCount > 1) &&
      (!search.trim() || `${c.title} ${c.preview}`.toLowerCase().includes(search.trim().toLowerCase())),
  );

  const layoutVariant = settings.layoutVariant ?? "muse-dock";
  const premiumLayout = layoutVariant === "osa-premium" && !forceCoffee;
  const pulpitLayout = layoutVariant === "android-pulpit";
  const waveform = (color: string) => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill={color} aria-hidden>
      <rect x="2.6" y="9" width="2.6" height="6" rx="1.3" />
      <rect x="6.8" y="6" width="2.6" height="12" rx="1.3" />
      <rect x="11" y="3.5" width="2.6" height="17" rx="1.3" />
      <rect x="15.2" y="6.5" width="2.6" height="11" rx="1.3" />
      <rect x="19.4" y="9.5" width="2.6" height="5" rx="1.3" />
    </svg>
  );
  const attachPanel = attachOpen ? (
    <div className="mx-3 mb-2 overflow-hidden rounded-[24px] border border-white/10 bg-[#262626]/97 backdrop-blur">
      {TEMPLATES.map((t) => (
        <button
          key={t.label}
          type="button"
          aria-label={`Wstaw: ${t.label}`}
          onClick={() => {
            setDraft((d) => (d ? `${d}\n${t.text}` : t.text));
            setAttachOpen(false);
            inputRef.current?.focus();
          }}
          className="flex w-full items-center gap-3 border-b border-white/6 px-5 py-3.5 text-left font-extrabold last:border-0"
        >
          <MessageSquareText size={20} className="text-[#2ee06f]" /> {t.label}
        </button>
      ))}
    </div>
  ) : null;
  const usageBanner = usageQ.data && usageQ.data.limit > 0 ? (
    <div className="mx-3 mb-2 rounded-[22px] border border-white/10 bg-[#101024]/90 px-4 py-2.5 backdrop-blur" role="status">
      <p className="text-[13px] font-extrabold text-white/90">
        Limit: {usageQ.data.used}/{usageQ.data.limit} odpowiedzi w miesiącu
        {usageQ.data.remaining != null ? ` · zostało ${usageQ.data.remaining}` : ""} · {usageQ.data.status}
      </p>
      <p className="text-[11px] font-semibold text-white/50">
        {usageQ.data.detail} · źródło: {usageQ.data.source} · akt. {new Date(usageQ.data.updatedAt).toLocaleTimeString("pl-PL")}
        {usageQ.data.status === "LIMIT" ? " · Upgrade: GATED (zero płatności bez osobnej zgody)" : ""}
      </p>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full" style={{
          width: `${Math.min(100, (usageQ.data.used / usageQ.data.limit) * 100)}%`,
          background: usageQ.data.status === "LIMIT" ? "#FF453A" : usageQ.data.status === "WARNING" ? "#FF9F0A" : "#2ee06f",
        }} />
      </div>
    </div>
  ) : null;
  const composer = (
    <div className="osa-composer px-3 pb-safe">
      <form
        aria-label="Composer czatu"
        className="mb-3 flex items-end gap-2"
        style={
          premiumLayout
            ? { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 30, padding: "6px 6px 6px 8px" }
            : pulpitLayout
              ? { background: dark ? "#333336" : "#E9E9EC", border: `1px solid ${dark ? "#48484A" : "#D8D8DC"}`, borderRadius: 32, padding: 8, boxShadow: "0 4px 18px rgba(0,0,0,.35)" }
              : { background: dark ? "#262626" : "#FFFFFF", border: `1px solid ${dark ? "#333333" : "#E5E0D8"}`, borderRadius: 32, padding: 8 }
        }
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <button
          type="button"
          aria-label="Wstaw szablon wiadomości"
          onClick={() => setAttachOpen(!attachOpen)}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
          style={
            premiumLayout
              ? { color: "var(--text)" }
              : pulpitLayout
                ? { background: dark ? "#48484A" : "#FFFFFF", color: dark ? "#FFFFFF" : "#1C1C1E" }
                : { background: dark ? "#333333" : "#F0EBE3", color: dark ? "#FFFFFF" : "#1F1E1D" }
          }
        >
          <Plus size={premiumLayout ? 26 : 20} strokeWidth={1.6} />
        </button>
        <textarea
          {...FIELDS.sendMessage.text}
          ref={inputRef}
          aria-label={`Wiadomość do ${agentName}`}
          value={draft}
          rows={1}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Ask Osman"
          className={`max-h-32 min-h-11 flex-1 resize-none bg-transparent px-1 py-2.5 text-[16px] outline-none ${premiumLayout ? "font-bold text-white placeholder:text-white/40" : pulpitLayout ? "font-normal placeholder:text-[#AEAEB2]" : "font-normal placeholder:text-[#999999]"}`}
          style={{ color: pulpitLayout && dark ? "#FFFFFF" : undefined }}
        />
        <button
          type="button"
          aria-label="Dyktuj wiadomość (mikrofon)"
          onClick={dictate}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
          style={
            premiumLayout
              ? { background: "var(--surface-2)", color: "var(--text)" }
              : pulpitLayout
                ? { color: dark ? "#D1D1D6" : "#636366" }
                : { color: "#999999" }
          }
        >
          <Mic size={20} strokeWidth={1.6} />
        </button>
        {draft.trim() ? (
          <button
            type="submit"
            aria-label="Wyślij wiadomość"
            disabled={busy}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full disabled:opacity-40"
            style={
{ background: "#FFFFFF", color: "#000000" }
            }
          >
            <ArrowUp size={24} strokeWidth={2} />
          </button>
        ) : (
          <button
            type="button"
            aria-label={
              settings.chatCollapsedVoiceButton === "live-voice"
                ? liveListening
                  ? "Zatrzymaj Live voice"
                  : "Live voice — dyktowanie na żywo"
                : "Dyktuj wiadomość (Voice message)"
            }
            aria-pressed={liveListening}
            onClick={dictate}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${liveListening ? "mascot-badge" : ""}`}
            style={
{ background: "#FFFFFF", color: "#000000" }
            }
          >
            {premiumLayout ? (
              settings.chatCollapsedVoiceButton === "live-voice" ? <AudioLines size={22} /> : <Mic size={22} />
            ) : (
              waveform("#000000")
            )}
          </button>
        )}
      </form>
    </div>
  );
  const threadsContent = (
    <>

              {convs.isPending && (<div className="flex flex-col items-center pt-10"><LoadingIndicator variant={settings.loadingIndicator} size={48} /><p className="pt-3 font-bold text-white/60">Ładuję wątki…</p></div>)}
              {convs.error && (
                <p className="pt-10 text-center font-bold text-[#ff8a8a]">Nie udało się wczytać wątków.</p>
              )}
              {!convs.isPending && list.length === 0 && (
                <div className="flex flex-col items-center pt-16 text-center">
                  <Mascot
                    size={204}
                    state="idle"
                    interactive
                    label={`Maskotka agenta ${agentName} przy komputerze`}
                  />
                  <h1 className="mt-5 text-[26px] font-black tracking-wide">{agentName}</h1>
                  <p className="mt-2 max-w-[320px] font-bold text-white/60">
                    {search || onlyAnswered
                      ? "Nic tu nie ma pod ten filtr."
                      : `Czat w OSA Proof. ${agentName} (${connectionShortLabel(settings.agentConnection)} · ${agentStatusLabel(settings.agentStatus)}) widzi łańcuch z pełnymi hashami, repo na żywo i portfel Devnet; odpowiedź zapieczętujesz jako receipt.`}
                  </p>
                  <button
                    type="button"
                    onClick={() => openChat(null)}
                    className="mt-6 rounded-full bg-white px-6 py-3 font-black text-[#0a0a1c]"
                  >
                    Zacznij rozmowę
                  </button>
                </div>
              )}
              <div className="space-y-1">
                {list.map((c) => (
                  <div key={c.id} className="flex items-start gap-3 rounded-[24px] px-2 py-3 active:bg-white/5">
                    <button
                      type="button"
                      aria-label={`Otwórz wątek: ${c.title}`}
                      onClick={() => openChat(c.id)}
                      className="flex min-w-0 flex-1 items-start gap-3 text-left"
                    >
                      <Mascot size={52} state="idle" label={`Maskotka agenta ${agentName}`} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-[17px] font-black tracking-wide">{c.agentName ?? fleet.agents[0]?.name ?? agentName}</span>
                          <span className="flex shrink-0 items-center gap-1.5 text-[15px] font-extrabold text-white/75">
                            <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-[#e33]" />
                            {timeLabel(c.updatedAt)}
                          </span>
                        </span>
                        {settings.showMessagePreview && (
                          <span className="mt-0.5 block truncate text-[15px] font-bold text-white/55">{c.preview}</span>
                        )}
                        <span className="block truncate text-[13px] font-bold text-white/35">
                          {c.title} · {c.messageCount} wiad.
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Usuń wątek: ${c.title}`}
                      onClick={() => setConfirmDelete(c.id)}
                      className="mt-2 shrink-0 p-1.5 text-white/35"
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                ))}
              </div>
                </>
  );

  const chatBg = dark ? (premiumLayout ? "#05050f" : pulpitLayout ? "#141218" : "#191919") : pulpitLayout ? "#FEF7FF" : "#f2f2f7";

  return (
    <div
      className={`relative mx-auto flex w-full max-w-xl flex-col overflow-hidden ${dark ? "text-white" : "chat-light text-[#14141f]"}`}
      style={{ background: chatBg, height: `calc(100dvh / ${textZoom})`, zoom: textZoom } as CSSProperties}
    >
      <SafeAreaTopScrim backgroundColor={chatBg} />
      {premiumLayout && settings.backgroundArtwork && (
        <img
          src={hoodedBg}
          alt=""
          aria-hidden
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[50%_78%] opacity-70"
        />
      )}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background: dark
            ? premiumLayout
              ? "linear-gradient(180deg, rgba(5,5,15,.88) 0%, rgba(5,5,15,.45) 34%, rgba(5,5,15,.35) 62%, rgba(5,5,15,.82) 100%)"
              : "transparent"
            : settings.backgroundArtwork
              ? "linear-gradient(180deg, rgba(242,242,247,.92) 0%, rgba(242,242,247,.55) 34%, rgba(242,242,247,.45) 62%, rgba(242,242,247,.9) 100%)"
              : "transparent",
        }}
      />

      <div className="relative z-10 flex min-h-0 flex-1 flex-col">
        {view === "list" && (premiumLayout ? (
          <>
            <header className="flex items-center justify-between px-4 pt-2">
              <CircleBtn label="Wróć do OSA Proof" onClick={onExit}>
                <ArrowLeft size={22} />
              </CircleBtn>
              <div className="flex gap-3">
                <CircleBtn
                  label={onlyAnswered ? "Pokaż wszystkie wątki" : "Filtr: tylko wątki z odpowiedzią"}
                  onClick={() => setOnlyAnswered(!onlyAnswered)}
                >
                  <ListFilter size={22} className={onlyAnswered ? "text-[#2ee06f]" : ""} />
                </CircleBtn>
                <CircleBtn label="Szukaj w wątkach" onClick={() => setSearchOpen(!searchOpen)}>
                  <Search size={22} />
                </CircleBtn>
                <CircleBtn label="Nowy czat" onClick={() => openChat(null)}>
                  <Plus size={22} />
                </CircleBtn>
              </div>
            </header>
            {homeModeSwitch && <div className="px-4 pt-3">{homeModeSwitch}</div>}
            {searchOpen && (
              <div className="px-4 pt-3">
                <input
                  aria-label="Szukaj w wątkach"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Szukaj w wątkach…"
                  autoFocus
                  className="w-full rounded-full border border-white/10 bg-[#101024]/90 px-5 py-3 font-bold text-white outline-none placeholder:text-white/40"
                />
              </div>
            )}
            {fleetSelector(false)}
            <main className="min-h-0 flex-1 overflow-y-auto px-4 pt-5 pb-28">
              {threadsContent}

              {(pendingConnect || gateResult) && (
                <div className="rounded-[26px] border border-violet-400/40 bg-[#171733]/95 p-5 shadow-lg" role="dialog" aria-label="Gate 0 podpinki">
                  <div className="text-[12px] font-black tracking-widest text-violet-300">GATE 0 · PODPINKA</div>
                  {pendingConnect && (
                    <>
                      <p className="mt-2 text-[19px] font-black">{pendingConnect.question}</p>
                      <p className="mt-2 rounded-2xl bg-black/30 p-3 text-[15px] font-bold text-white/80">{pendingConnect.command}</p>
                      <p className="mt-2 text-sm font-bold text-white/55">
                        Polecenie jest też wpisane w polu wiadomości i skopiowane ludzkim językiem — bez surowego JSON.
                        Bez Twojego „Zatwierdzam” agent nic nie wykona. Bramka ważna do{" "}
                        {new Date(pendingConnect.expiresAt).toLocaleTimeString("pl-PL")}.
                      </p>
                      <div className="mt-4 flex gap-3">
                        <button type="button" disabled={gateBusy}
                          onClick={() => void decideConnectGate(true)}
                          className="flex-1 rounded-full bg-emerald-500 py-3.5 font-black text-black disabled:opacity-50">
                          {gateBusy ? "Wykonuję krok po kroku…" : "Zatwierdzam"}
                        </button>
                        <button type="button" disabled={gateBusy}
                          onClick={() => void decideConnectGate(false)}
                          className="flex-1 rounded-full bg-white/10 py-3.5 font-black disabled:opacity-50">
                          Odrzucam
                        </button>
                      </div>
                    </>
                  )}
                  {gateResult && (
                    <>
                      <p className="mt-2 text-[19px] font-black">
                        {gateResult.cardName}: {gateResult.statusPl}
                      </p>
                      <div className="mt-3 space-y-2">
                        {gateResult.steps.slice(0, gateShownSteps).map((st, i) => (
                          <div key={i} className="rounded-2xl bg-black/30 p-3 text-[15px]">
                            <b>{i + 1}. {st.label}</b>{" "}
                            <span className={st.status === "DONE" || st.status === "CONNECTED" ? "text-emerald-300" : "text-amber-300"}>
                              {st.status === "CONNECTED" ? "POŁĄCZONE" : st.status}
                            </span>
                            <div className="mt-1 font-bold text-white/70">{st.detail}</div>
                            <div className="mt-1 text-xs font-bold text-white/40">{new Date(st.at).toLocaleString("pl-PL")}</div>
                          </div>
                        ))}
                        {gateShownSteps < gateResult.steps.length && (
                          <p className="text-sm font-bold text-white/55">Agent wykonuje kolejny krok…</p>
                        )}
                      </div>
                      {gateShownSteps >= gateResult.steps.length && (
                        <p className="mt-3 text-sm font-bold text-white/60">
                          {gateResult.detail} Receipt podpinki #{gateResult.receiptHash.slice(0, 16)}
                          {gateResult.keyFingerprint ? ` · klucz Ed25519 ${gateResult.keyFingerprint}` : ""} ·{" "}
                          {new Date(gateResult.at).toLocaleString("pl-PL")}
                        </p>
                      )}
                      <button type="button" onClick={() => setGateResult(null)}
                        className="mt-4 w-full rounded-full bg-white/10 py-3 font-black">
                        Zamknij kartę Gate 0
                      </button>
                    </>
                  )}
                </div>
              )}
            </main>
          </>
        ) : (
          <>
            <header className="flex items-center justify-between px-4 pt-2">
              <CircleBtn label="Wróć do OSA Proof" onClick={onExit}>
                <ArrowLeft size={22} />
              </CircleBtn>
              <div className="flex gap-3">
                <CircleBtn label="Wątki i fleet" onClick={() => setThreadsOpen(true)}>
                  <ListFilter size={22} />
                </CircleBtn>
                <CircleBtn
                  label="Szukaj w wątkach"
                  onClick={() => {
                    setSearchOpen(true);
                    setThreadsOpen(true);
                  }}
                >
                  <Search size={22} />
                </CircleBtn>
              </div>
            </header>
            {homeModeSwitch && <div className="px-4 pt-3">{homeModeSwitch}</div>}
            <h1
              className="px-6 pt-[12vh] text-center text-[26px] leading-tight font-medium"
              style={
                pulpitLayout
                  ? { fontFamily: "system-ui, Roboto, sans-serif", color: dark ? "#FFFFFF" : "#1C1C1E" }
                  : { fontFamily: 'Georgia, "Times New Roman", serif', color: dark ? "#F5F5F0" : "#1F1E1D" }
              }
            >
              Coffee and OSA time?
            </h1>
            <div className="min-h-0 flex-1" />
            {attachPanel}
            {usageBanner}
            {composer}
            {threadsOpen && (
              <div
                className="absolute inset-0 z-30 flex flex-col"
                role="dialog"
                aria-label="Wątki i fleet"
                style={{ background: chatBg }}
              >
                <header className="flex items-center justify-between px-4 pt-2">
                  <CircleBtn label="Zamknij wątki" onClick={() => setThreadsOpen(false)}>
                    <X size={22} />
                  </CircleBtn>
                  <p className="text-[17px] font-extrabold">Wątki</p>
                  <div className="flex gap-3">
                    <CircleBtn
                      label={onlyAnswered ? "Pokaż wszystkie wątki" : "Filtr: tylko wątki z odpowiedzią"}
                      onClick={() => setOnlyAnswered(!onlyAnswered)}
                    >
                      <ListFilter size={22} className={onlyAnswered ? "text-[#2ee06f]" : ""} />
                    </CircleBtn>
                    <CircleBtn label="Szukaj w wątkach" onClick={() => setSearchOpen(!searchOpen)}>
                      <Search size={22} />
                    </CircleBtn>
                  </div>
                </header>
                {searchOpen && (
                  <div className="px-4 pt-3">
                    <input
                      aria-label="Szukaj w wątkach"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Szukaj w wątkach…"
                      autoFocus
                      className="w-full rounded-full border border-white/10 bg-[#262626] px-5 py-3 font-bold text-white outline-none placeholder:text-[#999999]"
                    />
                  </div>
                )}
                {fleetSelector(false)}
                <main className="min-h-0 flex-1 overflow-y-auto px-4 pt-5 pb-10">{threadsContent}</main>
              </div>
            )}
          </>
        ))}

        {view === "chat" && (
          <>
            <header className="flex items-center gap-3 px-4 pt-2">
              <CircleBtn label="Wróć do listy czatów" onClick={() => setView("list")}>
                <ArrowLeft size={22} />
              </CircleBtn>
              <button
                type="button"
                aria-label={`Profil agenta ${agentName}`}
                onClick={onAgent}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <Mascot size={52} state={busy || seal.isPending ? chatActivity.state : failed ? "error" : "idle"} label={`Maskotka agenta ${agentName}`} />
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-black tracking-tight">
                    {convId != null && threadAgentName ? threadAgentName : agentName}
                    {settings.chatActivityEmoji && (busy || seal.isPending || failed) && (
                      <span aria-hidden className="pl-1.5">
                        {failed && !busy && !seal.isPending
                          ? "⚠️"
                          : chatActivity.state === "planning"
                            ? "🧠"
                            : chatActivity.state === "verifying"
                              ? "✅"
                              : chatActivity.state === "searching"
                                ? "🔎"
                                : "🔍"}
                      </span>
                    )}
                  </span>
                  {settings.chatWorkspaceLocation ? (
                    <span className="flex items-center gap-1 truncate text-[12px] leading-tight font-extrabold text-white/50">
                      <Folder size={12} aria-hidden /> OSA Proof
                    </span>
                  ) : convId != null && thread.data?.title ? (
                    <span className="block truncate text-[12px] leading-tight font-extrabold text-white/50">
                      {thread.data.title}
                    </span>
                  ) : null}
                  <span className="flex items-start gap-1.5 text-[12px] leading-tight font-extrabold text-white/60">
                    <span
                      aria-hidden
                      className="mt-1 h-2 w-2 shrink-0 rounded-full"
                      style={{ background: agentStatusColor(settings.agentStatus) }}
                    />
                    <span>
                      {busy || seal.isPending
                        ? chatActivity.label
                        : `${connectionShortLabel(settings.agentConnection)} · ${agentStatusLabel(settings.agentStatus)}`}
                    </span>
                  </span>
                </span>
              </button>
              <CircleBtn label="Menu czatu" onClick={() => setMenuOpen(!menuOpen)}>
                <MoreHorizontal size={22} />
              </CircleBtn>
            </header>
            {convId == null ? (
              fleetSelector(true)
            ) : threadAgentName ? (
              <p className="px-5 pt-2 text-[13px] font-extrabold text-white/50">
                Wątek przypisany do agenta {threadAgentName} · aktywny we fleet: {agentName}
              </p>
            ) : null}
            {menuOpen && (
              <div className="mx-4 mt-2 overflow-hidden rounded-[24px] border border-white/10 bg-[#14142e]/97 backdrop-blur">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onAgent();
                  }}
                  className="flex w-full items-center gap-3 px-5 py-3.5 text-left font-extrabold"
                >
                  <Users size={20} /> Profil agenta {agentName}
                </button>
                <button
                  type="button"
                  onClick={() => openChat(null)}
                  className="flex w-full items-center gap-3 border-t border-white/8 px-5 py-3.5 text-left font-extrabold"
                >
                  <Plus size={20} /> Nowy wątek
                </button>
                {convId != null && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setConfirmDelete(convId);
                    }}
                    className="flex w-full items-center gap-3 border-t border-white/8 px-5 py-3.5 text-left font-extrabold text-[#ff8a8a]"
                  >
                    <Trash2 size={20} /> Usuń ten wątek
                  </button>
                )}
                <div className="border-t border-white/8 px-5 py-3.5">
                  <p className="text-[13px] font-extrabold tracking-wide text-white/50 uppercase">
                    Ustawienia tego czatu
                  </p>
                  <p className="pt-0.5 text-[13px] font-bold text-white/45">
                    Domyślne z Settings → Chat. Zmiana tu trzyma się tego wątku.
                  </p>
                  <div className="space-y-2.5 pt-3">
                    {(
                      [
                        ["toolCalls", "Tool calls"],
                        ["thinking", "Thinking"],
                        ["fold", "Fold finished turns"],
                        ["linkPreviews", "Link previews"],
                        ["memoryUpdates", "Memory updates"],
                      ] as [keyof ChatPrefs, string][]
                    ).map(([key, label]) => (
                      <div key={key} className="flex items-center gap-3">
                        <span className="flex-1 text-[15px] font-extrabold">{label}</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={prefs[key]}
                          aria-label={`Ten czat: ${label}`}
                          onClick={() => updateOverride(key, !prefs[key])}
                          className="relative h-8 w-14 shrink-0 rounded-full transition-colors"
                          style={{ background: prefs[key] ? "var(--accent)" : "rgba(255,255,255,.18)" }}
                        >
                          <span
                            className="absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all"
                            style={{ left: prefs[key] ? 26 : 4 }}
                          />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <main ref={scrollRef} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5">
              {convId != null && thread.isPending && (
                <p className="pt-8 text-center font-bold text-white/60">Ładuję rozmowę…</p>
              )}
              {messages.length === 0 && !busy && !pendingConnect && !gateResult && (
                <div className="pt-6">
                  <div className="flex flex-col items-center text-center">
                    <Mascot
                      size={196}
                      state="idle"
                      interactive
                      label={`Maskotka agenta ${agentName} przy komputerze`}
                    />
                    <h1 className="mt-4 text-[24px] font-black tracking-wide">{agentName}</h1>
                    <p className="mt-1.5 max-w-[340px] font-bold text-white/60">
                      Twój agent w OSA Proof ({connectionShortLabel(settings.agentConnection)} ·{" "}
                      {agentStatusLabel(settings.agentStatus)}). Widzę łańcuch z pełnymi hashami, repo i portfel
                      Devnet, CLAIM ≠ PROOF. Dawaj temat.
                    </p>
                  </div>
                  <div className="mt-7 space-y-2.5">
                    {SUGGESTIONS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        aria-label={`Podpowiedź: ${s}`}
                        onClick={() => {
                          if (s.endsWith(": ")) {
                            setDraft(s);
                            inputRef.current?.focus();
                          } else submit(s);
                        }}
                        className="w-full rounded-full border border-white/10 bg-[#14142e]/85 px-5 py-3 text-left text-[15px] font-extrabold text-white/85 backdrop-blur active:bg-[#1e1e42]"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {messages.map((m) =>
                m.role === "user" ? (
                  <div key={m.id} className="flex flex-col items-end">
                    <div className="max-w-[90%] rounded-[26px] bg-[color-mix(in_srgb,var(--accent)_42%,black)] px-5 py-4 text-[17px] leading-snug font-bold text-[#fdf3ec] shadow-lg">
                      <RichText text={m.content} onOpenLink={openLink} />
                    </div>
                    {prefs.linkPreviews && extractUrls(m.content).length > 0 && (
                      <div className="w-full max-w-[90%]">
                        <LinkPreviews text={m.content} onOpenLink={openLink} />
                      </div>
                    )}
                    <div className="mt-1.5 flex gap-4 px-2">
                      <button
                        type="button"
                        aria-label="Kopiuj wiadomość"
                        onClick={() => copyText(m.content)}
                        className="p-1 text-white/55"
                      >
                        <Copy size={18} />
                      </button>
                      <button
                        type="button"
                        aria-label="Edytuj i wyślij ponownie"
                        onClick={() => {
                          setDraft(m.content);
                          inputRef.current?.focus();
                        }}
                        className="p-1 text-white/55"
                      >
                        <Pencil size={18} />
                      </button>
                    </div>
                  </div>
                ) : (
                  <AssistantMsg
                    key={`${m.id}-${prefs.fold ? "fold" : "open"}`}
                    prompt={[...messages].slice(0, messages.indexOf(m)).reverse().find((x) => x.role === "user")?.content ?? ""}
                    detailLevel={harnessDetail}
                    connectionText={`${connectionShortLabel(settings.agentConnection)} · ${agentStatusLabel(settings.agentStatus)}`}
                    prefs={prefs}
                    chatStyle={settings.chatStyle}
                    stream={
                      streamAfterId != null &&
                      m.id > streamAfterId &&
                      m.id === [...messages].reverse().find((x) => x.role === "assistant")?.id
                    }
                    onOpenLink={openLink}
                    m={m}
                    onCopy={copyText}
                    sealing={sealingId === m.id}
                    onSeal={(msg) => {
                      setSealingId(msg.id);
                      seal.mutate(msg);
                    }}
                  />
                ),
              )}
              {send.isPending && send.variables && (
                <div className="flex flex-col items-end">
                  <div className="max-w-[90%] rounded-[26px] bg-[color-mix(in_srgb,var(--accent)_42%,black)] px-5 py-4 text-[17px] leading-snug font-bold text-[#fdf3ec] shadow-lg">
                    <RichText text={send.variables} onOpenLink={openLink} />
                  </div>
                </div>
              )}
            </main>

            {(busy || failed || seal.isPending) && (
              <WorkingBar
                agentName={agentName}
                indicator={settings.loadingIndicator}
                mascotState={chatActivity.state}
                activity={chatActivity.label}
                failed={failed && !busy && !seal.isPending}
                expanded={workingOpen}
                setExpanded={setWorkingOpen}
                showToolCalls={prefs.toolCalls}
                onRetry={() => {
                  if (convId != null) {
                    const lastAssistant = [...messages]
                      .reverse()
                      .find((m) => m.role === "assistant");
                    setStreamAfterId(
                      settings.chatStreamReplies ? (lastAssistant?.id ?? 0) : null,
                    );
                    retry.mutate();
                  }
                }}
              />
            )}
            {attachPanel}
            {usageBanner}
            {composer}
          </>
        )}
      </div>

      {bottomNav && (
        <div aria-hidden className="shrink-0 pb-safe">
          <div className="h-[70px]" />
        </div>
      )}
      {bottomNav}

      {linkViewer && (
        <div
          className="absolute inset-0 z-40 flex flex-col bg-[#05050f]"
          role="dialog"
          aria-label={`Link w ${agentName} Agent: ${linkViewer}`}
        >
          <div className="flex items-center gap-3 px-4 pt-3 pb-2">
            <button
              type="button"
              aria-label="Zamknij podgląd linku"
              onClick={() => setLinkViewer(null)}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/10 bg-[#101024] text-white"
            >
              <ArrowLeft size={20} />
            </button>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-extrabold text-white">
                {(() => {
                  try {
                    return new URL(linkViewer).hostname;
                  } catch {
                    return linkViewer;
                  }
                })()}
              </span>
              <span className="block truncate text-[12px] font-bold text-white/50">
                {linkViewer}
              </span>
            </span>
            <a
              href={linkViewer}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Otwórz link w przeglądarce"
              className="flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-extrabold text-white"
              style={{ background: "var(--accent)" }}
            >
              <ExternalLink size={16} /> Przeglądarka
            </a>
          </div>
          <iframe
            title={`Podgląd strony ${linkViewer}`}
            src={linkViewer}
            sandbox="allow-scripts allow-popups"
            className="min-h-0 flex-1 border-0 bg-white"
          />
          <p className="px-4 py-2 text-[13px] font-bold text-white/50">
            Link otwarty w {agentName} Agent. Jeśli strona blokuje osadzanie, użyj przycisku
            Przeglądarka.
          </p>
        </div>
      )}
      {confirmDelete != null && (
        <div
          className="absolute inset-0 z-30 flex items-end bg-black/60 p-4"
          role="dialog"
          aria-label="Potwierdź usunięcie wątku"
        >
          <div className="w-full rounded-[28px] bg-[#171733] p-5">
            <p className="text-[18px] font-black">Usunąć ten wątek?</p>
            <p className="mt-1 font-bold text-white/60">
              Wiadomości znikną bezpowrotnie. Receipti zapieczętowane z czatu zostają w łańcuchu.
            </p>
            <div className="mt-5 flex gap-3">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="flex-1 rounded-full bg-white/10 py-3 font-black"
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={() => del.mutate(confirmDelete)}
                disabled={del.isPending}
                className="flex-1 rounded-full bg-[#8c1d12] py-3 font-black disabled:opacity-50"
              >
                Usuń
              </button>
            </div>
          </div>
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="absolute inset-x-4 bottom-44 z-30 flex items-start gap-2 rounded-[22px] border border-white/12 bg-[#14142e]/97 px-4 py-3 font-bold backdrop-blur"
        >
          <span className="flex-1">{notice.text}</span>
          {notice.receiptId != null && (
            <button
              type="button"
              onClick={() => onOpenReceipt(notice.receiptId as number)}
              className="shrink-0 rounded-full px-3 py-1 text-sm font-extrabold text-white" style={{ background: "var(--accent)" }}
            >
              Zobacz receipt
            </button>
          )}
          <button
            type="button"
            aria-label="Zamknij komunikat"
            onClick={() => setNotice(null)}
            className="p-0.5 text-white/60"
          >
            <X size={18} />
          </button>
        </div>
      )}
    </div>
  );
}
