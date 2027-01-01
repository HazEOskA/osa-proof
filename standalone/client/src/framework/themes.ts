// Motywy Framework (docs OSA Framework): 7 dark + 5 light presetów jako
// CSS variables + import/export osa.theme.v1. Integracja z LookFeel:
// LookFeel nadal rządzi appearance/accent/font/darkBackground (server-side);
// preset ustawia appearance+accent w settings i dokłada pełny zestaw
// zmiennych (--bg/--surface/--surface-2/--text/--dim/--border/--accent/
// --on-accent) jako override w localStorage, reaplikowany przez App.tsx
// po themeVars(). Wyłączenie presetu = powrót do czystego LookFeel.

import { durableRemove, durableSet } from "../durable-config";
export type FwThemeVars = {
  "--bg": string; "--surface": string; "--surface-2": string;
  "--text": string; "--dim": string; "--border": string;
  "--accent": string; "--on-accent": string;
};

export type FwTheme = {
  schema: "osa.theme.v1";
  id: string;
  name: string;
  mode: "dark" | "light";
  vars: FwThemeVars;
};

const VAR_KEYS = ["--bg", "--surface", "--surface-2", "--text", "--dim", "--border", "--accent", "--on-accent"] as const;
const HEX6 = /^#[0-9a-fA-F]{6}$/;
export const THEME_MAX_BYTES = 24 * 1024;
export const COMMUNITY_MAX = 20;
const ACTIVE_KEY = "osa.theme.v1.active";
const COMMUNITY_KEY = "osa.theme.v1.community";

function t(id: string, name: string, mode: "dark" | "light", v: [string, string, string, string, string, string, string, string]): FwTheme {
  return {
    schema: "osa.theme.v1", id, name, mode,
    vars: { "--bg": v[0], "--surface": v[1], "--surface-2": v[2], "--text": v[3], "--dim": v[4], "--border": v[5], "--accent": v[6], "--on-accent": v[7] },
  };
}

export const FW_PRESETS: FwTheme[] = [
  // dark
  t("proof", "Proof", "dark", ["#05051f", "#171736", "#1e1e42", "#f4f4ff", "#a5a5c8", "#2a2a55", "#4a7dff", "#ffffff"]),
  t("osa-black-gold", "OSA black/gold", "dark", ["#0a0906", "#171410", "#221d15", "#f7f0dd", "#b8ab8d", "#38301f", "#d4a017", "#141005"]),
  t("vercel-black", "Vercel black", "dark", ["#000000", "#0a0a0a", "#171717", "#fafafa", "#a1a1a1", "#262626", "#ffffff", "#000000"]),
  t("graphite", "Graphite", "dark", ["#16181d", "#1f222a", "#292d37", "#eceef4", "#9aa1b1", "#343945", "#7dd3fc", "#0b1220"]),
  t("midnight", "Midnight", "dark", ["#050a24", "#0d1538", "#141e4a", "#eef1ff", "#9aa8d8", "#22306b", "#818cf8", "#0a0f2e"]),
  t("forest", "Forest", "dark", ["#07120c", "#0e2016", "#16301f", "#e9f7ee", "#93b8a2", "#22452f", "#34d399", "#04120a"]),
  t("plum", "Plum", "dark", ["#160a1c", "#241233", "#301a44", "#f7ecff", "#bda3d4", "#43265e", "#e879f9", "#2a0a33"]),
  // light
  t("porcelain", "Porcelain", "light", ["#f7f7fa", "#ffffff", "#ececf2", "#17171f", "#55556b", "#dcdce8", "#2b4bff", "#ffffff"]),
  t("sand", "Sand", "light", ["#f6f0e4", "#fffaf0", "#efe3cd", "#2a2113", "#6b5b3e", "#e0d0ae", "#b45309", "#ffffff"]),
  t("sky", "Sky", "light", ["#eaf3fe", "#ffffff", "#dbeafe", "#0c2238", "#46617d", "#bfdbfe", "#0369a1", "#ffffff"]),
  t("mint", "Mint", "light", ["#e9f8f1", "#ffffff", "#d3f0e0", "#0c2a1c", "#3f6b55", "#a9dec2", "#047857", "#ffffff"]),
  t("rose", "Rose", "light", ["#fdf0f3", "#ffffff", "#fbe0e7", "#33121c", "#7a4a58", "#f3c3d0", "#be123c", "#ffffff"]),
];

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** Walidacja osa.theme.v1: schemat, hex 6-znakowy, kontrast tekstu ≥4.5:1, limit 24KB. */
export function validateTheme(raw: unknown, byteLength?: number): { ok: true; theme: FwTheme } | { ok: false; reason: string } {
  if (byteLength !== undefined && byteLength > THEME_MAX_BYTES)
    return { ok: false, reason: `Plik motywu ma ${byteLength} B — limit to ${THEME_MAX_BYTES} B (24KB).` };
  if (typeof raw !== "object" || raw === null) return { ok: false, reason: "Motyw musi być obiektem JSON." };
  const o = raw as Record<string, unknown>;
  if (o.schema !== "osa.theme.v1") return { ok: false, reason: `schema musi być "osa.theme.v1" (jest: ${String(o.schema)}).` };
  if (typeof o.name !== "string" || !o.name.trim() || o.name.length > 64)
    return { ok: false, reason: "name: wymagany tekst 1–64 znaki." };
  if (o.mode !== "dark" && o.mode !== "light") return { ok: false, reason: 'mode musi być "dark" albo "light".' };
  if (typeof o.vars !== "object" || o.vars === null) return { ok: false, reason: "Brak obiektu vars." };
  const vars = o.vars as Record<string, unknown>;
  for (const k of VAR_KEYS) {
    const v = vars[k];
    if (typeof v !== "string" || !HEX6.test(v))
      return { ok: false, reason: `${k}: wymagany hex 6-znakowy #RRGGBB (jest: ${String(v)}).` };
  }
  const v = vars as unknown as FwThemeVars;
  for (const bgKey of ["--bg", "--surface"] as const) {
    const c = contrast(v["--text"], v[bgKey]);
    if (c < 4.5) return { ok: false, reason: `Kontrast --text na ${bgKey} to ${c.toFixed(2)}:1 — wymagane ≥4.5:1.` };
  }
  const id = typeof o.id === "string" && /^[a-z0-9-]{1,48}$/.test(o.id)
    ? o.id
    : `community-${o.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}`;
  return { ok: true, theme: { schema: "osa.theme.v1", id, name: o.name.trim(), mode: o.mode, vars: v } };
}

