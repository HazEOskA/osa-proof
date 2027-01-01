// Hub Agent v44 (P1 audytu 1:1): karta agenta (maskotka 172px +
// ostatni receipt) i lista modułów Agent jak przestrzeń; dev =
// siatka 4 kolumny. Stary ekran ustawieniowy EN nie jest już hubem —
// ustawienia agenta są wierszem na dole (agentSettings).
import type { ReactNode } from "react";
import {
  ArrowLeft, Beer, Boxes, ChevronRight, Code2, FlaskConical, Globe,
  Layers, MessageSquare, Network, Plug, Repeat, RotateCcw, ScrollText,
  Settings, ShieldCheck, SlidersHorizontal, Sparkles, Terminal, Users,
} from "lucide-react";
import { Mascot, type MascotState } from "./Mascot";

type Mod = { label: string; view: string; icon: ReactNode; hint: string };
// Lista modułów Agent z przestrzeni (audyt §3), kolejność 1:1.
export const AGENT_HUB_MODULES: Mod[] = [
  { label: "Czat", view: "chat", icon: <MessageSquare size={24} />, hint: "Czat główny z agentem" },
  { label: "Fleet", view: "fleet", icon: <Boxes size={24} />, hint: "Model-mesh i aktywny agent" },
  { label: "Zakon", view: "order", icon: <Users size={24} />, hint: "11 postaci i szablony" },
  { label: "Karczma", view: "tavern", icon: <Beer size={24} />, hint: "8 pomieszczeń live control" },
  { label: "CLI Agent", view: "cli", icon: <Terminal size={24} />, hint: "Profil, Providers, Memory" },
  { label: "OSA IDE+SDK", view: "idesdk", icon: <Code2 size={24} />, hint: "SDK S1 / IDE I1 / CLI, jeden klik" },
  { label: "Network Gate", view: "networkgate", icon: <Network size={24} />, hint: "Bramka agentów GO/WAIT/STOP" },
  { label: "Sieć", view: "garage", icon: <Globe size={24} />, hint: "Sieć agentów i garaż" },
  { label: "Podpinki", view: "connect", icon: <Plug size={24} />, hint: "Jeden klik i agent podpina" },
  { label: "Sandbox", view: "sandbox", icon: <FlaskConical size={24} />, hint: "Sesje i exec z receiptem" },
  { label: "Loops", view: "codespace", icon: <Repeat size={24} />, hint: "Workspace Loops i Context" },
  { label: "Parity", view: "soon-parity", icon: <ShieldCheck size={24} />, hint: "Parytet nazw akcji przestrzeni" },
  { label: "Hub", view: "hub", icon: <Layers size={24} />, hint: "Hub przestrzeni i modułów" },
  { label: "Skills", view: "skills", icon: <Sparkles size={24} />, hint: "Skill Engine S01–S25" },
];

export function AgentHubScreen({ agentName, mascotState, mascotActivity, mascotLines,
  lastReceipt, chainCount, viewMode, go, onOpenChat, onBack }: {
  agentName: string;
  mascotState: MascotState;
  mascotActivity?: string;
  mascotLines: string[];
  lastReceipt: { id: number; title: string; receiptHash: string } | null;
  chainCount: number;
  viewMode: "tutorial" | "dev";
  go: (v: string) => void;
  onOpenChat: () => void;
  onBack: () => void;
}) {
  const open = (m: Mod) => (m.view === "chat" ? onOpenChat() : go(m.view));
  const extra: Mod[] = [
    { label: "Replay", view: "replay", icon: <RotateCcw size={24} />, hint: "Replay misji i graf dowodów" },
    { label: "Kontrakt", view: "contract", icon: <ScrollText size={24} />, hint: "Rejestr kontraktu v0" },
    { label: "Ustawienia globalne", view: "globalsettings", icon: <SlidersHorizontal size={24} />, hint: "Motyw, dock, View, flagi modułów" },
    { label: "Providers — modele, sandbox, sesja", view: "providers", icon: <Network size={24} />, hint: "Routing modeli, sandbox providery, sesja Sandbox" },
    { label: "Ustawienia agenta", view: "agentSettings", icon: <Settings size={24} />, hint: "Nazwa, persona, połączenie, test" },
  ];
  const row = (m: Mod) => (
    <button key={m.label} type="button" aria-label={m.label} onClick={() => open(m)}
      className="flex w-full items-center gap-3 p-4 text-left"
      style={{ borderBottom: "1px solid var(--border)" }}>
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full"
        style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
        {m.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-bold">{m.label}</span>
        <span className="block truncate text-sm font-semibold" style={{ color: "var(--dim)" }}>{m.hint}</span>
      </span>
      <ChevronRight size={18} className="shrink-0" style={{ color: "var(--dim)" }} />
    </button>
  );
  return (
    <div className="pb-6">
      <div className="flex items-center gap-3 pt-2">
        <button type="button" aria-label="Wróć" onClick={onBack}
          className="grid h-12 w-12 shrink-0 place-items-center rounded-full"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
          <ArrowLeft size={22} />
        </button>
        <h1 className="text-2xl font-extrabold">Agent</h1>
      </div>

      {/* Karta agenta: maskotka 172px + ostatni receipt */}
      <div className="mt-4 flex items-center gap-2 rounded-[28px] px-3 py-3"
        style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
        <Mascot size={172} state={mascotState} activity={mascotActivity}
          lines={mascotLines} interactive
          label={`Maskotka agenta ${agentName} przy komputerze`} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-2xl font-extrabold tracking-wide">{agentName}</p>
          <p className="pt-0.5 text-sm font-semibold leading-snug" style={{ color: "var(--dim)" }}>
            {lastReceipt
              ? `Ostatni receipt #${lastReceipt.id} „${lastReceipt.title}” · ${lastReceipt.receiptHash.slice(0, 12)}…`
              : "Brak receiptów — zapieczętuj pierwszy dowód"}
          </p>
          <p className="pt-1 text-sm font-bold" style={{ color: "var(--dim)" }}>
            Łańcuch: {chainCount} receiptów
          </p>
          <button type="button" onClick={onOpenChat}
            className="mt-3 rounded-full px-4 py-2 text-sm font-extrabold"
            style={{ background: "var(--text)", color: "var(--bg)" }}>
            Czat z {agentName}
          </button>
        </div>
      </div>

      <h2 className="px-1 pb-2 pt-6 text-lg font-extrabold">Moduły Agent</h2>
      {viewMode === "dev" ? (
        <div className="grid grid-cols-4 gap-x-2 gap-y-4 rounded-[28px] px-3 py-4"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
          {AGENT_HUB_MODULES.map((m) => (
            <button key={m.label} type="button" aria-label={m.label}
              className="flex flex-col items-center gap-1.5" onClick={() => open(m)}>
              <span className="grid h-[52px] w-[52px] place-items-center rounded-full"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                {m.icon}
              </span>
              <span className="text-center text-[11px] font-semibold leading-tight">{m.label}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="overflow-hidden rounded-[28px]"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
          {AGENT_HUB_MODULES.map(row)}
        </div>
      )}

      <h2 className="px-1 pb-2 pt-6 text-lg font-extrabold">Dowód i ustawienia</h2>
      <div className="overflow-hidden rounded-[28px]"
        style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
        {extra.map(row)}
      </div>
    </div>
  );
}
