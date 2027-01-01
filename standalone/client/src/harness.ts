// Answer Harness + Rich Answer Blocks (v29).
// Zasady: tylko prawdziwe kroki harnessu (intencja z promptu, trasa,
// kontekst, czas generowania, bramka receiptu, koszt UNKNOWN gdy
// nieznany); provider reasoning summary tylko gdy provider je zwrócił
// i oznaczone jako summary — zero fabrykowanego CoT. Rich blocks
// budowane wyłącznie z treści odpowiedzi/promptu; brak danych =
// UNKNOWN, symulacja przeliczana lokalnie z parametrów użytkownika.

export type DetailLevel = "off" | "summary" | "full";
export interface TraceStep {
  id: string; label: string; detail: string;
  status: "done" | "running" | "waiting" | "failed" | "gated" | "unknown";
  source: string; at: string | null;
}

export function classifyIntent(prompt: string): { intent: string; route: string; blocks: string[] } {
  const p = prompt.toLowerCase();
  const blocks: string[] = [];
  if (/workflow|proces|krok|plan|tabela/.test(p)) blocks.push("workflow");
  if (/architektur|diagram|system|moduł|komponent/.test(p)) blocks.push("architecture");
  if (/repo|kod|plik|folder|struktur/.test(p)) blocks.push("repo");
  if (/przewid|scenariusz|prognoz|symulac|co jeśli/.test(p)) blocks.push("simulation", "scenarios");
  if (/produkt|sprzedaż|cena|sklep|klient/.test(p)) blocks.push("products", "simulation");
  if (/porówn|vs\.?|różnic/.test(p)) blocks.push("comparison");
  if (/historia|oś czasu|kiedy|timeline/.test(p)) blocks.push("timeline");
  const intent =
    /audyt|sprawdź|zweryfikuj/.test(p) ? "audyt/weryfikacja"
    : /zbuduj|zrób|napraw|wdroż/.test(p) ? "budowa/naprawa (mutacja za Gate 0)"
    : /przewid|symulac|scenariusz/.test(p) ? "przewidywanie/symulacja"
    : /produkt|sprzedaż|biznes/.test(p) ? "produkt/biznes"
    : /jak|dlaczego|co to|wyjaśnij/.test(p) ? "wyjaśnienie"
    : "rozmowa/zadanie";
  return { intent, route: "harness: czat OSA → agent (fleet) → bramka receiptu", blocks: [...new Set(blocks)] };
}

export function buildTrace(args: {
  prompt: string; agentName: string; connection: string;
  durationMs: number | null; contextCount: number | null;
  thought: string | null; detailLevel: DetailLevel; finishedAt?: string | null;
}): TraceStep[] {
  if (args.detailLevel === "off") return [];
  const { intent, route, blocks } = classifyIntent(args.prompt);
  const steps: TraceStep[] = [
    { id: "intent", label: "Intencja", detail: intent, status: "done", source: "klasyfikator harnessu (prompt)", at: null },
    { id: "route", label: "Trasa", detail: `${route}; agent: ${args.agentName}; połączenie: ${args.connection}`, status: "done", source: "fleet/ustawienia agenta", at: null },
    { id: "context", label: "Źródła/kontekst", detail: args.contextCount != null ? `${args.contextCount} wiadomości kontekstu + stan łańcucha/repo/portfela server-side` : "UNKNOWN — brak metadanych kontekstu", status: args.contextCount != null ? "done" : "unknown", source: "server (agentContext)", at: null },
    { id: "tools", label: "Narzędzia/skille/pluginy", detail: "Brak wywołań narzędzi w tej odpowiedzi (czat bez tool-calli); pluginy dostają zdarzenia proof-core po pieczęci", status: "done", source: "harness (brak tool-call = jawnie)", at: null },
    { id: "generate", label: "Generowanie", detail: args.durationMs != null ? `${(args.durationMs / 1000).toFixed(1)} s` : "czas UNKNOWN", status: "done", source: "pomiar server-side", at: args.finishedAt ?? null },
    { id: "cost", label: "Koszt", detail: "UNKNOWN — provider czatu nie raportuje kosztu tej odpowiedzi (Claude/CASH GUARD liczy osobno)", status: "unknown", source: "brak danych providera", at: null },
    { id: "gate", label: "Bramka", detail: "Receipt tylko za Gate 0 człowieka; agent nie wykonuje mutacji z czatu", status: "gated", source: "polityka OSA Proof", at: null },
  ];
  if (blocks.length) steps.push({ id: "blocks", label: "Rich blocks", detail: blocks.join(", "), status: "done", source: "harness (intencja + treść odpowiedzi)", at: null });
  if (args.thought) {
    steps.push({
      id: "reasoning-summary", label: "Reasoning summary providera",
      detail: args.detailLevel === "full" ? args.thought : args.thought.slice(0, 240),
      status: "done", source: "provider (summary, nie pełny CoT)", at: null,
    });
  }
  return args.detailLevel === "summary" ? steps.filter((s) => ["intent", "route", "generate", "gate"].includes(s.id)) : steps;
}

