// Ekran główny v46: wyrównanie 1:1 do przestrzeni (screen referencyjny
// 29.12.2026). Przestrzeń = jedyne źródło prawdy: brązowa paleta,
// maskotka Guardian z pigułką „Pracuję…”, powitanie serif, linia
// statusu z prawdziwych danych, karty 2×2, tip Gate 0 z prawdziwym
// licznikiem i sheetem decyzji, composer, dock bez podpisów (App).
// Drawer/ustawienia/onboarding z v45 zostają funkcjonalnie.
// CLAIM ≠ PROOF: liczniki z bazy, pusta baza = uczciwe 0.
import { durableSet } from "./durable-config";
import { useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AudioLines, Beer, Bell, BookOpen, Camera, Check, ChevronDown,
  ChevronRight, Code2, FlaskConical, Folder, Ghost, LayoutGrid, Lightbulb, Menu, Network,
  MessageSquare, Mic, MonitorSmartphone, PenLine, Plus, Receipt,
  Search, Settings, ShieldCheck, Smartphone, X,
} from "lucide-react";
import { api, type ApiResponse } from "./api";
import type { MascotState } from "./Mascot";
import { ImportStatePanel } from "./ImportState";
import guardianImg from "./assets/order/card-guardian.webp";

export type Conv = { id: number; title: string; preview: string; updatedAt: string };
type Mode = "praca" | "towarzysz" | "karczma";
type Confirmation = ApiResponse<typeof api, "getMainDesktop">["confirmations"][number];

const ONBOARD_KEY = "osa.onboarding.v45";
// v51: paleta przestrzeni = tokeny motywu (theme.css/themeVars),
// zero duplikatów hex — zmiana motywu zmienia też home.
export const SPACE_PALETTE = {
  bg: "var(--bg)", card: "var(--surface)", pill: "var(--surface-2)",
  icon: "var(--accent)", text: "var(--text)", dim: "var(--dim)",
} as const;
// Ciepły backdrop: color-mix z --bg, alpha <= 0,55 (nie czarna nakładka 70%,
// który przyciemniał screenshot do czerni x0,3).
const BACKDROP = "color-mix(in srgb, var(--bg) 55%, transparent)";

export function greetingForHour(h: number): string {
  if (h >= 5 && h < 12) return "Dzień dobry, Osa";
  if (h >= 12 && h < 18) return "Cześć, Osa";
  if (h >= 18) return "Dobry wieczór, Osa";
  return "Jest późno, Osa";
}
function greeting(): string {
  return greetingForHour(new Date().getHours());
}

const MASCOT_PILL: Record<MascotState, string> = {
  idle: "Pracuję…", working: "Pracuję…", searching: "Szukam statusu…",
  verifying: "Weryfikuję dowód…", analyzing: "Analizuję łańcuch…",
  planning: "Planuję…", thinking: "Analizuję stan…",
  success: "Pracuję…", error: "Sprawdzam błąd…",
};

