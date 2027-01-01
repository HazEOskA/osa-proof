import { durableSet } from "../durable-config";
// Guardian personalization + onboarding + tile registry. Pure and testable.
// Prefs live in localStorage only (no secrets). Tiles point at real
// existing views; a tile without a real module must say BLOCKED/SOON.
export type GuardianAvatar = "logo" | "card";
export type GuardianEdge = "left" | "right";

export interface GuardianPrefs {
  floatingEnabled: boolean;
  docked: boolean; // hidden to screen edge, tap tab to slide back out
  edge: GuardianEdge;
  opacity: number; // 0.25..1
  size: number; // px 44..76
  avatar: GuardianAvatar;
  onboardingDone: boolean;
}

export const DEFAULT_GUARDIAN_PREFS: GuardianPrefs = {
  floatingEnabled: true,
  docked: false,
  edge: "right",
  opacity: 1,
  size: 58,
  avatar: "logo",
  onboardingDone: false,
};

export const GUARDIAN_PREFS_KEY = "osa-guardian-prefs-v1";

const clamp = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

export function sanitizeGuardianPrefs(raw: unknown): GuardianPrefs {
  const p = (raw && typeof raw === "object" ? raw : {}) as Partial<GuardianPrefs>;
  return {
    floatingEnabled: p.floatingEnabled !== false,
    docked: p.docked === true,
    edge: p.edge === "left" ? "left" : "right",
    opacity: clamp(p.opacity, 0.25, 1, DEFAULT_GUARDIAN_PREFS.opacity),
    size: Math.round(clamp(p.size, 44, 76, DEFAULT_GUARDIAN_PREFS.size)),
    avatar: p.avatar === "card" ? "card" : "logo",
    onboardingDone: p.onboardingDone === true,
  };
}

export function loadGuardianPrefs(): GuardianPrefs {
  try {
    return sanitizeGuardianPrefs(JSON.parse(localStorage.getItem(GUARDIAN_PREFS_KEY) ?? "null"));
  } catch {
    return DEFAULT_GUARDIAN_PREFS;
  }
}

export function saveGuardianPrefs(prefs: GuardianPrefs): void {
  try {
    durableSet(GUARDIAN_PREFS_KEY, JSON.stringify(sanitizeGuardianPrefs(prefs)));
  } catch { /* private mode */ }
}

// --- Onboarding: 4 tipy na start, prostym polskim, pomijalne ---
export interface OnboardingTip {
  id: string;
  title: string;
  body: string;
  actionLabel: string;
  view: string; // existing App view
}

export const ONBOARDING_TIPS: OnboardingTip[] = [
  {
    id: "agent",
    title: "1. Podepnij agenta",
    body: "W Fleet dodajesz agenta i model. Klucz zapisuje się tylko na urządzeniu/serwerze, nigdy w czacie. Bez klucza czat chmurowy pokaże BLOCKED, nie udawany wynik.",
    actionLabel: "Otwórz Fleet",
    view: "fleet",
  },
  {
    id: "memory",
    title: "2. Pamięć NeurOSA",
    body: "Pamięć działa przez MCP. W sekcji MCP sprawdzisz status połączenia i narzędzia remember/recall. Zapis do pamięci zawsze przechodzi przez Twoją zgodę.",
    actionLabel: "Otwórz MCP",
    view: "mcp",
  },
  {
    id: "qr",
    title: "3. Połącz komputer kodem QR",
    body: "Na komputerze odpal łącznik jednym kliknięciem, telefonem zeskanuj kod QR. Token nigdy nie siedzi w kodzie QR — połączenie potwierdza się samo.",
    actionLabel: "Parowanie QR",
    view: "mcp",
  },
  {
    id: "gate",
    title: "4. Human Gate i dowód",
    body: "Ważne operacje zatwierdzasz Ty — to Human Gate. Każde wykonanie zostawia receipt, który możesz zweryfikować. Komenda 0 = STOP natychmiast.",
    actionLabel: "Zobacz bramkę",
    view: "gate",
  },
];

// --- Kafelki ekranu Guardiana (styl screen 2, Karczma zamiast Codex) ---
export type TileStatus = "WORKING" | "BLOCKED" | "SOON";
export interface GuardianTile {
  id: string;
  label: string;
  sub: string;
  view: string;
  status: TileStatus;
}

export const GUARDIAN_TILES: GuardianTile[] = [
  { id: "space", label: "Przestrzeń", sub: "OSA Proof, receipti, status", view: "home", status: "WORKING" },
  { id: "projects", label: "Projekty", sub: "repozytoria i PR-y", view: "repo", status: "WORKING" },
  { id: "scheduled", label: "Zaplanowane", sub: "powiadomienia i kolejka", view: "notifications", status: "WORKING" },
  { id: "tavern", label: "Karczma", sub: "agenci Zakonu, sesje, pomieszczenia", view: "tavern", status: "WORKING" },
  { id: "plugins", label: "Wtyczki", sub: "pluginy i integracje", view: "plugins", status: "WORKING" },
  { id: "customize", label: "Dostosuj", sub: "wygląd, motyw, tekst", view: "lookfeel", status: "WORKING" },
  { id: "sites", label: "Witryny", sub: "self-hosted, własne wdrożenia", view: "selfhosted", status: "WORKING" },
  { id: "artifacts", label: "Artefakty", sub: "Replay, dowody, misje", view: "replay", status: "WORKING" },
  { id: "images", label: "Obrazy", sub: "studio maskotki Zakonu", view: "mascot", status: "WORKING" },
];