export function readActiveTheme(): FwTheme | null {
  try {
    const raw = localStorage.getItem(ACTIVE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const res = validateTheme(parsed, raw.length);
    return res.ok ? res.theme : null;
  } catch {
    return null;
  }
}

export function applyThemeVars(root: HTMLElement, theme: FwTheme): void {
  for (const k of VAR_KEYS) root.style.setProperty(k, theme.vars[k]);
  root.style.colorScheme = theme.mode;
  document.body.style.background = theme.vars["--bg"];
}

/** Wywoływane z App.tsx po themeVars() — aktywny preset nadpisuje LookFeel. */
export function applyActiveFwTheme(root: HTMLElement): void {
  const theme = readActiveTheme();
  if (theme) applyThemeVars(root, theme);
}

export function saveActiveTheme(theme: FwTheme | null): void {
  try {
    if (theme) durableSet(ACTIVE_KEY, JSON.stringify(theme));
    else durableRemove(ACTIVE_KEY);
  } catch { /* localStorage niedostępny — motyw działa tylko do restartu */ }
}

export function readCommunityThemes(): FwTheme[] {
  try {
    const raw = localStorage.getItem(COMMUNITY_KEY);
    if (!raw) return [];
    const arr: unknown = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.flatMap((item) => {
      const res = validateTheme(item);
      return res.ok ? [res.theme] : [];
    }).slice(0, COMMUNITY_MAX);
  } catch {
    return [];
  }
}

export function addCommunityTheme(theme: FwTheme): { ok: true; themes: FwTheme[] } | { ok: false; reason: string } {
  const current = readCommunityThemes().filter((x) => x.id !== theme.id);
  if (current.length >= COMMUNITY_MAX)
    return { ok: false, reason: `Limit ${COMMUNITY_MAX} motywów community w localStorage — usuń któryś, zanim dodasz nowy.` };
  const themes = [...current, theme];
  try {
    durableSet(COMMUNITY_KEY, JSON.stringify(themes));
  } catch {
    return { ok: false, reason: "localStorage niedostępny lub pełny — motyw nie zapisany." };
  }
  return { ok: true, themes };
}

export function removeCommunityTheme(id: string): FwTheme[] {
  const themes = readCommunityThemes().filter((x) => x.id !== id);
  try { durableSet(COMMUNITY_KEY, JSON.stringify(themes)); } catch { /* ignore */ }
  return themes;
}
