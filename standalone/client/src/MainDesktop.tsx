// Pulpit główny v42 (jak Muse): maskotka nad czatem głównym,
// klik = sheet Potwierdzenia/Ruchy, SOUL/MEMORY na wierzchu,
// czat główny + poboczne, moduły ikona + max jeden napis,
// View samouczek/dev, settings w jednym miejscu.
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell, BookOpen, Code, Lightbulb, MessageSquare, Network, Newspaper,
  Pin, Plug, Plus, Receipt, Settings, ShieldCheck, Sparkles, Users, X,
} from "lucide-react";
import { api } from "./api";
import { STARTER_MASCOT_IMG } from "./Mascot";

type Mod = { label: string; view: string; icon: ReactNode; dev?: boolean; hint: string };
const MODULES: Mod[] = [
  { label: "Podpinki", view: "connect", icon: <Plug size={24} />, hint: "Jeden klik i agent podpina" },
  { label: "Loops", view: "codespace", icon: <Code size={24} />, hint: "Workspace i loopy" },
  { label: "Pomysły", view: "ideas", icon: <Lightbulb size={24} />, hint: "Pomysły za bramką" },
  { label: "Aktualności", view: "feed", icon: <Newspaper size={24} />, hint: "Prawdziwe zdarzenia" },
  { label: "Content", view: "content", icon: <Sparkles size={24} />, hint: "Workflow i dodatki" },
  { label: "Receipti", view: "receipts", icon: <Receipt size={24} />, hint: "Dowody Ed25519" },
  { label: "Agent", view: "agent", icon: <Users size={24} />, hint: "Profil i fleet" },
  { label: "Docs", view: "docs", icon: <BookOpen size={24} />, hint: "Dokumentacja offline" },
  { label: "Hub", view: "testhub", icon: <ShieldCheck size={24} />, dev: true, hint: "Czerwone światło testów" },
  { label: "Network", view: "networkgate", icon: <Network size={24} />, dev: true, hint: "Bramka agentów" },
  { label: "Skills", view: "skills", icon: <Sparkles size={24} />, dev: true, hint: "S01–S25" },
  { label: "Ustawienia", view: "settings", icon: <Settings size={24} />, hint: "Wszystko w jednym miejscu" },
];

