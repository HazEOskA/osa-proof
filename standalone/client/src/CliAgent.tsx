// CLI Agent w designie ze screenshotów Osy (19.12.2026): mobilny profil
// agenta jak Hermes (czarne tło, ciemne karty, Providers, Memory &
// Learning z konstelacją) + desktopowy OSA CLI v0.3.0 OSATECH
// (graffiti cyan/magenta, korona, brain-circuit, terminal osa tools).
// Góra widoku OSA CLI podmieniona 20.12.2026 1:1 na design ze
// screenshota Osy (28840_4_g4kt.png, zakładka SDK/OSA CLI):
// pigułka Profil/Providers/Memory/OSA CLI (bez własnego nagłówka
// ≡ + awatar + …, który dublował nagłówek Muse — usunięty 21.12.2026), karta
// terminala OSA CLI GHOST z kropkowanym duchem, menu [1]-[0], status
// box i grafika Baby Jagi z mózgiem NeurOSA i duchem (wycięta z tego
// screenshota, jak awatar). Panele pod spodem bez zmian funkcjonalnie.
// Wartości z hosta Hermesa/CLI (Fable 5.2, Skills 39, Plugins 52,
// Connected providers, węzły pamięci, 2 KB / 541 bajtów) to migawka ze
// screenshotów i są tak oznaczone — obok zawsze stoi żywy stan tej
// przestrzeni (fleet, MCP, pluginy, łańcuch). Klucze tylko redacted.
import { useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  Activity,
  BarChart3,
  Bot,
  Boxes,
  BrainCircuit,
  Check,
  ChevronRight,
  Clock,
  Cloud,
  Copy,
  Cpu,
  Crown,
  Database,
  Folder,
  GitBranch,
  Hash,
  KeyRound,
  Layers,
  MessageSquare,
  Network,
  Plug,
  Puzzle,
  Receipt,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  SquareKanban,
  Terminal,
  Wrench,
} from "lucide-react";
import { api, type ApiResponse } from "./api";
import { Mascot } from "./Mascot";
import cliGhostArtwork from "./assets/cli-ghost-artwork.webp";
import { agentStatusLabel, connectionLabel, connectionShortLabel } from "./AgentSettings";
import { mcpStatusLabel } from "./Unlock";
import { N8, N8_SHORT } from "./n8";
import { TermuxPanel } from "./TermuxPanel";

type State = ApiResponse<typeof api, "getState">;
type Repo = ApiResponse<typeof api, "repoStatus">;
type Wallet = ApiResponse<typeof api, "anchorWalletStatus">;
type Runtime = ApiResponse<typeof api, "runtimeStatus">;

export type CliTarget =
  | "home"
  | "chat"
  | "agentSettings"
  | "settings"
  | "fleet"
  | "mcp"
  | "plugins"
  | "notifications"
  | "selfhosted"
  | "receipts"
  | "create"
  | "verify"
  | "anchors"
  | "repo"
  | "runtime"
  | "pro"
  | "gate";

type Tab = "profil" | "providers" | "memory" | "cli";
type CliTab = "cli" | "sdk" | "agents" | "tools" | "memory" | "proof" | "cloud" | "config" | "termux";

const CARD = "overflow-hidden rounded-[28px] border border-[#2b2b2e] bg-[#171719]";
const SNAP = "migawka ze screenshota hosta — nie live w tej przestrzeni";

function shortHash(h: string): string {
  return h.length > 20 ? `${h.slice(0, 10)}…${h.slice(-6)}` : h;
}

function Row({
  icon,
  label,
  value,
  sub,
  onClick,
  last,
}: {
  icon: ReactNode;
  label: string;
  value?: string;
  sub?: string;
  onClick?: () => void;
  last?: boolean;
}) {
  const inner = (
    <>
      <span className="flex w-9 shrink-0 justify-center text-white">{icon}</span>
      <span className="min-w-[140px] flex-1 basis-[52%] text-left">
        <span className="block text-[17px] leading-snug font-extrabold break-words text-white">{label}</span>
        {sub && <span className="block text-sm leading-snug font-semibold break-words text-[#a7a7ad]">{sub}</span>}
      </span>
      {value && (
        <span className="max-w-[38%] text-right text-[15px] leading-snug font-bold break-words text-[#c9c9cf]">
          {value}
        </span>
      )}
      {onClick && <ChevronRight size={20} className="shrink-0 text-[#8e8e96]" />}
    </>
  );
  const cls = "flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-5 py-4";
  const style = last ? undefined : { borderBottom: "1px solid #2b2b2e" };
  return onClick ? (
    <button type="button" aria-label={label} onClick={onClick} className={cls} style={style}>
      {inner}
    </button>
  ) : (
    <div className={cls} style={style}>
      {inner}
    </div>
  );
}

function SectionLabel({ children, right }: { children: ReactNode; right?: string }) {
  return (
    <div className="flex items-end justify-between px-2 pt-7 pb-2.5">
      <h2 className="text-[15px] font-extrabold text-[#b9b9c0]">{children}</h2>
      {right && <span className="text-sm font-bold text-[#8e8e96]">{right}</span>}
    </div>
  );
}

/* ---------------- Providers (screenshot hosta) ---------------- */

export type CliProvider = {
  name: string;
  badge: "ACCOUNT" | "API KEY";
  detail: string;
  connectedHost: boolean;
  hint: string;
};

export const CLI_PROVIDERS: CliProvider[] = [
  { name: "Nous Portal", badge: "ACCOUNT", detail: "https://portal.nousresearch.com", connectedHost: true, hint: "Konto podpięte na hoście Hermesa. W tej przestrzeni podepniesz własny endpoint OpenAI-compatible w Settings → Agent." },
  { name: "ChatGPT or Codex Subscription", badge: "ACCOUNT", detail: "chatgpt", connectedHost: true, hint: "Subskrypcja zalogowana na hoście. Tu nie przechowujemy sesji ChatGPT — agent działa na wbudowanym modelu, Twoim endpoincie albo webhooku." },
  { name: "xAI Grok OAuth (SuperGrok / Premium+)", badge: "ACCOUNT", detail: "/opt/data/profiles/osa/auth.json", connectedHost: true, hint: "OAuth trzyma host w auth.json. Do tej przestrzeni nie kopiujemy tokenów; klucz API wpiszesz tylko server-side w Settings → Agent." },
  { name: "OpenRouter", badge: "API KEY", detail: "«redacted:klucz API na hoście (zredagowany)»", connectedHost: true, hint: "Klucz na hoście jest zredagowany i tak zostaje. W OSA Proof wpisz własny klucz w Settings → Agent — zapisze się tylko server-side i nigdy nie wróci do klienta." },
  { name: "MiniMax (OAuth)", badge: "ACCOUNT", detail: "Sign in with your browser", connectedHost: false, hint: "Logowanie przez przeglądarkę na hoście. W tej przestrzeni: endpoint OpenAI-compatible + klucz server-side." },
  { name: "Qwen (legacy Qwen CLI login, discontinued)", badge: "ACCOUNT", detail: "Sign in on the Hermes host with its CLI", connectedHost: false, hint: "Legacy login wycofany na hoście. Lokalny Qwen podepniesz jako własny endpoint, jeśli wystawia Chat Completions." },
  { name: "Anthropic Account", badge: "ACCOUNT", detail: "Sign in on the Hermes host with its CLI", connectedHost: false, hint: "Logowanie kontem odbywa się na hoście CLI. Tu działa klucz API zapisany server-side." },
  { name: "Anthropic OAuth: Required Extra Usage Credits to Use Subscription", badge: "ACCOUNT", detail: "Sign in on the Hermes host with its CLI", connectedHost: false, hint: "Wymaga kredytów extra usage na hoście. W tej przestrzeni nie udajemy połączenia OAuth." },
  { name: "Google AI Ultra plan", badge: "ACCOUNT", detail: "Sign in on the Hermes host with its CLI", connectedHost: false, hint: "Plan konta na hoście. Tu: własny endpoint i klucz server-side." },
  { name: "OpenAI API", badge: "API KEY", detail: "klucz API, endpoint OpenAI-compatible", connectedHost: false, hint: "Podepniesz w Settings → Agent jako własny endpoint z modelem i kluczem server-side." },
  { name: "Google Gemini API", badge: "API KEY", detail: "klucz API przez endpoint zgodny z Chat Completions", connectedHost: false, hint: "Podepniesz w Settings → Agent, jeśli endpoint mówi protokołem OpenAI Chat Completions." },
  { name: "xAI API", badge: "API KEY", detail: "klucz API, endpoint OpenAI-compatible", connectedHost: false, hint: "Podepniesz w Settings → Agent jako własny endpoint." },
  { name: "DeepSeek", badge: "API KEY", detail: "klucz API, endpoint OpenAI-compatible", connectedHost: false, hint: "Podepniesz w Settings → Agent jako własny endpoint." },
  { name: "Mistral", badge: "API KEY", detail: "klucz API, endpoint OpenAI-compatible", connectedHost: false, hint: "Podepniesz w Settings → Agent jako własny endpoint." },
  { name: "Groq", badge: "API KEY", detail: "klucz API, endpoint OpenAI-compatible", connectedHost: false, hint: "Podepniesz w Settings → Agent jako własny endpoint." },
  { name: "Ollama (lokalnie)", badge: "API KEY", detail: "lokalny serwer modeli, np. Qwen na własnym sprzęcie", connectedHost: false, hint: "Wystaw lokalny model jako endpoint Chat Completions i podepnij w Settings → Agent albo jako agenta fleet." },
];

/* ---------------- Memory constellation (screenshot hosta) ---------------- */

