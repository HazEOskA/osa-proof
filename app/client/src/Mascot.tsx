// Maskotka agenta — dokładnie postać z grafik Osy: czarna figura
// w wielkim kapturze, twarz całkowicie czarna, tylko świecące czerwone oczy.
// Idle = wgrana grafika (palec w kamerę). Czynności przy laptopie to kadry
// z grafik Osy (19.12.2026): verifying (panel VERIFIED/PASS), analyzing
// (analiza łańcucha), planning (checklist Plan/Thought, ręka pod brodą),
// thinking (analiza stanu, ręka pod brodą); working/searching to wcześniejsze
// kadry tej samej postaci. Stan bierze się wyłącznie z realnej aktywności
// (mutacje/query/czat), żadnej udawanej pracy; pigułka przy maskotce pokazuje
// nazwę czynności po polsku. Dotyk = reakcja i dymek z prawdziwym statusem.
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";

export type MascotItem = ApiResponse<typeof api, "getMascots">["items"][number];

/** Galeria maskotek + aktywna; jeden cache dla wszystkich widoków. */
export function useMascots() {
  return useQuery({
    queryKey: ["mascots"],
    queryFn: () => api.getMascots({}),
    staleTime: 30_000,
  });
}
import idleImg from "./assets/mascot-idle.jpg";
import workingImg from "./assets/mascot-working.webp";
import searchingImg from "./assets/mascot-searching.webp";
import verifyingImg from "./assets/mascot-verifying.webp";
import analyzingImg from "./assets/mascot-analyzing.webp";
import planningImg from "./assets/mascot-planning.webp";
import thinkingImg from "./assets/mascot-thinking.webp";

/** Startowa maskotka Osy (kadr idle) — karta w galerii studia maskotki. */
export const STARTER_MASCOT_IMG = idleImg;

export type MascotState =
  | "idle"
  | "working"
  | "searching"
  | "verifying"
  | "analyzing"
  | "planning"
  | "thinking"
  | "success"
  | "error";

/** Nazwa czynności pokazywana przy maskotce; null = brak pigułki. */
export const MASCOT_ACTIVITY: Record<MascotState, string | null> = {
  idle: null,
  working: "Pracuję…",
  searching: "Szukam statusu…",
  verifying: "Weryfikuję dowód…",
  analyzing: "Analizuję łańcuch…",
  planning: "Planuję…",
  thinking: "Analizuję stan…",
  success: null,
  error: null,
};

const DEFAULT_LINES: Record<MascotState, string[]> = {
  idle: ["CLAIM ≠ PROOF.", "Pilnuję łańcucha.", "Dawaj temat, mordo."],
  working: ["Pracuję… przeliczam hashe.", "Pieczęć w toku, gate trzyma."],
  searching: ["Szukam… skanuję dane.", "Sprawdzam status, bez zgadywania."],
  verifying: ["Weryfikuję dowód: hashe, podpis Ed25519, Merkle.", "Przeliczam, nie ufam statusowi."],
  analyzing: ["Analizuję łańcuch…", "Zadanie w toku, dowód na końcu."],
  planning: ["Planuję: stan → integralność → dowód.", "Najpierw plan, potem ruch."],
  thinking: ["Analizuję stan…", "Myślę, zanim powiem PASS."],
  success: ["PASS. Dowód trzyma."],
  error: ["FAIL. Sprawdzam, co padło."],
};

const BADGE: Record<MascotState, string> = {
  idle: "#e11d2e",
  working: "#fbbf24",
  searching: "#5b8cff",
  verifying: "#34d399",
  analyzing: "#a78bfa",
  planning: "#fbbf24",
  thinking: "#818cf8",
  success: "#34d399",
  error: "#f87171",
};