// --- Rich blocks z treści odpowiedzi ---
export type RichBlock =
  | { kind: "workflow"; title: string; headers: string[]; rows: string[][]; source: string }
  | { kind: "architecture"; title: string; nodes: string[]; source: string }
  | { kind: "repo"; title: string; paths: string[]; source: string }
  | { kind: "timeline"; title: string; items: { when: string; what: string }[]; source: string }
  | { kind: "comparison"; title: string; pros: string[]; cons: string[]; source: string }
  | { kind: "products"; title: string; cards: { name: string; detail: string }[]; source: string }
  | { kind: "scenarios"; title: string; items: string[]; source: string }
  | { kind: "simulation"; title: string; source: string };

export function parseRichBlocks(prompt: string, answer: string): RichBlock[] {
  const { blocks: wanted } = classifyIntent(prompt);
  const out: RichBlock[] = [];
  const lines = answer.split("\n").map((l) => l.trim()).filter(Boolean);

  // Tabela markdown z odpowiedzi
  const tableLines = lines.filter((l) => l.startsWith("|") && l.endsWith("|"));
  if (tableLines.length >= 3) {
    const cells = (l: string) => l.slice(1, -1).split("|").map((c) => c.trim());
    const headers = cells(tableLines[0]);
    const rows = tableLines.slice(2).map(cells).filter((r) => r.length === headers.length);
    if (rows.length) out.push({ kind: "workflow", title: "Tabela workflow (z odpowiedzi)", headers, rows, source: "treść odpowiedzi" });
  } else if (wanted.includes("workflow")) {
    const steps = lines.filter((l) => /^(\d+[.)]|[-*])\s+/.test(l)).slice(0, 12)
      .map((l) => l.replace(/^(\d+[.)]|[-*])\s+/, ""));
    if (steps.length >= 3) out.push({
      kind: "workflow", title: "Workflow (kroki z odpowiedzi)",
      headers: ["#", "Krok", "Status"], rows: steps.map((s, i) => [String(i + 1), s, "UNKNOWN — do potwierdzenia"]),
      source: "treść odpowiedzi",
    });
  }

  if (wanted.includes("architecture")) {
    const nodes = [...new Set(lines
      .flatMap((l) => l.split(/→|->|\+|,|;/).map((x) => x.trim()))
      .filter((x) => x.length >= 3 && x.length <= 40 && /^[A-ZĄĆĘŁŃÓŚŹŻ0-9]/.test(x))
      .slice(0, 10))];
    if (nodes.length >= 3) out.push({ kind: "architecture", title: "Architektura (komponenty z odpowiedzi)", nodes, source: "treść odpowiedzi" });
  }

  const paths: string[] = [...new Set((answer.match(/[\w.-]+(?:\/[\w.-]+)+\/?/g) ?? ([] as string[]))
    .filter((p) => !p.startsWith("http") && p.length <= 80))].slice(0, 20);
  if (wanted.includes("repo") && paths.length) out.push({ kind: "repo", title: "Mapa repo (ścieżki z odpowiedzi)", paths, source: "treść odpowiedzi" });

  const dates = lines.flatMap((l) => {
    const m = l.match(/(\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.\d{4})/);
    return m ? [{ when: m[1], what: l.slice(0, 140) }] : [];
  }).slice(0, 12);
  if (wanted.includes("timeline") && dates.length >= 2) out.push({ kind: "timeline", title: "Oś czasu (daty z odpowiedzi)", items: dates, source: "treść odpowiedzi" });

  if (wanted.includes("comparison")) {
    const pros = lines.filter((l) => /^(\+|plus|zalet)/i.test(l)).slice(0, 8);
    const cons = lines.filter((l) => /^(-|minus|wad|ryzyk)/i.test(l)).slice(0, 8);
    if (pros.length || cons.length) out.push({ kind: "comparison", title: "Porównanie (z odpowiedzi)", pros, cons, source: "treść odpowiedzi" });
  }

  if (wanted.includes("products")) {
    const cards = lines.filter((l) => /^#{1,3}\s+/.test(l) || /^\*\*[^*]+\*\*/.test(l)).slice(0, 8)
      .map((l) => ({ name: l.replace(/^#{1,3}\s+/, "").replace(/\*\*/g, "").slice(0, 60), detail: "Szczegóły w treści odpowiedzi; cena/dostępność UNKNOWN bez źródła" }));
    if (cards.length) out.push({ kind: "products", title: "Karty produktów (z odpowiedzi)", cards, source: "treść odpowiedzi" });
  }

  if (wanted.includes("scenarios")) {
    const items = lines.filter((l) => /scenariusz|optymist|pesymist|bazow|%/.test(l.toLowerCase())).slice(0, 8);
    if (items.length) out.push({ kind: "scenarios", title: "Przewidywania/scenariusze (z odpowiedzi, nie dowód)", items, source: "treść odpowiedzi — hipotezy, CLAIM ≠ PROOF" });
  }

  if (wanted.includes("simulation")) {
    out.push({ kind: "simulation", title: "Symulacja lokalna (parametry ustawiasz Ty)", source: "przeliczenie lokalne; liczby wejściowe od użytkownika, nie z modelu" });
  }
  return out;
}

export interface SimParams { pricePln: number; customers: number; growthPct: number; costPln: number; months: number }
export function runSimulation(p: SimParams): { month: number; customers: number; revenue: number; profit: number }[] {
  const out = [];
  let customers = Math.max(0, p.customers);
  for (let m = 1; m <= Math.min(36, Math.max(1, p.months)); m++) {
    const revenue = Math.round(customers * p.pricePln * 100) / 100;
    out.push({ month: m, customers: Math.round(customers), revenue, profit: Math.round((revenue - p.costPln) * 100) / 100 });
    customers *= 1 + p.growthPct / 100;
  }
  return out;
}

export function usageStatus(used: number, limit: number): { status: string; remaining: number | null; detail: string } {
  if (limit <= 0) return { status: "UNLIMITED", remaining: null, detail: "Limit wyłączony w ustawieniach globalnych" };
  const remaining = Math.max(0, limit - used);
  if (used >= limit) return { status: "LIMIT", remaining: 0, detail: "Limit osiągnięty — upgrade GATED (zero płatności bez osobnej zgody)" };
  if (used >= limit * 0.8) return { status: "WARNING", remaining, detail: `Zostało ${remaining} odpowiedzi w okresie` };
  return { status: "OK", remaining, detail: `Zostało ${remaining} odpowiedzi w okresie` };
}