type MemoryNode = {
  id: string;
  label: string;
  full: string;
  x: number;
  y: number;
  kind: "brain" | "spark";
  hot?: boolean;
  meta: string;
};

const MEMORY_NODES: MemoryNode[] = [
  { id: "container", label: "Container env quirks: no `zip` bin…", full: "Container env quirks: no `zip` binary w środowisku kontenera — wnioski z misji na hoście.", x: 50, y: 16, kind: "brain", meta: `Memory · ${SNAP}` },
  { id: "verification", label: "osa-local-verification", full: "osa-local-verification — skill lokalnej weryfikacji agenta na hoście.", x: 23, y: 36, kind: "spark", meta: `Skill · ${SNAP}` },
  { id: "deliverables", label: "Deliverables of the M04/M05 mission …", full: "Deliverables of the M04/M05 mission — produkty misji zapisane w pamięci hosta.", x: 77, y: 36, kind: "brain", meta: `Memory · ${SNAP}` },
  { id: "repos", label: "Osa's two public repos verified to e…", full: "Osa's two public repos verified to exist — zweryfikowane publiczne repozytoria Osy.", x: 50, y: 47, kind: "brain", meta: `Memory · ${SNAP}` },
  { id: "osa", label: "Osa (Bartosz Osiński, HazEOsk…", full: "Osa (Bartosz Osiński, HazEOskA) — profil właściciela w pamięci agenta na hoście.", x: 30, y: 68, kind: "brain", meta: `About You · ${SNAP}` },
  { id: "queue", label: "Queue/infra quirks learned in mission…", full: "Queue/infra quirks learned in missions M04–M09: delegate_task goal text REJECTS… — wnioski o kolejce i infrastrukturze z misji.", x: 70, y: 68, kind: "brain", hot: true, meta: "Memory · 0 uses · 18 gru 2026" },
];

/* ---------------- OSA CLI tools (screenshot desktop) ---------------- */

const CLI_TOOLS: { n: string; name: string; desc: string }[] = [
  { n: "1", name: "Tookie-OSINT", desc: "Rekonesans i analiza źródeł (username, email, www, EXIF, breach)" },
  { n: "2", name: "Ghost-Track", desc: "Analiza IP / numeru telefonu / lokalizacja (OSINT)" },
  { n: "3", name: "Recon Suite", desc: "Skan i profilowanie zasobów (www, subdomeny, techstack)" },
  { n: "4", name: "EXIF Analyzer", desc: "Analiza metadanych zdjęć (EXIF, geolokalizacja)" },
  { n: "5", name: "Breach Check", desc: "Sprawdzenie wycieków (HaveIBeenPwned)" },
  { n: "6", name: "Aggregator", desc: "Konsolidacja wyników i raport (Markdown / JSON)" },
  { n: "7", name: "Settings", desc: "Konfiguracja, klucze, limity, polityki" },
  { n: "0", name: "Exit", desc: "Powrót do powłoki" },
];

const SDK_SNIPPETS: Record<string, string> = {
  CLI: "# instalacja (lokalnie)\npip install osa-sdk\n\n# uruchomienie CLI\nosa tools\n\n# tylko Ghost-Track\nosa ghost-track -n +15550100000\n\n# z raportem\nosa tookie-osint -n +3069****** \\\n  --report json",
  Python: "# przykład integracji z hosta\nfrom osa_sdk import OsaClient\n\nclient = OsaClient(mode=\"read-only\")\nreport = client.tools.run(\n    \"tookie-osint\", target=\"+3069******\",\n)\nprint(report.path)  # ./reports/…json",
  TS: "// przykład integracji z hosta\nimport { OsaClient } from \"osa-sdk\";\n\nconst client = new OsaClient({ mode: \"read-only\" });\nconst report = await client.tools.run(\"tookie-osint\", {\n  target: \"+3069******\",\n});\nconsole.log(report.path);",
  API: "# przykład integracji z hosta\nPOST /v1/tools/tookie-osint/run\n{\n  \"target\": \"+3069******\",\n  \"mode\": \"read-only\",\n  \"report\": \"json\"\n}",
};

