// Pulpit główny v44 (P0 audytu 1:1): nagłówek ⚙/🔔/View-ikona,
// maskotka 168px ze stanami z prawdziwej roboty + linia statusu,
// sheet Potwierdzenia/Ruchy z decyzjami W SHEECIE, czat główny
// (ostatnie 12 dymków + composer w miejscu), SOUL/MEMORY jak
// przestrzeń, czaty poboczne max 8, siatka 5 kolumn × 32 moduły
// (dev) / wiersze z podpowiedziami (samouczek), import stanu przy
// pustej bazie. CLAIM ≠ PROOF.
import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Anchor, Bell, BookOpen, ChevronRight, Code, Code2, Cpu, FileText,
  GraduationCap, LayoutGrid, Lightbulb, Map, MessageSquare, Network,
  Newspaper, Pin, Plug, Plus, Puzzle, Receipt, RotateCcw, Send,
  Settings, ShieldCheck, Sparkles, Terminal, Users, X, Beer, Globe,
  Layers, FlaskConical, ScrollText, BellRing, Smile, Home, MonitorSmartphone,
  Repeat, Boxes,
} from "lucide-react";
import { api, type ApiResponse } from "./api";
import { Mascot, type MascotState } from "./Mascot";
import { ImportStatePanel } from "./ImportState";

type Desktop = ApiResponse<typeof api, "getMainDesktop">;
type Confirmation = Desktop["confirmations"][number];

type Mod = { label: string; view: string; icon: ReactNode; dev?: boolean; hint: string };
// Kolejność i skład siatki: audyt 1:1 §1 (32 moduły, 5 kolumn).
export const DESKTOP_MODULES: Mod[] = [
  { label: "Czaty", view: "chat", icon: <MessageSquare size={24} />, hint: "Wszystkie wątki z agentem" },
  { label: "Code", view: "code", icon: <Code size={24} />, dev: true, hint: "Repo, PR-y i zadania kodowe" },
  { label: "Guardian", view: "guardianTab", icon: <ShieldCheck size={24} />, hint: "Przewodnik i samouczek systemu" },
  { label: "Karczma", view: "tavern", icon: <Beer size={24} />, hint: "8 pomieszczeń live control" },
  { label: "Zakon", view: "order", icon: <Users size={24} />, hint: "11 postaci i szablony agentów" },
  { label: "Fleet", view: "fleet", icon: <Boxes size={24} />, hint: "Model-mesh: agenci i aktywny" },
  { label: "CLI", view: "cli", icon: <Terminal size={24} />, dev: true, hint: "CLI Agent OSATECH" },
  { label: "IDE+SDK", view: "idesdk", icon: <Code2 size={24} />, dev: true, hint: "SDK S1 / IDE I1 / CLI, jeden klik" },
  { label: "Network", view: "networkgate", icon: <Network size={24} />, dev: true, hint: "Network Gate: bramka agentów" },
  { label: "Sieć", view: "garage", icon: <Globe size={24} />, hint: "Sieć agentów i garaż" },
  { label: "Skills", view: "skills", icon: <Sparkles size={24} />, dev: true, hint: "Skill Engine S01–S25" },
  { label: "Widgety", view: "widgets", icon: <LayoutGrid size={24} />, hint: "Widgety na pulpit Androida" },
  { label: "Loops", view: "codespace", icon: <Repeat size={24} />, hint: "Workspace Loops i Context" },
  { label: "Podpinki", view: "connect", icon: <Plug size={24} />, hint: "Jeden klik i agent podpina" },
  { label: "Sandbox", view: "sandbox", icon: <FlaskConical size={24} />, dev: true, hint: "Sandbox: sesje i exec z receiptem" },
  { label: "Integracje", view: "integrations", icon: <Puzzle size={24} />, dev: true, hint: "Biblioteka integracji i MCP" },
  { label: "MCP", view: "mcp", icon: <Cpu size={24} />, dev: true, hint: "NeurOSA przez MCP" },
  { label: "Receipti", view: "receipts", icon: <Receipt size={24} />, hint: "Dowody Ed25519 w łańcuchu" },
  { label: "Anchory", view: "anchors", icon: <Anchor size={24} />, hint: "Kotwice Solana Devnet" },
  { label: "Replay", view: "replay", icon: <RotateCcw size={24} />, dev: true, hint: "Replay misji i graf dowodów" },
  { label: "Kontrakt", view: "contract", icon: <ScrollText size={24} />, dev: true, hint: "Rejestr kontraktu v0" },
  { label: "Aktualności", view: "feed", icon: <Newspaper size={24} />, hint: "Prawdziwe zdarzenia, nie newsy" },
  { label: "Pomysły", view: "ideas", icon: <Lightbulb size={24} />, hint: "Pomysły za bramką człowieka" },
  { label: "Alerty", view: "notifications", icon: <BellRing size={24} />, hint: "Powiadomienia i kanały" },
  { label: "Maskotka", view: "mascot", icon: <Smile size={24} />, hint: "Studio maskotki i galeria" },
  { label: "Agent", view: "agent", icon: <Users size={24} />, hint: "Hub Agent: moduły agenta" },
  { label: "Przestrzenie", view: "hub", icon: <Layers size={24} />, dev: true, hint: "Hub przestrzeni i modułów" },
  { label: "Pulpit D", view: "pulpit", icon: <MonitorSmartphone size={24} />, dev: true, hint: "Launcher w stylu Androida" },
  { label: "Mapa", view: "gate", icon: <Map size={24} />, dev: true, hint: "Mapa funkcji i bramka statusów" },
  { label: "Hub testowy", view: "testhub", icon: <ShieldCheck size={24} />, dev: true, hint: "Czerwone światło testów" },
  { label: "Parity v41", view: "soon-parity", icon: <BookOpen size={24} />, dev: true, hint: "Parytet nazw akcji przestrzeni" },
  { label: "Ustawienia", view: "settings", icon: <Settings size={24} />, hint: "Wszystko w jednym miejscu" },
];

