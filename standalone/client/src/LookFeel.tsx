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

export const PREMIUM_THEMES: { id: Settings["themeId"]; name: string; light?: boolean; tokens: Record<string,string> }[] = [
  { id: "osa-premium-dark", name: "OSA Premium Dark", tokens: { "bg": "#131313", "card": "#212121", "soft": "#3A3A3A", "ink": "#F5F5F5", "muted": "#A3A3A3", "line": "#2E2E2E", "accent": "#D97757", "osa-red": "#E5484D", "amber": "#F2C14E", "green": "#6EE7A0" } },
  { id: "osa-premium-light", name: "OSA Premium Light", light: true, tokens: { "bg": "#FAF9F5", "card": "#FFFFFF", "soft": "#F0EBE3", "ink": "#1F1E1D", "muted": "#6E6860", "line": "#E8E0D5", "accent": "#D97757", "osa-red": "#C1272D", "amber": "#926210", "green": "#166534" } },
  { id: "absolutely", name: "Absolutely", tokens: { "bg": "#17141F", "card": "#211C2E", "soft": "#2E2742", "ink": "#F2EEFA", "muted": "#A79FC0", "line": "#322B47", "accent": "#9D7BFF", "osa-red": "#E5484D", "amber": "#F2C14E", "green": "#7EE2A8" } },
  { id: "ayu-dark", name: "Ayu Dark", tokens: { "bg": "#0B0E14", "card": "#11151C", "soft": "#1A212E", "ink": "#E6E1CF", "muted": "#8A919C", "line": "#232A36", "accent": "#E6B450", "osa-red": "#F07178", "amber": "#FFB454", "green": "#B8CC52" } },
  { id: "catppuccin-mocha", name: "Catppuccin Mocha", tokens: { "bg": "#1E1E2E", "card": "#181825", "soft": "#313244", "ink": "#CDD6F4", "muted": "#A6ADC8", "line": "#45475A", "accent": "#CBA6F7", "osa-red": "#F38BA8", "amber": "#F9E2AF", "green": "#A6E3A1" } },
  { id: "dracula", name: "Dracula", tokens: { "bg": "#282A36", "card": "#343746", "soft": "#44475A", "ink": "#F8F8F2", "muted": "#B8BCD4", "line": "#44475A", "accent": "#BD93F9", "osa-red": "#FF5555", "amber": "#F1FA8C", "green": "#50FA7B" } },
  { id: "everforest-dark", name: "Everforest Dark", tokens: { "bg": "#2D353B", "card": "#343F44", "soft": "#3D484D", "ink": "#D3C6AA", "muted": "#9DA9A0", "line": "#475258", "accent": "#A7C080", "osa-red": "#E67E80", "amber": "#DBBC7F", "green": "#A7C080" } },
  { id: "github-dark", name: "GitHub Dark", tokens: { "bg": "#0D1117", "card": "#161B22", "soft": "#21262D", "ink": "#E6EDF3", "muted": "#8B949E", "line": "#30363D", "accent": "#2F81F7", "osa-red": "#F85149", "amber": "#D29922", "green": "#3FB950" } },
  { id: "gruvbox-dark", name: "Gruvbox Dark", tokens: { "bg": "#282828", "card": "#32302F", "soft": "#3C3836", "ink": "#EBDBB2", "muted": "#A89984", "line": "#504945", "accent": "#FABD2F", "osa-red": "#FB4934", "amber": "#FABD2F", "green": "#B8BB26" } },
  { id: "linear-dark", name: "Linear Dark", tokens: { "bg": "#0F1011", "card": "#17181A", "soft": "#23252A", "ink": "#F7F8F8", "muted": "#8A8F98", "line": "#23252A", "accent": "#5E6AD2", "osa-red": "#E5484D", "amber": "#F2C14E", "green": "#4CB782" } },
  { id: "lobster", name: "Lobster", tokens: { "bg": "#1A0F0F", "card": "#261616", "soft": "#382020", "ink": "#FBEDED", "muted": "#C4A6A6", "line": "#3A2424", "accent": "#FF5C47", "osa-red": "#FF3B30", "amber": "#FFB454", "green": "#6EE7A0" } },
];