export function MainDesktopScreen({ agentName, go, onOpenChat }: {
  agentName: string; go: (v: string) => void; onOpenChat: () => void;
}) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["mainDesktop"], queryFn: () => api.getMainDesktop({}) });
  const [sheet, setSheet] = useState<null | "confirm" | "moves">(null);
  const [edit, setEdit] = useState<null | "soul" | "memory">(null);
  const [draft, setDraft] = useState("");
  const inv = () => qc.invalidateQueries({ queryKey: ["mainDesktop"] });
  const setView = useMutation({
    mutationFn: (mode: "tutorial" | "dev") => api.setViewMode({ mode }),
    onSuccess: inv,
  });
  const saveSoulMemory = useMutation({
    mutationFn: () => api.updateSoulMemory({
      [edit!]: draft, gateApproved: true,
    } as never),
    onSuccess: () => { setEdit(null); inv(); },
  });
  const pin = useMutation({
    mutationFn: (id: number | null) => api.pinMainConversation({ conversationId: id, gateApproved: true }),
    onSuccess: inv,
  });

  const d = q.data;
  const tutorial = d?.viewMode === "tutorial";
  const main = d?.conversations.find((c) => c.pinned) ?? d?.conversations[0];
  const side = (d?.conversations ?? []).filter((c) => c.id !== main?.id);
  const pending = d?.confirmations.length ?? 0;

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-28 pt-4">
      <div className="flex items-center justify-between">
        <span className="text-sm font-bold opacity-70">Pulpit główny</span>
        <button type="button" aria-label="Przełącz View samouczek/dev"
          className="rounded-full border border-white/20 px-3 py-1.5 text-xs font-bold"
          onClick={() => setView.mutate(tutorial ? "dev" : "tutorial")}>
          View: {tutorial ? "samouczek" : "dev"}
        </button>
      </div>

      {/* Maskotka nad czatem głównym — klik = potwierdzenia/ruchy */}
      <button type="button" aria-label="Maskotka — potwierdzenia i ruchy"
        className="relative mx-auto mt-2 block" onClick={() => setSheet("confirm")}>
        <img src={STARTER_MASCOT_IMG} alt="" className="h-36 w-36 rounded-full object-cover"
          style={{ border: "2px solid var(--border)" }} />
        {pending > 0 && (
          <span className="absolute -right-1 -top-1 grid h-7 min-w-7 place-items-center rounded-full bg-red-500 px-1 text-xs font-black text-white">
            {pending}
          </span>
        )}
      </button>
      <p className="text-center text-lg font-extrabold">{agentName}</p>
      {tutorial && <p className="text-center text-xs opacity-60">Kliknij maskotkę, żeby zobaczyć potwierdzenia i ruchy.</p>}

      {/* Czat główny */}
      <button type="button" onClick={onOpenChat}
        className="mt-4 w-full rounded-3xl p-4 text-left"
        style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
        <span className="flex items-center gap-2 font-bold">
          <MessageSquare size={18} /> Czat główny
          {main?.pinned && <Pin size={14} className="opacity-60" />}
        </span>
        <span className="mt-1 block truncate text-sm opacity-70">
          {main ? `${main.title} — ${main.preview}` : "Pierwsza wiadomość założy czat główny"}
        </span>
      </button>

      {/* SOUL / MEMORY na wierzchu */}
      <div className="mt-3 grid grid-cols-2 gap-3">
        {(["soul", "memory"] as const).map((k) => (
          <button key={k} type="button"
            className="rounded-3xl p-4 text-left"
            style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
            onClick={() => { setEdit(k); setDraft(d?.[k] ?? ""); }}>
            <span className="font-black tracking-wide">{k.toUpperCase()}</span>
            <span className="mt-1 line-clamp-3 block text-xs opacity-70">
              {d?.[k]?.trim() ? d[k] : "Puste — kliknij i wpisz. Wchodzi do promptu agenta."}
            </span>
          </button>
        ))}
      </div>

      {/* Czaty poboczne */}
      <div className="mt-5 flex items-center justify-between">
        <span className="font-bold">Czaty poboczne</span>
        <button type="button" onClick={onOpenChat}
          className="flex items-center gap-1 rounded-full border border-white/20 px-3 py-1.5 text-xs font-bold">
          <Plus size={14} /> Nowy
        </button>
      </div>
      {side.slice(0, 6).map((c) => (
        <div key={c.id} className="mt-2 flex items-center gap-2 rounded-2xl p-3"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
          <button type="button" className="min-w-0 flex-1 text-left" onClick={onOpenChat}>
            <span className="block truncate text-sm font-semibold">{c.title}</span>
            <span className="block truncate text-xs opacity-60">{c.preview}</span>
          </button>
          <button type="button" aria-label={`Przypnij ${c.title} jako czat główny`}
            className="rounded-full border border-white/20 p-2"
            onClick={() => { if (confirm("Przypiąć jako czat główny?")) pin.mutate(c.id); }}>
            <Pin size={14} />
          </button>
        </div>
      ))}
      {side.length === 0 && <p className="mt-2 text-xs opacity-50">Brak czatów pobocznych.</p>}

      {/* Moduły: ikona + max jeden napis */}
      <div className="mt-6 grid grid-cols-4 gap-3">
        {MODULES.filter((m) => !tutorial || !m.dev).map((m) => (
          <button key={m.label} type="button" aria-label={m.label}
            className="flex flex-col items-center gap-1.5" onClick={() => go(m.view)}>
            <span className="grid h-14 w-14 place-items-center rounded-[17px]"
              style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
              {m.icon}
            </span>
            <span className="text-[11px] font-semibold">{m.label}</span>
            {tutorial && <span className="text-center text-[10px] leading-tight opacity-50">{m.hint}</span>}
          </button>
        ))}
      </div>
      {d && <p className="mt-5 text-center text-[10px] opacity-40">Źródło: {d.source} · {new Date(d.updatedAt).toLocaleString("pl-PL")}</p>}
      {q.isError && <p className="mt-4 text-sm text-red-400">Pulpit UNKNOWN — nie udało się pobrać stanu.</p>}

      {/* Sheet potwierdzeń / ruchów */}
      {sheet && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70">
          <div className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-neutral-900 p-5">
            <div className="flex items-center justify-between">
              <div className="flex gap-2">
                <button type="button" className={`rounded-full px-3 py-1.5 text-sm font-bold ${sheet === "confirm" ? "bg-white text-black" : "border border-white/20"}`}
                  onClick={() => setSheet("confirm")}>Potwierdzenia · {pending}</button>
                <button type="button" className={`rounded-full px-3 py-1.5 text-sm font-bold ${sheet === "moves" ? "bg-white text-black" : "border border-white/20"}`}
                  onClick={() => setSheet("moves")}>Ruchy</button>
              </div>
              <button type="button" aria-label="Zamknij" onClick={() => setSheet(null)}><X size={20} /></button>
            </div>
            {(sheet === "confirm" ? d?.confirmations : d?.moves)?.map((i) => (
              <div key={i.id} className="mt-3 rounded-2xl bg-white/5 p-3">
                <div className="text-sm font-semibold">{i.title}</div>
                <div className="text-xs opacity-70">{i.detail}</div>
                <div className="mt-1 text-[10px] opacity-40">{i.source} · {new Date(i.at).toLocaleString("pl-PL")}</div>
              </div>
            ))}
            {sheet === "confirm" && pending === 0 && <p className="mt-4 text-sm opacity-60">Zero potwierdzeń — bramka czysta.</p>}
            {sheet === "confirm" && pending > 0 && (
              <button type="button" className="mt-4 w-full rounded-full bg-emerald-500 py-2.5 font-semibold text-black"
                onClick={() => { setSheet(null); onOpenChat(); }}>
                Decyduj w czacie (Gate 0)
              </button>
            )}
          </div>
        </div>
      )}

      {/* Edytor SOUL/MEMORY */}
      {edit && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center">
          <div className="w-full max-w-md rounded-3xl bg-neutral-900 p-5">
            <div className="font-black tracking-wide">{edit.toUpperCase()}</div>
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={8}
              className="mt-3 w-full rounded-2xl bg-black/50 p-3 text-sm"
              placeholder={edit === "soul" ? "Kim agent jest, jak działa…" : "Co agent ma pamiętać…"} />
            <div className="mt-3 flex gap-2">
              <button type="button" className="flex-1 rounded-full border border-white/20 py-2.5 text-sm"
                onClick={() => setEdit(null)}>Anuluj</button>
              <button type="button" className="flex-1 rounded-full bg-emerald-500 py-2.5 text-sm font-semibold text-black"
                onClick={() => { if (confirm(`Zapisać ${edit.toUpperCase()}?`)) saveSoulMemory.mutate(); }}>
                Zapisz (Gate 0)
              </button>
            </div>
          </div>
        </div>
      )}
      <span className="hidden"><Bell size={1} /></span>
    </div>
  );
}