const GLOW: Record<MascotState, string> = {
  idle: "radial-gradient(ellipse 62% 52% at 50% 40%, rgba(225,29,46,0.3), transparent 70%)",
  working: "radial-gradient(ellipse 62% 52% at 50% 44%, rgba(251,191,36,0.24), transparent 70%)",
  searching: "radial-gradient(ellipse 62% 52% at 50% 44%, rgba(91,140,255,0.26), transparent 70%)",
  verifying: "radial-gradient(ellipse 62% 52% at 50% 44%, rgba(52,211,153,0.26), transparent 70%)",
  analyzing: "radial-gradient(ellipse 62% 52% at 50% 44%, rgba(167,139,250,0.3), transparent 70%)",
  planning: "radial-gradient(ellipse 62% 52% at 50% 44%, rgba(251,191,36,0.22), transparent 70%)",
  thinking: "radial-gradient(ellipse 62% 52% at 50% 44%, rgba(129,140,248,0.3), transparent 70%)",
  success: "radial-gradient(ellipse 62% 52% at 50% 42%, rgba(52,211,153,0.26), transparent 70%)",
  error: "radial-gradient(ellipse 62% 52% at 50% 42%, rgba(248,113,113,0.34), transparent 70%)",
};

type PoseKey = "idle" | "working" | "searching" | "verifying" | "analyzing" | "planning" | "thinking";

/** Która grafika pokazuje się w danym stanie. */
const POSE: Record<MascotState, PoseKey> = {
  idle: "idle",
  working: "working",
  searching: "searching",
  verifying: "verifying",
  analyzing: "analyzing",
  planning: "planning",
  thinking: "thinking",
  success: "idle",
  error: "idle",
};

/* Kadry czynności to portrety: object-cover w kwadratowym kadrze przycina
   pion, pos wybiera plaster z postacią i panelem OSA Proof. compactPos
   centruje głowę w okrągłym awatarze. */
const POSES: { key: PoseKey; src: string; pos: string; compactPos: string }[] = [
  { key: "idle", src: idleImg, pos: "50% 16%", compactPos: "50% 22%" },
  { key: "working", src: workingImg, pos: "50% 42%", compactPos: "50% 22%" },
  { key: "searching", src: searchingImg, pos: "50% 42%", compactPos: "50% 22%" },
  { key: "verifying", src: verifyingImg, pos: "50% 28%", compactPos: "38% 34%" },
  { key: "analyzing", src: analyzingImg, pos: "50% 26%", compactPos: "38% 34%" },
  { key: "planning", src: planningImg, pos: "50% 24%", compactPos: "38% 32%" },
  { key: "thinking", src: thinkingImg, pos: "50% 26%", compactPos: "38% 34%" },
];

const TYPING: MascotState[] = ["working", "verifying", "analyzing"];
const THINKING: MascotState[] = ["planning", "thinking"];

