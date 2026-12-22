// Look & Feel (układ ze screenshota Osy 18.12.2026): Appearance,
// Accent, Dark Background, Font, Text Size, Loading Indicator, Characters,
// Reduce motion, Haptics, Background Artwork, Agent Chats preview.
// Każde ustawienie zapisuje się server-side i działa w całej aplikacji.
import type { ReactNode } from "react";
import { ArrowLeft, Check, ChevronUp, Grid2x2, Image, MessageSquareText, Smile, Vibrate } from "lucide-react";
import type { ApiResponse } from "./api";
import type { api } from "./api";

export type Settings = ApiResponse<typeof api, "getState">["settings"];
export type SettingsPatch = Parameters<typeof api.updateSettings>[0];

export const ACCENTS: { name: string; hex: string }[] = [
  { name: "Blue", hex: "#4a7dff" },
  { name: "Sky", hex: "#0a84ff" },
  { name: "Purple", hex: "#8b7cf6" },
  { name: "Teal", hex: "#2dd4bf" },
  { name: "Green", hex: "#4ade80" },
  { name: "Yellow", hex: "#facc15" },
  { name: "Orange", hex: "#fb923c" },
  { name: "Red", hex: "#e11d2e" },
  { name: "Pink", hex: "#f472b6" },
];