export function MainDesktopScreen({ agentName, go, onOpenChat, mascotState, mascotActivity }: {
  agentName: string;
  go: (v: string) => void;
  onOpenChat: (conversationId: number | null) => void;
  mascotState?: MascotState;
  mascotActivity?: string;
}) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["mainDesktop"], queryFn: () => api.getMainDesktop({}) });
  const [sheet, setSheet] = useState<null | "confirm" | "moves">(null);
  const [edit, setEdit] = useState<null | "soul" | "memory">(null);
  const [draft, setDraft] = useState("");
  const [composer, setComposer] = useState("");
  const [notice, setNotice] = useState("");
  const [importDismissed, setImportDismissed] = useState(
    () => typeof localStorage !== "undefined"
      && localStorage.getItem("osa-v44-import-dismissed") === "1",
  );
  const inv = () => {
    void qc.invalidateQueries({ queryKey: ["mainDesktop"] });
    void qc.invalidateQueries({ queryKey: ["conversations"] });
    void qc.invalidateQueries({ queryKey: ["state"] });
  };
  const setView = useMutation({
    mutationFn: (mode: "tutorial" | "dev") => api.setViewMode({ mode }),
    onSuccess: inv,
  });
  const saveSoulMemory = useMutation({
    mutationFn: () => api.updateSoulMemory({
      [edit!]: draft, gateApproved: true,
    } as never),
    onSuccess: () => { setEdit(null); inv(); },
    onError: (e) => setNotice(e instanceof Error ? e.message : String(e)),
  });
  const pin = useMutation({
    mutationFn: (id: number | null) => api.pinMainConversation({ conversationId: id, gateApproved: true }),
    onSuccess: inv,
  });
  const newThread = useMutation({
    mutationFn: () => api.createConversation({}),
    onSuccess: (r) => { inv(); onOpenChat(r.conversationId); },
    onError: (e) => setNotice(e instanceof Error ? e.message : String(e)),
  });
  const sendMain = useMutation({
    mutationFn: (text: string) => api.sendMessage({
      conversationId: q.data?.mainConversationId ?? null, text,
    }),
    onSuccess: (r) => {
      setComposer("");
      if (r.error) setNotice(r.error);
      inv();
      void qc.invalidateQueries({ queryKey: ["thread"] });
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : String(e)),
  });
  // Decyzja w sheecie: ta sama akcja modułu, co w jego ekranie —
  // sheet nie jest osobną bramką ani skrótem bez dowodu.
  const decide = useMutation({
    mutationFn: async ({ c, approve }: { c: Confirmation; approve: boolean }) => {
      if (c.kind === "pomysł")
        return api.ideasUpdate({
          id: Number(c.refId), status: approve ? "in_progress" : "rejected",
          gateApproved: true,
        });
      if (c.kind === "Network Gate")
        return api.ngDecideProposal({
          proposalId: c.refId, decision: approve ? "approve" : "reject",
          gateApproved: true,
        });
      if (c.kind === "podpinka")
        return approve
          ? api.connectGateAgentApprove({ gateId: c.refId, gateApproved: true })
          : api.connectGateAgentReject({ gateId: c.refId, gateApproved: true });
      if (c.kind === "skill")
        return approve
          ? api.approveskillexecution({
              sessionId: c.refId, verifierId: c.verifierId ?? "", gateApproved: true,
            })
          : api.rejectskillexecution({
              sessionId: c.refId, verifierId: c.verifierId ?? "", gateApproved: true,
            });
      throw new Error(`Nieznany rodzaj potwierdzenia: ${c.kind}`);
    },
    onSuccess: (_r, { c, approve }) => {
      setNotice(`${approve ? "Zatwierdzono" : "Odrzucono"}: ${c.title}`);
      inv();
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : String(e)),
  });

  const d = q.data;
  const tutorial = d?.viewMode === "tutorial";
  const main = d?.conversations.find((c) => c.id === d.mainConversationId)
    ?? d?.conversations[0];
  const side = (d?.conversations ?? []).filter((c) => c.id !== main?.id);
  const pending = d?.confirmations.length ?? 0;
  const statusLine = !d ? "Ładuję stan pulpitu…"
    : pending > 0 ? `Czeka na Ciebie: ${pending} potwierdzeń`
    : `Łańcuch: ${d.chainCount} receiptów · integralność ${d.chainIntegrity ? "PASS" : "FAIL"}`;

  return (
    <div className="mx-auto w-full max-w-2xl px-1 pb-28 pt-2">
      {/* Nagłówek: ⚙ Ustawienia / 🔔 Powiadomienia z badge / View ikona */}
      <div className="flex items-center justify-between">
        <button type="button" aria-label="⚙ Ustawienia" onClick={() => go("settings")}
          className="grid h-11 w-11 place-items-center rounded-full text-lg"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
          <span aria-hidden>⚙</span>
        </button>
        <div className="flex items-center gap-2">
          <span className="relative">
            <button type="button"
              aria-label={`🔔 Powiadomienia${d?.notificationsUnread ? `, nieprzeczytanych ${d.notificationsUnread}` : ""}`}
              onClick={() => go("notifications")}
              className="grid h-11 w-11 place-items-center rounded-full"
              style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
              <Bell size={20} />
            </button>
            {(d?.notificationsUnread ?? 0) > 0 && (
              <span aria-hidden
                className="absolute -right-1 -top-1 grid h-6 min-w-6 place-items-center rounded-full bg-red-500 px-1 text-[11px] font-black text-white">
                {d!.notificationsUnread > 99 ? "99+" : d!.notificationsUnread}
              </span>
            )}
          </span>
          <button type="button"
            aria-label={tutorial ? "View: samouczek — przełącz na dev" : "View: dev — przełącz na samouczek"}
            onClick={() => setView.mutate(tutorial ? "dev" : "tutorial")}
            className="grid h-11 w-11 place-items-center rounded-full"
            style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
            {tutorial ? <GraduationCap size={20} /> : <Code2 size={20} />}
          </button>
        </div>
      </div>

      {/* Maskotka 168px, stany z prawdziwej roboty, klik = sheet */}
      <button type="button" aria-label="Maskotka — potwierdzenia i ruchy"
        className="relative mx-auto mt-2 block" onClick={() => setSheet("confirm")}>
        <Mascot size={168} state={mascotState ?? "idle"} activity={mascotActivity}
          label={`Maskotka agenta ${agentName}`} />
        {pending > 0 && (
          <span className="absolute -right-1 -top-1 grid h-7 min-w-7 place-items-center rounded-full bg-red-500 px-1 text-xs font-black text-white">
            {pending}
          </span>
        )}
      </button>
      <p className="text-center text-2xl font-extrabold">{agentName}</p>
      <p className="pt-0.5 text-center text-sm font-bold" style={{ color: "var(--dim)" }}>
        {statusLine}
      </p>
      {tutorial && (
        <p className="pt-1 text-center text-xs" style={{ color: "var(--dim)" }}>
          Kliknij maskotkę, żeby zobaczyć potwierdzenia i ruchy. Moduły dev
          są schowane w samouczku — ikona View u góry przełącza na dev.
        </p>
      )}
      {notice && (
        <p role="status" className="mx-auto mt-3 max-w-md rounded-2xl px-4 py-2.5 text-center text-sm font-bold"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
          {notice}
        </p>
      )}

      {/* Pierwszy start przy pustej bazie: import stanu przestrzeni */}
      {d?.isEmpty && !importDismissed && (
        <div className="mt-5">
          <ImportStatePanel compact />
          <button type="button"
            onClick={() => {
              try { localStorage.setItem("osa-v44-import-dismissed", "1"); } catch { /* sesja */ }
              setImportDismissed(true);
            }}
            className="mx-auto mt-2 block rounded-full px-4 py-2 text-sm font-bold"
            style={{ color: "var(--dim)" }}>
            Zacznij od zera (pusty stan, import później w Ustawieniach)
          </button>
        </div>
      )}

      {/* Czat główny: ostatnie 12 dymków + composer w miejscu */}
      <div className="mt-5 rounded-3xl p-4"
        style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
        <div className="flex items-center gap-2">
          <span className="flex min-w-0 flex-1 items-center gap-2 font-bold">
            <MessageSquare size={18} /> Czat główny
            {main?.pinned && <Pin size={14} className="opacity-60" />}
            {main && <span className="truncate text-sm font-semibold" style={{ color: "var(--dim)" }}>{main.title}</span>}
          </span>
          <button type="button" onClick={() => onOpenChat(main?.id ?? null)}
            className="shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold"
            style={{ borderColor: "var(--border)" }}>
            Pełny czat
          </button>
          {main?.pinned && (
            <button type="button" onClick={() => pin.mutate(null)}
              className="shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold"
              style={{ borderColor: "var(--border)" }}>
              Odepnij
            </button>
          )}
        </div>
        <button type="button" aria-label="Otwórz przypięty wątek czatu głównego"
          onClick={() => onOpenChat(main?.id ?? null)}
          className="mt-3 block w-full space-y-2 text-left">
          {(d?.mainMessages ?? []).map((m) => (
            <span key={m.id}
              className={`block max-w-[88%] rounded-[20px] px-3.5 py-2.5 text-sm font-semibold leading-snug ${
                m.role === "user" ? "ml-auto" : ""}`}
              style={m.role === "user"
                ? { background: "color-mix(in srgb, var(--accent) 42%, black)", color: "#fdf3ec" }
                : { background: "var(--surface-2)", border: "1px solid var(--border)" }}>
              {m.content.length > 280 ? `${m.content.slice(0, 280)}…` : m.content}
            </span>
          ))}
          {(d?.mainMessages.length ?? 0) === 0 && (
            <span className="block text-sm font-semibold" style={{ color: "var(--dim)" }}>
              {main ? "Wątek bez wiadomości — napisz pierwszą poniżej."
                : "Pierwsza wiadomość założy czat główny."}
            </span>
          )}
        </button>
        <form className="mt-3 flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const text = composer.trim();
            if (text && !sendMain.isPending) sendMain.mutate(text);
          }}>
          <input value={composer} onChange={(e) => setComposer(e.target.value)}
            aria-label="Napisz do OSA (czat główny na pulpicie)"
            placeholder="Napisz do OSA…"
            className="min-w-0 flex-1 rounded-full px-4 py-3 text-[15px] font-semibold outline-none"
            style={{ background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--text)" }} />
          <button type="submit" aria-label="Wyślij do czatu głównego"
            disabled={!composer.trim() || sendMain.isPending}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full disabled:opacity-40"
            style={{ background: "var(--text)", color: "var(--bg)" }}>
            <Send size={18} />
          </button>
        </form>
      </div>

      {/* SOUL / MEMORY jak przestrzeń */}
      <div className="mt-3 grid grid-cols-2 gap-3">
        {(["soul", "memory"] as const).map((k) => (
          <div key={k} className="rounded-3xl p-4"
            style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-black tracking-wide">{k.toUpperCase()}</span>
              <button type="button" aria-label={`Edytuj ${k.toUpperCase()}`}
                className="rounded-full border px-2.5 py-1 text-[11px] font-bold"
                style={{ borderColor: "var(--border)" }}
                onClick={() => { setEdit(k); setDraft(d?.[k] ?? ""); }}>
                Edytuj
              </button>
            </div>
            <p className="mt-1 line-clamp-4 text-xs font-semibold leading-relaxed"
              style={{ color: "var(--dim)" }}>
              {d?.[k]?.trim() ? d[k] : "Pusto — wpisz, kim jest agent."}
            </p>
          </div>
        ))}
      </div>

      {/* Czaty poboczne max 8, pinezka = ustaw główny */}
      <div className="mt-5 flex items-center justify-between">
        <span className="font-bold">Czaty poboczne</span>
        <button type="button" disabled={newThread.isPending}
          onClick={() => newThread.mutate()}
          className="flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-bold disabled:opacity-40"
          style={{ borderColor: "var(--border)" }}>
          <Plus size={14} /> Nowy
        </button>
      </div>
      {side.slice(0, 8).map((c) => (
        <div key={c.id} className="mt-2 flex items-center gap-2 rounded-2xl p-3"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
          <button type="button" className="min-w-0 flex-1 text-left"
            aria-label={`Otwórz wątek: ${c.title}`}
            onClick={() => onOpenChat(c.id)}>
            <span className="block truncate text-sm font-semibold">{c.title}</span>
            <span className="block truncate text-xs" style={{ color: "var(--dim)" }}>{c.preview}</span>
          </button>
          <button type="button" aria-label={`Przypnij ${c.title} jako czat główny`}
            className="rounded-full border p-2" style={{ borderColor: "var(--border)" }}
            onClick={() => pin.mutate(c.id)}>
            <Pin size={14} />
          </button>
        </div>
      ))}
      {side.length === 0 && (
        <p className="mt-2 text-xs" style={{ color: "var(--dim)" }}>Brak czatów pobocznych.</p>
      )}

      {/* Moduły: samouczek = wiersze+podpowiedzi (dev schowane),
          dev = siatka 5 kolumn, okrągła ikona 52px + 1 napis 11px */}
      {tutorial ? (
        <div className="mt-6 space-y-2">
          {DESKTOP_MODULES.filter((m) => !m.dev).map((m) => (
            <button key={m.label} type="button" aria-label={m.label}
              onClick={() => go(m.view)}
              className="flex w-full items-center gap-3 rounded-2xl p-3 text-left"
              style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
              <span className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-full"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                {m.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold">{m.label}</span>
                <span className="block truncate text-xs" style={{ color: "var(--dim)" }}>{m.hint}</span>
              </span>
              <ChevronRight size={18} className="shrink-0" style={{ color: "var(--dim)" }} />
            </button>
          ))}
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-5 gap-x-2 gap-y-4">
          {DESKTOP_MODULES.map((m) => (
            <button key={m.label} type="button" aria-label={m.label}
              className="flex flex-col items-center gap-1.5" onClick={() => go(m.view)}>
              <span className="grid h-[52px] w-[52px] place-items-center rounded-full"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                {m.icon}
              </span>
              <span className="text-center text-[11px] font-semibold leading-tight">{m.label}</span>
            </button>
          ))}
        </div>
      )}
      {d && (
        <p className="mt-5 text-center text-[10px]" style={{ color: "var(--dim)" }}>
          Źródło: {d.source} · {new Date(d.updatedAt).toLocaleString("pl-PL")}
        </p>
      )}
      {q.isError && <p className="mt-4 text-sm text-red-400">Pulpit UNKNOWN — nie udało się pobrać stanu.</p>}

      {/* Sheet Potwierdzenia/Ruchy z decyzjami w sheecie */}
      {sheet && createPortal(
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70">
          <div className="max-h-[82vh] w-full max-w-md overflow-y-auto rounded-t-3xl p-5"
            style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
            role="dialog" aria-label="Potwierdzenia i ruchy">
            <div className="flex items-center justify-between">
              <div className="flex gap-2">
                <button type="button"
                  className="rounded-full px-3 py-1.5 text-sm font-bold"
                  style={sheet === "confirm"
                    ? { background: "var(--text)", color: "var(--bg)" }
                    : { border: "1px solid var(--border)" }}
                  onClick={() => setSheet("confirm")}>Potwierdzenia · {pending}</button>
                <button type="button"
                  className="rounded-full px-3 py-1.5 text-sm font-bold"
                  style={sheet === "moves"
                    ? { background: "var(--text)", color: "var(--bg)" }
                    : { border: "1px solid var(--border)" }}
                  onClick={() => setSheet("moves")}>Ruchy</button>
              </div>
              <button type="button" aria-label="Zamknij" onClick={() => setSheet(null)}>
                <X size={20} />
              </button>
            </div>
            {sheet === "confirm" && (d?.confirmations ?? []).map((c) => (
              <div key={c.id} className="mt-3 rounded-2xl p-3"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                <div className="flex items-start gap-2">
                  <span className="flex shrink-0 flex-col gap-1">
                    {c.kind === "podpinka" && (
                      <span className="rounded-full px-2 py-0.5 text-center text-[10px] font-black"
                        style={{ border: "1px solid var(--accent)", color: "var(--accent)" }}>
                        Gate 0
                      </span>
                    )}
                    <span className="rounded-full px-2 py-0.5 text-center text-[10px] font-black"
                      style={{ border: "1px solid var(--border)", color: "var(--dim)" }}>
                      {c.chip}
                    </span>
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold">{c.title}</div>
                    {c.detail && (
                      <div className="pt-0.5 text-xs font-semibold" style={{ color: "var(--dim)" }}>{c.detail}</div>
                    )}
                    <div className="pt-1 text-[10px]" style={{ color: "var(--dim)" }}>
                      {c.source} · {new Date(c.at).toLocaleString("pl-PL")}
                    </div>
                  </div>
                </div>
                <div className="mt-2.5 flex gap-2">
                  <button type="button" disabled={decide.isPending}
                    aria-label={`Zatwierdź: ${c.title}`}
                    onClick={() => decide.mutate({ c, approve: true })}
                    className="flex-1 rounded-full bg-emerald-500 py-2 text-sm font-extrabold text-black disabled:opacity-40">
                    Zatwierdź
                  </button>
                  <button type="button" disabled={decide.isPending}
                    aria-label={`Odrzuć: ${c.title}`}
                    onClick={() => decide.mutate({ c, approve: false })}
                    className="flex-1 rounded-full py-2 text-sm font-extrabold disabled:opacity-40"
                    style={{ border: "1px solid var(--border)" }}>
                    Odrzuć
                  </button>
                  <button type="button"
                    aria-label={`Wątek: ${c.title}`}
                    onClick={() => { setSheet(null); onOpenChat(main?.id ?? null); }}
                    className="rounded-full px-3 py-2 text-sm font-extrabold"
                    style={{ border: "1px solid var(--border)" }}>
                    +Wątek
                  </button>
                </div>
              </div>
            ))}
            {sheet === "confirm" && pending === 0 && (
              <p className="mt-4 text-sm font-semibold" style={{ color: "var(--dim)" }}>
                Nic nie czeka na Twoje potwierdzenie. Bramka czysta.
              </p>
            )}
            {sheet === "moves" && (d?.moves ?? []).map((i) => (
              <div key={i.id} className="mt-3 rounded-2xl p-3"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                <div className="text-sm font-bold">{i.title}</div>
                <div className="text-xs font-semibold" style={{ color: "var(--dim)" }}>{i.detail}</div>
                <div className="pt-1 text-[10px]" style={{ color: "var(--dim)" }}>
                  {i.source} · {new Date(i.at).toLocaleString("pl-PL")}
                </div>
              </div>
            ))}
            {sheet === "moves" && (d?.moves.length ?? 0) === 0 && (
              <p className="mt-4 text-sm font-semibold" style={{ color: "var(--dim)" }}>
                Brak ruchów — łańcuch i powiadomienia puste.
              </p>
            )}
          </div>
        </div>, document.body)}

      {/* Edytor SOUL/MEMORY: 6 wierszy, bez natywnego confirm */}
      {edit && createPortal(
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center">
          <div className="w-full max-w-md rounded-3xl p-5"
            style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
            role="dialog" aria-label={`Edytor ${edit.toUpperCase()}`}>
            <div className="font-black tracking-wide">{edit.toUpperCase()}</div>
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={6}
              aria-label={`Treść ${edit.toUpperCase()}`}
              className="mt-3 w-full rounded-2xl p-3 text-sm font-semibold outline-none"
              style={{ background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--text)" }}
              placeholder="Pusto — wpisz, kim jest agent." />
            <div className="mt-3 flex gap-2">
              <button type="button" className="flex-1 rounded-full py-2.5 text-sm font-bold"
                style={{ border: "1px solid var(--border)" }}
                onClick={() => setEdit(null)}>Anuluj</button>
              <button type="button" disabled={saveSoulMemory.isPending}
                className="flex-1 rounded-full bg-emerald-500 py-2.5 text-sm font-extrabold text-black disabled:opacity-40"
                onClick={() => saveSoulMemory.mutate()}>
                Zapisz (Gate 0)
              </button>
            </div>
          </div>
        </div>, document.body)}
      <span className="hidden"><FileText size={1} /><Home size={1} /></span>
    </div>
  );
}
