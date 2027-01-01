// KARCZMA / THE TAVERN v1 — rejestr 8 pomieszczeń na istniejących
// modułach (discovery 22.12.2026). Pomieszczenie nie duplikuje modułu:
// osadza go albo prowadzi do jego widoku w App. Status pomieszczenia
// liczy Tavern.tsx z runtime; tu tylko tożsamość i mapowanie.

export type TavernRoomId =
  | "hall"
  | "terminal"
  | "workshop"
  | "lab"
  | "archive"
  | "evidence"
  | "council"
  | "guardian";

export interface TavernRoom {
  id: TavernRoomId;
  /** Numer komendy mobilnej zakładki (1-8), zgodny z kolejnością. */
  n: number;
  label: string;
  en: string;
  /** Istniejący moduł pod spodem — dowód, nie marketing. */
  module: string;
  desc: string;
  /** Widok App, do którego prowadzi pełny moduł (gdy nie osadzony). */
  view: string;
}

export const TAVERN_ROOMS: TavernRoom[] = [
  {
    id: "hall", n: 1, label: "Główna sala", en: "Main Hall",
    module: "fleet (getState) + Czat agenta",
    desc: "Karty Zakonu i fleet ze stanem tylko z runtime. Rozmowa wieloagentowa idzie przez istniejący Czat — aktywny agent fleet odpowiada, wątek i receipt mają autora.",
    view: "chat",
  },
  {
    id: "terminal", n: 2, label: "Terminal Room", en: "Terminal Room",
    module: "CliAgent + TermuxPanel (allowlista, sshd S22 przez Tailscale)",
    desc: "Autoryzowany terminal: panel Termuxa osadzony wprost, pełny CLI Agent pod przyciskiem. Publiczny terminal zakazany; komendy tylko z allowlisty panelu.",
    view: "cli",
  },
  {
    id: "workshop", n: 3, label: "Warsztat", en: "Workshop",
    module: "CodeSpace (Mini IDE, worker poza APK)",
    desc: "CodeSpace osadzony wprost. Bez workera zakładki wykonawcze są BLOCKED — to uczciwy wynik, nie fake-PASS.",
    view: "codespace",
  },
  {
    id: "lab", n: 4, label: "Laboratorium", en: "Laboratory",
    module: "Sandbox (adapter:sandbox, gated) + graf Karczma Sandbox",
    desc: "Izolowane testy bez sieci i sekretów. W standalone brak executora Sandbox — BLOCKED do podpięcia workera; prototyp grafu PR→worker→test→dowód żyje poza APK.",
    view: "code",
  },
  {
    id: "archive", n: 5, label: "Archiwum", en: "Archive",
    module: "NeurOSA przez MCP (remember/recall za gate'em)",
    desc: "Wspólna pamięć Zakonu. Status z prawdziwego testu MCP; bez konfiguracji BLOCKED/NIEPODPIĘTY, zapis tylko za Human Gate.",
    view: "mcp",
  },
  {
    id: "evidence", n: 6, label: "Sala dowodów", en: "Evidence Hall",
    module: "OSA Proof: receipti + Mission Replay + graf dowodów",
    desc: "Replay misji osadzony wprost: kroki, graf task→evidence→receipt→anchor i workflowy z prawdziwych wierszy bazy.",
    view: "replay",
  },
  {
    id: "council", n: 7, label: "Sala narad", en: "Council Room",
    module: "Assemble the Order (order/OrderSection, assembleOrder)",
    desc: "Składanie zespołu Zakonu i kolejności misji za Human Gate. Walidacja prawdziwym assembleOrder(); delegowanie wykonania dopiero przez koordynatora.",
    view: "order",
  },
  {
    id: "guardian", n: 8, label: "Guardian", en: "Guardian",
    module: "guardian/core + context (kontekst tavern)",
    desc: "TEACH/GUIDE/EXECUTE/VERIFY/RECOVERY i komendy 0-9. Guardian nie zatwierdza gate sam i nie jest dowodem wykonania; STOP (0) działa zawsze.",
    view: "home",
  },
];

export const roomById = (id: TavernRoomId): TavernRoom =>
  TAVERN_ROOMS.find((r) => r.id === id) ?? TAVERN_ROOMS[0]!;