export function HomeV46({
  agentName, conversations, mainConversationId, chainCount, onChain,
  integrity, unread, confirmations, mascotState, go, openChat, openChatList,
}: {
  agentName: string;
  conversations: Conv[];
  mainConversationId: number | null;
  chainCount: number;
  onChain: number;
  integrity: boolean;
  unread: number;
  confirmations: number;
  mascotState: MascotState;
  go: (view: string) => void;
  openChat: (id: number | null) => void;
  openChatList: () => void;
}) {
  const qc = useQueryClient();
  const desktop = useQuery({ queryKey: ["mainDesktop"], queryFn: () => api.getMainDesktop({}) });
  const pendingList = desktop.data?.confirmations ?? [];
  const pending = desktop.data ? pendingList.length : confirmations;
  const [drawer, setDrawer] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [notice, setNotice] = useState("");
  const [mode, setMode] = useState<Mode>("praca");
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [onboard, setOnboard] = useState(
    () => typeof window !== "undefined" && !window.localStorage.getItem(ONBOARD_KEY),
  );
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? conversations.filter((c) => c.title.toLowerCase().includes(q)) : conversations;
  }, [conversations, search]);
  const pinned = conversations.find((c) => c.id === mainConversationId);
  const others = filtered.filter((c) => c.id !== mainConversationId);

  // Decyzja w sheecie Gate 0: ta sama akcja modułu co w jego ekranie
  // (jak sheet pulpitu v44) — nie osobna bramka ani skrót bez dowodu.
  const decide = useMutation({
    mutationFn: async ({ c, approve }: { c: Confirmation; approve: boolean }) => {
      if (c.kind === "pomysł")
        return api.ideasUpdate({ id: Number(c.refId), status: approve ? "in_progress" : "rejected", gateApproved: true });
      if (c.kind === "Network Gate")
        return api.ngDecideProposal({ proposalId: c.refId, decision: approve ? "approve" : "reject", gateApproved: true });
      if (c.kind === "podpinka")
        return approve
          ? api.connectGateAgentApprove({ gateId: c.refId, gateApproved: true })
          : api.connectGateAgentReject({ gateId: c.refId, gateApproved: true });
      if (c.kind === "skill")
        return approve
          ? api.approveskillexecution({ sessionId: c.refId, verifierId: c.verifierId ?? "", gateApproved: true })
          : api.rejectskillexecution({ sessionId: c.refId, verifierId: c.verifierId ?? "", gateApproved: true });
      throw new Error(`Nieznany rodzaj potwierdzenia: ${c.kind}`);
    },
    onSuccess: (_r, { c, approve }) => {
      setNotice(`${approve ? "Zatwierdzono" : "Odrzucono"}: ${c.title}`);
      void qc.invalidateQueries({ queryKey: ["mainDesktop"] });
      void qc.invalidateQueries({ queryKey: ["state"] });
      void qc.invalidateQueries({ queryKey: ["ideasFeedBadges"] });
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : String(e)),
  });

  const cards: { icon: ReactNode; title: string; sub: string; act: () => void }[] = [
    { icon: <Folder size={22} />, title: "Przeglądaj workspace", sub: "Co tu żyje i co czeka na decyzję", act: () => go("codespace") },
    { icon: <Code2 size={22} />, title: "Napisz skrypt", sub: "Najpierw plan, potem kod za bramką", act: () => go("idesdk") },
    { icon: <Plus size={22} />, title: "Nowy projekt", sub: "Loopy, zadania i kontekst", act: () => go("codespace") },
    { icon: <Receipt size={22} />, title: "Wyjaśnij receipt", sub: `${chainCount} w łańcuchu · ${onChain} on-chain`, act: () => go("receipts") },
  ];

  const drawerEl = drawer ? createPortal(
    <div className="osa-drawer-wrap fixed inset-0 z-[80]" role="dialog" aria-label="Panel czatów">
      <button type="button" aria-label="Zamknij panel czatów" className="absolute inset-0" style={{ background: BACKDROP }}
        onClick={() => setDrawer(false)} />
      <aside className="osa-drawer absolute inset-y-0 left-0 flex w-[82%] max-w-[340px] flex-col p-4"
        style={{ background: "var(--surface)", borderRight: "1px solid var(--border)", color: "var(--text)" }}>
        <div className="flex items-center gap-2">
          <span className="flex-1 text-xl font-black tracking-wide">OSA</span>
          <button type="button" aria-label="Moduły — siatka 32" onClick={() => { setDrawer(false); go("hub"); }}
            className="grid h-10 w-10 place-items-center rounded-full" style={{ background: "var(--surface-2)" }}>
            <LayoutGrid size={20} />
          </button>
          <button type="button" onClick={() => { setDrawer(false); openChat(null); }}
            className="inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-extrabold"
            style={{ background: "var(--text)", color: "var(--bg)" }}>
            <PenLine size={16} /> Nowy czat
          </button>
        </div>
        <label className="mt-4 flex items-center gap-2 rounded-full px-4 py-3"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
          <Search size={18} />
          <input value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Szukaj czatów" aria-label="Szukaj czatów"
            className="min-w-0 flex-1 bg-transparent text-[15px] outline-none" />
        </label>
        <div className="mt-4 flex gap-1.5" role="radiogroup" aria-label="Tryb">
          {([["praca", "Praca"], ["towarzysz", "Towarzysz"], ["karczma", "Karczma"]] as [Mode, string][]).map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={mode === id}
              onClick={() => { setMode(id); if (id === "karczma") { setDrawer(false); go("tavern"); } }}
              className="flex-1 rounded-full py-2 text-[13px] font-extrabold"
              style={mode === id
                ? { background: "var(--text)", color: "var(--bg)" }
                : { background: "var(--surface-2)", color: "var(--dim)" }}>
              {label}
            </button>
          ))}
        </div>
        <div className="mt-4 min-h-0 flex-1 overflow-y-auto">
          {pinned && (
            <>
              <p className="px-1 pb-1 text-[12px] font-extrabold tracking-widest" style={{ color: "var(--dim)" }}>PRZYPIĘTY</p>
              <button type="button" onClick={() => { setDrawer(false); openChat(pinned.id); }}
                className="w-full rounded-2xl px-3 py-2.5 text-left" style={{ background: "var(--surface-2)" }}>
                <span className="block truncate text-[15px] font-bold">{pinned.title}</span>
                <span className="block truncate text-[13px]" style={{ color: "var(--dim)" }}>{pinned.preview}</span>
              </button>
            </>
          )}
          <button type="button" onClick={() => { setDrawer(false); openChatList(); }}
            className="mt-3 flex w-full items-center gap-2 px-1 py-1 text-left text-[15px] font-extrabold">
            <MessageSquare size={18} /> Wszystkie czaty <ChevronDown size={16} />
          </button>
          {others.length === 0 ? (
            <div className="flex flex-col items-center pt-14 text-center">
              <span className="grid h-16 w-16 place-items-center rounded-full" style={{ background: "var(--surface-2)" }}>
                <MessageSquare size={28} />
              </span>
              <p className="pt-3 font-extrabold">Brak czatów</p>
              <p className="text-sm" style={{ color: "var(--dim)" }}>Nowe czaty pojawią się tutaj</p>
            </div>
          ) : others.slice(0, 30).map((c) => (
            <button key={c.id} type="button" onClick={() => { setDrawer(false); openChat(c.id); }}
              className="w-full rounded-2xl px-3 py-2.5 text-left">
              <span className="block truncate text-[15px] font-bold">{c.title}</span>
              <span className="block truncate text-[13px]" style={{ color: "var(--dim)" }}>{c.preview}</span>
            </button>
          ))}
          <button type="button" onClick={() => { setDrawer(false); go("tavern"); }}
            className="mt-3 flex w-full items-center gap-2 rounded-2xl px-3 py-2.5 text-left font-bold"
            style={{ background: "var(--surface-2)" }}>
            <Beer size={18} /> Pokoje Karczmy
          </button>
          <button type="button" onClick={() => { setDrawer(false); go("providers"); }}
            className="mt-2 flex w-full items-center gap-2 rounded-2xl px-3 py-2.5 text-left font-bold"
            style={{ background: "var(--surface-2)" }}>
            <Network size={18} /> Providers — modele, sandbox, sesja
          </button>
          <button type="button" onClick={() => { setDrawer(false); go("sandbox"); }}
            className="mt-2 flex w-full items-center gap-2 rounded-2xl px-3 py-2.5 text-left font-bold"
            style={{ background: "var(--surface-2)" }}>
            <FlaskConical size={18} /> Sandbox — sesja Docker
          </button>
        </div>
        <div className="flex items-center gap-2 pt-3" style={{ borderTop: "1px solid var(--border)" }}>
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full" style={{ background: "var(--surface-2)" }}>
            <Smartphone size={20} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-extrabold">Ten telefon</span>
            <span className="flex items-center gap-1.5 text-[12px] font-bold" style={{ color: "var(--dim)" }}>
              <span className="h-2 w-2 rounded-full" style={{ background: integrity ? "var(--working)" : "var(--broken)" }} />
              {integrity ? "Działa" : "Łańcuch FAIL"} · {chainCount} receiptów
            </span>
          </span>
          <button type="button" aria-label="Moduły" onClick={() => { setDrawer(false); go("hub"); }}
            className="grid h-11 w-11 place-items-center rounded-full" style={{ background: "var(--surface-2)" }}>
            <LayoutGrid size={20} />
          </button>
          <button type="button" aria-label="Ustawienia" onClick={() => { setDrawer(false); go("settings"); }}
            className="grid h-11 w-11 place-items-center rounded-full" style={{ background: "var(--surface-2)" }}>
            <Settings size={20} />
          </button>
        </div>
      </aside>
    </div>, document.body) : null;

  const sheetEl = sheet ? createPortal(
    <div className="fixed inset-0 z-[85] flex items-end justify-center" style={{ background: BACKDROP }} role="dialog" aria-label="Potwierdzenia Gate 0">
      <button type="button" aria-label="Zamknij potwierdzenia" className="absolute inset-0" onClick={() => setSheet(false)} />
      <div className="relative max-h-[82dvh] w-full max-w-xl overflow-y-auto rounded-t-[28px] p-5"
        style={{ background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text)" }}>
        <div className="flex items-center justify-between">
          <p className="text-[17px] font-extrabold">Gate 0 · Potwierdzenia · {pending}</p>
          <button type="button" aria-label="Zamknij" onClick={() => setSheet(false)}><X size={20} /></button>
        </div>
        {notice && <p role="status" className="pt-2 text-sm font-bold">{notice}</p>}
        {pendingList.map((c) => (
          <div key={c.id} className="mt-3 rounded-2xl p-3"
            style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
            <div className="flex items-start gap-2">
              <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black"
                style={{ border: "1px solid var(--border)", color: "var(--dim)" }}>{c.chip}</span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold">{c.title}</div>
                {c.detail && <div className="pt-0.5 text-xs font-semibold" style={{ color: "var(--dim)" }}>{c.detail}</div>}
                <div className="pt-1 text-[10px]" style={{ color: "var(--dim)" }}>
                  {c.source} · {new Date(c.at).toLocaleString("pl-PL")}
                </div>
              </div>
            </div>
            <div className="mt-2.5 flex gap-2">
              <button type="button" disabled={decide.isPending} aria-label={`Zatwierdź: ${c.title}`}
                onClick={() => decide.mutate({ c, approve: true })}
                className="flex-1 rounded-full bg-emerald-500 py-2 text-sm font-extrabold text-black disabled:opacity-40">
                Zatwierdź
              </button>
              <button type="button" disabled={decide.isPending} aria-label={`Odrzuć: ${c.title}`}
                onClick={() => decide.mutate({ c, approve: false })}
                className="flex-1 rounded-full py-2 text-sm font-extrabold disabled:opacity-40"
                style={{ border: "1px solid var(--border)" }}>
                Odrzuć
              </button>
            </div>
          </div>
        ))}
        {pending === 0 && (
          <p className="pt-4 text-sm font-semibold" style={{ color: "var(--dim)" }}>
            Nic nie czeka na Twoje potwierdzenie. Bramka czysta.
          </p>
        )}
      </div>
    </div>, document.body) : null;

  const pill = { background: SPACE_PALETTE.pill, border: "1px solid var(--border)" } as const;

  return (
    <div className="osa-home relative flex min-h-[calc((100dvh-76px)/var(--osa-zoom,1))] flex-col" style={{ background: SPACE_PALETTE.bg }}>
      <header className="osa-home-header flex items-center gap-2 pt-1">
        <button type="button" aria-label={`Otwórz panel czatów, potwierdzeń: ${pending}`} onClick={() => setDrawer(true)}
          className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full" style={pill}>
          <Menu size={20} />
          {pending > 0 && (
            <span aria-hidden className="absolute -top-1.5 -right-1.5 grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-black text-white"
              style={{ background: "var(--broken)", color: "var(--bg)" }}>{pending > 99 ? "99+" : pending}</span>
          )}
        </button>
        <button type="button" onClick={() => openChat(null)}
          className="shrink-0 rounded-full px-4 py-2 text-left whitespace-nowrap" style={pill}>
          <span className="block text-[14px] leading-tight font-extrabold">Nowy czat</span>
          <span className="flex items-center gap-1.5 text-[11px] font-bold" style={{ color: "var(--dim)" }}>
            <span className="h-2 w-2 rounded-full" style={{ background: "var(--working)" }} /> Lokalnie
          </span>
        </button>
        <span className="flex-1" />
        <button type="button" aria-label="Szukaj" onClick={() => setDrawer(true)}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full" style={pill}>
          <Search size={19} />
        </button>
        <button type="button" aria-label={`Powiadomienia: ${unread}`} onClick={() => go("notifications")}
          className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full text-[13px] font-extrabold"
          style={{ background: "transparent", border: "2px solid #4a2c28" }}>
          <span aria-hidden className="absolute -top-[3px] left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full"
            style={{ background: "var(--soon)" }} />
          {unread > 99 ? "99+" : unread}
        </button>
        <button type="button" aria-label="Agent OSA" onClick={() => go("agentSettings")}
          className="inline-flex h-11 shrink-0 items-center gap-1 rounded-full px-4 text-[14px] font-extrabold" style={pill}>
          OSA <ChevronDown size={15} />
        </button>
      </header>

      {/* v48: sekcja środkowa rośnie (flex-1), a wolną przestrzeń
          biorą karty 2×2 — koniec martwej dziury między tipem
          Gate 0 a composerem (spacer flex-1 z v47 usunięty). */}
      <div className="osa-home-body flex w-full flex-1 flex-col items-center pt-3 text-center">
        {/* Maskotka Guardian jak w przestrzeni: kolorowa grafika
            (order/card-guardian, kadr z kulą), pigułka statusu u dołu,
            bez czerwonej kropki v45. */}
        {/* v47: karta Guardian ma proporcje 301×506 i napisy u góry/dołu;
            kwadrat 104×104 z object-cover ucinał napis (defekt v46).
            Pełna karta w proporcji, bez przycinania.
            v48: 76→56 px szerokości (128→94 px wysokości) — wysoka
            karta dominowała pion ekranu (screen A56 v47). */}
        <div className="relative aspect-[301/506] w-[56px]" role="img" aria-label={`Maskotka Guardian ${agentName}`}>
          <img src={guardianImg} alt="" aria-hidden draggable={false}
            className="h-full w-full rounded-[18px] object-contain" />
          <span role="status"
            className="absolute -bottom-1 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full py-1 pr-1 pl-3 text-[12px] font-extrabold whitespace-nowrap shadow-lg"
            style={{ background: "var(--surface-2)", color: "var(--text)", border: "1px solid var(--border)" }}>
            <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: "var(--accent)" }} />
            {MASCOT_PILL[mascotState]}
            <span aria-hidden className="grid h-6 w-6 place-items-center rounded-full" style={{ background: "var(--accent)" }}>
              <AudioLines size={14} color="var(--on-accent)" />
            </span>
          </span>
        </div>
        <h1 className="pt-4 text-[32px] leading-tight font-bold"
          style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}>{greeting()}</h1>
        <p className="pt-1 text-[15px] font-semibold" style={{ color: "var(--dim)" }}>Co robimy dziś?</p>
        <p className="pt-2 text-[12.5px] font-bold whitespace-nowrap" style={{ color: "var(--dim)" }}>
          OSA · WORKING · łańcuch {chainCount} receiptów · integralność {integrity ? "PASS" : "FAIL"}
        </p>
        <div className="flex items-center justify-center gap-6 pt-3 text-[14px] font-extrabold">
          <button type="button" onClick={() => setDrawer(true)} className="inline-flex items-center gap-1.5">
            <ShieldCheck size={17} /> {mode === "praca" ? "Praca" : mode === "towarzysz" ? "Towarzysz" : "Karczma"} <ChevronDown size={14} />
          </button>
          <button type="button" onClick={() => go("networkgate")} className="inline-flex items-center gap-1.5">
            <Folder size={17} /> Pytaj zawsze <ChevronDown size={14} />
          </button>
        </div>
        <div className="osa-home-cards grid w-full max-w-xl flex-1 grid-cols-2 grid-rows-2 gap-2.5 pt-4 text-left">
          {cards.map((c) => (
            <button key={c.title} type="button" onClick={c.act}
              className="flex flex-col items-start justify-center rounded-3xl p-3.5 text-left"
              style={{ background: SPACE_PALETTE.card, border: "1px solid var(--border)" }}>
              <span className="grid h-10 w-10 place-items-center rounded-2xl"
                style={{ background: SPACE_PALETTE.pill, color: SPACE_PALETTE.icon }}>{c.icon}</span>
              <span className="block pt-2.5 text-[15px] leading-snug font-extrabold">{c.title}</span>
              <span className="block pt-0.5 text-[12.5px] leading-snug font-semibold" style={{ color: "var(--dim)" }}>{c.sub}</span>
            </button>
          ))}
        </div>
        <button type="button" onClick={() => setSheet(true)}
          aria-label={pending > 0 ? `Gate 0 czeka: ${pending} decyzji` : "Gate 0 czysty: 0 decyzji"}
          className="osa-home-tip mt-3.5 flex w-full max-w-xl items-center gap-2 text-left text-[13px] font-bold"
          style={{ color: "var(--dim)" }}>
          <Lightbulb size={17} style={{ color: "var(--soon)" }} className="shrink-0" />
          <span className="min-w-0 flex-1">
            {pending > 0
              ? `Gate 0 czeka: ${pending} decyzji do zatwierdzenia albo odrzucenia`
              : "Gate 0 czysty: 0 decyzji do zatwierdzenia albo odrzucenia"}
          </span>
          <ChevronRight size={16} className="shrink-0" />
        </button>
      </div>

      {/* v48: bez spacera flex-1 (martwa dziura nad composerem na
          screenie v47) — wolny pion biorą karty, composer stoi
          tuż pod tipem i tuż nad dockiem. Sticky na niskie ekrany,
          offset kompensowany zoomem shella. */}
      <form className="osa-home-composer sticky bottom-[calc(70px/var(--osa-zoom,1))] z-20 mt-3 flex items-center gap-1.5 rounded-full p-1.5 shadow-xl"
        style={{ background: SPACE_PALETTE.pill, border: "1px solid var(--border)" }}
        onSubmit={(e) => { e.preventDefault(); openChat(mainConversationId); }}>
        <button type="button" aria-label="Więcej możliwości" onClick={() => go("hub")}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full" style={{ background: "var(--surface-2)" }}>
          <Plus size={20} />
        </button>
        <input value={draft} onChange={(e) => setDraft(e.target.value)}
          placeholder="Zapytaj OSA…" aria-label="Zapytaj OSA"
          className="min-w-0 flex-1 bg-transparent px-1 text-[16px] outline-none" />
        <button type="button" aria-label="Mikrofon — czat głosowy" onClick={() => openChat(mainConversationId)}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full">
          <Mic size={20} />
        </button>
        <button type="submit" aria-label="Czat głosowy OSA"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full"
          style={{ background: "var(--dock-pill)", color: "var(--bg)" }}>
          <AudioLines size={20} />
        </button>
      </form>
      <span className="hidden"><Ghost size={1} /><Bell size={1} /></span>
      {drawerEl}
      {sheetEl}
      {onboard && (
        <Onboarding chainCount={chainCount} go={go} openChat={openChat}
          done={() => { durableSet(ONBOARD_KEY, "1"); setOnboard(false); }} />
      )}
    </div>
  );
}