export const LAYOUT_VARIANTS: { id: Settings["layoutVariant"]; name: string; sub: string }[] = [
  { id: "claude", name: "A · Claude", sub: "Ekran czatu jak Claude: 4 ikony, aktywna piguła 72×44, Code z niebieską kropką" },
  { id: "muse-dock", name: "B · Muse dock", sub: "Ekran czatu z pigułą composera + 5 ikon: Czat / Przestrzenie / Pomysły / Zadania / Agent" },
  { id: "osa-premium", name: "C · OSA Premium", sub: "Układ v20: dock z etykietami i lista wątków na starcie czatu" },
  { id: "android-pulpit", name: "D · Android Pulpit · domyślny", sub: "Ekran główny jak launcher Androida: tapeta z maskotką, widget statusu, siatka ikon modułów, foldery, piguła Ask Osman i dock 5 ikon" },
];

export const HOME_MODES: { id: Settings["homeMode"]; name: string; sub: string }[] = [
  { id: "agent", name: "1 · Agent · domyślny", sub: "Karta OSA z maskotką, Profil agenta / Zmień maskotkę, lista Czat / Fleet / Zakon / Karczma / CLI Agent / Network Gate / Skills ze statusami" },
  { id: "code-dev", name: "2 · Code Dev", sub: "CodeSpace / Mini IDE jako ekran główny: worker, pliki, terminal, git diff, zadania i PR" },
  { id: "ai-chat", name: "3 · AI Czat", sub: "Ekran czatu „Coffee and OSA time?” z composerem Ask Osman" },
];

export const DOCK_MODULES: { id: Settings["dockItems"][number]; name: string }[] = [
  { id: "chat", name: "Czat" }, { id: "spaces", name: "Przestrzenie" },
  { id: "ideas", name: "Pomysły" }, { id: "feed", name: "Aktualności" },
  { id: "tasks", name: "Zadania" },
  { id: "agent", name: "Agent" }, { id: "code", name: "Code" },
  { id: "guardian", name: "Guardian" }, { id: "tavern", name: "Karczma" },
  { id: "networkgate", name: "Network Gate" }, { id: "skills", name: "Skills" },
  { id: "map", name: "Mapa" },
  { id: "settings", name: "Ustawienia" },
];
export const DOCK_DEFAULT: Settings["dockItems"] = ["chat", "feed", "ideas", "tasks", "agent"];

export function fontStack(id: Settings["font"]): string {
  return FONTS.find((f) => f.id === id)?.stack ?? FONTS[0]!.stack;
}

/** Rozwiązany motyw + zmienne CSS. v20: paleta z PREMIUM_THEMES
 * (domyślnie OSA Premium Dark jak Claude app dark); istniejące
 * appearance/accent/font użytkownika zostają — akcent nadpisuje
 * akcent motywu, wybór motywu ustawia akcent motywu. */