export function Mascot({
  size = 180,
  state = "idle",
  activity,
  lines,
  interactive = false,
  label = "Maskotka agenta",
  className = "",
}: {
  /** Szerokość w px; poniżej 84 px okrągły awatar z głową postaci. */
  size?: number;
  state?: MascotState;
  /** Konkretna nazwa czynności (np. „Kotwiczę na Devnecie…"); brak = nazwa wg stanu. */
  activity?: string;
  /** Prawdziwe linie statusu do dymka po dotyku; brak = linie wg stanu. */
  lines?: string[];
  interactive?: boolean;
  label?: string;
  className?: string;
}) {
  const [look, setLook] = useState({ x: 0, y: 0 });
  const [speech, setSpeech] = useState<string | null>(null);
  const [reactKey, setReactKey] = useState(0);
  const tapCount = useRef(0);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const compact = size < 84;
  const pose = POSE[state];
  const activityLabel = activity ?? MASCOT_ACTIVITY[state];
  // Własna maskotka użytkownika (zdjęcie/AI) przejmuje wszystkie stany;
  // brak aktywnej = startowe kadry czynności Osy.
  const mascots = useMascots();
  const mascotData = mascots.data;
  const custom: MascotItem | undefined =
    mascotData?.activeId != null
      ? mascotData.items.find((m) => m.id === mascotData.activeId)
      : undefined;

  useEffect(
    () => () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    },
    [],
  );

  const onPointerMove = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (!r.width || !r.height) return;
    const x = ((e.clientX - r.left) / r.width) * 2 - 1;
    const y = ((e.clientY - r.top) / r.height) * 2 - 1;
    setLook({ x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)) });
  };

  const tap = () => {
    const customLines =
      custom && (state === "idle" || state === "success" || state === "error")
        ? [
          `Jestem ${custom.name}.`,
          ...(custom.story ? [custom.story] : []),
          "Moja historia, mój dowód. CLAIM ≠ PROOF.",
        ]
      : null;
    const pool =
      lines && lines.length > 0 ? lines : customLines ?? DEFAULT_LINES[state];
    const line = pool[tapCount.current % pool.length] ?? pool[0] ?? "";
    tapCount.current += 1;
    setSpeech(line);
    setReactKey((k) => k + 1);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setSpeech(null), 3000);
  };

  const badgeSize = compact ? 18 : 27;
  const badgeIcon = (() => {
    const s = badgeSize;
    const common = {
      width: s * 0.62,
      height: s * 0.62,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "#fff",
      strokeWidth: 3,
      strokeLinecap: "round" as const,
      strokeLinejoin: "round" as const,
      "aria-hidden": true,
    };
    if (state === "searching")
      return (
        <svg {...common}>
          <circle cx="10.5" cy="10.5" r="6.5" />
          <line x1="15.5" y1="15.5" x2="21" y2="21" />
        </svg>
      );
    if (state === "verifying" || state === "success")
      return (
        <svg {...common}>
          <path d="M12 3 L19 5.5 V11 C19 16 16 19.5 12 21 C8 19.5 5 16 5 11 V5.5 Z" />
          <path d="M8.5 11.5 L11 14 L15.5 8.5" />
        </svg>
      );
    if (state === "analyzing")
      return (
        <svg {...common}>
          <line x1="5" y1="20" x2="5" y2="13" />
          <line x1="12" y1="20" x2="12" y2="8" />
          <line x1="19" y1="20" x2="19" y2="4" />
        </svg>
      );
    if (state === "planning")
      return (
        <svg {...common}>
          <path d="M9 18 h6" />
          <path d="M10 21 h4" />
          <path d="M12 3 a6 6 0 0 1 3.5 10.9 c-.7.5-1 1.2-1 2.1 h-5 c0-.9-.3-1.6-1-2.1 A6 6 0 0 1 12 3 Z" />
        </svg>
      );
    if (state === "thinking")
      return (
        <span className="flex items-end gap-[3px]" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="mascot-dot block rounded-full bg-white"
              style={{
                width: s * (0.1 + i * 0.045),
                height: s * (0.1 + i * 0.045),
                animationDelay: `${i * 0.22}s`,
              }}
            />
          ))}
        </span>
      );
    if (state === "error")
      return (
        <svg {...common}>
          <line x1="6" y1="6" x2="18" y2="18" />
          <line x1="18" y1="6" x2="6" y2="18" />
        </svg>
      );
    if (state === "working")
      return (
        <span className="flex items-center gap-[3px]" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="mascot-dot block rounded-full bg-white"
              style={{ width: s * 0.14, height: s * 0.14, animationDelay: `${i * 0.18}s` }}
            />
          ))}
        </span>
      );
    return <span className="block rounded-full bg-white" style={{ width: s * 0.3, height: s * 0.3 }} aria-hidden />;
  })();

  const inner = (
    <span
      className="relative block"
      style={{ width: size, height: compact ? size : Math.round(size * 1.04) }}
      data-state={state}
    >
      {speech && (
        <span
          role="status"
          className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1 w-max max-w-[230px] -translate-x-1/2 rounded-2xl bg-[#f4f4ff] px-3.5 py-2 text-center text-sm font-extrabold text-[#14143a] shadow-xl"
        >
          {speech}
        </span>
      )}
      {/* poświata pod postacią, kolor wg czynności */}
      <span
        aria-hidden
        className="absolute inset-0 rounded-full transition-opacity duration-500"
        style={{ background: GLOW[state] }}
      />
      <span
        key={reactKey}
        className={`mascot-look absolute inset-0 block ${reactKey > 0 ? "mascot-react" : ""}`}
        style={{
          transform: `translate(${(look.x * size * 0.016).toFixed(1)}px, ${(look.y * size * 0.01).toFixed(1)}px) rotate(${(look.x * 1.4).toFixed(2)}deg)`,
          transition: "transform 180ms ease-out",
        }}
      >
        <span
          className={`relative block h-full w-full overflow-hidden ${
            compact ? "rounded-full ring-2 ring-[#2a2a55]" : "mascot-fade"
          } ${TYPING.includes(state) ? "mascot-typing" : THINKING.includes(state) ? "mascot-think" : "mascot-breathe"}`}
        >
          {custom ? (
            <img
              key={custom.id}
              src={custom.url}
              alt=""
              aria-hidden
              draggable={false}
              className="absolute inset-0 h-full w-full object-cover"
              style={{ objectPosition: "50% 32%" }}
            />
          ) : (
            POSES.map((p) => (
              <img
                key={p.key}
                src={p.src}
                alt=""
                aria-hidden
                draggable={false}
                className="absolute inset-0 h-full w-full object-cover transition-opacity duration-500"
                style={{
                  objectPosition: compact ? p.compactPos : p.pos,
                  opacity: pose === p.key ? 1 : 0,
                }}
              />
            ))
          )}
          {(state === "searching" || state === "verifying") && !compact && (
            <span
              aria-hidden
              className={`mascot-scanbar absolute right-0 left-0 h-10 bg-gradient-to-b from-transparent to-transparent ${
                state === "verifying" ? "via-[#34d399]/25" : "via-[#5b8cff]/25"
              }`}
            />
          )}
        </span>
      </span>
      {/* pigułka czynności */}
      {activityLabel && !compact && (
        <span
          role="status"
          className="pointer-events-none absolute bottom-1 left-1/2 z-10 flex w-max max-w-[96%] -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/15 bg-[#0a0a24]/85 px-3 py-1 text-[12.5px] font-extrabold whitespace-nowrap text-white shadow-lg backdrop-blur"
        >
          <span
            aria-hidden
            className="mascot-dot block h-2 w-2 shrink-0 rounded-full"
            style={{ background: BADGE[state] }}
          />
          <span className="truncate">{activityLabel}</span>
        </span>
      )}
      {/* plakietka stanu */}
      <span
        aria-hidden
        className={`absolute z-10 flex items-center justify-center rounded-full ${
          activityLabel ? "mascot-badge" : ""
        }`}
        style={{
          width: badgeSize,
          height: badgeSize,
          right: compact ? -2 : Math.round(size * 0.04),
          bottom: compact ? -2 : Math.round(size * 0.05),
          background: BADGE[state],
          boxShadow: "0 0 0 3px #05051f",
        }}
      >
        {badgeIcon}
      </span>
    </span>
  );

  if (!interactive) {
    return (
      <span
        aria-hidden
        className={`inline-block shrink-0 ${className}`}
        onPointerMove={onPointerMove}
        onPointerLeave={() => setLook({ x: 0, y: 0 })}
      >
        {inner}
      </span>
    );
  }
  return (
    <button
      type="button"
      aria-label={`${label} — dotknij, żeby zareagowała i podała status`}
      onClick={tap}
      onPointerMove={onPointerMove}
      onPointerLeave={() => setLook({ x: 0, y: 0 })}
      className={`inline-block shrink-0 cursor-pointer rounded-[28px] ${className}`}
    >
      {inner}
    </button>
  );
}

/** Pasek czynności maskotki na ekranach roboczych (weryfikacja, pieczęć,
 * anchor, testy połączeń): awatar w kadrze czynności + jej nazwa. */
export function MascotActivityRow({
  state,
  activity,
  detail,
}: {
  state: MascotState;
  activity: string;
  detail?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-3 rounded-[24px] px-4 py-3"
      style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
    >
      <Mascot size={56} state={state} label="Maskotka agenta" />
      <span className="min-w-0">
        <span className="block truncate font-extrabold">{activity}</span>
        {detail && <span className="block truncate text-sm font-semibold text-[var(--dim)]">{detail}</span>}
      </span>
    </div>
  );
}