function Onboarding({ chainCount, go, openChat, done }: {
  chainCount: number;
  go: (v: string) => void;
  openChat: (id: number | null) => void;
  done: () => void;
}) {
  const [step, setStep] = useState(0);
  const [permMsg, setPermMsg] = useState("");
  const steps = ["Witaj", "Uprawnienia", "Podłączenie", "Import stanu", "Pierwszy dowód"];
  const askNotifications = async () => {
    try {
      if ("Notification" in window) {
        const r = await Notification.requestPermission();
        setPermMsg(r === "granted" ? "Powiadomienia włączone." : "Powiadomienia pominięte — inbox w apce działa dalej.");
      } else setPermMsg("Ta przeglądarka nie ma powiadomień — inbox w apce działa.");
    } catch { setPermMsg("Nie udało się zapytać o powiadomienia — inbox działa."); }
  };
  const body: ReactNode[] = [
    <div key="0">
      <p className="text-[22px] font-extrabold">OSA Proof w 2 minuty</p>
      <p className="pt-2 font-semibold" style={{ color: "var(--dim)" }}>
        Agent pyta przed działaniem (Gate 0) i pieczętuje każdy krok receiptem.
        CLAIM ≠ PROOF. Ten kreator podpina wszystko od razu — potem tylko korzystasz.
      </p>
    </div>,
    <div key="1">
      <p className="text-[22px] font-extrabold">Uprawnienia — po co każde</p>
      <ul className="space-y-2.5 pt-3 font-semibold" style={{ color: "var(--dim)" }}>
        <li className="flex gap-2"><Camera size={19} className="shrink-0" /> Aparat — tylko skan kodu QR parowania. Bez niego wpiszesz kod ręcznie.</li>
        <li className="flex gap-2"><Bell size={19} className="shrink-0" /> Powiadomienia — agent woła, gdy czeka na Twoją decyzję. Bez nich działa inbox.</li>
        <li className="flex gap-2"><Mic size={19} className="shrink-0" /> Mikrofon — rozmowa głosowa z agentem, tylko gdy sam klikniesz.</li>
      </ul>
      <button type="button" onClick={() => void askNotifications()}
        className="mt-4 rounded-full px-5 py-3 font-extrabold" style={{ background: "var(--text)", color: "var(--bg)" }}>
        Włącz powiadomienia
      </button>
      {permMsg && <p className="pt-2 text-sm font-bold">{permMsg}</p>}
    </div>,
    <div key="2">
      <p className="text-[22px] font-extrabold">Jak podłączamy agenta?</p>
      <div className="space-y-2.5 pt-3">
        <button type="button" onClick={() => setStep(3)}
          className="flex w-full items-center gap-3 rounded-3xl p-4 text-left"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
          <Smartphone size={24} />
          <span><span className="block font-extrabold">Lokalnie — ten telefon</span>
          <span className="block text-sm font-semibold" style={{ color: "var(--dim)" }}>Backend w APK, działa offline, zero kont. Klucz modelu dodasz później za Gate 0.</span></span>
        </button>
        <button type="button" onClick={() => { done(); go("connect"); }}
          className="flex w-full items-center gap-3 rounded-3xl p-4 text-left"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
          <MonitorSmartphone size={24} />
          <span><span className="block font-extrabold">Z telefonu / PC — kod QR</span>
          <span className="block text-sm font-semibold" style={{ color: "var(--dim)" }}>Parowanie QR z workerem lub usługą. Agent pyta, buduje podpinkę i pieczętuje klucze.</span></span>
        </button>
      </div>
    </div>,
    <div key="3">
      <p className="text-[22px] font-extrabold">Masz eksport z przestrzeni?</p>
      <p className="pt-1 pb-3 font-semibold" style={{ color: "var(--dim)" }}>
        Wgraj go teraz, a dane, czaty i ustawienia będą jak w przestrzeni. Nie masz — pomiń, apka startuje uczciwie pusta.
      </p>
      <ImportStatePanel compact />
    </div>,
    <div key="4">
      <p className="text-[22px] font-extrabold">Pierwszy dowód</p>
      <p className="pt-2 font-semibold" style={{ color: "var(--dim)" }}>
        {chainCount > 0
          ? `Łańcuch ma już ${chainCount} receiptów. Otwórz czat i dawaj temat — albo zweryfikuj dowód w module Receipti.`
          : "Zapieczętuj pierwszy receipt albo napisz do agenta. Każda mutacja przejdzie przez Twoją bramkę."}
      </p>
      <div className="flex flex-wrap gap-2 pt-4">
        <button type="button" onClick={() => { done(); openChat(null); }}
          className="rounded-full px-5 py-3 font-extrabold" style={{ background: "var(--text)", color: "var(--bg)" }}>
          Napisz do OSA
        </button>
        <button type="button" onClick={() => { done(); go("receipts"); }}
          className="inline-flex items-center gap-2 rounded-full px-5 py-3 font-extrabold"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
          <BookOpen size={17} /> Receipti
        </button>
      </div>
    </div>,
  ];
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-end justify-center p-3" style={{ background: BACKDROP }} role="dialog" aria-label="Samouczek pierwszego uruchomienia">
      <div className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-[28px] p-5"
        style={{ background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text)" }}>
        <div className="flex items-center gap-2 pb-4">
          {steps.map((s, i) => (
            <span key={s} className="h-1.5 flex-1 rounded-full"
              style={{ background: i <= step ? "var(--text)" : "var(--surface-2)" }} aria-label={`Krok ${i + 1}: ${s}`} />
          ))}
          <button type="button" aria-label="Pomiń samouczek" onClick={done} className="ml-1">
            <X size={20} />
          </button>
        </div>
        {body[step]}
        <div className="flex gap-2 pt-5">
          {step > 0 && (
            <button type="button" onClick={() => setStep(step - 1)}
              className="rounded-full px-5 py-3 font-extrabold" style={{ background: "var(--surface-2)" }}>Wstecz</button>
          )}
          <span className="flex-1" />
          {step < steps.length - 1 ? (
            <button type="button" onClick={() => setStep(step + 1)}
              className="inline-flex items-center gap-2 rounded-full px-6 py-3 font-extrabold"
              style={{ background: "var(--text)", color: "var(--bg)" }}>
              Dalej <Check size={17} />
            </button>
          ) : (
            <button type="button" onClick={done}
              className="rounded-full px-6 py-3 font-extrabold" style={{ background: "var(--text)", color: "var(--bg)" }}>
              Gotowe — korzystam
            </button>
          )}
        </div>
      </div>
    </div>, document.body);
}