export function CliAgentScreen({
  data,
  repo,
  wallet,
  runtime,
  conversations,
  go,
  onBack,
}: {
  data: State;
  repo: Repo | undefined;
  wallet: Wallet | undefined;
  runtime: Runtime | undefined;
  conversations: number;
  go: (v: CliTarget) => void;
  onBack: () => void;
}) {
  const [tab, setTab] = useState<Tab>("cli");
  const [cliTab, setCliTab] = useState<CliTab>("cli");
  const [providerQuery, setProviderQuery] = useState("");
  const [provider, setProvider] = useState<CliProvider>(CLI_PROVIDERS[3] ?? CLI_PROVIDERS[0]!);
  const [node, setNode] = useState<MemoryNode>(MEMORY_NODES[5] ?? MEMORY_NODES[0]!);
  const [tool, setTool] = useState<(typeof CLI_TOOLS)[number]>(CLI_TOOLS[0]!);
  const [sdkLang, setSdkLang] = useState<string>("CLI");
  const [copied, setCopied] = useState("");
  const [cmd, setCmd] = useState("");
  const [lines, setLines] = useState<string[]>([
    "OSA CLI v0.3.0 · OSATECH Ecosystem · Mode: Local (READ ONLY) · Policy: Human Approval",
    "Wpisz `help`, `status`, `proof`, `fleet`, `mcp`, `plugins` albo `osa tools`. Komendy czytają prawdziwy stan tej przestrzeni; mutacje dalej tylko gate'em człowieka.",
  ]);
  const termRef = useRef<HTMLDivElement>(null);

  const { chain, settings } = data;
  const modelLabel =
    settings.agentModel.trim() ||
    (settings.agentConnection === "builtin" ? "wbudowany" : connectionShortLabel(settings.agentConnection));
  const providerLabel =
    settings.agentConnection === "openai"
      ? settings.agentBaseUrl.trim() || "własny endpoint"
      : settings.agentConnection === "webhook"
        ? "webhook własnego agenta"
        : "OSA Proof";
  const mcpOnline = data.mcp.status === "working";

  const filteredProviders = useMemo(() => {
    const q = providerQuery.trim().toLowerCase();
    if (!q) return CLI_PROVIDERS;
    return CLI_PROVIDERS.filter(
      (p) => p.name.toLowerCase().includes(q) || p.detail.toLowerCase().includes(q),
    );
  }, [providerQuery]);

  const pushLines = (next: string[]) => {
    setLines((prev) => [...prev.slice(-80), ...next]);
    requestAnimationFrame(() => {
      termRef.current?.scrollTo({ top: termRef.current.scrollHeight });
    });
  };

  const runTool = (t: (typeof CLI_TOOLS)[number]) => {
    setTool(t);
    if (t.n === "0") {
      pushLines(["$ exit", "Powrót do powłoki OSA Proof. Dowód zostaje."]);
      return;
    }
    if (t.n === "7") {
      pushLines(["$ osa settings", "Konfiguracja tej przestrzeni: Settings → Agent / Fleet / MCP / Plugins. Klucze tylko server-side, w UI wyłącznie redacted."]);
      return;
    }
    pushLines([
      `$ osa ${t.name.toLowerCase()}`,
      `${t.name} — ${t.desc}.`,
      "Status: moduł z designu hosta OSA CLI (READ ONLY). W tej przestrzeni NIE wykonuję zapytań OSINT i nie udaję wyniku — wynik ze screenshota niżej to zamaskowany przykład. Prawdziwy dowód zapieczętujesz jako receipt gate'em człowieka.",
    ]);
  };

  const runCommand = (raw: string) => {
    const c = raw.trim().toLowerCase();
    if (!c) return;
    const echo = `(osa@osatech)-[~/osa] $ ${raw.trim()}`;
    if (c === "clear") {
      setLines([]);
      return;
    }
    if (c === "help" || c === "?") {
      pushLines([echo, "help · status · proof · receipts · fleet · mcp · plugins · providers · memory · repo · termux · osa tools · clear · exit"]);
    } else if (c === "status") {
      pushLines([
        echo,
        `Agent ${settings.agentName}: ${connectionLabel(settings.agentConnection)}, model ${modelLabel}, status ${agentStatusLabel(settings.agentStatus)}${settings.agentStatusDetail ? ` — ${settings.agentStatusDetail}` : ""}.`,
        `Łańcuch: ${chain.count} receiptów, integralność ${chain.integrity ? "PASS" : `FAIL przy #${chain.brokenAt ?? "?"}`}, Merkle ${shortHash(chain.merkleRoot)}.`,
        `NeurOSA/MCP: ${mcpStatusLabel(data.mcp.status)}${mcpOnline ? `, narzędzi ${data.mcp.tools.length}` : ""}. ${N8_SHORT} Plugins: ${data.plugins.enabledCount}/${data.plugins.items.length} włączonych, dostawy ${data.plugins.okDeliveries}/${data.plugins.totalDeliveries}.`,
        `Devnet: ${runtime?.ok ? `RPC OK, slot ${runtime.slot ?? "?"}` : "RPC UNKNOWN"}; portfel ${wallet?.ok ? `${wallet.balanceSol ?? 0} SOL${wallet.funded ? "" : " (NOT FUNDED)"}` : "UNKNOWN"}.`,
      ]);
    } else if (c === "proof" || c === "receipts" || c === "osa proof") {
      const last = data.receipts[0];
      pushLines([
        echo,
        `proof-core: ${chain.count} receiptów, head ${shortHash(chain.headHash)}, Merkle root ${shortHash(chain.merkleRoot)}, integralność ${chain.integrity ? "PASS" : "FAIL"}.`,
        last ? `Ostatni: #${last.id} „${last.title}” · ${shortHash(last.receiptHash)} · anchor ${last.anchorStatus}.` : "Łańcuch pusty — pierwszy receipt pieczętujesz Ty, gate'em człowieka.",
        `Anchory: ${data.anchoredAnchors} on-chain, ${data.queuedAnchors} w kolejce. Klucz podpisujący: fingerprint ${data.keyFingerprint} (prywatny tylko server-side).`,
      ]);
    } else if (c === "fleet" || c === "agents" || c === "osa agents") {
      pushLines([
        echo,
        ...data.fleet.agents.map(
          (a) => `${a.active ? "●" : "○"} ${a.name} — ${connectionShortLabel(a.connection)}${a.model ? ` · ${a.model}` : ""} · ${agentStatusLabel(a.status)}${a.apiKeySet ? " · klucz zapisany (redacted)" : ""}`,
        ),
      ]);
    } else if (c === "mcp" || c === "memory" || c === "neurosa") {
      pushLines([
        echo,
        `MCP (NeurOSA): ${mcpStatusLabel(data.mcp.status)}${data.mcp.url ? ` · ${data.mcp.url}` : " · brak URL-a serwera"}.`,
        `Repo: PR #${N8.pr} N8 MERGED ${N8.commitShort} (${N8.diff}, ${N8.commits} commitów, ${N8.checks} checks) — kontrakt HISTORY + lokalny Memory dashboard, profil osa-memory loopback-only.`,
        data.mcp.detail || "Bez testu initialize + tools/list nie twierdzimy, że pamięć działa.",
        mcpOnline ? `Narzędzia: ${data.mcp.tools.map((t) => t.name).join(", ") || "brak"}. Wywołania tylko gate'em człowieka w Settings → MCP.` : "Podepnij serwer w Settings → MCP i zrób test połączenia. Kontrakt w repo ≠ live native-host integracja.",
      ]);
    } else if (c === "plugins") {
      pushLines([
        echo,
        `Plugins: ${agentStatusLabel(data.plugins.status)}, włączonych ${data.plugins.enabledCount}/${data.plugins.items.length}, udane dostawy ${data.plugins.okDeliveries}/${data.plugins.totalDeliveries}.`,
        "Migawka hosta pokazuje 52 pluginy — to stan Hermesa ze screenshota, nie tej przestrzeni.",
      ]);
    } else if (c === "providers") {
      setTab("providers");
      pushLines([echo, "Providers: Connected na hoście (Nous Portal, ChatGPT/Codex, xAI Grok OAuth, OpenRouter redacted) — migawka; w tej przestrzeni połączenie agenta ustawiasz w Settings → Agent."]);
    } else if (c === "repo") {
      pushLines([
        echo,
        repo?.ok
          ? `HazEOskA/osa-proof na żywo: main ${repo.mainSha?.slice(0, 7) ?? "?"}, otwartych PR ${repo.pulls.length}, pobrano ${repo.fetchedAt ?? "?"}.`
          : `Repo UNKNOWN: ${repo?.error ?? "GitHub API nie odpowiada"}. Bez dowodu nie PASS.`,
      ]);
    } else if (c === "termux") {
      setCliTab("termux");
      pushLines([echo, "Termux · S22 przez Tailscale: panel poniżej — probe TCP/SSH i komendy read-only z allowlisty, każda za gate'em człowieka."]);
    } else if (c === "osa tools" || c === "tools") {
      setCliTab("tools");
      pushLines([echo, "OSA TOOLS — menu modułów hosta poniżej. Wybór pokazuje opis i uczciwy status; zapytań OSINT tu nie wykonuję."]);
    } else if (c === "exit" || c === "quit") {
      onBack();
    } else {
      pushLines([echo, `Nie znam komendy „${raw.trim()}”. Wpisz \`help\`.`]);
    }
  };

  const submitCmd = (e: FormEvent) => {
    e.preventDefault();
    runCommand(cmd);
    setCmd("");
  };

  const copySnippet = async () => {
    const text = SDK_SNIPPETS[sdkLang] ?? "";
    try {
      await navigator.clipboard.writeText(text);
      setCopied(sdkLang);
    } catch {
      setCopied("");
    }
  };

  const title =
    tab === "profil"
      ? settings.agentName
      : tab === "providers"
        ? "Providers"
        : tab === "memory"
          ? "Memory & Learning"
          : "OSA CLI · OSATECH";

  return (
    <div className="-mx-4 bg-black px-4 pt-2 pb-6 text-white">
      {/* Bez własnego rzędu nagłówka (hamburger + maskotka + …): dublował
          nagłówek Muse z awatarem agenta u góry ekranu. Zostaje jeden
          nagłówek — ten z Muse — a tu od razu zakładki. Ustawienia
          osiągalne z Profil → Advanced, czat z dolnej nawigacji. */}
      <h1 className="sr-only">{title}</h1>

      <div className="grid grid-cols-4 gap-1 rounded-full border border-[#26262a] bg-[#171719] p-1.5" role="tablist" aria-label="Widoki CLI agenta">
        {(
          [
            ["profil", "Profil"],
            ["providers", "Providers"],
            ["memory", "Memory"],
            ["cli", "OSA CLI"],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-label={`Widok ${label}`}
            onClick={() => setTab(id)}
            className="rounded-full px-1 py-3 text-[13px] font-extrabold whitespace-nowrap sm:text-[15px]"
            style={
              tab === id
                ? { background: id === "cli" ? "#083344" : "#26262a", color: id === "cli" ? "#22d3ee" : "#fff", border: `1px solid ${id === "cli" ? "#0e7490" : "#3a3a3f"}` }
                : { color: "#a7a7ad" }
            }
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "profil" && (
        <div className="mx-auto max-w-xl">
          <div className="relative flex flex-col items-center pt-8 pb-7">
            <div className="flex items-start justify-center gap-5" aria-hidden>
              <span className="orb-planet mt-4 h-24 w-24 rounded-full sm:h-28 sm:w-28" />
              <span className="orb-teal flex h-36 w-36 items-center justify-center overflow-hidden rounded-full sm:h-44 sm:w-44">
                <Mascot size={118} state="idle" label={`Maskotka agenta ${settings.agentName}`} />
              </span>
            </div>
            <h2 className="pt-5 text-3xl font-extrabold tracking-wide">{settings.agentName}</h2>
            <p className="pt-1 text-center font-bold text-[#a7a7ad]">
              {modelLabel} · {providerLabel}
            </p>
            <p className="pt-1 text-center text-sm font-semibold text-[#8e8e96]">
              Host ze screenshota: osa · Fable 5.2 · OpenRouter · Nous Portal ({SNAP})
            </p>
            <p className="flex items-center gap-2 pt-3 text-sm font-extrabold">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ background: settings.agentStatus === "working" ? "#34d399" : settings.agentStatus === "fail" ? "#f87171" : "#fbbf24" }}
                aria-hidden
              />
              Połączenie w tej przestrzeni: {agentStatusLabel(settings.agentStatus)}
            </p>
          </div>

          <div className={CARD}>
            <Row icon={<Hash size={25} />} label="Name" value={settings.agentName} sub="nazwij agenta, jak chcesz" onClick={() => go("agentSettings")} />
            <Row
              icon={<Cpu size={25} />}
              label="Model"
              value={modelLabel}
              sub={`${providerLabel} · host: Fable 5.2 / OpenRouter (migawka)`}
              onClick={() => go("agentSettings")}
            />
            <Row icon={<KeyRound size={25} />} label="Providers" sub="Connected na hoście + podpięcie endpointu tutaj; klucze redacted" onClick={() => setTab("providers")} />
            <Row
              icon={<Boxes size={25} />}
              label="Skills"
              value="39"
              sub={`39 na hoście (${SNAP}); tutaj narzędzi MCP: ${mcpOnline ? data.mcp.tools.length : "—"} (${mcpStatusLabel(data.mcp.status)})`}
              onClick={() => go("mcp")}
              last
            />
          </div>

          <SectionLabel>Integrations</SectionLabel>
          <div className={CARD}>
            <Row
              icon={<Network size={25} />}
              label="Connections"
              value="3"
              sub={`3 na hoście (migawka); tutaj fleet: ${data.fleet.agents.length} agentów, aktywny ${settings.agentName}`}
              onClick={() => go("fleet")}
            />
            <Row
              icon={<Puzzle size={25} />}
              label="Plugins"
              value="52"
              sub={`52 na hoście (migawka); tutaj ${data.plugins.enabledCount}/${data.plugins.items.length} włączonych, dostawy ${data.plugins.okDeliveries}/${data.plugins.totalDeliveries}`}
              onClick={() => go("plugins")}
            />
            <Row
              icon={<Plug size={25} />}
              label="MCP"
              value={mcpOnline ? `${data.mcp.tools.length} narzędzi` : mcpStatusLabel(data.mcp.status)}
              sub={`${data.mcp.detail || "NeurOSA: wpisz URL serwera i zrób test initialize + tools/list"} · N8 HISTORY merged (${N8.commitShort})`}
              onClick={() => go("mcp")}
              last
            />
          </div>

          <SectionLabel>Work</SectionLabel>
          <div className={CARD}>
            <Row icon={<Folder size={25} />} label="Projects" sub="repo HazEOskA/osa-proof na żywo z GitHub API" onClick={() => go("repo")} />
            <Row
              icon={<Clock size={25} />}
              label="Routines"
              value={data.notifications.unread ? `${data.notifications.unread} nowych` : undefined}
              sub="tutaj: powiadomienia i zdarzenia proof/czatu/pluginów (inbox + webhook/ntfy)"
              onClick={() => go("notifications")}
            />
            <Row icon={<Layers size={25} />} label="Artifacts" value="8 paneli" sub="tutaj: Pro / Console — panele audytu READ_ONLY" onClick={() => go("pro")} />
            <Row
              icon={<SquareKanban size={25} />}
              label="Kanban"
              value={`${chain.count} receiptów`}
              sub={`tutaj: receipti i kolejka anchorów (${data.queuedAnchors} w kolejce, ${data.anchoredAnchors} on-chain)`}
              onClick={() => go("receipts")}
              last
            />
          </div>

          <SectionLabel>Agent</SectionLabel>
          <div className={CARD}>
            <Row icon={<Sparkles size={25} />} label="Soul" sub="persona / system prompt agenta" onClick={() => go("agentSettings")} />
            <Row icon={<BrainCircuit size={25} />} label="Memory" sub="Your Constellation + Stored Memory; tutaj wątki, receipti i MCP" onClick={() => setTab("memory")} />
            <Row icon={<BarChart3 size={25} />} label="Usage" sub="tutaj: tokenizacja i liczniki czatu w Pro / Console (billing MISSING)" onClick={() => go("pro")} last />
          </div>

          <div className="pt-5">
            <div className={CARD}>
              <Row icon={<SlidersHorizontal size={25} />} label="Advanced" sub="Settings: agent, fleet, MCP, plugins, push, self-hosted, wygląd" onClick={() => go("settings")} last />
            </div>
          </div>

          <button
            type="button"
            aria-label="Otwórz OSA CLI terminal OSATECH"
            onClick={() => setTab("cli")}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-full border border-cyan-700 bg-[#04222b] px-6 py-4 text-base font-extrabold text-cyan-300"
          >
            <Terminal size={20} /> OSA CLI v0.3.0 · OSATECH terminal
          </button>
        </div>
      )}

      {tab === "providers" && (
        <div className="mx-auto max-w-xl">
          <label className="mt-5 flex items-center gap-3 rounded-full border border-[#2b2b2e] bg-[#1c1c1f] px-5 py-1">
            <Search size={21} className="shrink-0 text-[#a7a7ad]" aria-hidden />
            <input
              aria-label="Search providers"
              value={providerQuery}
              onChange={(e) => setProviderQuery(e.target.value)}
              placeholder="Search providers"
              className="min-w-0 flex-1 bg-transparent py-3 text-[17px] font-bold text-white outline-none placeholder:text-[#8e8e96]"
            />
          </label>

          <div className={`${CARD} mt-5 px-5 py-4`}>
            <p className="flex items-center gap-2 text-[15px] font-extrabold">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ background: settings.agentStatus === "working" ? "#34d399" : settings.agentStatus === "fail" ? "#f87171" : "#fbbf24" }}
                aria-hidden
              />
              W tej przestrzeni: {settings.agentName} · {modelLabel}
            </p>
            <p className="pt-1 text-sm leading-snug font-semibold text-[#a7a7ad]">
              {connectionLabel(settings.agentConnection)} · {providerLabel} · status {agentStatusLabel(settings.agentStatus)}.
              Klucz API: {settings.agentApiKeySet ? "zapisany server-side (redacted)" : "niezapisany"}. Lista niżej to Connected/Other
              z hosta Hermesa ({SNAP}) — logowania OAuth odbywają się na hoście CLI, nie tutaj.
            </p>
            <button
              type="button"
              aria-label="Podepnij providera w ustawieniach agenta"
              onClick={() => go("agentSettings")}
              className="mt-3 rounded-full bg-white px-5 py-2.5 text-sm font-extrabold text-black"
            >
              Podepnij endpoint / klucz tutaj
            </button>
          </div>

          <SectionLabel right="4">Connected</SectionLabel>
          <div>
            {filteredProviders.filter((p) => p.connectedHost).map((p) => (
              <button
                key={p.name}
                type="button"
                aria-label={`Provider ${p.name}`}
                onClick={() => setProvider(p)}
                className="flex w-full items-start gap-3 border-b border-[#26262a] px-1 py-4 text-left"
                style={provider.name === p.name ? { background: "#101216" } : undefined}
              >
                <span className="mt-2 h-3 w-3 shrink-0 rounded-full bg-emerald-400" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[18px] leading-snug font-extrabold">{p.name}</span>
                    <span className="rounded-md border border-[#4a4a52] px-1.5 py-0.5 text-[11px] font-extrabold tracking-wider text-[#c9c9cf]">{p.badge}</span>
                  </span>
                  <span className="block truncate pt-0.5 text-sm font-semibold text-[#a7a7ad]">{p.detail}</span>
                </span>
                <ChevronRight size={20} className="mt-1 shrink-0 text-[#8e8e96]" />
              </button>
            ))}
            {filteredProviders.every((p) => !p.connectedHost) && (
              <p className="px-1 py-4 font-semibold text-[#a7a7ad]">Brak Connected pasujących do wyszukiwania.</p>
            )}
          </div>

          <SectionLabel right="46">Other providers</SectionLabel>
          <p className="-mt-1 px-2 pb-1 text-sm font-semibold text-[#8e8e96]">
            46 na hoście (migawka). Niżej pozycje ze screenshota i typowe endpointy do podpięcia tutaj.
          </p>
          <div>
            {filteredProviders.filter((p) => !p.connectedHost).map((p) => (
              <button
                key={p.name}
                type="button"
                aria-label={`Provider ${p.name}`}
                onClick={() => setProvider(p)}
                className="flex w-full items-start gap-3 border-b border-[#26262a] px-1 py-4 text-left"
                style={provider.name === p.name ? { background: "#101216" } : undefined}
              >
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[18px] leading-snug font-extrabold">{p.name}</span>
                    <span className="rounded-md border border-[#4a4a52] px-1.5 py-0.5 text-[11px] font-extrabold tracking-wider text-[#c9c9cf]">{p.badge}</span>
                  </span>
                  <span className="block pt-0.5 text-sm font-semibold text-[#a7a7ad]">{p.detail}</span>
                </span>
                <ChevronRight size={20} className="mt-1 shrink-0 text-[#8e8e96]" />
              </button>
            ))}
            {filteredProviders.every((p) => p.connectedHost) && (
              <p className="px-1 py-4 font-semibold text-[#a7a7ad]">Brak innych providerów pasujących do wyszukiwania.</p>
            )}
          </div>

          <div className={`${CARD} mt-6 px-5 py-4`} role="status">
            <p className="text-lg font-extrabold">{provider.name}</p>
            <p className="pt-0.5 text-sm font-bold text-[#a7a7ad]">
              {provider.connectedHost ? "Connected na hoście (migawka)" : "Other provider"} · {provider.badge} · {provider.detail}
            </p>
            <p className="pt-2 leading-snug font-semibold text-[#d7d7dd]">{provider.hint}</p>
            <div className="flex flex-wrap gap-2 pt-4">
              <button
                type="button"
                aria-label="Ustaw połączenie agenta dla wybranego providera"
                onClick={() => go("agentSettings")}
                className="rounded-full bg-white px-5 py-2.5 text-sm font-extrabold text-black"
              >
                Settings → Agent
              </button>
              <button
                type="button"
                aria-label="Dodaj agenta fleet dla wybranego providera"
                onClick={() => go("fleet")}
                className="rounded-full border border-[#3a3a3f] px-5 py-2.5 text-sm font-extrabold text-white"
              >
                Fleet · dodaj agenta
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === "memory" && (
        <div className="mx-auto max-w-xl">
          <div className={`${CARD} mt-5 px-5 py-5`}>
            <div className="flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-lg font-extrabold">
                <Network size={21} aria-hidden /> Your Constellation
              </h2>
              <span className="font-extrabold text-[#a7a7ad]">6</span>
            </div>
            <p className="pt-1 text-sm font-semibold text-[#8e8e96]">
              Węzły z hosta Hermesa ({SNAP}). Dotknij węzeł, żeby zobaczyć zapis.
            </p>
            <div className="constellation relative mt-3 h-[430px] overflow-hidden rounded-[22px] bg-[#101013]">
              <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
                <line x1="18" y1="36" x2="50" y2="47" stroke="#7f1d2d" strokeWidth="0.35" />
                <line x1="18" y1="36" x2="30" y2="68" stroke="#7f1d2d" strokeWidth="0.35" />
                <line x1="50" y1="16" x2="50" y2="47" stroke="#3a3a42" strokeWidth="0.3" />
                <line x1="82" y1="36" x2="50" y2="47" stroke="#3a3a42" strokeWidth="0.3" />
                <line x1="50" y1="47" x2="70" y2="68" stroke="#3a3a42" strokeWidth="0.3" />
              </svg>
              {MEMORY_NODES.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  aria-label={`Węzeł pamięci ${n.label}`}
                  aria-pressed={node.id === n.id}
                  onClick={() => setNode(n)}
                  className="absolute flex w-[40%] max-w-[158px] -translate-x-1/2 flex-col items-center gap-1.5"
                  style={{ left: `${n.x}%`, top: `${n.y - 7}%` }}
                >
                  <span
                    className="flex h-12 w-12 items-center justify-center rounded-full border bg-black"
                    style={{
                      borderColor: n.hot || node.id === n.id ? "#ef4444" : "#3a2027",
                      color: n.hot ? "#ef4444" : "#fff",
                      boxShadow: n.hot || node.id === n.id ? "0 0 18px rgba(239,68,68,.55)" : undefined,
                    }}
                  >
                    {n.kind === "spark" ? <Sparkles size={21} /> : <BrainCircuit size={21} />}
                  </span>
                  <span className="rounded-xl bg-black/90 px-2.5 py-1.5 text-center text-[11px] leading-tight font-extrabold break-words text-white">
                    {n.label}
                  </span>
                </button>
              ))}
            </div>
            <div className="flex items-start gap-3 pt-5" role="status">
              <div className="min-w-0 flex-1">
                <p className="text-[17px] leading-snug font-extrabold">{node.full}</p>
                <p className="pt-1 text-sm font-bold text-[#a7a7ad]">{node.meta}</p>
              </div>
              <ChevronRight size={20} className="mt-1 shrink-0 text-[#8e8e96]" aria-hidden />
            </div>
          </div>

          <div className={`${CARD} mt-5`}>
            <div className="flex items-center gap-3 px-5 pt-5 pb-2">
              <Layers size={21} aria-hidden />
              <h2 className="text-lg font-extrabold">Stored Memory</h2>
            </div>
            <Row icon={<Bot size={23} />} label="Agent Memory" value="2 KB" sub={`na hoście (${SNAP})`} />
            <Row icon={<Hash size={23} />} label="About You" value="541 bajtów" sub={`na hoście (${SNAP})`} last />
          </div>

          <SectionLabel>Pamięć w tej przestrzeni — live</SectionLabel>
          <div className={CARD}>
            <Row icon={<MessageSquare size={23} />} label="Wątki czatu" value={String(conversations)} sub="rozmowy z agentem zapisane server-side; odpowiedź pieczętujesz gate'em" onClick={() => go("chat")} />
            <Row icon={<Receipt size={23} />} label="Receipti · dowód" value={String(chain.count)} sub={`Merkle ${shortHash(chain.merkleRoot)} · integralność ${chain.integrity ? "PASS" : "FAIL"}`} onClick={() => go("receipts")} />
            <Row
              icon={<Database size={23} />}
              label="NeurOSA przez MCP"
              value={mcpStatusLabel(data.mcp.status)}
              sub={mcpOnline ? `${data.mcp.serverName || "Serwer MCP"} · narzędzi ${data.mcp.tools.length}` : data.mcp.detail || "niepodpięta — wpisz URL i zrób test"}
              onClick={() => go("mcp")}
            />
            <Row
              icon={<GitBranch size={23} />}
              label={`N8 · HISTORY contract (PR #${N8.pr})`}
              value="MERGED"
              sub={`${N8.commitShort} · ${N8.diff} · ${N8.commits} commitów · ${N8.checks} checks · lokalny Memory dashboard + profil osa-memory loopback-only`}
              onClick={() => go("mcp")}
            />
            <Row
              icon={<ShieldCheck size={23} />}
              label="Granica N8"
              sub={`${N8.qualification}. Kontrakt w repo ≠ live integracja: produkcyjne MCP wymaga URL-a/tokenu i testu, native-host (Windows/Hermes) bez dowodu`}
              onClick={() => go("mcp")}
              last
            />
          </div>
        </div>
      )}

      {tab === "cli" && (
        <div className="cli-shell mt-4 overflow-hidden rounded-[26px] border border-cyan-900 bg-black text-cyan-50 shadow-[0_0_36px_rgba(8,145,178,.25)]">
          {/* 1:1 ze screenshota Osy: karta terminala + grafika w jednej ramce */}
          <div className="p-2.5">
            <div className="rounded-[20px] border border-cyan-800/80 bg-black px-4 py-5 shadow-[inset_0_0_28px_rgba(8,145,178,.14)] sm:px-5">
              <p className="mono flex items-center gap-x-2 text-[min(11px,2.3vw)] font-bold whitespace-nowrap sm:gap-x-3">
                <span className="text-cyan-300">&gt;_</span>
                <span className="text-white">OSA CLI&nbsp; v0.3.0</span>
                <span className="text-cyan-500">|</span>
                <span className="text-cyan-300">
                  OSATECH Ecosystem <span className="text-cyan-100">(ARAS X OSA)</span>
                </span>
              </p>

              {/* OSA CLI GHOST — kropkowany outline jak na screenie */}
              <svg viewBox="0 0 560 86" className="w-full pt-2" role="img" aria-label="OSA CLI GHOST">
                <text
                  x="280"
                  y="64"
                  textAnchor="middle"
                  textLength="548"
                  lengthAdjust="spacingAndGlyphs"
                  fontSize="74"
                  fontWeight="900"
                  fontStyle="italic"
                  fill="none"
                  stroke="#e5e7eb"
                  strokeWidth="2.2"
                  strokeDasharray="6 4"
                >
                  OSA CLI GHOST
                </text>
              </svg>
              <p className="pt-1 text-center text-[15px] font-black tracking-[0.6em] text-cyan-300">ARAS X OSA</p>
              <p className="mono pt-1.5 text-center text-[min(12px,2.6vw)] font-bold whitespace-nowrap text-[#4ade80]">
                [ OSA CLI // OSATECH SDK &amp; ECOSYSTEM ]
              </p>
              <div className="mx-1 mt-3 border-t border-dashed border-slate-500/70" aria-hidden />

              <div className="grid grid-cols-[minmax(0,1.32fr)_minmax(0,1fr)] gap-2 pt-4 sm:gap-4">
                <div className="flex min-w-0 flex-col">
                  <ul className="mono text-[min(11.5px,2.6vw)] leading-[1.55]">
                    {(
                    [
                      ["1", "OSA CLI (Core)", "cli"],
                      ["2", "Agents (AI / OSA)", "agents"],
                      ["3", "Memory (NeurOSA)", "memory"],
                      ["4", "Tools (OSINT, Tracking)", "tools"],
                      ["5", "Gateway & Approvals", "gate"],
                      ["6", "Proof & Logs", "proof"],
                      ["7", "Cloud / Self-Hosted", "cloud"],
                      ["0", "Exit", "exit"],
                    ] as [string, string, CliTab | "gate" | "exit"][]
                    ).map(([n, label, target]) => {
                      const active = target === cliTab;
                      return (
                        <li key={n}>
                          <button
                            type="button"
                            aria-label={`Menu OSA CLI ${n} ${label}`}
                            aria-pressed={active}
                            onClick={() => {
                              if (target === "exit") onBack();
                              else if (target === "gate") go("gate");
                              else {
                                setCliTab(target);
                                document.getElementById("osa-cli-panels")?.scrollIntoView({ behavior: "smooth", block: "start" });
                              }
                            }}
                            className="flex min-h-0 w-full items-baseline gap-1.5 rounded-lg px-1.5 py-[3px] text-left"
                            style={active ? { color: "#4ade80", background: "rgba(74,222,128,.13)" } : { color: "#f1f5f9" }}
                          >
                            <span className="shrink-0 text-[#4ade80]">[{n}]</span>
                            <span className="font-semibold">{label}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="mono mt-auto flex items-center gap-2 pt-4 text-[min(12.5px,2.8vw)] font-bold whitespace-nowrap text-[#4ade80]">
                    [+] Select Option :
                    <span className="cli-cursor inline-block h-4 w-2.5 bg-white" aria-hidden />
                  </p>
                </div>

                <div className="flex min-w-0 flex-col">
                  {/* Kropkowany duch jak na screenie: własne miejsce nad
                      okienkiem statusu, ogon nie wychodzi poza jego prawą
                      krawędź ani na samo okienko (baner wyższy o ducha). */}
                  <svg viewBox="12 0 200 158" className="w-full shrink-0 self-end sm:w-[88%]" aria-hidden>
                    <path
                      d="M62 6 C40 10 30 28 34 46 C37 60 30 74 22 88 C40 92 58 90 76 96 C104 105 128 122 152 136 C170 146 190 150 206 148 C188 138 172 124 158 108 C138 86 128 62 118 42 C108 22 88 2 62 6 Z"
                      fill="none"
                      stroke="#e5e7eb"
                      strokeWidth="2.4"
                      strokeDasharray="0.1 7"
                      strokeLinecap="round"
                    />
                    <text x="44" y="52" fontSize="17" fontWeight="700" fill="#4ade80" fontFamily="ui-monospace, monospace">g g</text>
                    <text x="52" y="74" fontSize="15" fontWeight="700" fill="#e5e7eb" fontFamily="ui-monospace, monospace">o</text>
                  </svg>
                  <div className="mono mt-2 rounded-xl border border-[#4ade80]/60 bg-black/85 px-2.5 py-2 text-[min(10.5px,2.2vw)] leading-[1.65] whitespace-nowrap text-[#4ade80]" aria-label="Status OSATECH">
                    <p className="border-b border-dashed border-[#4ade80]/50 pb-1 font-black tracking-wider">&gt; OSATECH</p>
                    <p className="pt-1">&gt; ARAS X OSA</p>
                    <p>
                      &gt; NeurOSA ::{" "}
                      <span style={{ color: mcpOnline ? "#4ade80" : "#fbbf24" }}>{mcpOnline ? "MEMORY" : "OFFLINE"}</span>
                    </p>
                    <p>&gt; OSA CLI :: ACTIVE</p>
                    <p>
                      &gt; AGENTS ::{" "}
                      <span style={{ color: settings.agentStatus === "fail" ? "#f87171" : "#4ade80" }}>
                        {settings.agentStatus === "fail" ? "FAIL" : "READY"}
                      </span>
                    </p>
                    <p>
                      &gt; PROOF ::{" "}
                      <span style={{ color: chain.integrity ? "#4ade80" : "#f87171" }}>
                        {chain.integrity ? "INTEGRATED" : "FAIL"}
                      </span>
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Grafika ze screenshota Osy: Baba Jaga, mózg NeurOSA, duch */}
            <img
              src={cliGhostArtwork}
              alt="Baba Jaga przy chatce na kurzej nóżce, neonowy mózg NeurOSA Memory i duch"
              className="mt-2.5 w-full rounded-[20px]"
            />
          </div>

            {/* Siatka przycisków jak dół screenshota */}
            <div className="mx-3 mb-3 rounded-[20px] border border-cyan-900 bg-black/70 p-2.5">
              <div className="grid grid-cols-4 gap-2" role="tablist" aria-label="Zakładki OSA CLI">
                {(
                  [
                    ["cli", "OSA CLI", <Terminal key="i" size={17} />],
                    ["sdk", "SDK", <Boxes key="i" size={17} />],
                    ["agents", "Agents", <Bot key="i" size={17} />],
                    ["tools", "Tools", <Wrench key="i" size={17} />],
                    ["memory", "Memory", <Database key="i" size={17} />],
                    ["proof", "Proof", <ShieldCheck key="i" size={17} />],
                    ["cloud", "Cloud", <Cloud key="i" size={17} />],
                    ["config", "Config", <Settings key="i" size={17} />],
                    ["termux", "Termux · S22 sshd", <Terminal key="i" size={17} />],
                  ] as [CliTab, string, ReactNode][]
                ).map(([id, label, icon]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={cliTab === id}
                    aria-label={`OSA CLI zakładka ${label}`}
                    onClick={() => {
                      setCliTab(id);
                      document.getElementById("osa-cli-panels")?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }}
                    className={`flex items-center justify-center gap-1 rounded-2xl border px-0.5 py-3 text-[11.5px] font-extrabold whitespace-nowrap sm:gap-1.5 sm:text-[15px] ${id === "termux" ? "col-span-4" : ""}`}
                    style={
                      cliTab === id
                        ? { borderColor: "#22d3ee", color: "#67e8f9", background: "rgba(8,145,178,.14)", boxShadow: "0 0 14px rgba(34,211,238,.35)" }
                        : { borderColor: "#1e3a4c", color: "#f1f5f9", background: "rgba(2,6,23,.7)" }
                    }
                  >
                    {icon}
                    {label}
                  </button>
                ))}
              </div>
            </div>

          <div id="osa-cli-panels" className="grid scroll-mt-3 gap-3 p-3 lg:grid-cols-[230px_minmax(0,1fr)_300px]">
            {/* Lewa kolumna: ecosystem tree */}
            <aside className="neon-panel order-2 rounded-2xl p-3 lg:order-1" aria-label="OSA Ecosystem">
              <h3 className="pb-2 text-sm font-black tracking-widest text-cyan-300">OSA ECOSYSTEM</h3>
              <ul className="mono space-y-1 text-[13.5px] leading-relaxed text-slate-200">
                <li className="font-bold text-white">▾ osa/</li>
                <li>
                  <button type="button" aria-label="Ecosystem agents" onClick={() => setCliTab("agents")} className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-cyan-950">
                    <Bot size={15} className="text-cyan-300" /> agents/
                    <span className="ml-auto text-cyan-400">{data.fleet.agents.length}</span>
                  </button>
                </li>
                <li>
                  <button type="button" aria-label="Ecosystem tools" onClick={() => setCliTab("tools")} className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-cyan-950">
                    <Wrench size={15} className="text-cyan-300" /> tools/
                  </button>
                  <ul className="mt-1 ml-4 space-y-1 border-l border-cyan-900 pl-2">
                    {CLI_TOOLS.slice(0, 6).map((t) => (
                      <li key={t.n}>
                        <button
                          type="button"
                          aria-label={`Narzędzie ${t.name}`}
                          onClick={() => {
                            setCliTab("tools");
                            runTool(t);
                          }}
                          className="w-full rounded-md px-2 py-1 text-left"
                          style={
                            tool.n === t.n
                              ? { border: "1px solid #0e7490", background: "rgba(8,145,178,.14)", color: "#a5f3fc" }
                              : { color: "#cbd5e1" }
                          }
                        >
                          {t.name.toLowerCase()}/
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
                <li>
                  <button type="button" aria-label="Ecosystem memory" onClick={() => setCliTab("memory")} className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-cyan-950">
                    <Database size={15} className="text-cyan-300" /> memory/
                    <span className="ml-auto" style={{ color: mcpOnline ? "#34d399" : "#fbbf24" }}>{mcpOnline ? "online" : "offline"}</span>
                  </button>
                </li>
                <li>
                  <button type="button" aria-label="Ecosystem gateway bramka funkcji" onClick={() => go("gate")} className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-cyan-950">
                    <ShieldCheck size={15} className="text-cyan-300" /> gateway/
                  </button>
                </li>
                <li>
                  <button type="button" aria-label="Ecosystem proof" onClick={() => setCliTab("proof")} className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-cyan-950">
                    <Check size={15} className="text-cyan-300" /> proof/
                    <span className="ml-auto text-cyan-400">{chain.count}</span>
                  </button>
                </li>
                <li>
                  <button type="button" aria-label="Ecosystem sdk" onClick={() => setCliTab("sdk")} className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-cyan-950">
                    <Boxes size={15} className="text-cyan-300" /> sdk/
                  </button>
                </li>
                <li>
                  <button type="button" aria-label="Ecosystem termux S22" onClick={() => setCliTab("termux")} className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-cyan-950">
                    <Terminal size={15} className="text-cyan-300" /> termux/
                    <span className="ml-auto text-cyan-400">S22</span>
                  </button>
                </li>
                <li>
                  <button type="button" aria-label="Ecosystem config" onClick={() => setCliTab("config")} className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-cyan-950">
                    <Settings size={15} className="text-cyan-300" /> config/
                  </button>
                </li>
              </ul>
              <div className="mt-4 hidden items-end justify-between lg:flex" aria-hidden>
                <Mascot size={92} state="working" label="Maskotka agenta przy komputerze" />
                <p className="graffiti-pink pb-1 text-3xl font-black italic">OSA</p>
              </div>
            </aside>

            {/* Środek: terminal / panele zakładek */}
            <section className="neon-panel order-1 min-w-0 rounded-2xl p-3 sm:p-4 lg:order-2" aria-label="Terminal OSA CLI">
              {(cliTab === "cli" || cliTab === "tools") && (
                <>
                  <p className="mono text-[13px] text-slate-400">(osa@osatech)-[~/osa]</p>
                  <p className="mono pb-2 text-[15px]">
                    <span className="text-cyan-300">$</span> osa tools
                  </p>
                  <div className="rounded-xl border border-cyan-800/80 px-3 py-3">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <Mascot size={72} state="searching" label="Maskotka agenta szuka w terminalu" />
                      <div className="min-w-[180px] flex-1">
                        <p className="osa-tools-outline text-[30px] leading-none font-black tracking-[0.08em] sm:text-[38px]">OSA TOOLS</p>
                        <p className="pt-1 text-[13px] font-bold text-slate-300">
                          OSATECH Intelligence Tools <span className="text-slate-500">—</span>{" "}
                          <span className="text-cyan-300">Unified CLI</span>
                        </p>
                      </div>
                      <dl className="mono text-[12.5px] leading-relaxed text-slate-300">
                        <div>Framework&nbsp;&nbsp;: <span className="text-white">OSA SDK</span></div>
                        <div>Version&nbsp;&nbsp;&nbsp;&nbsp;: <span className="text-white">v0.3.0</span></div>
                        <div>Mode&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;: <span className="text-white">Local / Secure</span></div>
                        <div>Policy&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;: <span className="text-white">READ ONLY (domyślnie)</span></div>
                      </dl>
                    </div>
                  </div>

                  <ul className="mono mt-3 space-y-1 text-[14px]">
                    {CLI_TOOLS.map((t) => (
                      <li key={t.n}>
                        <button
                          type="button"
                          aria-label={`Opcja ${t.n} ${t.name}`}
                          onClick={() => runTool(t)}
                          className="flex w-full flex-wrap items-baseline gap-x-2 rounded-lg px-2.5 py-1.5 text-left"
                          style={
                            tool.n === t.n
                              ? { border: "1px solid #22d3ee", background: "rgba(8,145,178,.14)" }
                              : { border: "1px solid transparent" }
                          }
                        >
                          <span className="text-cyan-300">[{t.n}]</span>
                          <span className="min-w-[128px] font-bold text-white">{t.name}</span>
                          <span className="text-slate-400">- {t.desc}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className="mono pt-2 text-[13.5px] text-slate-300">
                    Select an option: <span className="font-bold text-cyan-300">{tool.n}</span>
                  </p>

                  <div className="mt-3 grid gap-3 xl:grid-cols-2">
                    <div className="rounded-xl border border-cyan-900 bg-black/50 px-3 py-3">
                      <p className="mono text-[14px] font-bold text-cyan-300">[+] {tool.name} v2.1 (OSA Edition)</p>
                      <p className="mono pt-1 text-[13px] text-slate-400">[?] Wybierz moduł:</p>
                      <ul className="mono pt-1 text-[13.5px] leading-relaxed text-slate-200">
                        <li>[1] Username Search (Social Media)</li>
                        <li>[2] Email OSINT</li>
                        <li>[3] Phone Number OSINT</li>
                        <li>[4] Domain / Website OSINT</li>
                        <li>[5] Image / Reverse Image Search</li>
                        <li>[6] Metadata Extractor (EXIF)</li>
                        <li>[7] Breach Check (HaveIBeenPwned)</li>
                        <li>[8] Information Aggregator</li>
                        <li>[0] Back</li>
                      </ul>
                      <p className="pt-2 text-[12.5px] leading-snug font-semibold text-amber-300">
                        Menu z hosta CLI. W tej przestrzeni modułów OSINT nie wykonuję — bez zapytań o ludzi i bez udawanych wyników.
                      </p>
                    </div>
                    <div className="relative rounded-xl border border-cyan-700/80 bg-black/50 px-3 py-3">
                      <Crown size={34} className="absolute top-2 right-3 rotate-6 text-cyan-400/80" aria-hidden />
                      <p className="mono text-[13.5px] font-bold text-cyan-300">Wynik: Phone Number OSINT</p>
                      <p className="pb-1 text-[11.5px] font-bold text-slate-500">przykład ze screenshota, dane zamaskowane — nie wykonano zapytania</p>
                      <dl className="mono text-[13px] leading-relaxed text-slate-200">
                        <div>Numer&nbsp;&nbsp;&nbsp;: +3069******</div>
                        <div>Format&nbsp;&nbsp;: <span className="text-emerald-400">Valid</span></div>
                        <div>Kraj&nbsp;&nbsp;&nbsp;&nbsp;: Greece (GR)</div>
                        <div>Operator: COSMOTE Mobile Telecommunications S.A.</div>
                        <div>Typ&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;: Mobile</div>
                        <div>Region&nbsp;&nbsp;: Athens</div>
                        <div>Źródła&nbsp;&nbsp;: Public OSINT (READ ONLY)</div>
                        <div>Czas&nbsp;&nbsp;&nbsp;&nbsp;: 2026-12-19 13:00:24</div>
                        <div className="border-t border-dashed border-cyan-900 pt-1">Raport&nbsp;&nbsp;: ./reports/tookie/phone_20261219_130024.json</div>
                      </dl>
                    </div>
                  </div>
                  <p className="mono pt-3 text-[13.5px] text-slate-300">
                    [*] Zapisano raport. (read-only) <span className="text-emerald-400">✓ przykład z hosta</span>
                  </p>
                </>
              )}

              {cliTab === "sdk" && (
                <div>
                  <h3 className="text-lg font-black text-cyan-300">OSA SDK · szybki start</h3>
                  <p className="pt-1 text-sm font-semibold text-slate-400">
                    Snippety z designu hosta. W tej przestrzeni SDK nie instaluję i nie twierdzę, że pakiet jest opublikowany — działający dowód to receipti i akcje OSA Proof.
                  </p>
                  <pre className="mono mt-3 overflow-x-auto rounded-xl border border-cyan-900 bg-black/60 px-4 py-3 text-[13.5px] leading-relaxed text-slate-100">{SDK_SNIPPETS[sdkLang]}</pre>
                  <button type="button" aria-label="Kopiuj snippet SDK" onClick={() => void copySnippet()} className="mt-3 flex items-center gap-2 rounded-full border border-cyan-700 px-4 py-2 text-sm font-extrabold text-cyan-300">
                    <Copy size={15} /> {copied === sdkLang ? "Skopiowane" : `Kopiuj ${sdkLang}`}
                  </button>
                </div>
              )}

              {cliTab === "agents" && (
                <div>
                  <h3 className="text-lg font-black text-cyan-300">Agents · fleet / model-mesh</h3>
                  <ul className="mt-3 space-y-2">
                    {data.fleet.agents.map((a) => (
                      <li key={a.id} className="rounded-xl border border-cyan-900 bg-black/50 px-4 py-3">
                        <p className="flex flex-wrap items-center gap-2 font-extrabold text-white">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ background: a.status === "working" ? "#34d399" : a.status === "fail" ? "#f87171" : "#fbbf24" }} aria-hidden />
                          {a.name}
                          {a.active && <span className="rounded-md border border-cyan-600 px-1.5 py-0.5 text-[11px] tracking-wider text-cyan-300">AKTYWNY</span>}
                          <span className="ml-auto text-sm text-slate-400">{agentStatusLabel(a.status)}</span>
                        </p>
                        <p className="pt-1 text-sm font-semibold text-slate-400">
                          {connectionLabel(a.connection)}{a.model ? ` · ${a.model}` : ""}{a.apiKeySet ? " · klucz zapisany (redacted)" : ""}
                          {a.statusDetail ? ` · ${a.statusDetail}` : ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                  <div className="flex flex-wrap gap-2 pt-4">
                    <button type="button" aria-label="Otwórz fleet agentów" onClick={() => go("fleet")} className="rounded-full bg-cyan-400 px-5 py-2.5 text-sm font-extrabold text-black">Fleet</button>
                    <button type="button" aria-label="Otwórz czat z agentem" onClick={() => go("chat")} className="rounded-full border border-cyan-700 px-5 py-2.5 text-sm font-extrabold text-cyan-300">Czat</button>
                  </div>
                </div>
              )}

              {cliTab === "memory" && (
                <div>
                  <h3 className="text-lg font-black text-cyan-300">Memory · NeurOSA</h3>
                  <dl className="mono mt-3 space-y-1.5 text-[14px] leading-relaxed text-slate-200">
                    <div>MCP status&nbsp;: <span className="text-white">{mcpStatusLabel(data.mcp.status)}</span></div>
                    <div>Serwer&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;: <span className="text-white">{data.mcp.serverName || "—"}{data.mcp.serverVersion ? ` ${data.mcp.serverVersion}` : ""}</span></div>
                    <div>Narzędzia&nbsp;&nbsp;: <span className="text-white">{mcpOnline ? data.mcp.tools.map((t) => t.name).join(", ") || "brak" : "—"}</span></div>
                    <div>Wątki czatu: <span className="text-white">{conversations}</span> · Receipti: <span className="text-white">{chain.count}</span></div>
                    <div>Host&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;: Agent Memory 2 KB · About You 541 bajtów (migawka)</div>
                    <div>N8 kontrakt: <span className="text-emerald-300">MERGED {N8.commitShort}</span> <span className="text-white">PR #{N8.pr} · HISTORY + Memory dashboard · {N8.diff}</span></div>
                  </dl>
                  <p className="pt-2 text-sm font-semibold text-slate-400">{data.mcp.detail || "Bez URL-a i testu initialize + tools/list pamięć NeurOSA jest NIEPODPIĘTA."} {N8.qualification}. Kontrakt N8 w repo nie dowodzi live native-host integracji.</p>
                  <div className="flex flex-wrap gap-2 pt-4">
                    <button type="button" aria-label="Otwórz Memory and Learning" onClick={() => setTab("memory")} className="rounded-full bg-cyan-400 px-5 py-2.5 text-sm font-extrabold text-black">Your Constellation</button>
                    <button type="button" aria-label="Otwórz ustawienia MCP" onClick={() => go("mcp")} className="rounded-full border border-cyan-700 px-5 py-2.5 text-sm font-extrabold text-cyan-300">Settings → MCP</button>
                  </div>
                </div>
              )}

              {cliTab === "proof" && (
                <div>
                  <h3 className="text-lg font-black text-cyan-300">Proof &amp; Logs · OSA Proof</h3>
                  <dl className="mono mt-3 space-y-1.5 text-[14px] leading-relaxed break-all text-slate-200">
                    <div>Receipti&nbsp;&nbsp;&nbsp;: <span className="text-white">{chain.count}</span> · integralność <span style={{ color: chain.integrity ? "#34d399" : "#f87171" }}>{chain.integrity ? "PASS" : `FAIL przy #${chain.brokenAt ?? "?"}`}</span></div>
                    <div>Head&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;: <span className="text-white">{chain.headHash}</span></div>
                    <div>Merkle root: <span className="text-white">{chain.merkleRoot}</span></div>
                    <div>Klucz&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;: fingerprint <span className="text-white">{data.keyFingerprint}</span> (prywatny server-side)</div>
                    <div>Anchory&nbsp;&nbsp;&nbsp;&nbsp;: <span className="text-white">{data.anchoredAnchors} on-chain · {data.queuedAnchors} w kolejce</span> · portfel {wallet?.ok ? `${wallet.balanceSol ?? 0} SOL${wallet.funded ? "" : " NOT FUNDED"}` : "UNKNOWN"}</div>
                    <div>Devnet RPC&nbsp;: <span className="text-white">{runtime?.ok ? `OK · slot ${runtime.slot ?? "?"}` : "UNKNOWN"}</span></div>
                  </dl>
                  <div className="flex flex-wrap gap-2 pt-4">
                    <button type="button" aria-label="Zapieczętuj receipt gate człowieka" onClick={() => go("create")} className="rounded-full bg-cyan-400 px-5 py-2.5 text-sm font-extrabold text-black">Zapieczętuj receipt</button>
                    <button type="button" aria-label="Otwórz weryfikację dowodu" onClick={() => go("verify")} className="rounded-full border border-cyan-700 px-5 py-2.5 text-sm font-extrabold text-cyan-300">Weryfikacja</button>
                    <button type="button" aria-label="Otwórz anchory Devnet" onClick={() => go("anchors")} className="rounded-full border border-cyan-700 px-5 py-2.5 text-sm font-extrabold text-cyan-300">Anchory</button>
                  </div>
                </div>
              )}

              {cliTab === "cloud" && (
                <div>
                  <h3 className="text-lg font-black text-cyan-300">Cloud / Self-Hosted</h3>
                  <p className="pt-2 leading-snug font-semibold text-slate-300">
                    Status: {agentStatusLabel(data.selfHost.status)}. {data.selfHost.detail}
                  </p>
                  <p className="pt-2 text-sm leading-snug font-semibold text-slate-400">
                    Eksport/import całego stanu bez sekretów z walidacją łańcucha i gate'em człowieka oraz instrukcja docker-compose/env są w Settings → Self-Hosted. Runtime na AWS to osobna instancja użytkownika — tu nie udajemy deployu.
                  </p>
                  <button type="button" aria-label="Otwórz Self-Hosted" onClick={() => go("selfhosted")} className="mt-4 rounded-full bg-cyan-400 px-5 py-2.5 text-sm font-extrabold text-black">
                    Settings → Self-Hosted
                  </button>
                </div>
              )}

              {cliTab === "config" && (
                <div>
                  <h3 className="text-lg font-black text-cyan-300">Config</h3>
                  <dl className="mono mt-3 space-y-1.5 text-[14px] leading-relaxed text-slate-200">
                    <div>Agent&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;: <span className="text-white">{settings.agentName}</span> · {modelLabel}</div>
                    <div>Połączenie&nbsp;: <span className="text-white">{connectionLabel(settings.agentConnection)}</span> · {agentStatusLabel(settings.agentStatus)}</div>
                    <div>Klucz API&nbsp;&nbsp;: <span className="text-white">{settings.agentApiKeySet ? "zapisany (redacted)" : "brak"}</span></div>
                    <div>MCP token&nbsp;&nbsp;: <span className="text-white">{data.mcp.tokenSet ? "zapisany (redacted)" : "brak"}</span></div>
                    <div>Policy&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;: <span className="text-white">READ ONLY domyślnie · Human Approval na mutacje</span></div>
                    <div>Wygląd&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;: <span className="text-white">{settings.appearance} · akcent {settings.accent} · tło {settings.darkBackground}</span></div>
                  </dl>
                  <div className="flex flex-wrap gap-2 pt-4">
                    <button type="button" aria-label="Otwórz ustawienia agenta" onClick={() => go("agentSettings")} className="rounded-full bg-cyan-400 px-5 py-2.5 text-sm font-extrabold text-black">Agent</button>
                    <button type="button" aria-label="Otwórz wszystkie ustawienia" onClick={() => go("settings")} className="rounded-full border border-cyan-700 px-5 py-2.5 text-sm font-extrabold text-cyan-300">Settings</button>
                    <button type="button" aria-label="Otwórz bramkę funkcji" onClick={() => go("gate")} className="rounded-full border border-cyan-700 px-5 py-2.5 text-sm font-extrabold text-cyan-300">Bramka funkcji</button>
                  </div>
                </div>
              )}

              {cliTab === "termux" && <TermuxPanel />}

              {/* Terminal: prawdziwe komendy czytające stan */}
              <div
                ref={termRef}
                className="mono mt-4 max-h-64 overflow-y-auto rounded-xl border border-cyan-950 bg-black/70 px-3.5 py-3 text-[13px] leading-relaxed text-slate-200"
                aria-live="polite"
                aria-label="Wyjście terminala OSA CLI"
              >
                {lines.map((l, i) => (
                  <p key={i} className="break-words whitespace-pre-wrap">{l}</p>
                ))}
              </div>
              <form onSubmit={submitCmd} className="mono mt-2 flex items-center gap-2 rounded-xl border border-cyan-900 bg-black/70 px-3.5 py-1">
                <span className="shrink-0 text-[13px] text-slate-400">(osa@osatech)-[~/osa] $</span>
                <input
                  aria-label="Komenda OSA CLI"
                  value={cmd}
                  onChange={(e) => setCmd(e.target.value)}
                  placeholder="help"
                  autoComplete="off"
                  autoCapitalize="none"
                  className="min-w-0 flex-1 bg-transparent py-2.5 text-[14px] text-cyan-100 outline-none placeholder:text-slate-600"
                />
                <span className="cli-cursor h-5 w-2.5 shrink-0 bg-cyan-300" aria-hidden />
                <button type="submit" aria-label="Wykonaj komendę OSA CLI" className="shrink-0 rounded-full border border-cyan-700 px-3.5 py-1.5 text-[12px] font-extrabold text-cyan-300">
                  RUN
                </button>
              </form>
              <div className="flex flex-wrap gap-1.5 pt-2.5">
                {["help", "status", "proof", "fleet", "mcp", "plugins", "repo", "termux", "osa tools"].map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Komenda ${c}`}
                    onClick={() => runCommand(c)}
                    className="mono rounded-full border border-cyan-900 px-3 py-1.5 text-[12px] font-bold text-cyan-200"
                  >
                    {c}
                  </button>
                ))}
              </div>
            </section>

            {/* Prawa kolumna: OSA SDK */}
            <aside className="neon-panel order-3 rounded-2xl p-3.5" aria-label="OSA SDK">
              <h3 className="text-base font-black tracking-widest text-cyan-300">OSA SDK</h3>
              <div className="grid grid-cols-4 gap-1.5 pt-2.5" role="tablist" aria-label="Język SDK">
                {Object.keys(SDK_SNIPPETS).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    role="tab"
                    aria-selected={sdkLang === lang}
                    aria-label={`SDK ${lang}`}
                    onClick={() => {
                      setSdkLang(lang);
                      setCliTab("sdk");
                    }}
                    className="rounded-lg border px-1 py-2 text-[12.5px] font-extrabold"
                    style={
                      sdkLang === lang
                        ? { borderColor: "#22d3ee", color: "#67e8f9", background: "rgba(8,145,178,.16)" }
                        : { borderColor: "#1e3a4c", color: "#cbd5e1" }
                    }
                  >
                    {lang === "CLI" ? ">_ CLI" : lang === "API" ? "{} API" : lang}
                  </button>
                ))}
              </div>

              <h4 className="flex items-center gap-1.5 pt-4 text-sm font-black text-cyan-200">
                <Sparkles size={15} aria-hidden /> Szybki start
              </h4>
              <pre className="mono mt-2 overflow-x-auto rounded-xl border border-cyan-950 bg-black/60 px-3 py-2.5 text-[12px] leading-relaxed text-slate-100">{SDK_SNIPPETS[sdkLang]}</pre>
              <button type="button" aria-label="Kopiuj szybki start SDK" onClick={() => void copySnippet()} className="mt-2 flex items-center gap-1.5 rounded-full border border-cyan-800 px-3.5 py-1.5 text-[12px] font-extrabold text-cyan-300">
                <Copy size={13} /> {copied === sdkLang ? "Skopiowane" : "Kopiuj"}
              </button>

              <h4 className="flex items-center gap-1.5 pt-5 text-sm font-black text-cyan-200">
                <Boxes size={15} aria-hidden /> Integracja z ekosystemem
              </h4>
              <ul className="space-y-1.5 pt-2 text-[13.5px] font-bold text-slate-200">
                {[
                  ["NeurOSA (pamięć agentowa)", mcpOnline, `${mcpStatusLabel(data.mcp.status)} · N8 HISTORY merged ${N8.commitShort}, live MCP osobno`],
                  ["OSA Gate (uprawnienia, zgody)", true, "gate człowieka"],
                  ["OSA Proof (logi, dowody, raporty)", chain.integrity, `${chain.count} receiptów`],
                  ["OSA Tower (wykonanie / sandbox)", false, "poza tą przestrzenią"],
                  ["Company OS (agenci i workflow)", false, "poza tą przestrzenią"],
                ].map(([label, ok, note]) => (
                  <li key={String(label)} className="flex items-start gap-2">
                    <span
                      className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[4px] border"
                      style={{ borderColor: ok ? "#22d3ee" : "#475569", color: ok ? "#22d3ee" : "transparent" }}
                      aria-hidden
                    >
                      <Check size={12} strokeWidth={3.5} />
                    </span>
                    <span className={ok ? "" : "text-slate-400"}>
                      {label}
                      <span className="block text-[11.5px] font-semibold text-slate-500">{note}</span>
                    </span>
                  </li>
                ))}
              </ul>

              <div className="pt-6 text-right" aria-hidden>
                <p className="graffiti-pink relative inline-block pr-6 text-[44px] leading-none font-black italic">
                  OSA
                  <Crown size={22} className="absolute -top-3 right-0 rotate-12 text-fuchsia-400" />
                </p>
                <p className="pt-1 text-[11px] font-extrabold tracking-[0.22em] text-slate-300 italic">
                  AGENTS × MEMORY × TOOLS × PROOF
                </p>
              </div>
            </aside>
          </div>

          {/* Stopka statusu jak desktop */}
          <div className="mono flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-cyan-950 bg-black/70 px-4 py-2.5 text-[12.5px] font-bold text-slate-300">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" aria-hidden /> OSA CLI v0.3.0
            </span>
            <span className="text-cyan-800">|</span>
            <span>SDK: v0.3.0</span>
            <span className="text-cyan-800">|</span>
            <span>
              NeurOSA:{" "}
              <span style={{ color: mcpOnline ? "#34d399" : "#fbbf24" }}>{mcpOnline ? "online" : mcpStatusLabel(data.mcp.status).toLowerCase()}</span>
            </span>
            <span className="text-cyan-800">|</span>
            <span>Mode: Local (READ ONLY)</span>
            <span className="text-cyan-800">|</span>
            <span>Policy: Human Approval (opcjonalnie)</span>
            <span className="ml-auto flex items-center gap-1.5 text-cyan-300">
              <Activity size={13} aria-hidden /> {chain.count} receiptów · {chain.integrity ? "PASS" : "FAIL"}
            </span>
          </div>
        </div>
      )}

      <p className="px-2 pt-5 text-center text-[13px] leading-snug font-bold text-[#8e8e96]">
        Design ze screenshotów Osy: profil i Providers/Memory jak Hermes, terminal OSATECH graffiti.
        Wartości hosta to migawka; żywy stan tej przestrzeni zawsze obok. Agent działa. Dowód zostaje.
      </p>
    </div>
  );
}