export const FONTS: { id: Settings["font"]; name: string; stack: string }[] = [
  { id: "nunito", name: "Nunito", stack: 'ui-rounded, "SF Pro Rounded", Nunito, system-ui, sans-serif' },
  { id: "system", name: "System", stack: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
  { id: "serif", name: "Serif", stack: 'Georgia, "Times New Roman", serif' },
  { id: "mono", name: "Mono", stack: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace' },
  { id: "condensed", name: "Condensed", stack: '"Arial Narrow", "Roboto Condensed", system-ui, sans-serif' },
];

export function fontStack(id: Settings["font"]): string {
  return FONTS.find((f) => f.id === id)?.stack ?? FONTS[0]!.stack;
}

/** Rozwiązany motyw + zmienne CSS dla całej aplikacji. */
export function themeVars(s: Settings, systemDark: boolean): { dark: boolean; vars: Record<string, string> } {
  const dark = s.appearance === "dark" || (s.appearance === "system" && systemDark);
  if (!dark) {
    return {
      dark,
      vars: {
        "--bg": "#f2f2f7", "--surface": "#ffffff", "--surface-2": "#e8e8f0",
        "--text": "#14141f", "--dim": "#62627a", "--border": "#d9d9e6",
        "--accent": s.accent, "--on-accent": "#ffffff",
      },
    };
  }
  const bg =
    s.darkBackground === "midnight"
      ? { "--bg": "#05051f", "--surface": "#171736", "--surface-2": "#1e1e42", "--border": "#2a2a55" }
      : s.darkBackground === "gray"
        ? { "--bg": "#1c1c1e", "--surface": "#2c2c2e", "--surface-2": "#3a3a3c", "--border": "#48484a" }
        : { "--bg": "#000000", "--surface": "#171717", "--surface-2": "#232323", "--border": "#2e2e2e" };
  return {
    dark,
    vars: { ...bg, "--text": "#f5f5f7", "--dim": "#9a9aa5", "--accent": s.accent, "--on-accent": "#ffffff" },
  };
}

/** Wskaźnik ładowania: 15 wariantów siatki (piksele / kule / kropki). */
export function LoadingIndicator({ variant, size = 44 }: { variant: number; size?: number }) {
  const kind = variant < 5 ? "pixels" : variant < 10 ? "orb" : "dots";
  const seed = variant % 5;
  if (kind === "orb") {
    return (
      <span aria-hidden className="relative inline-block shrink-0" style={{ width: size, height: size }}>
        <span
          className="lf-orb absolute inset-0 rounded-full"
          style={{
            background: `radial-gradient(circle at ${30 + seed * 10}% 32%, #fff7d6 0%, var(--accent) 42%, #571a13 78%, transparent 82%)`,
            animationDelay: `${seed * 0.16}s`,
          }}
        />
        <span className="lf-ring absolute inset-0 rounded-full border border-white/25" style={{ animationDelay: `${seed * 0.2}s` }} />
      </span>
    );
  }
  if (kind === "pixels") {
    return (
      <span aria-hidden className="inline-grid shrink-0 grid-cols-5" style={{ width: size, height: size, gap: size * 0.05 }}>
        {Array.from({ length: 25 }, (_, i) => {
          const x = i % 5, y = Math.floor(i / 5);
          const wave = seed === 0 ? x + y : seed === 1 ? y : seed === 2 ? Math.abs(x - 2) + Math.abs(y - 2) : seed === 3 ? (x * y) % 5 : (i * 7) % 9;
          return (
            <span key={i} className="lf-pixel rounded-[2px]" style={{ background: "var(--accent)", animationDelay: `${wave * 0.11}s` }} />
          );
        })}
      </span>
    );
  }
  return (
    <span aria-hidden className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      <span
        className="lf-dots absolute inset-0 rounded-full"
        style={{
          background: `radial-gradient(circle, var(--accent) ${1 + seed * 0.25}px, transparent ${1.6 + seed * 0.25}px) 0 0/${5 + seed}px ${5 + seed}px`,
          maskImage: "radial-gradient(circle, #000 58%, transparent 72%)",
          WebkitMaskImage: "radial-gradient(circle, #000 58%, transparent 72%)",
          animationDuration: `${1.1 + seed * 0.28}s`,
        }}
      />
      {seed === 4 && <span className="lf-ring absolute inset-[6%] rounded-full border-2" style={{ borderColor: "var(--accent)" }} />}
    </span>
  );
}

export function SettingsCard({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-[26px] p-5" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
      {children}
    </div>
  );
}
export function SettingsLabel({ children }: { children: ReactNode }) {
  return <h2 className="px-1 pt-6 pb-2 text-[15px] font-extrabold" style={{ color: "var(--dim)" }}>{children}</h2>;
}
export function SettingsToggle({
  label, sub, value, onChange, icon,
}: {
  label: string; sub?: string; value: boolean; onChange: (v: boolean) => void; icon?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-[17px] font-extrabold">{icon}{label}</p>
        {sub && <p className="pt-1 text-sm leading-snug font-semibold" style={{ color: "var(--dim)" }}>{sub}</p>}
      </div>
      <button
        type="button" role="switch" aria-checked={value} aria-label={label}
        onClick={() => onChange(!value)}
        className="relative h-9 w-16 shrink-0 rounded-full transition-colors"
        style={{ background: value ? "var(--accent)" : "var(--border)" }}
      >
        <span className="absolute top-1 h-7 w-7 rounded-full bg-white shadow transition-all" style={{ left: value ? 32 : 4 }} />
      </button>
    </div>
  );
}

export function LookFeelScreen({
  settings, onBack, onChange,
}: {
  settings: Settings;
  onBack: () => void;
  onChange: (patch: SettingsPatch) => void;
}) {
  const s = settings;
  const darkBgs: { id: Settings["darkBackground"]; name: string; bg: string; card: string }[] = [
    { id: "midnight", name: "Midnight", bg: "#0a0a2e", card: "#1b1b4d" },
    { id: "black", name: "Black", bg: "#000000", card: "#232323" },
    { id: "gray", name: "Gray", bg: "#2c2c2e", card: "#48484a" },
  ];
  return (
    <div className="pb-10">
      <div className="flex items-center gap-4 pt-2 pb-4">
        <button type="button" aria-label="Wróć do ustawień" onClick={onBack}
          className="flex h-12 w-12 items-center justify-center rounded-full"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
          <ArrowLeft size={22} />
        </button>
        <h1 className="text-2xl font-extrabold">Look &amp; Feel</h1>
      </div>

      <SettingsCard>
        <p className="pb-3 text-[15px] font-extrabold" style={{ color: "var(--dim)" }}>Appearance</p>
        <div className="flex rounded-full p-1" style={{ background: "var(--surface-2)" }} role="radiogroup" aria-label="Appearance">
          {(["system", "light", "dark"] as const).map((a) => (
            <button key={a} type="button" role="radio" aria-checked={s.appearance === a}
              aria-label={`Appearance: ${a}`} onClick={() => onChange({ appearance: a })}
              className="flex-1 rounded-full py-2.5 font-extrabold capitalize transition-colors"
              style={s.appearance === a ? { background: "var(--border)", color: "var(--text)" } : { color: "var(--dim)" }}>
              {a}
            </button>
          ))}
        </div>
        <p className="pt-6 pb-3 text-[15px] font-extrabold" style={{ color: "var(--dim)" }}>Accent</p>
        <div className="grid grid-cols-5 gap-4 px-1">
          {ACCENTS.map((a) => (
            <button key={a.hex} type="button" aria-label={`Accent: ${a.name}`}
              aria-pressed={s.accent.toLowerCase() === a.hex}
              onClick={() => onChange({ accent: a.hex })}
              className="flex aspect-square items-center justify-center rounded-full text-white"
              style={{ background: a.hex, outline: s.accent.toLowerCase() === a.hex ? "3px solid var(--text)" : "none", outlineOffset: 2 }}>
              {s.accent.toLowerCase() === a.hex && <Check size={20} strokeWidth={3.5} />}
            </button>
          ))}
          <label className="relative flex aspect-square cursor-pointer items-center justify-center rounded-full"
            style={{ background: "conic-gradient(#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)" }}
            aria-label="Accent: własny kolor">
            <input type="color" aria-label="Własny kolor akcentu" value={s.accent}
              onChange={(e) => onChange({ accent: e.target.value })}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
            {!ACCENTS.some((a) => a.hex === s.accent.toLowerCase()) && (
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-black"><Check size={16} strokeWidth={3.5} /></span>
            )}
          </label>
        </div>
      </SettingsCard>

      <SettingsLabel>Dark Background</SettingsLabel>
      <div className="grid grid-cols-3 gap-3">
        {darkBgs.map((b) => (
          <button key={b.id} type="button" aria-label={`Dark Background: ${b.name}`}
            aria-pressed={s.darkBackground === b.id}
            onClick={() => onChange({ darkBackground: b.id, appearance: s.appearance === "light" ? "dark" : s.appearance })}
            className="rounded-[22px] p-3 text-left"
            style={{
              background: b.bg, color: "#fff",
              border: s.darkBackground === b.id ? "2.5px solid var(--accent)" : "1px solid var(--border)",
            }}>
            <span className="block h-9 rounded-xl" style={{ background: b.card }} aria-hidden />
            <span className="flex items-center justify-between gap-1 pt-3 text-[14px] font-extrabold whitespace-nowrap">
              {b.name}
              {s.darkBackground === b.id
                ? <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white" style={{ background: "var(--accent)" }}><Check size={13} strokeWidth={3.5} /></span>
                : <span className="h-5 w-5 shrink-0 rounded-full border-2 border-white/40" aria-hidden />}
            </span>
          </button>
        ))}
      </div>

      <SettingsLabel>Font</SettingsLabel>
      <SettingsCard>
        <div className="flex flex-col gap-1" role="radiogroup" aria-label="Font">
          {FONTS.map((f) => (
            <button key={f.id} type="button" role="radio" aria-checked={s.font === f.id}
              aria-label={`Font: ${f.name}`} onClick={() => onChange({ font: f.id })}
              className="flex items-center justify-between rounded-2xl px-4 py-3 text-left"
              style={s.font === f.id ? { background: "var(--surface-2)" } : undefined}>
              <span style={{ fontFamily: f.stack }} className="text-[17px] font-extrabold">{f.name}</span>
              {s.font === f.id
                ? <span style={{ color: "var(--accent)" }}><Check size={20} strokeWidth={3.5} /></span>
                : <ChevronUp size={18} style={{ color: "var(--dim)" }} aria-hidden />}
            </button>
          ))}
        </div>
        <p className="px-1 pt-4 text-[17px] font-extrabold" style={{ fontFamily: fontStack(s.font) }}>
          A clear view of your conversations.
        </p>
        <p className="px-1 pt-1 text-[15px] font-bold" style={{ fontFamily: fontStack(s.font), color: "var(--dim)" }}>
          Agent działa. Dowód zostaje. CLAIM ≠ PROOF.
        </p>
      </SettingsCard>

      <SettingsLabel>Text Size</SettingsLabel>
      <SettingsCard>
        <div className="flex rounded-full p-1" style={{ background: "var(--surface-2)" }} role="radiogroup" aria-label="Text Size">
          {(["system", "custom"] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={s.textSizeMode === m}
              aria-label={`Text Size: ${m}`} onClick={() => onChange({ textSizeMode: m })}
              className="flex-1 rounded-full py-2.5 font-extrabold capitalize"
              style={s.textSizeMode === m ? { background: "var(--border)" } : { color: "var(--dim)" }}>
              {m === "system" ? "System" : `Custom · ${s.textScale}%`}
            </button>
          ))}
        </div>
        <input type="range" min={85} max={125} step={5} value={s.textScale}
          aria-label="Rozmiar tekstu w procentach"
          onChange={(e) => onChange({ textScale: Number(e.target.value), textSizeMode: "custom" })}
          className="lf-range mt-6 w-full" />
        <div className="flex justify-between pt-1 text-sm font-extrabold" style={{ color: "var(--dim)" }}>
          <span>A</span><span>{s.textSizeMode === "system" ? "System (100%)" : `${s.textScale}%`}</span><span className="text-lg">A</span>
        </div>
      </SettingsCard>

      <SettingsLabel>Loading Indicator</SettingsLabel>
      <SettingsCard>
        <p className="flex items-center gap-2 pb-4 text-[17px] font-extrabold"><Grid2x2 size={20} /> Loading Indicator</p>
        <div className="grid grid-cols-5 gap-3">
          {Array.from({ length: 15 }, (_, i) => (
            <button key={i} type="button" aria-label={`Loading Indicator: wariant ${i + 1}`}
              aria-pressed={s.loadingIndicator === i}
              onClick={() => onChange({ loadingIndicator: i })}
              className="flex aspect-square items-center justify-center rounded-[18px]"
              style={{
                background: "var(--surface-2)",
                border: s.loadingIndicator === i ? "2.5px solid var(--accent)" : "1px solid transparent",
              }}>
              <LoadingIndicator variant={i} size={40} />
            </button>
          ))}
        </div>
        <p className="pt-4 text-sm font-semibold" style={{ color: "var(--dim)" }}>
          Plays while agents and tools are working.
        </p>
      </SettingsCard>

      <div className="pt-6">
        <SettingsCard>
          <p className="flex items-center gap-2 pb-3 text-[17px] font-extrabold"><Smile size={20} /> Characters</p>
          <SettingsToggle label="Animate bot characters" value={s.animateCharacters}
            sub="Bot characters breathe while idle and move about while an agent is working. Turn this off to keep them still."
            onChange={(v) => onChange({ animateCharacters: v })} />
        </SettingsCard>
      </div>

      <div className="pt-4">
        <SettingsCard>
          <SettingsToggle label="Reduce motion" value={s.reduceMotion}
            sub="Wyłącza animacje i przejścia w całej aplikacji."
            onChange={(v) => onChange({ reduceMotion: v })} />
        </SettingsCard>
      </div>

      <div className="pt-4">
        <SettingsCard>
          <p className="flex items-center gap-2 pb-3 text-[17px] font-extrabold"><Vibrate size={20} /> Interaction</p>
          <SettingsToggle label="Haptics" value={s.haptics}
            sub="Plays subtle tactile feedback for selections, confirmations, and errors."
            onChange={(v) => onChange({ haptics: v })} />
        </SettingsCard>
      </div>

      <div className="pt-4">
        <SettingsCard>
          <p className="flex items-center gap-2 pb-3 text-[17px] font-extrabold"><Image size={20} /> Background Artwork</p>
          <SettingsToggle label="Show background artwork" value={s.backgroundArtwork}
            sub="Shows illustrations at the bottom of Agents, Projects and the menu."
            onChange={(v) => onChange({ backgroundArtwork: v })} />
        </SettingsCard>
      </div>

      <div className="pt-4">
        <SettingsCard>
          <p className="flex items-center gap-2 pb-3 text-[17px] font-extrabold"><MessageSquareText size={20} /> Agent Chats</p>
          <SettingsToggle label="Show message preview" value={s.showMessagePreview}
            sub="Podgląd ostatniej wiadomości na liście czatów i ekranie głównym."
            onChange={(v) => onChange({ showMessagePreview: v })} />
        </SettingsCard>
      </div>
    </div>
  );
}