export function themeVars(s: Settings, systemDark: boolean): { dark: boolean; vars: Record<string, string> } {
  const theme = PREMIUM_THEMES.find((t) => t.id === s.themeId) ?? PREMIUM_THEMES[0]!;
  const dark = !theme.light;
  const tk = theme.tokens;
  return {
    dark,
    vars: {
      "--bg": tk.bg!, "--surface": tk.card!, "--surface-2": tk.soft!,
      "--text": tk.ink!, "--dim": tk.muted!, "--border": tk.line!,
      "--accent": s.accent, "--on-accent": "#ffffff",
      "--osa-red": tk["osa-red"]!, "--amber": tk.amber!, "--green": tk.green!,
      "--working": tk.green!, "--soon": tk.amber!, "--broken": tk["osa-red"]!,
      "--space-surface": tk.card!, "--space-surface-alt": tk.soft!,
      "--space-muted": tk.muted!, "--space-border": tk.line!, "--space-accent": s.accent,
    },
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
        <p className="pb-1 text-[15px] font-extrabold" style={{ color: "var(--dim)" }}>Ekran główny 1 / 2 / 3</p>
        <p className="pb-3 text-sm font-semibold" style={{ color: "var(--dim)" }}>Główny przełącznik startu apki i powrotu home. Szybka zmiana też na ekranie głównym. Wybór trwały, niezależny od motywu i układu A/B/C/D.</p>
        <div className="flex flex-col" role="radiogroup" aria-label="Ekran główny 1 2 3">
          {HOME_MODES.map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={s.homeMode === m.id}
              aria-label={`Ekran główny: ${m.name}`}
              onClick={() => onChange({ homeMode: m.id })}
              className="flex items-center gap-3 border-b px-2 py-3 text-left last:border-0"
              style={{ borderColor: "var(--border)" }}>
              <span className="min-w-0 flex-1">
                <span className="block text-[16px] font-extrabold">{m.name}</span>
                <span className="block text-sm font-semibold" style={{ color: "var(--dim)" }}>{m.sub}</span>
              </span>
              {s.homeMode === m.id && <Check size={20} strokeWidth={3.5} style={{ color: "var(--accent)" }} />}
            </button>
          ))}
        </div>
      </SettingsCard>

      <div className="pt-4" />
      <SettingsCard>
        <p className="pb-1 text-[15px] font-extrabold" style={{ color: "var(--dim)" }}>Układ A / B / C / D</p>
        <p className="pb-3 text-sm font-semibold" style={{ color: "var(--dim)" }}>Styl docka i przestrzeni (Przestrzenie w docku). Niezależny od motywu i ekranu głównego 1/2/3, zapisuje się i przetrwa restart.</p>
        <div className="flex flex-col" role="radiogroup" aria-label="Tryb ekranu głównego">
          {LAYOUT_VARIANTS.map((l) => (
            <button key={l.id} type="button" role="radio" aria-checked={s.layoutVariant === l.id}
              aria-label={`Tryb ekranu głównego: ${l.name}`}
              onClick={() => onChange({ layoutVariant: l.id })}
              className="flex items-center gap-3 border-b px-2 py-3 text-left last:border-0"
              style={{ borderColor: "var(--border)" }}>
              <span className="min-w-0 flex-1">
                <span className="block text-[16px] font-extrabold">{l.name}</span>
                <span className="block text-sm font-semibold" style={{ color: "var(--dim)" }}>{l.sub}</span>
              </span>
              {s.layoutVariant === l.id && <Check size={20} strokeWidth={3.5} style={{ color: "var(--accent)" }} />}
            </button>
          ))}
        </div>
      </SettingsCard>

      <div className="pt-4" />
      <SettingsCard>
        <p className="pb-1 text-[15px] font-extrabold" style={{ color: "var(--dim)" }}>Edytowalny dół · dock</p>
        <p className="pb-3 text-sm font-semibold" style={{ color: "var(--dim)" }}>Wybierz 3–6 modułów, ustaw kolejność strzałkami. Działa w trybach 1/2/3 i układach A/B/C/D, zapisuje się na żywo.</p>
        <div className="flex flex-col" aria-label="Moduły w docku">
          {s.dockItems.map((id, i) => {
            const mod = DOCK_MODULES.find((m) => m.id === id);
            const move = (dir: -1 | 1) => {
              const next = [...s.dockItems]; const j = i + dir;
              if (j < 0 || j >= next.length) return;
              [next[i], next[j]] = [next[j]!, next[i]!]; onChange({ dockItems: next });
            };
            return (
              <div key={id} className="flex items-center gap-2 border-b px-2 py-2.5 last:border-0" style={{ borderColor: "var(--border)" }}>
                <span className="w-6 text-center text-sm font-extrabold" style={{ color: "var(--dim)" }}>{i + 1}</span>
                <span className="min-w-0 flex-1 text-[16px] font-extrabold">{mod?.name ?? id}</span>
                <button type="button" aria-label={`Dock: ${mod?.name} w górę`} disabled={i === 0} onClick={() => move(-1)} className="rounded-full px-3 py-1.5 font-extrabold disabled:opacity-30" style={{ background: "var(--surface-2)" }}>↑</button>
                <button type="button" aria-label={`Dock: ${mod?.name} w dół`} disabled={i === s.dockItems.length - 1} onClick={() => move(1)} className="rounded-full px-3 py-1.5 font-extrabold disabled:opacity-30" style={{ background: "var(--surface-2)" }}>↓</button>
                <button type="button" aria-label={`Dock: usuń ${mod?.name}`} disabled={s.dockItems.length <= 3}
                  onClick={() => onChange({ dockItems: s.dockItems.filter((x) => x !== id) })}
                  className="rounded-full px-3 py-1.5 font-extrabold disabled:opacity-30" style={{ background: "var(--surface-2)", color: "var(--osa-red)" }}>✕</button>
              </div>
            );
          })}
        </div>
        <p className="pt-4 pb-2 text-sm font-extrabold" style={{ color: "var(--dim)" }}>Dodaj moduł {s.dockItems.length >= 6 ? "(maks. 6)" : ""}</p>
        <div className="flex flex-wrap gap-2">
          {DOCK_MODULES.filter((m) => !s.dockItems.includes(m.id)).map((m) => (
            <button key={m.id} type="button" aria-label={`Dock: dodaj ${m.name}`} disabled={s.dockItems.length >= 6}
              onClick={() => onChange({ dockItems: [...s.dockItems, m.id] })}
              className="rounded-full px-4 py-2 text-sm font-extrabold disabled:opacity-30" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
              + {m.name}
            </button>
          ))}
        </div>
        <div className="pt-5">
          <SettingsToggle label="Etykiety pod ikonami docka" value={s.dockLabels}
            sub="Nazwy modułów pod ikonami na dole. Wyłączone = same ikony."
            onChange={(v) => onChange({ dockLabels: v })} />
        </div>
        <button type="button" aria-label="Resetuj dock do domyślnego"
          onClick={() => onChange({ dockItems: DOCK_DEFAULT, dockLabels: true })}
          className="mt-4 w-full rounded-full py-3 font-extrabold"
          style={{ background: "var(--surface-2)", color: "var(--text)", border: "1px solid var(--border)" }}>
          Reset docka
        </button>
      </SettingsCard>

      <div className="pt-4" />
      <SettingsCard>
        <p className="pb-1 text-[15px] font-extrabold" style={{ color: "var(--dim)" }}>Motion · animacje</p>
        <p className="pb-3 text-sm font-semibold" style={{ color: "var(--dim)" }}>Przełączane na żywo i trwałe. Reduced motion wyłącza wszystko niezależnie od ustawień.</p>
        <p className="pb-2 text-sm font-extrabold" style={{ color: "var(--dim)" }}>Intensywność</p>
        <div className="flex rounded-full p-1" style={{ background: "var(--surface-2)" }} role="radiogroup" aria-label="Motion: intensywność">
          {([["off","Off"],["subtle","Subtelne"],["normal","Normalne"],["full","Pełne"]] as const).map(([id,name]) => (
            <button key={id} type="button" role="radio" aria-checked={s.motionIntensity === id}
              aria-label={`Motion intensywność: ${name}`} onClick={() => onChange({ motionIntensity: id })}
              className="flex-1 rounded-full py-2.5 text-sm font-extrabold"
              style={s.motionIntensity === id ? { background: "var(--border)" } : { color: "var(--dim)" }}>{name}</button>
          ))}
        </div>
        <p className="pt-5 pb-2 text-sm font-extrabold" style={{ color: "var(--dim)" }}>Przejścia widoków</p>
        <div className="flex rounded-full p-1" style={{ background: "var(--surface-2)" }} role="radiogroup" aria-label="Motion: przejścia widoków">
          {([["fade","Fade"],["slide","Slide"],["scale","Scale"],["none","Brak"]] as const).map(([id,name]) => (
            <button key={id} type="button" role="radio" aria-checked={s.motionTransition === id}
              aria-label={`Motion przejścia: ${name}`} onClick={() => onChange({ motionTransition: id })}
              className="flex-1 rounded-full py-2.5 text-sm font-extrabold"
              style={s.motionTransition === id ? { background: "var(--border)" } : { color: "var(--dim)" }}>{name}</button>
          ))}
        </div>
        <div className="flex flex-col gap-5 pt-6">
          <SettingsToggle label="Animacja docka i composera" value={s.motionDock}
            sub="Aktywna ikona docka rośnie, composer wjeżdża przy otwarciu czatu."
            onChange={(v) => onChange({ motionDock: v })} />
          <SettingsToggle label="Ruch maskotki" value={s.animateCharacters}
            sub="Maskotka oddycha i porusza się przy pracy agenta."
            onChange={(v) => onChange({ animateCharacters: v })} />
          <SettingsToggle label="Animacje list i kart" value={s.motionLists}
            sub="Karty i wiersze list wjeżdżają kaskadowo."
            onChange={(v) => onChange({ motionLists: v })} />
          <SettingsToggle label="Reduced motion" value={s.reduceMotion}
            sub="Twardy stop: wyłącza animacje i przejścia w całej aplikacji."
            onChange={(v) => onChange({ reduceMotion: v })} />
        </div>
      </SettingsCard>

      <div className="pt-4" />
      <SettingsCard>
        <p className="pb-1 text-[15px] font-extrabold" style={{ color: "var(--dim)" }}>Motyw premium</p>
        <p className="pb-3 text-sm font-semibold" style={{ color: "var(--dim)" }}>Jeden domyślny: OSA Premium Dark. Reszta do wyboru, przełącza się na żywo i zapisuje.</p>
        <div className="flex flex-col" role="radiogroup" aria-label="Motyw premium">
          {PREMIUM_THEMES.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={s.themeId === t.id}
              aria-label={`Motyw: ${t.name}${t.id === "osa-premium-dark" ? " (domyślny)" : ""}`}
              onClick={() => onChange({ themeId: t.id, accent: t.tokens.accent, appearance: t.light ? "light" : "dark" })}
              className="flex items-center gap-3 border-b px-2 py-3 text-left last:border-0"
              style={{ borderColor: "var(--border)" }}>
              <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[13px] font-extrabold"
                style={{ background: t.tokens.soft, color: t.tokens.ink, border: `1px solid ${t.tokens.line}` }}>Aa</span>
              <span className="min-w-0 flex-1 text-[16px] font-extrabold">{t.name}{t.id === "osa-premium-dark" ? " · domyślny" : ""}</span>
              <span aria-hidden className="h-4 w-4 shrink-0 rounded-full" style={{ background: t.tokens.accent }} />
              {s.themeId === t.id && <Check size={20} strokeWidth={3.5} style={{ color: "var(--accent)" }} />}
            </button>
          ))}
        </div>
        <button type="button" aria-label="Przywróć motyw domyślny OSA Premium Dark"
          onClick={() => onChange({ themeId: "osa-premium-dark", accent: "#D97757", appearance: "dark" })}
          className="mt-4 w-full rounded-full py-3 font-extrabold"
          style={{ background: "var(--surface-2)", color: "var(--text)", border: "1px solid var(--border)" }}>
          Przywróć ustawienia domyślne
        </button>
      </SettingsCard>

      <div className="pt-4" />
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
