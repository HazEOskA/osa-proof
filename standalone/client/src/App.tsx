import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim, setFailureNoticeText } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import {
Activity,
Anchor,
Archive,
Beer,
CalendarClock,
Globe,
Image,
LayoutGrid,
CircleUserRound,
SquareCheckBig,
Lightbulb,
Mic,
ArrowLeft,
Bell,
BookOpen,
Check,
ChevronRight,
Code,
Copy,
Cpu,
Download,
Fingerprint,
Folder,
GitBranch,
Hash,
KeyRound,
Layers,
Lock,
Mail,
MessageSquare,
Network,
Newspaper,
Palette,
PenLine,
Plug,
Plus,
Puzzle,
Receipt,
RefreshCw,
Search,
Server,
Settings,
ShieldCheck,
SlidersHorizontal,
Sparkles,
Terminal,
Users,
X,
} from "lucide-react";
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { ChatScreen } from "./Chat";
import { ChatSettingsScreen } from "./ChatSettings";
import { Mascot, MascotActivityRow, type MascotState } from "./Mascot";
import { MascotStudioScreen } from "./MascotStudio";
import { LookFeelScreen, LoadingIndicator, fontStack, themeVars } from "./LookFeel";
import {
  FleetScreen,
  McpScreen,
  NotificationsScreen,
  PluginsScreen,
  SelfHostedScreen,
  mcpStatusLabel,
  notifyBadgeStyle,
} from "./Unlock";
import {
  AgentSettingsScreen,
  agentStatusLabel,
  connectionLabel,
  connectionShortLabel,
} from "./AgentSettings";
import { ProConsoleScreen } from "./ProConsole";
import { CliAgentScreen } from "./CliAgent";
import { CodeScreen } from "./Code";
import { IntegrationsScreen } from "./Integrations";
import { ProviderHubScreen } from "./ProviderHub";
import { ContractRegistryScreen } from "./ContractRegistry";
import { MissionReplayScreen } from "./MissionReplay";
import { N8, N8_SHORT } from "./n8";
import { Guardian } from "./guardian/Guardian";
import { GuardianOnboarding } from "./guardian/Onboarding";
import { GUARDIAN_TILES } from "./guardian/prefs";
import muralGuardian from "./assets/order/mural-guardian.webp";
import { OrderSection } from "./order/OrderSection";
import { CodeSpaceEntryButton, CodeSpaceScreen } from "./codespace";
import { TavernScreen } from "./tavern/Tavern";
import { FrameworkScreen } from "./framework/Framework";
import { DocsScreen } from "./docs";
import { NetworkGateScreen } from "./networkgate/NetworkGate";
import { SkillsScreen } from "./skills/Skills";
import { WidgetsScreen } from "./widgets/Widgets";
import { GlobalSettingsScreen } from "./GlobalSettings";
import { AgentProfileScreen } from "./AgentProfile";
import { FeedScreen, IdeasScreen } from "./IdeasFeed";
import { AgentGarageScreen } from "./AgentGarage";
import { ConnectGateScreen } from "./ConnectGate";
import { MainDesktopScreen } from "./MainDesktop";
import { SandboxScreen } from "./SandboxView";
import { TestHubScreen } from "./testhub/TestHub";
import { ContentAddonsScreen } from "./ContentAddons";
import { IdeSdkScreen } from "./IdeSdk";
import { hubCounts } from "./testhub/registry";
import { nativeState } from "./widgets/bridge";
import { applyActiveFwTheme } from "./framework/themes";

setFailureNoticeText(() => "Coś się wysypało po stronie serwera. Spróbuj jeszcze raz.");

const FIELDS = actionFields<typeof Actions>();

type State = ApiResponse<typeof api, "getState">;
type ReceiptItem = State["receipts"][number];
type Check = { name: string; ok: boolean; detail: string };
type Status = "WORKING" | "SOON" | "GATED" | "NOT WORKING" | "MISSING" | "NOT FUNDED" | "UNKNOWN" | "FAIL" | "NIEZWERYFIKOWANY" | "NIEPODPIĘTY";
type View =
  | "home"
  | "hub"
  | "pulpit"
  | "agent"
  | "agentSettings"
  | "settings"
  | "lookfeel"
  | "mascot"
  | "chatSettings"
  | "receipts"
  | "receipt"
  | "create"
  | "verify"
  | "anchors"
  | "repo"
  | "runtime"
  | "gate"
  | "chat"
  | "layers"
  | "fleet"
  | "order"
  | "tavern"
  | "mcp"
  | "integrations"
  | "providers"
  | "contract"
  | "replay"
  | "plugins"
  | "notifications"
  | "selfhosted"
  | "pro"
  | "cli"
  | "code"
  | "codespace"
  | "guardianTab"
  | "docs"
  | "framework"
  | "networkgate"
  | "skills"
  | "widgets"
  | "globalsettings"
  | "agentprofile"
  | "ideas"
  | "feed"
  | "garage"
  | "connect"
  | "sandbox"
  | "testhub"
  | "content"
  | "idesdk"
  | "soon";

const PR74_URL = "https://github.com/HazEOskA/osa-proof/pull/74";

function Chip({ status }: { status: Status }) {
  const color =
    status === "WORKING"
      ? "var(--working)"
      : status === "SOON" || status === "GATED" || status === "NOT FUNDED" || status === "UNKNOWN" || status === "NIEZWERYFIKOWANY" || status === "NIEPODPIĘTY"
        ? "var(--soon)"
        : "var(--broken)";
  return (
    <span
      className="mono shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide"
      style={{ color, border: `1px solid ${color}` }}
    >
      {status}
    </span>
  );
}

function CircleBtn({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex h-12 w-12 items-center justify-center rounded-full text-[var(--text)]"
      style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
    >
      {children}
    </button>
  );
}

function Card({ children }: { children: ReactNode }) {
  return (
    <div
      className="overflow-hidden rounded-[28px]"
      style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
    >
      {children}
    </div>
  );
}

function Row({
  icon,
  label,
  value,
  sub,
  chip,
  onClick,
  last,
  wrapSub,
}: {
  icon: ReactNode;
  label: string;
  value?: string;
  sub?: string;
  chip?: Status;
  onClick?: () => void;
  last?: boolean;
  wrapSub?: boolean;
}) {
  const inner = (
    <>
      <span className="flex w-8 shrink-0 justify-center text-[var(--text)]">{icon}</span>
      <span className="min-w-[150px] flex-1 basis-[55%] text-left">
        <span className="block text-[16px] leading-snug font-extrabold break-words">{label}</span>
        {sub && (
        <span
          className={`block text-sm font-semibold text-[var(--dim)] ${wrapSub ? "leading-snug break-words" : "truncate"}`}
        >
          {sub}
        </span>
      )}
      </span>
      {chip && <Chip status={chip} />}
      {value && (
        <span className="max-w-[34%] truncate text-right text-[14px] font-bold text-[var(--dim)]">
          {value}
        </span>
      )}
      {onClick && <ChevronRight size={20} className="shrink-0 text-[var(--dim)]" />}
    </>
  );
  const cls = "flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-4";
  const style = last ? undefined : { borderBottom: "1px solid var(--border)" };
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

function SectionLabel({ children }: { children: ReactNode }) {
  return <h2 className="px-2 pt-6 pb-2 text-[15px] font-extrabold text-[var(--dim)]">{children}</h2>;
}

function BackHeader({
  title,
  onBack,
  right,
}: {
  title?: string;
  onBack: () => void;
  right?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-4 pt-2 pb-4">
      <CircleBtn label="Wróć" onClick={onBack}>
        <ArrowLeft size={22} />
      </CircleBtn>
      {title && <h1 className="flex-1 text-2xl font-extrabold">{title}</h1>}
      {!title && <div className="flex-1" />}
      {right}
    </div>
  );
}

function shortHash(h: string): string {
  return h.length > 20 ? `${h.slice(0, 10)}…${h.slice(-6)}` : h;
}

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

const GATE_ROWS: { name: string; status: Status; proof: string }[] = [
  { name: "Pieczętowanie receiptów", status: "WORKING", proof: "canonical JSON + SHA-256 + podpis Ed25519, server-side" },
  { name: "Łańcuch prev_hash + Merkle root", status: "WORKING", proof: "przeliczany przy każdym odczycie, integralność na ekranie Runtime" },
  { name: "Weryfikacja receiptu i eksportu", status: "WORKING", proof: "hashe i podpis przeliczane z danych, wynik PASS/FAIL z listą sprawdzeń" },
  { name: "Kolejka anchorów", status: "WORKING", proof: "receipt czeka w kolejce, aż portfel Devnetu będzie zasilony" },
  { name: "Repo HazEOskA/osa-proof na żywo", status: "WORKING", proof: "GitHub API bez tokena: main, otwarte PR-y z CI, ostatnie workflow runy; cache 5 min, rate-limit = UNKNOWN/stale z przyczyną, zakładka Repo" },
  { name: "Code · frontend Commits/Issues/PR/Tasks/Repos", status: "WORKING", proof: "sekcja Code jak ze screenshotów Osy: top bar OSA Simple/Dev, gwiazdki GitHub, menu profilu (OSA Mode/Theme/API Keys/Sandboxes/Log Out), zakładki Commits/Issues/Pull Requests z kartami commitów i sha chipem, szuflada Tasks/Repos z wyszukiwarką i badge Private, modal Sign in Continue with GitHub. Publiczne repo HazEOskA/* ładuje się bez logowania (naprawione Error Loading Commits), prywatne wymaga OAuth/tokenu server-side = GATED, limit 403/429 = UNKNOWN/stale z przyczyną. Zadania Code w prawdziwej kolejce tej przestrzeni z modelem (OSA Auto/Auto/Cloud/opencode/DeepSeek Chat·coding/DeepSeek Reasoner·coding/Gemini/nemotron) i harnessem (OSA Auto/opencode/DeepSeek Harness/Cloud/Auto), domyślnie z 3 ustawień globalnych server-side, wykonawca niepodpięty (DeepSeek GATED do klucza i dowodu), status tylko gate'em człowieka, commit/zadanie do zapieczętowania jako receipt, merge tylko człowiek" },
  { name: "Status Solana Devnet RPC", status: "WORKING", proof: "getHealth + getSlot z api.devnet.solana.com; gdy RPC milczy, ekran pokazuje UNKNOWN, nie PASS" },
  { name: "Ustawienia agenta", status: "WORKING", proof: "Settings → Agent: dowolna nazwa, persona i typ połączenia (wbudowany model / własny endpoint OpenAI-compatible / webhook), zapisywane server-side; klucz API nigdy nie wraca do klienta" },
  { name: "Look & Feel", status: "WORKING", proof: "Appearance System/Light/Dark, akcent, Dark Background, font, rozmiar tekstu, wskaźnik ładowania, animacja maskotki, haptyka, tło i podgląd wiadomości — zapisywane server-side i działające w całej aplikacji" },
  { name: "Czat z agentem", status: "WORKING", proof: "agent użytkownika o dowolnej nazwie; widzi prawdziwy stan łańcucha z pełnymi hashami, repo z GitHub API i saldo portfela Devnet, odpowiedź pieczętujesz jako receipt gate'em człowieka" },
  { name: "Ustawienia czatu", status: "WORKING", proof: "Settings → Chat: styl Standard/Bubbles, dismiss keyboard, workspace location, stream replies, tool calls, thinking, fold finished turns, link previews, memory updates, open links in OSA Agent, activity emoji, collapsed voice button i dictation — zapisywane server-side i działające w czacie; dyktowanie przez OSA i rozmowa Live voice uczciwie niepodpięte (brak endpointu transkrypcji/głosu), opisane przy sekcjach" },
  { name: "Interaktywna maskotka agenta", status: "WORKING", proof: "postać w kapturze przy laptopie z grafik Osy: czynności verifying/analyzing/planning/thinking z prawdziwej roboty aplikacji i polską nazwą czynności, oczy za wskaźnikiem, dotyk = reakcja i status z prawdziwych danych" },
  { name: "Połączenie własnego agenta", status: "NIEZWERYFIKOWANY", proof: "podepnij swojego agenta w Settings → Agent i zrób Test połączenia; bez testu status to NIEZWERYFIKOWANY, nie WORKING" },
  { name: "Wysyłka anchora on-chain", status: "NOT FUNDED", proof: "prawdziwa transakcja memo na Solana Devnet portfelem server-side; status zależy od salda portfela" },
  { name: "Model-mesh / fleet", status: "NIEZWERYFIKOWANY", proof: "Settings → Fleet: wielu agentów, aktywny w czacie, wątek i receipt z agentem-autorem; status z testów połączeń" },
  { name: "MCP (NeurOSA)", status: "NIEPODPIĘTY", proof: "Settings → MCP: URL serwera Streamable HTTP, test initialize + tools/list, panel Narzędzia MCP z gate'em człowieka" },
  { name: "QuanticData MCP (kandydat)", status: "GATED", proof: "Settings → MCP: endpoint https://api.quanticdata.io/mcp, stateless POST JSON-RPC (GET 405 zweryfikowane 19.12.2026), initialize + tools/list bez autoryzacji = HTTP 401, OAuth 2.1 sign-in Allow access, żaden klucz w czacie/kliencie. Scope zatwierdzony tylko search/scrape/map, reszta za bramką z limitem kosztu per wywołanie, pełna lista narzędzi ok. 14,5 tys. tokenów, deklarowane 2 USD free miesięcznie niezweryfikowane. GATED, nie WORKING, do sign-in właściciela i autoryzowanego testu" },
  { name: "NeurOSA N8 · HISTORY contract", status: "WORKING", proof: `PR #${N8.pr} „${N8.title}" zmergowany do maina ${N8.mergedAt} (commit ${N8.commitShort}, ${N8.diff}, ${N8.commits} commitów, ${N8.checks} checks): ${N8.summary} ${N8.validation} Granica: ${N8.gate}` },
  { name: "Plugins", status: "NIEZWERYFIKOWANY", proof: "Settings → Plugins: manifest webhookowy, zdarzenia receipt.sealed/anchored/verification.done, log dostaw; WORKING po pierwszej udanej dostawie" },
  { name: "Rejestr kontraktu v0", status: "WORKING", proof: "Home → Dowód → Rejestr kontraktu v0: publiczne paszporty Osmana/Researchera/Reviewera z key_id i statusem ACTIVE/RETIRED, łańcuch receiptów rcp_39b908fc → rcp_595af44c z ogniwem prev_receipt_hash, evidence kontraktu 002 i polityka READ_ONLY. Import bundle OSA-CONTRACT-REGISTRY/0.1 gate'em człowieka z walidacją serwerową (hashe SHA-256, podpisy Ed25519 kluczami publicznymi z paszportów, policy_hash, output_hash, budżet/human gate); podmieniony receipt = FAIL bez zapisu, każdy odczyt rewaliduje zapisany bundle. Zero kluczy prywatnych; backup/recovery tożsamości, zapis do NeurOSA i anchor tego kontraktu GATED" },
  { name: "Biblioteka integracji + ustawienia globalne", status: "WORKING", proof: "Settings/Home → Integracje: katalog pluginów, skilli, konektorów, MCP, harnessów i modeli z szukajką i kategoriami, statusy WORKING/GATED/UNKNOWN/SOON liczone server-side z prawdziwego stanu, włączenie/wyłączenie i sekrety wyłącznie gate'em człowieka i server-side (redacted). 3 ustawienia globalne zapisane w backendzie: globalny model, globalny harness i globalny profil MCP — domyślny wybór zadania w Code i profil MCP agenta. DeepSeek Harness i modele DeepSeek coding wybieralne w Code, status GATED do klucza/wykonawcy i dowodu wykonania" },
  { name: "Desktop Commander Remote MCP", status: "GATED", proof: "Settings → MCP / Integracje: nazwana integracja zamiast generycznego tunelu URL/token — endpoint https://mcp.desktopcommander.app/mcp, OAuth, urządzenie OSA, PowerShell domyślną powłoką, wymagany User-Agent: MuseAgent (bez niego HTTP 403). Kontrakt GATED READ_ONLY, połączenie dziś UNKNOWN, ostatni twardy dowód 12.12.2026 list-tools PASS. Osobny backend OAuth tej przestrzeni niepodpięty, credential Muse niekopiowany, allowlista pusta na start: etap 1 wyłącznie list_devices, get_config osobno zatwierdzane, zapisy/komendy PowerShella poza scope, każde wywołanie gate'em człowieka + receipt bez sekretów" },
  { name: "Self-Hosted Instances", status: "NIEZWERYFIKOWANY", proof: "Settings → Self-Hosted: eksport całego stanu bez sekretów, import z walidacją łańcucha i gate człowieka, instrukcja docker-compose/env z bieżącej konfiguracji; WORKING po zweryfikowanym eksporcie/imporcie. Runtime na AWS to osobna instancja użytkownika, nie deploy z tej przestrzeni" },
  { name: "Push notifications", status: "NIEZWERYFIKOWANY", proof: "inbox w aplikacji z licznikiem nieprzeczytanych na zdarzenia receipt.sealed/anchored, verification.done, plugin.failed, agent.reply + opcjonalny kanał webhook/ntfy server-side z logiem dostaw; WORKING po pierwszej dostawie/testowym powiadomieniu, bez kanału zewnętrznego działa tylko inbox" },
  { name: "Replay misji + graf dowodów + workflowy", status: "WORKING", proof: "Home → Dowód → Replay misji: widok wykonania jak u Hermesa (Thinking, zielone pigułki Ran commands / tool calls, licznik czasu, kolejka wiadomości) odtwarzany krok po kroku z prawdziwych wierszy bazy — receiptów z krokami payloadu (misje E2E #19/#20), weryfikacji, czatu, dostaw pluginów, powiadomień, zadań Code, logu Termuxa i maskotek; play/pauza, suwak czasu, prędkość, filtry PASS/FAIL/BLOCKED, każdy krok agent/narzędzie/wejście/wynik/hash. Graf task→evidence→receipt→anchor/weryfikacja z ogniwami prev_hash, klik węzła pokazuje dowód i weryfikację na żywo. Workflowy fleet/MCP NeurOSA/Termux/rejestr kontraktu/pluginy/powiadomienia/Code/maskotka ze statusami WORKING/GATED/UNKNOWN/FAIL liczonymi server-side i bramkami człowieka. Brak kroków = uczciwy pusty stan, zero wymyślonych misji" },
  { name: "Pro / Console (panele audytu)", status: "WORKING", proof: "8 paneli na audycie READ_ONLY main @08616e3d: graf dowodów z prawdziwego łańcucha, obserwowalność/timeline, tokenizacja 4 znaki/token z licznikami czatu (billing MISSING), routing fleet, Jev supervisor review, cognitive plan, control plane read-only, tabela 33 pakietów; statusy repo jako migawka, nie LIVE" },
  { name: "CLI Agent · OSATECH design", status: "WORKING", proof: "profil agenta, Providers i Memory & Learning jak ze screenshotów Hermesa + desktopowy terminal OSA CLI v0.3.0 graffiti cyan/magenta; komendy status/proof/fleet/mcp/plugins/repo czytają prawdziwy stan tej przestrzeni, wartości hosta (Fable 5.2, Skills 39, Plugins 52, Connected) oznaczone jako migawka, klucze redacted, moduły OSINT nie są tu wykonywane" },
  { name: "Docsy na mainie osa-proof", status: "WORKING", proof: "docs/ARCHITECTURE.md i SECURITY.md na mainie po merge PR #74 przez Osę (squash cdbd7812, 2026-12-19 00:58 UTC); żywy status repo w zakładce Repo" },
  { name: "Network Gate (koordynacja agentów)", status: "WORKING", proof: "Pulpit D ikona Network Gate / hub Agent → Network Gate: agenci ze sygnalizacją GO/WAIT/STOP, budżety tokenów/kosztów per agent i globalny (0 = bez limitu), kill switch (globalny STOP blokuje commity), propose bez bramki nie commituje, zatwierdzenie bramki człowieka commituje i pieczętuje receipt Ed25519 w łańcuchu OSA Proof, odrzucenie bez receiptu, audit log propose/approve/reject/commit/kill/budget-block. Koncepcja inspirowana Network-AI (MIT, Jovan Marinovic), implementacja własna OSA bez kodu upstream; test scripts/test-network-gate.ts" },
  { name: "Pomysły", status: "WORKING", proof: "dock Pomysły / hub Agent → Pomysły: własne pomysły (tytuł/opis) trwałe w embedded SQLite (tabela ideas, migracja 0014), statusy nowy/w toku/odrzucony/zrobiony, zmiana statusu/edycja/usunięcie za Gate 0 confirm, import z lokalnej kolejki propozycji (ng_proposals pending + fw_queue queued, dedup sourceRef) tylko z prawdziwych danych — brak propozycji = GATED z powodem, findings Researcherów nie są wymyślane; eksport/import z konfiguracją (sekcja ideasFeed)" },
  { name: "Aktualności (Feed)", status: "WORKING", proof: "dock Aktualności (konfigurowalny) / profil agenta / Pomysły: wpisy wyłącznie z prawdziwych zdarzeń embedded (receipti, anchory, rejestr kontraktu, PR-y/runy z cache GitHub, dostawy pluginów, weryfikacje, powiadomienia, pomysły, system), źródło+czas per wpis, filtry kategorii z licznikami, klik = szczegóły i przejście do receiptu/pomysłu/linku, status źródeł z powodem UNKNOWN, pusta baza = uczciwy pusty stan, badge tylko prawdziwe nieprzeczytane od feed_last_seen_at" },
  { name: "OSA IDE + SDK (v43)", status: "WORKING", proof: "pulpit/hub Agent/Ustawienia Dev → OSA IDE + SDK: 8 akcji idesdkstate/runsdke2e/sdkseal/sdkverifyreceipt/sdkverifyexport/sdkexportreceipt/sdkpackage/osacli na proof-core, E2E seal/verify/eksport-bez-bazy/tamper FAIL/wektor z werdyktem receiptem, pakiet osa-proof-sdk core v0.1.0 zero zależności, IDE Context z diffem za Gate 0, CLI osa; eksport osa-proof-receipt.v0, fale 1:1: S1 SDK core/I1 edytor Context/CLI WORKING tylko po dowodzie w łańcuchu tej bazy, S2 klient HTTP+Gate/S3 publikacja npm/I2 terminal+git/I3 panel agenta GATED; 285 akcji, 176/176 nazw przestrzeni; test scripts/test-ide-sdk-v43.ts + test-parity-v43.ts" },
  { name: "Secret-scan CI na każdym PR", status: "NOT WORKING", proof: "opcjonalny gitleaks workflow do dodania ręcznie przez Osę w repo; claim w SECURITY.md już prawdziwy: automated secret scanning nie jest włączony dla każdego PR, przeglądaj diff przed merge" },
];

const LAYERS: { name: string; role: string; status: Status }[] = [
  { name: "proof-core", role: "canonical JSON, Merkle, pieczętowanie receiptów (fail-closed)", status: "WORKING" },
  { name: "runtime", role: "kernel misji, store, trust", status: "WORKING" },
  { name: "evidence", role: "cienka warstwa dowodowa nad receiptami", status: "WORKING" },
  { name: "durable-execution", role: "store/lease/fencing WORKING lokalnie (audyt @08616e3d); hosting i most GATED, host UNKNOWN", status: "WORKING" },
  { name: "apps", role: "api / web / worker jako powierzchnie runtime; Console procesowy w części modułów, nie LIVE", status: "WORKING" },
  { name: "memory (NeurOSA + MCP)", role: `klient MCP Streamable HTTP: initialize + tools/list, tools/call gate'em człowieka; w repo kontrakt HISTORY + lokalny Memory dashboard z PR #${N8.pr} N8 (${N8.commitShort}), produkcja nadal wymaga URL-a/tokenu i testu; ${N8.qualification}`, status: "NIEPODPIĘTY" },
  { name: "authority / model-mesh / fleet", role: "fleet agentów: aktywny w czacie, wątek i receipt z autorem, test per agent", status: "NIEZWERYFIKOWANY" },
  { name: "workflow / skills", role: "dopiero po secret scanie i rotacji kluczy", status: "SOON" },
];

export function App() {
  const queryClient = useQueryClient();
  const [view, setView] = useState<View>(() =>
    typeof window !== "undefined" && window.location.hash.startsWith("#docs/") ? "docs" : "home",
  );
  const [mascotReturn, setMascotReturn] = useState<View>("settings");
  const [profileAgentId, setProfileAgentId] = useState<number | null>(null);
  const openMascot = (from: View) => {
    setMascotReturn(from);
    setView("mascot");
  };
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [soon, setSoon] = useState<{ title: string; status: Status; reason: string }>({
    title: "",
    status: "SOON",
    reason: "",
  });
  const [verifyChecks, setVerifyChecks] = useState<{ result: "pass" | "fail"; checks: Check[] } | null>(null);
  const [externalJson, setExternalJson] = useState("");
  const [form, setForm] = useState({ title: "", intent: "", payloadText: "", gate: false });
  const [formError, setFormError] = useState("");
  const [systemDark, setSystemDark] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [view]);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const fn = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, []);

  const state = useQuery({ queryKey: ["state"], queryFn: () => api.getState({}) });
  const ideasFeedBadges = useQuery({
    queryKey: ["ideasFeedBadges"],
    queryFn: () => api.ideasFeedBadges({}),
    staleTime: 30_000,
  });
  const convs = useQuery({ queryKey: ["conversations"], queryFn: () => api.listConversations({}) });
  const runtime = useQuery({
    queryKey: ["runtime"],
    queryFn: () => api.runtimeStatus({}),
    staleTime: 60_000,
  });
  const repo = useQuery({
    queryKey: ["repo"],
    queryFn: () => api.repoStatus({}),
    staleTime: 5 * 60_000,
  });
  const wallet = useQuery({
    queryKey: ["wallet"],
    queryFn: () => api.anchorWalletStatus({}),
    staleTime: 60_000,
  });
  const contractRegistry = useQuery({
    queryKey: ["contract-registry"],
    queryFn: () => api.getContractRegistry({}),
    staleTime: 60_000,
  });
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["state"] });
  };
  const fail = (e: unknown) => setNotice(e instanceof Error ? e.message : "Nie udało się. Spróbuj jeszcze raz.");

  const create = useMutation({
    mutationFn: () =>
      api.createReceipt({
        title: form.title.trim(),
        intent: form.intent.trim(),
        payloadText: form.payloadText.trim(),
        gateApproved: true,
      }),
    onSuccess: ({ receipt }) => {
      setForm({ title: "", intent: "", payloadText: "", gate: false });
      setFormError("");
      setSelectedId(receipt.id);
      setVerifyChecks(null);
      setNotice(`Receipt #${receipt.id} zapieczętowany. Hash ${shortHash(receipt.receiptHash)}.`);
      setView("receipt");
    },
    onError: fail,
    onSettled: invalidate,
  });
  const verify = useMutation({
    mutationFn: (id: number) => api.verifyReceipt({ id }),
    onSuccess: (r) => {
      setVerifyChecks(r);
      setNotice(r.result === "pass" ? "Weryfikacja PASS — dowód trzyma." : "Weryfikacja FAIL — coś się nie zgadza.");
    },
    onError: fail,
    onSettled: invalidate,
  });
  const verifyExt = useMutation({
    mutationFn: () => api.verifyExternal({ json: externalJson.trim() }),
    onSuccess: (r) => {
      setVerifyChecks({ result: r.result, checks: r.checks });
      setNotice(
        r.result === "pass"
          ? `Eksport${r.title ? ` „${r.title}”` : ""} zweryfikowany: PASS.`
          : "Eksport nie przechodzi weryfikacji: FAIL.",
      );
    },
    onError: fail,
    onSettled: invalidate,
  });
  const queue = useMutation({
    mutationFn: (id: number) => api.queueAnchor({ id }),
    onSuccess: () => setNotice("Receipt w kolejce anchorów Devnet. Wysyłka: przycisk Anchor."),
    onError: fail,
    onSettled: invalidate,
  });
  const anchor = useMutation({
    mutationFn: (id: number) => api.anchorReceipt({ id }),
    onSuccess: (r) => {
      setNotice(
        r.ok
          ? `Zakotwiczone on-chain. Tx ${r.tx ? shortHash(r.tx) : ""} — link w receipcie.`
          : (r.error ?? "Anchor nie wyszedł."),
      );
      void queryClient.invalidateQueries({ queryKey: ["wallet"] });
    },
    onError: fail,
    onSettled: invalidate,
  });
  const airdrop = useMutation({
    mutationFn: () => api.requestAnchorAirdrop({}),
    onSuccess: (r) => {
      setNotice(
        r.ok
          ? `Airdrop wszedł: saldo ${r.wallet.balanceSol ?? "?"} SOL. Możesz kotwiczyć.`
          : `Airdrop RPC niedostępny: ${r.error ?? "faucet zamknięty"}. Zasil portfel na faucet.solana.com.`,
      );
      void queryClient.invalidateQueries({ queryKey: ["wallet"] });
    },
    onError: fail,
    onSettled: invalidate,
  });
  const saveSettings = useMutation({
    mutationFn: (args: Parameters<typeof api.updateSettings>[0]) => api.updateSettings(args),
    onMutate: async (args) => {
      await queryClient.cancelQueries({ queryKey: ["state"] });
      const prev = queryClient.getQueryData<State>(["state"]);
      if (prev) {
        // Klucz API nigdy nie ląduje w cache klienta — tylko fakt zapisu.
        const { agentApiKey, clearAgentApiKey, ...safe } = args;
        const connectionTouched =
          safe.agentConnection !== undefined ||
          safe.agentBaseUrl !== undefined ||
          safe.agentModel !== undefined ||
          safe.agentWebhookUrl !== undefined ||
          agentApiKey !== undefined ||
          clearAgentApiKey === true;
        queryClient.setQueryData<State>(["state"], {
          ...prev,
          settings: {
            ...prev.settings,
            ...safe,
            ...(agentApiKey !== undefined ? { agentApiKeySet: true } : {}),
            ...(clearAgentApiKey === true ? { agentApiKeySet: false } : {}),
            ...(connectionTouched
              ? { agentStatus: "unverified" as const, agentStatusCheckedAt: null }
              : {}),
          },
        });
      }
      return { prev };
    },
    onSuccess: () => {},
    onError: fail,
    onSettled: invalidate,
  });

  const testConnection = useMutation({
    mutationFn: () => api.testAgentConnection({}),
    onSuccess: (r) => {
      setNotice(
        r.status === "working"
          ? `Połączenie agenta WORKING. ${r.detail}`
          : `Połączenie agenta FAIL. ${r.detail}`,
      );
    },
    onError: fail,
    onSettled: invalidate,
  });

  const data = state.data;
  const selected: ReceiptItem | undefined = data?.receipts.find((r) => r.id === selectedId);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!data) return [];
    if (!q) return data.receipts;
    return data.receipts.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.intent.toLowerCase().includes(q) ||
        r.receiptHash.includes(q),
    );
  }, [data, search]);

  const goSoon = (title: string, status: Status, reason: string) => {
    setSoon({ title, status, reason });
    setView("soon");
  };
  const openReceipt = (id: number) => {
    setSelectedId(id);
    setVerifyChecks(null);
    setView("receipt");
  };
  const exportJson = (r: ReceiptItem) =>
    JSON.stringify({ ...r, publicKeyPem: data?.publicKeyPem ?? "" }, null, 2);

  const liveSettings = data?.settings;
  useEffect(() => {
    if (!liveSettings) return;
    const t = themeVars(liveSettings, systemDark);
    const root = document.documentElement;
    for (const [k, v] of Object.entries(t.vars)) root.style.setProperty(k, v);
    root.style.colorScheme = t.dark ? "dark" : "light";
    root.dataset.animateCharacters = liveSettings.animateCharacters && liveSettings.motionIntensity !== "off" && !liveSettings.reduceMotion ? "on" : "off";
    root.dataset.reduceMotion = liveSettings.reduceMotion ? "on" : "off";
    root.dataset.motion = liveSettings.reduceMotion ? "off" : liveSettings.motionIntensity;
    root.dataset.transition = liveSettings.motionTransition;
    root.dataset.motionDock = liveSettings.motionDock ? "on" : "off";
    root.dataset.motionLists = liveSettings.motionLists ? "on" : "off";
    document.body.style.fontFamily = fontStack(liveSettings.font);
    document.body.style.background = t.vars["--bg"] ?? "";
    applyActiveFwTheme(root); // preset Framework (osa.theme.v1) nadpisuje LookFeel, gdy aktywny
  }, [liveSettings, systemDark]);
  // Klik natywnego widgetu (np. ZERO/Gate 0) otwiera panel Widget Engine.
  useEffect(() => {
    let alive = true;
    const check = async () => {
      const n = await nativeState();
      if (alive && n?.pendingView === "widgets") setView("widgets");
    };
    void check();
    const onVis = () => { if (!document.hidden) void check(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { alive = false; document.removeEventListener("visibilitychange", onVis); };
  }, []);
  const hapticsOn = liveSettings?.haptics ?? false;
  useEffect(() => {
    if (!hapticsOn) return;
    const fn = (e: Event) => {
      if ((e.target as HTMLElement).closest("button, a, [role='switch'], input[type='range']"))
        navigator.vibrate?.(10);
    };
    document.addEventListener("click", fn, true);
    return () => document.removeEventListener("click", fn, true);
  }, [hapticsOn]);

  // Konsolidacja na dole (screenshot aplikacji Claude, 19.12.2026): dokładnie
  // 4 kategorie. Czat = ten agent i wszystko z nim związane (home, profil,
  // receipti, fleet, MCP, pluginy, push, self-hosted, ustawienia), CLI Agent =
  // profil/Providers/Memory w stylu Hermesa, Code = repo/PR-y/checki/N8,
  // Soon = miejsce na specjalny moduł Osy, uczciwie SOON. Żaden dotychczasowy
  // widok nie znika — każdy należy do jednej z czterech kategorii.
  const layoutVariant = data?.settings.layoutVariant ?? "muse-dock";
  const homeMode = data?.settings.homeMode ?? "agent";
  const dockAll = [
    { id: "chat", label: "Czat", views: ["chat"], go: () => setView("chat") },
    { id: "spaces", label: "Przestrzenie", views: ["hub", "pulpit"], go: () => setView(layoutVariant === "android-pulpit" ? "pulpit" : "hub") },
    { id: "ideas", label: "Pomysły", views: ["ideas"], go: () => setView("ideas") },
    { id: "feed", label: "Aktualności", views: ["feed"], go: () => setView("feed") },
    { id: "tasks", label: "Zadania", views: ["code"], go: () => setView("code") },
    { id: "agent", label: "Agent", views: ["agent", "agentSettings", "cli", "fleet", "mcp"], go: () => setView("agent") },
    { id: "code", label: "Code", views: ["codespace", "sandbox", "repo", "runtime", "layers", "gate", "pro", "framework", "idesdk"], go: () => setView("codespace") },
    { id: "guardian", label: "Guardian", views: ["guardianTab"], go: () => setView("guardianTab") },
    { id: "tavern", label: "Karczma", views: ["tavern", "order"], go: () => setView("tavern") },
    { id: "networkgate", label: "Network Gate", views: ["networkgate"], go: () => setView("networkgate") },
    { id: "skills", label: "Skills", views: ["skills"], go: () => setView("skills") },
    { id: "widgets", label: "Widgety", views: ["widgets"], go: () => setView("widgets") },
    { id: "map", label: "Mapa", views: ["docs"], go: () => setView("docs") },
    { id: "settings", label: "Ustawienia", views: ["settings", "lookfeel", "chatSettings", "mascot", "globalsettings"], go: () => setView("settings") },
  ] as const;
  const dockIds = data?.settings.dockItems ?? ["chat", "feed", "ideas", "tasks", "agent"];
  const dockItems = dockIds.map((id) => dockAll.find((d) => d.id === id)!).filter(Boolean);
  const dockLabels = data?.settings.dockLabels ?? true;
  const category: string =
    view === "home"
      ? homeMode === "ai-chat" ? "chat" : homeMode === "code-dev" ? "code" : "agent"
      : dockAll.find((d) => (d.views as readonly string[]).includes(view))?.id ?? "spaces";
  const switchHomeMode = (mode: "agent" | "code-dev" | "ai-chat") => {
    saveSettings.mutate({ homeMode: mode });
    setView("home");
  };
  const homeModeSwitch = (
    <div className="relative z-10 mx-auto mb-4 flex w-full max-w-xl rounded-full p-1" role="radiogroup" aria-label="Ekran główny 1 2 3"
      style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
      {([["agent", "1 · Agent"], ["code-dev", "2 · Code Dev"], ["ai-chat", "3 · AI Czat"]] as const).map(([id, label]) => (
        <button key={id} type="button" role="radio" aria-checked={homeMode === id}
          aria-label={`Ekran główny: ${label}`} onClick={() => switchHomeMode(id)}
          className="flex-1 rounded-full py-2.5 text-[14px] font-extrabold whitespace-nowrap"
          style={homeMode === id ? { background: "var(--surface-2)", color: "var(--text)" } : { color: "var(--dim)" }}>
          {label}
        </button>
      ))}
    </div>
  );
  const claudeIcon = (id: string, active: boolean) => {
    const stroke = active ? "#FFFFFF" : "#888888";
    if (id === "chat")
      return (
        <svg width="25" height="25" viewBox="0 0 24 24" fill="#FFFFFF" aria-hidden>
          <path d="M8.2 3.5h9.1a3.7 3.7 0 0 1 3.7 3.7v5.1a3.7 3.7 0 0 1-3.7 3.7h-5.9l-3.9 3.2v-3.2h.7A3.7 3.7 0 0 1 4.5 12.3V7.2a3.7 3.7 0 0 1 3.7-3.7Z" opacity=".55" />
          <path d="M3.6 8.4a3.4 3.4 0 0 1 3.4-3.4h7.6a3.4 3.4 0 0 1 3.4 3.4v4.4a3.4 3.4 0 0 1-3.4 3.4H9.4l-3.6 2.9v-2.9H7a3.4 3.4 0 0 1-3.4-3.4V8.4Z" />
        </svg>
      );
    if (id === "spaces")
      return (
        <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M3.5 13.5 5.6 5.8A2 2 0 0 1 7.5 4.5h9a2 2 0 0 1 1.9 1.3l2.1 7.7v4a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-4Z" />
          <path d="M3.5 13.5h5l1.2 2h4.6l1.2-2h5" />
        </svg>
      );
    if (id === "tasks")
      return (
        <span className="relative inline-grid place-items-center">
          <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
            <path d="m9.5 9.5-2.5 2.5 2.5 2.5M14.5 9.5l2.5 2.5-2.5 2.5" />
          </svg>
          <span aria-hidden className="absolute -top-1 -right-1 h-[9px] w-[9px] rounded-full" style={{ background: "#3B82F6", border: "2px solid var(--bg)" }} />
        </span>
      );
    if (id !== "agent") return museIcon(id, active);
    return (
      <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <rect x="8" y="8" width="12" height="12" rx="2.5" />
        <path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8" />
      </svg>
    );
  };
  const museIcon = (id: string, active: boolean) => {
    const color = active ? "#FFFFFF" : "#888888";
    const common = { size: 25, color, strokeWidth: 1.7 } as const;
    if (id === "chat") return <MessageSquare {...common} fill={active ? "#FFFFFF" : "none"} />;
    if (id === "spaces") return <Layers {...common} fill={active ? "#FFFFFF" : "none"} />;
    if (id === "ideas") return <Lightbulb {...common} fill={active ? "#FFFFFF" : "none"} />;
    if (id === "feed") return <Newspaper {...common} />;
    if (id === "tasks") return <SquareCheckBig {...common} />;
    if (id === "code") return <Code {...common} />;
    if (id === "guardian") return <ShieldCheck {...common} />;
    if (id === "tavern") return <Beer {...common} />;
    if (id === "networkgate") return <Network {...common} />;
    if (id === "skills") return <Sparkles {...common} />;
    if (id === "map") return <BookOpen {...common} />;
    if (id === "settings") return <Settings {...common} />;
    return <CircleUserRound {...common} />;
  };
  const dockIcon = (id: string, active: boolean) => {
    if (layoutVariant === "claude") return claudeIcon(id, active);
    if (layoutVariant === "muse-dock" || layoutVariant === "android-pulpit") return museIcon(id, active);
    const s = 23;
    return id === "chat" ? <MessageSquare size={s} /> :
      id === "spaces" ? <Folder size={s} /> :
      id === "ideas" ? <Lightbulb size={s} /> :
      id === "feed" ? <Newspaper size={s} /> :
      id === "tasks" ? <SquareCheckBig size={s} /> :
      id === "code" ? <Code size={s} /> :
      id === "guardian" ? <ShieldCheck size={s} /> :
      id === "tavern" ? <Beer size={s} /> :
      id === "networkgate" ? <Network size={s} /> :
      id === "skills" ? <Sparkles size={s} /> :
      id === "map" ? <BookOpen size={s} /> :
      id === "settings" ? <Settings size={s} /> :
      <CircleUserRound size={s} />;
  };
  const bottomNav = data ? (
    <nav
      aria-label="Kategorie OSA Proof"
      className="fixed inset-x-0 bottom-0 z-30 pb-safe"
      style={
        layoutVariant === "osa-premium"
          ? category === "agent" && view === "cli"
            ? { background: "#000", borderTop: "1px solid #1c1c1f" }
            : {
                background: "color-mix(in srgb, var(--bg) 92%, transparent)",
                borderTop: "1px solid var(--border)",
                backdropFilter: "blur(14px)",
              }
          : layoutVariant === "android-pulpit"
            ? { background: "rgba(16,16,18,.72)", backdropFilter: "blur(16px)" }
            : { background: "var(--bg)" }
      }
    >
      <div
        className="mx-auto grid w-full max-w-xl px-2 pt-1.5 pb-2"
        style={{ gridTemplateColumns: `repeat(${dockItems.length}, minmax(0, 1fr))` }}
      >
        {dockItems.map((item) => {
          const active = category === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-guardian-target={`nav-${item.id}`}
              aria-label={`Dock: ${item.label}`}
              aria-current={active ? "page" : undefined}
              onClick={item.go}
              className="osa-dock-btn relative flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-full px-0.5 py-1.5"
              style={
                layoutVariant === "osa-premium"
                  ? active
                    ? { color: "var(--text)" }
                    : { color: "var(--dim)" }
                  : undefined
              }
            >
              <span
                className="osa-dock-icon relative grid place-items-center rounded-full"
                style={
                  layoutVariant === "claude" && active
                    ? { background: "#2C2C2C", width: 72, maxWidth: "100%", height: 44 }
                    : { height: 32 }
                }
              >
                {dockIcon(item.id, active)}
                {item.id === "ideas" && (ideasFeedBadges.data?.newIdeas ?? 0) > 0 && (
                  <span
                    aria-hidden
                    className="absolute -top-1.5 -right-2.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-[10px] font-black"
                    style={{ background: "#0A84FF", color: "#fff" }}
                  >
                    {(ideasFeedBadges.data?.newIdeas ?? 0) > 99 ? "99+" : (ideasFeedBadges.data?.newIdeas ?? 0)}
                  </span>
                )}
                {item.id === "feed" && (ideasFeedBadges.data?.unreadFeed ?? 0) > 0 && (
                  <span
                    aria-hidden
                    className="absolute -top-1.5 -right-2.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-[10px] font-black"
                    style={{ background: "#FF453A", color: "#fff" }}
                  >
                    {(ideasFeedBadges.data?.unreadFeed ?? 0) > 99 ? "99+" : (ideasFeedBadges.data?.unreadFeed ?? 0)}
                  </span>
                )}
                {item.id === "chat" && data.notifications.unread > 0 && (
                  <span
                    aria-hidden
                    className="absolute -top-1.5 -right-2.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-[10px] font-black"
                    style={notifyBadgeStyle(data.notifications.categories)}
                  >
                    {data.notifications.unread > 99 ? "99+" : data.notifications.unread}
                  </span>
                )}
              </span>
              {dockLabels && (
                <span
                  className="max-w-full truncate text-[11px] leading-none font-extrabold tracking-wide"
                  style={{ color: active ? "var(--text)" : "var(--dim)" }}
                >
                  {item.label}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  ) : null;

  const shell = (children: ReactNode, wide = false) => (
    <div
      key={view}
      className={`osa-view min-h-screen text-[var(--text)] ${view === "cli" ? "bg-black" : "bg-[var(--bg)]"}`}
      style={{ zoom: data?.settings.textSizeMode === "custom" ? data.settings.textScale / 100 : 1 } as CSSProperties}
    >
      <SafeAreaTopScrim backgroundColor={view === "cli" ? "#000" : "var(--bg)"} />
      <main data-guardian-target="main" className={`relative mx-auto w-full px-4 pb-36 ${wide ? "max-w-6xl" : "max-w-xl"}`}>{children}</main>
      <Guardian view={view} onNavigate={(v) => setView(v as View)} chainIntegrity={data?.chain.integrity} />
      <GuardianOnboarding onNavigate={(v) => setView(v as View)} />
      {bottomNav}
      {notice && (
        <div
          role="status"
          className="fixed right-4 bottom-safe-offset-32 left-4 z-[70] mx-auto flex max-w-xl items-center gap-3 rounded-3xl px-5 py-4 text-[15px] font-bold"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
        >
          <span className="min-w-0 flex-1 break-words">{notice}</span>
          <button type="button" aria-label="Zamknij powiadomienie" onClick={() => setNotice("")}>
            <X size={20} />
          </button>
        </div>
      )}
    </div>
  );

  if (state.isPending) {
    return shell(
      <div className="flex flex-col items-center pt-32">
        <Mascot size={210} state="thinking" activity="Analizuję stan łańcucha…" label="Maskotka agenta" />
        <div className="pt-4"><LoadingIndicator variant={13} size={44} /></div>
        <p className="pt-3 text-lg font-extrabold">OSA PROOF</p>
        <p className="text-[var(--dim)]">Ładuję łańcuch dowodowy…</p>
      </div>,
    );
  }
  if (state.error || !data) {
    return shell(
      <div className="pt-32 text-center">
        <p className="text-lg font-extrabold">Nie udało się wczytać łańcucha.</p>
        <p className="pt-2 text-[var(--dim)]">{state.error ? String(state.error) : "Brak danych."}</p>
        <button
          type="button"
          onClick={() => void state.refetch()}
          className="mt-6 rounded-full px-6 py-3 font-extrabold text-[var(--on-accent)]"
          style={{ background: "var(--accent)" }}
        >
          Spróbuj jeszcze raz
        </button>
      </div>,
    );
  }

  const { chain, settings } = data;
  const last = data.receipts[0];
  const anchorChip: Status =
    data.anchoredAnchors > 0 || wallet.data?.funded
      ? "WORKING"
      : wallet.data?.ok
        ? "NOT FUNDED"
        : "UNKNOWN";
  // Czynności maskotki z prawdziwej roboty: weryfikacja, analiza
  // (pieczęć/anchor/testy), myślenie nad repo, szukanie statusu Devnetu.
  const mascotActivity: { state: MascotState; label?: string } =
    verify.isPending || verifyExt.isPending
      ? { state: "verifying", label: "Weryfikuję dowód…" }
      : create.isPending
        ? { state: "analyzing", label: "Pieczętuję receipt…" }
        : anchor.isPending
          ? { state: "analyzing", label: "Kotwiczę na Devnecie…" }
          : queue.isPending
            ? { state: "analyzing", label: "Dodaję do kolejki anchorów…" }
            : airdrop.isPending
              ? { state: "analyzing", label: "Próbuję airdrop Devnet…" }
              : testConnection.isPending
                ? { state: "analyzing", label: "Testuję połączenie agenta…" }
                : saveSettings.isPending
                  ? { state: "analyzing", label: "Zapisuję ustawienia…" }
                  : repo.isFetching
                    ? { state: "thinking", label: "Analizuję repo…" }
                    : runtime.isFetching || wallet.isFetching
                      ? { state: "searching", label: "Szukam statusu Devnetu…" }
                      : !chain.integrity
                        ? { state: "error" }
                        : { state: "idle" };
  const mascotState = mascotActivity.state;
  const mascotLines = [
    `Łańcuch: ${chain.count} receiptów, integralność ${chain.integrity ? "PASS" : `FAIL przy #${chain.brokenAt ?? "?"}`}.`,
    repo.data?.ok
      ? `Repo na żywo: main ${repo.data.mainSha?.slice(0, 7) ?? "?"}, otwartych PR ${repo.data.pulls.length}.`
      : "GitHub API milczy: status repo UNKNOWN, nie PASS.",
    wallet.data?.ok
      ? wallet.data.funded
        ? `Portfel Devnet zasilony: ${wallet.data.balanceSol ?? "?"} SOL. Anchor gotowy.`
        : `Portfel Devnet NOT FUNDED (${wallet.data.balanceSol ?? 0} SOL). Zasil go na faucet.solana.com.`
      : "Saldo portfela Devnet UNKNOWN, RPC milczy.",
    data.anchoredAnchors
      ? `Zakotwiczonych on-chain: ${data.anchoredAnchors}, w kolejce: ${data.queuedAnchors}.`
      : data.queuedAnchors
        ? `W kolejce anchorów: ${data.queuedAnchors}. Bez salda nie udaję anchora.`
        : "Kolejka anchorów pusta.",
    last ? `Ostatni dowód: #${last.id} „${last.title}”.` : "Łańcuch pusty. Pierwszy receipt pieczętujesz Ty, mordo.",
    `Agent ${settings.agentName} (${connectionShortLabel(settings.agentConnection)}): ${agentStatusLabel(settings.agentStatus)}${settings.agentStatusDetail ? ` — ${settings.agentStatusDetail}` : " — zrób Test połączenia w Settings → Agent."}`,
    `Fleet: agentów ${data.fleet.agents.length}, aktywny ${settings.agentName}. MCP: ${mcpStatusLabel(data.mcp.status)}${data.mcp.status === "working" ? `, narzędzi ${data.mcp.tools.length}` : ""}. Plugins: ${agentStatusLabel(data.plugins.status)}, włączonych ${data.plugins.enabledCount}, udanych dostaw ${data.plugins.okDeliveries}/${data.plugins.totalDeliveries}.`,
    `Powiadomienia: ${agentStatusLabel(data.notifications.status)}, nieprzeczytanych ${data.notifications.unread}, kanał zewnętrzny ${data.notifications.channelKind === "none" ? "niepodpięty (działa inbox)" : data.notifications.channelKind}. Self-Hosted: ${agentStatusLabel(data.selfHost.status)} — eksport/import bez sekretów w Settings.`,
    "Pro / Console: 8 paneli z audytu @08616e3d — graf dowodów, tokeny, routing, Jev, cognitive, control i 33 pakiety. Migawka repo, nie LIVE.",
    "CLI Agent OSATECH: profil, Providers, Memory i terminal graffiti; komendy status/proof/fleet/mcp czytają ten sam prawdziwy stan, migawka hosta oznaczona wprost.",
    "Replay misji: wszystkie kroki, graf dowodów i workflowy spięte z receiptami, MCP, Termuxem i fleet — Dowód → Replay misji.",
    "CLAIM ≠ PROOF. Dowód albo UNKNOWN.",
  ];
  const lastConv = convs.data?.conversations[0];

  const theme = themeVars(settings, systemDark);
  const textZoom = settings.textSizeMode === "custom" ? settings.textScale / 100 : 1;

  if (view === "chat" || (view === "home" && homeMode === "ai-chat")) {
    return (
      <>
      <ChatScreen
        agentName={settings.agentName}
        fleet={data.fleet}
        settings={settings}
        dark={theme.dark}
        textZoom={textZoom}
        onExit={() => setView("home")}
        onAgent={() => setView("agent")}
        onOpenReceipt={(id) => openReceipt(id)}
        bottomNav={bottomNav}
        homeModeSwitch={view === "home" ? homeModeSwitch : undefined}
        forceCoffee={view === "home" && homeMode === "ai-chat"}
      />
      <Guardian view={view} onNavigate={(v) => setView(v as View)} chainIntegrity={data.chain.integrity} />
      <GuardianOnboarding onNavigate={(v) => setView(v as View)} />
      </>
    );
  }

  if (view === "home" && homeMode === "code-dev") {
    return shell(
      <>
        {homeModeSwitch}
        <CodeSpaceScreen
          chain={chain}
          receipts={data.receipts}
          agentName={settings.agentName}
          go={(v) => setView(v as View)}
          notice={setNotice}
          onBack={() => setView("code")}
          sealDraft={(draft) => {
            setForm({ title: draft.title, intent: draft.intent, payloadText: draft.payloadText, gate: false });
            setFormError("");
            setNotice("Draft receiptu z CodeSpace gotowy. Pieczęć dalej wymaga Twojego gate człowieka.");
            setView("create");
          }}
        />
      </>,
      true,
    );
  }

  if (view === "cli") {
    return shell(
      <CliAgentScreen
        data={data}
        repo={repo.data}
        wallet={wallet.data}
        runtime={runtime.data}
        conversations={convs.data?.conversations.length ?? 0}
        go={(v) => setView(v)}
        onBack={() => setView("home")}
      />,
      true,
    );
  }

  if (view === "pulpit") {
    const apps: { label: string; view: View; bg: string; icon: ReactNode }[] = [
      { label: "Czat", view: "chat", bg: "linear-gradient(145deg,#34C759,#12805C)", icon: <MessageSquare size={27} color="#fff" fill="#fff" /> },
      { label: "Code", view: "code", bg: "linear-gradient(145deg,#0A84FF,#0040DD)", icon: <Code size={27} color="#fff" /> },
      { label: "Guardian", view: "guardianTab", bg: "linear-gradient(145deg,#64D2FF,#0A5C7A)", icon: <ShieldCheck size={27} color="#fff" /> },
      { label: "Karczma", view: "tavern", bg: "linear-gradient(145deg,#FF9F0A,#B25000)", icon: <Beer size={27} color="#fff" /> },
      { label: "Zakon", view: "order", bg: "linear-gradient(145deg,#BF5AF2,#5E2B97)", icon: <Users size={27} color="#fff" /> },
      { label: "Framework", view: "framework", bg: "linear-gradient(145deg,#5E5CE6,#2B2A7A)", icon: <LayoutGrid size={27} color="#fff" /> },
      { label: "Docs", view: "docs", bg: "linear-gradient(145deg,#FF6482,#A4133C)", icon: <BookOpen size={27} color="#fff" /> },
      { label: "Network Gate", view: "networkgate", bg: "linear-gradient(145deg,#FF453A,#7A0C02)", icon: <Network size={27} color="#fff" /> },
      { label: "Skills", view: "skills", bg: "linear-gradient(145deg,#BF5AF2,#3B0764)", icon: <Sparkles size={27} color="#fff" /> },
      { label: "Widgety", view: "widgets", bg: "linear-gradient(145deg,#FFD400,#7A5C00)", icon: <LayoutGrid size={27} color="#fff" /> },
      { label: "MCP", view: "mcp", bg: "linear-gradient(145deg,#30D5C8,#006B66)", icon: <Network size={27} color="#fff" /> },
      { label: "Integracje", view: "integrations", bg: "linear-gradient(145deg,#FF375F,#8E0E2E)", icon: <Puzzle size={27} color="#fff" /> },
      { label: "Pomysły", view: "ideas", bg: "linear-gradient(145deg,#FFD60A,#B25F00)", icon: <Lightbulb size={27} color="#fff" /> },
      { label: "Aktualności", view: "feed", bg: "linear-gradient(145deg,#FF453A,#7A0C02)", icon: <Newspaper size={27} color="#fff" /> },
      { label: "Podpinki", view: "connect", bg: "linear-gradient(145deg,#30D158,#0A5C2E)", icon: <Puzzle size={27} color="#fff" /> },
      { label: "Sandbox", view: "sandbox", bg: "linear-gradient(145deg,#2496ED,#0B3D66)", icon: <Code size={27} color="#fff" /> },
      { label: "Sieć agentów", view: "garage", bg: "linear-gradient(145deg,#FF9F0A,#7A4A00)", icon: <Network size={27} color="#fff" /> },
      { label: "Content + Dodatki", view: "content", bg: "linear-gradient(145deg,#FF6482,#7A0C2E)", icon: <Sparkles size={27} color="#fff" /> },
      { label: "IDE + SDK", view: "idesdk", bg: "linear-gradient(145deg,#5E5CE6,#1C1B4B)", icon: <Code size={27} color="#fff" /> },
      { label: "Hub testowy", view: "testhub", bg: "linear-gradient(145deg,#FF453A,#7A0C02)", icon: <ShieldCheck size={27} color="#fff" /> },
      { label: "Ustawienia", view: "settings", bg: "linear-gradient(145deg,#8E8E93,#48484A)", icon: <Settings size={27} color="#fff" /> },
    ];
    const folders: { label: string; view: View; mini: ReactNode[] }[] = [
      {
        label: "Agenci",
        view: "fleet",
        mini: [
          <Users key="a" size={20} color="#fff" />,
          <Terminal key="b" size={20} color="#fff" />,
          <Beer key="c" size={20} color="#fff" />,
          <ShieldCheck key="d" size={20} color="#fff" />,
        ],
      },
      {
        label: "Proof",
        view: "receipts",
        mini: [
          <Receipt key="a" size={20} color="#fff" />,
          <Anchor key="b" size={20} color="#fff" />,
          <Network key="c" size={20} color="#fff" />,
          <Check key="d" size={20} color="#fff" />,
        ],
      },
    ];
    const anchoredPct = chain.count ? Math.round((data.anchoredAnchors / chain.count) * 100) : 0;
    return shell(
      <div
        className="relative -mx-4 -mt-4 min-h-full px-4 pt-4 pb-6"
        style={{ fontFamily: "system-ui, Roboto, sans-serif", background: "#191919" }}
      >
        <div className="relative z-10">
          <div
            className="mt-2 rounded-[28px] p-5 text-white"
            style={{ background: "#262626", border: "1px solid #333333" }}
            aria-label="Widget statusu OSA Proof"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2.5">
                <img
                  src={muralGuardian}
                  alt=""
                  aria-hidden
                  className="h-9 w-9 rounded-full object-cover"
                  style={{ border: "1px solid #333333" }}
                />
                <span className="text-[15px] font-semibold text-white/70">OSA Proof</span>
              </span>
              <p className="text-[13px] font-semibold" style={{ color: chain.integrity ? "#30D158" : "#FF453A" }}>
                {chain.integrity ? "CHAIN INTEGRITY PASS" : "CHAIN INTEGRITY FAIL"}
              </p>
            </div>
            <p className="pt-1 text-[34px] leading-none font-bold">
              {chain.count} <span className="text-[16px] font-semibold text-white/70">receiptów</span>
            </p>
            <div className="pt-4">
              <div className="flex justify-between text-[13px] font-semibold text-white/75">
                <span>Anchored Solana Devnet</span>
                <span>{data.anchoredAnchors}/{chain.count} · {anchoredPct}%</span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/18">
                <div className="h-full rounded-full" style={{ width: `${anchoredPct}%`, background: "#30D158" }} />
              </div>
            </div>
            <div className="pt-3">
              <div className="flex justify-between text-[13px] font-semibold text-white/75">
                <span>Integrity</span>
                <span>{chain.integrity ? "PASS" : `FAIL #${chain.brokenAt ?? "?"}`}</span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/18">
                <div
                  className="h-full rounded-full"
                  style={{ width: chain.integrity ? "100%" : "18%", background: chain.integrity ? "#0A84FF" : "#FF453A" }}
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-x-3 gap-y-6 px-1 pt-8">
            {apps.map((a) => (
              <button
                key={a.label}
                type="button"
                aria-label={`Otwórz: ${a.label}`}
                onClick={() => setView(a.view)}
                className="flex flex-col items-center gap-1.5"
              >
                <span
                  className="grid h-14 w-14 place-items-center rounded-[17px] shadow-lg"
                  style={{ background: a.bg }}
                >
                  {a.icon}
                </span>
                <span className="text-[12px] leading-tight font-medium text-white">
                  {a.label}
                </span>
              </button>
            ))}
            {folders.map((f) => (
              <button
                key={f.label}
                type="button"
                aria-label={`Folder: ${f.label}`}
                onClick={() => setView(f.view)}
                className="flex flex-col items-center gap-1.5"
              >
                <span
                  className="grid h-14 w-14 grid-cols-2 place-items-center gap-0.5 rounded-[17px] p-2 shadow-lg"
                  style={{ background: "#2C2C2C", border: "1px solid #3A3A3A" }}
                >
                  {f.mini}
                </span>
                <span className="text-[12px] leading-tight font-medium text-white">
                  {f.label}
                </span>
              </button>
            ))}
          </div>

          <button
            type="button"
            aria-label="Ask Osman — otwórz czat"
            onClick={() => setView("chat")}
            className="mt-10 flex w-full items-center gap-3 rounded-full py-2 pr-2 pl-4 text-left shadow-xl"
            style={{ background: "#262626", border: "1px solid #333333" }}
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full" style={{ background: "#48484A" }}>
              <Plus size={19} color="#fff" strokeWidth={1.6} />
            </span>
            <span className="flex-1 text-[16px] text-[#AEAEB2]">Ask Osman</span>
            <Mic size={20} color="#D1D1D6" strokeWidth={1.6} />
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white">
              <svg width="21" height="21" viewBox="0 0 24 24" fill="#000" aria-hidden>
                <rect x="2.6" y="9" width="2.6" height="6" rx="1.3" />
                <rect x="6.8" y="6" width="2.6" height="12" rx="1.3" />
                <rect x="11" y="3.5" width="2.6" height="17" rx="1.3" />
                <rect x="15.2" y="6.5" width="2.6" height="11" rx="1.3" />
                <rect x="19.4" y="9.5" width="2.6" height="5" rx="1.3" />
              </svg>
            </span>
          </button>
        </div>
      </div>,
    );
  }

  if (view === "home" && homeMode === "agent") {
    return shell(
      <MainDesktopScreen agentName={settings.agentName}
        go={(v) => setView(v as View)} onOpenChat={() => setView("chat")} />,
    );
  }
  if (view === "hub") {
    return shell(
      <>
        {settings.backgroundArtwork && <div className="bg-art pointer-events-none fixed inset-x-0 bottom-0 h-72" aria-hidden />}
        <div className="relative flex items-center justify-between pt-2">
          <CircleBtn label="Ustawienia" onClick={() => setView("settings")}>
            <Settings size={22} />
          </CircleBtn>
          <div className="flex gap-3">
            <span className="relative">
              <CircleBtn
                label={`Powiadomienia${data.notifications.unread ? `, nieprzeczytanych ${data.notifications.unread}` : ""}`}
                onClick={() => setView("notifications")}
              >
                <Bell size={22} />
              </CircleBtn>
              {data.notifications.unread > 0 && (
                <span
                  aria-hidden
                  className="absolute -top-1 -right-1 flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-black"
                  style={notifyBadgeStyle(data.notifications.categories)}
                >
                  {data.notifications.unread > 99 ? "99+" : data.notifications.unread}
                </span>
              )}
            </span>
            <CircleBtn label="Bramka funkcji" onClick={() => setView("gate")}>
              <SlidersHorizontal size={22} />
            </CircleBtn>
            <CircleBtn label="Szukaj receiptów" onClick={() => setView("receipts")}>
              <Search size={22} />
            </CircleBtn>
          </div>
        </div>

        <div className="relative mt-4">{homeModeSwitch}</div>
        <div
          className="relative mt-2 flex items-center gap-2 rounded-[28px] px-3 py-3"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
        >
          <Mascot
            size={172}
            state={mascotState}
            activity={mascotActivity.label}
            lines={mascotLines}
            interactive
            label={`Maskotka agenta ${settings.agentName} przy komputerze`}
          />
          <div className="min-w-0 flex-1 pt-8 pb-1">
            <p className="truncate text-2xl font-extrabold tracking-wide">{settings.agentName}</p>
            <p className="pt-0.5 text-[14px] leading-snug font-semibold text-[var(--dim)]">
              {last
                ? `#${last.id} ${last.title} · ${shortHash(last.receiptHash)}`
                : "Brak receiptów — zapieczętuj pierwszy dowód"}
            </p>
            <p className="flex items-center gap-2 pt-2 text-[14px] font-bold text-[var(--dim)]">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ background: chain.integrity ? "var(--working)" : "var(--broken)" }}
                aria-hidden
              />
              <span className="truncate">
                {mascotActivity.label ??
                  (runtime.data?.slot ? `slot ${runtime.data.slot}` : "teraz")}
              </span>
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                aria-label={`Profil agenta ${settings.agentName}`}
                onClick={() => setView("agent")}
                className="flex items-center gap-1 rounded-full px-4 py-2 text-[14px] font-extrabold"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
              >
                Profil agenta <ChevronRight size={16} />
              </button>
              <button
                type="button"
                aria-label="Zmień maskotkę — własne zdjęcie albo AI"
                onClick={() => openMascot("home")}
                className="flex items-center gap-1 rounded-full px-4 py-2 text-[14px] font-extrabold"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
              >
                Zmień maskotkę <ChevronRight size={16} />
              </button>
            </div>
          </div>
        </div>
        <p className="px-2 pt-2 text-center text-[13px] font-bold text-[var(--dim)]">
          Dotknij maskotkę — poda status łańcucha. Startowa jest Osy, własną
          zbudujesz z zdjęcia albo AI.
        </p>

        <div className="relative">
          <SectionLabel>🔴 Hub testowy — STOP nowe funkcje</SectionLabel>
          <Card>
            <Row
              icon={<ShieldCheck size={24} />}
              label="HUB TESTOWY · v1–v35 co działa, co nie"
              value={`WORKING ${hubCounts().WORKING} · BLOCKED ${hubCounts().BLOCKED}`}
              sub="czerwone światło BLOCKED do zmian dopóki nie wszystkie możliwe funkcje działają; tabela modułów ze źródłem i czasem, Uruchom test per funkcja, Testuj wszystko, PASS/FAIL z dowodem"
              chip="FAIL"
              wrapSub
              onClick={() => setView("testhub")}
              last
            />
          </Card>

          <SectionLabel>Agent</SectionLabel>
          <Card>
            <Row
              icon={<MessageSquare size={24} />}
              label={`Czat · ${settings.agentName}`}
              value={lastConv ? "teraz" : undefined}
              sub={
                lastConv && settings.showMessagePreview
                  ? lastConv.preview
                  : `${connectionShortLabel(settings.agentConnection)} · ${agentStatusLabel(settings.agentStatus)}; odpowiedź zapieczętujesz jako receipt`
              }
              chip={agentStatusLabel(settings.agentStatus)}
              onClick={() => setView("chat")}
            />
            <Row
              icon={<Users size={24} />}
              label="Fleet · model-mesh"
              value={`${data.fleet.agents.length} agentów`}
              sub={`aktywny ${settings.agentName} · MCP ${mcpStatusLabel(data.mcp.status)} · Plugins ${agentStatusLabel(data.plugins.status)}`}
              chip={
                data.fleet.agents.some((a) => a.status === "working")
                  ? "WORKING"
                  : data.fleet.agents.some((a) => a.status === "fail")
                    ? "FAIL"
                    : "NIEZWERYFIKOWANY"
              }
              onClick={() => setView("fleet")}
            />
            <Row
              icon={<Users size={24} />}
              label="ZAKON · THE ORDER"
              value="11 postaci · szablony agentów"
              sub="OSA · Ghost · Hermes · Guardian · usługi i ekosystem · Assemble the Order za Human Gate"
              chip="WORKING"
              wrapSub
              onClick={() => setView("order")}
            />
            <Row
              icon={<Users size={24} />}
              label="KARCZMA · THE TAVERN"
              value="8 pomieszczeń · live control"
              sub="Główna sala · Terminal · Warsztat · Laboratorium · Archiwum · Sala dowodów · Sala narad · Guardian — stan tylko z runtime, brak danych UNKNOWN, Human Gate/numeric/STOP"
              chip="WORKING"
              wrapSub
              onClick={() => setView("tavern")}
            />
            <Row
              icon={<Network size={24} />}
              label="NETWORK GATE · koordynacja agentów"
              value="GO/WAIT/STOP"
              sub="sygnalizacja agentów, budżety tokenów/kosztów, kill switch, propose → bramka człowieka → commit → receipt Ed25519, audit log. Koncepcja inspirowana Network-AI (MIT, Jovan Marinovic), implementacja własna OSA"
              chip="WORKING"
              wrapSub
              onClick={() => setView("networkgate")}
            />
            <Row
              icon={<Sparkles size={24} />}
              label="SKILLS · biblioteka skilli"
              value="25 skilli"
              sub="manifest, uprawnienia requested/granted, integrity hash, RUN za bramką człowieka, historia wykonań z artefaktami i receiptami, import nieaktywny domyślnie, globalny STOP; Builder/Composer/Dojo GATED Faza 4"
              chip="WORKING"
              wrapSub
              onClick={() => setView("skills")}
            />
            <Row
              icon={<LayoutGrid size={24} />}
              label="WIDGET ENGINE · 10 widgetów Android"
              value="YARD…PROOF"
              sub="natywne widgety na pulpit, jeden lokalny runtime, Gate 0 i Komenda 0, motywy graffiti/Tokyo/industrial/cyberpunk, adaptery GATED bez fikcyjnego ONLINE"
              chip="WORKING"
              wrapSub
              onClick={() => setView("widgets")}
            />
            <Row
              icon={<Lightbulb size={24} />}
              label="POMYSŁY · nowe/w toku/zrobione"
              value={ideasFeedBadges.data ? `${ideasFeedBadges.data.newIdeas} nowych` : "…"}
              sub="własne pomysły trwałe w bazie apki, statusy za Gate 0, import z kolejki propozycji tylko z prawdziwych danych (brak = GATED z powodem)"
              chip="WORKING"
              wrapSub
              onClick={() => setView("ideas")}
            />
            <Row
              icon={<Newspaper size={24} />}
              label="AKTUALNOŚCI · feed zdarzeń"
              value={ideasFeedBadges.data ? `${ideasFeedBadges.data.unreadFeed} nowych` : "…"}
              sub="receipti, anchory, kontrakty, PR-y z cache GitHub, pluginy, weryfikacje, powiadomienia — źródło i czas per wpis, zero fikcyjnych newsów"
              chip="WORKING"
              wrapSub
              onClick={() => setView("feed")}
            />
            <Row
              icon={<Settings size={24} />}
              label="USTAWIENIA GLOBALNE · jedyne źródło prawdy"
              value="v30"
              sub="motywy/home/dock/motion/czat/widgety/pluginy/framework Claude w jednej warstwie, reset za Gate 0, nadpisania per widget jawne"
              chip="WORKING"
              wrapSub
              onClick={() => setView("globalsettings")}
            />
            <Row
              icon={<Code size={24} />}
              label="OSA IDE + SDK · v43"
              value="S1/I1/CLI"
              sub="SDK core v0.1.0 (E2E 5 kroków, pakiet do pobrania), IDE plików Context z diffem, CLI osa — WORKING tylko po dowodzie w łańcuchu, S2/S3/I2/I3 GATED"
              chip="WORKING"
              wrapSub
              onClick={() => setView("idesdk")}
            />
            <Row
              icon={<Terminal size={24} />}
              label="CLI Agent · OSATECH"
              value="v0.3.0"
              sub="profil · Providers · Memory & Learning · terminal graffiti cyan/magenta"
              chip="WORKING"
              wrapSub
              onClick={() => setView("cli")}
              last
            />
          </Card>

          <SectionLabel>Dowód</SectionLabel>
          <Card>
            <Row
              icon={<Network size={24} />}
              label="Replay misji · graf · workflowy"
              value={chain.count ? `${chain.count} receiptów` : "pusty"}
              sub="wszystkie kroki jak u Hermesa: Thinking, komendy i tool calle z dowodem, graf task→evidence→receipt→anchor, workflowy fleet/MCP/Termux"
              chip={chain.integrity ? "WORKING" : "FAIL"}
              wrapSub
              onClick={() => setView("replay")}
            />
            <Row
              icon={<PenLine size={24} />}
              label="Zapieczętuj nowy receipt"
              sub="nowy dowód z bramką człowieka"
              onClick={() => setView("create")}
            />
            <Row
              icon={<Receipt size={24} />}
              label="Receipti"
              value={String(chain.count)}
              sub={chain.integrity ? "łańcuch trzyma" : `łańcuch zerwany przy #${chain.brokenAt ?? "?"}`}
              onClick={() => setView("receipts")}
            />
            <Row
              icon={<ShieldCheck size={24} />}
              label="Weryfikacja"
              value={data.verifications[0] ? data.verifications[0].result.toUpperCase() : "—"}
              sub="przelicz hashe i podpis, nie ufaj statusowi"
              onClick={() => setView("verify")}
            />
            <Row
              icon={<Fingerprint size={24} />}
              label="Rejestr kontraktu v0"
              value={
                contractRegistry.isPending
                  ? "sprawdzam…"
                  : contractRegistry.data?.receipts.length
                    ? contractRegistry.data.receipts.map((r) => r.receiptId).join(" → ")
                    : "pusty"
              }
              sub="paszporty Osmana/Researchera/Reviewera · łańcuch prev_receipt_hash · walidacja podpisów przy odczycie"
              chip={
                contractRegistry.data?.status === "working"
                  ? "WORKING"
                  : contractRegistry.data?.status === "fail"
                    ? "FAIL"
                    : "NIEZWERYFIKOWANY"
              }
              wrapSub
              onClick={() => setView("contract")}
            />
            <Row
              icon={<Anchor size={24} />}
              label="Anchory · Solana Devnet"
              value={
                data.anchoredAnchors
                  ? `${data.anchoredAnchors} on-chain`
                  : data.queuedAnchors
                    ? `${data.queuedAnchors} w kolejce`
                    : wallet.data?.ok
                      ? `${wallet.data.balanceSol ?? 0} SOL`
                      : "UNKNOWN"
              }
              sub={
                wallet.data?.funded
                  ? "portfel zasilony, Anchor działa"
                  : wallet.data?.ok
                    ? "portfel NOT FUNDED — faucet.solana.com"
                    : "saldo UNKNOWN — RPC Devnetu nie odpowiada"
              }
              chip={anchorChip}
              onClick={() => setView("anchors")}
              last
            />
          </Card>

          <SectionLabel>Pro / Console</SectionLabel>
          <Card>
            <Row
              icon={<Network size={24} />}
              label="Panele Pro · audyt READ_ONLY"
              value="8 paneli"
              sub="graf dowodów · obserwowalność · tokeny · routing · Jev · cognitive · control · 33 pakiety repo"
              chip="WORKING"
              wrapSub
              onClick={() => setView("pro")}
              last
            />
          </Card>

          <SectionLabel>Runtime</SectionLabel>
          <Card>
            <Row
              icon={<GitBranch size={24} />}
              label="Repo · HazEOskA/osa-proof"
              value={
                repo.isPending
                  ? "sprawdzam…"
                  : repo.data?.ok
                    ? `main ${repo.data.mainSha?.slice(0, 7) ?? "?"}`
                    : "UNKNOWN"
              }
              sub={
                repo.data?.ok
                  ? `${repo.data.pulls.length} otwartych PR · GitHub API na żywo`
                  : "GitHub API nie odpowiada — UNKNOWN, nie PASS"
              }
              chip={repo.data?.ok ? "WORKING" : "NOT WORKING"}
              onClick={() => setView("repo")}
            />
            <Row
              icon={<Activity size={24} />}
              label="Status runtime"
              value={runtime.data?.ok ? "Devnet OK" : runtime.isPending ? "sprawdzam…" : "UNKNOWN"}
              sub={`Merkle root ${shortHash(chain.merkleRoot)}`}
              onClick={() => setView("runtime")}
            />
            <Row
              icon={<Layers size={24} />}
              label="Warstwy kanonu"
              value="5"
              sub="proof-core · runtime · evidence · durable · apps"
              onClick={() => setView("layers")}
            />
            <Row
              icon={<LayoutGrid size={24} />}
              label="Framework"
              value="docs-gap"
              sub="First Mission · Layers · Intelligence · Datasets · Knowledge · Control · Delivery Lab · API Catalog · Themes — dane tylko z akcji fw*, brak = BLOCKED"
              wrapSub
              onClick={() => setView("framework")}
            />
            <Row
              icon={<BookOpen size={24} />}
              label="Docs · OSA Framework"
              value="offline"
              sub="Quickstart · Proof receipt · Intelligence · HTTP API (93) · Guides — dokumentacja w apce, statusy GATED/BLOCKED uczciwie"
              wrapSub
              onClick={() => setView("docs")}
            />
            <Row
              icon={<GitBranch size={24} />}
              label="Bramka funkcji"
              sub="WORKING / NIEZWERYFIKOWANY / NOT WORKING z dowodem"
              onClick={() => setView("gate")}
              last
            />
          </Card>

          <p className="px-2 pt-6 text-center text-sm font-bold text-[var(--dim)]">
            Agent działa. Dowód zostaje. CLAIM ≠ PROOF.
          </p>
        </div>

      </>,
    );
  }

  if (view === "agent") {
    return shell(
      <>
        <BackHeader
          onBack={() => setView("home")}
          right={
            <CircleBtn label="Zapieczętuj nowy receipt" onClick={() => setView("create")}>
              <Plus size={24} />
            </CircleBtn>
          }
        />
        <div className="flex flex-col items-center pt-10 pb-8">
          <Mascot
            size={252}
            state={mascotState}
            activity={mascotActivity.label}
            lines={mascotLines}
            interactive
            label={`Maskotka agenta ${settings.agentName} przy komputerze`}
          />
          <button type="button" aria-label="Profil agenta" onClick={() => { setProfileAgentId(data.fleet.activeAgentId); setView("agentprofile"); }} className="pt-4 text-3xl font-extrabold tracking-wide">{settings.agentName}</button>
          <p className="pt-1 font-bold text-[var(--dim)]">
            Twój agent w OSA Proof · {connectionShortLabel(settings.agentConnection)} ·{" "}
            {agentStatusLabel(settings.agentStatus)}
          </p>
        </div>
        <Card>
          <Row
            icon={<Hash size={24} />}
            label="Name"
            value={settings.agentName}
            sub="nazwij agenta, jak chcesz — Settings → Agent"
            onClick={() => setView("agentSettings")}
          />
          <Row
            icon={<Sparkles size={24} />}
            label="Maskotka"
            sub="startowa Osy albo własna ze zdjęcia / AI — Twoja historia"
            wrapSub
            onClick={() => openMascot("agent")}
          />
          <Row
            icon={<Plug size={24} />}
            label="Połączenie agenta"
            value={connectionShortLabel(settings.agentConnection)}
            sub={settings.agentStatusDetail || "brak testu — status NIEZWERYFIKOWANY"}
            chip={agentStatusLabel(settings.agentStatus)}
            wrapSub
            onClick={() => setView("agentSettings")}
          />
          <Row
            icon={<Cpu size={24} />}
            label="Runtime"
            value="proof-core"
            sub="canonical JSON · SHA-256 · Ed25519"
            onClick={() => setView("runtime")}
          />
          <Row
            icon={<KeyRound size={24} />}
            label="Klucz podpisujący"
            value={data.keyFingerprint}
            sub="prywatny tylko server-side, tu fingerprint publicznego"
          />
          <Row
            icon={<Layers size={24} />}
            label="Warstwy"
            value="5"
            onClick={() => setView("layers")}
            last
          />
        </Card>
        <SectionLabel>Integrations</SectionLabel>
        <Card>
          <Row
            icon={<Puzzle size={24} />}
            label="Biblioteka integracji"
            value="pluginy · skille · MCP"
            sub="katalog z szukajką i statusami WORKING/GATED/UNKNOWN/SOON, DeepSeek harness, 3 ustawienia globalne, Desktop Commander GATED READ_ONLY"
            chip="WORKING"
            wrapSub
            onClick={() => setView("integrations")}
          />
          <Row
            icon={<Network size={24} />}
            label="Połączenie własnego agenta"
            value={connectionShortLabel(settings.agentConnection)}
            sub="wbudowany model / własny endpoint / webhook — podepnij swojego"
            chip={agentStatusLabel(settings.agentStatus)}
            onClick={() => setView("agentSettings")}
          />
          <Row
            icon={<GitBranch size={24} />}
            label="GitHub · HazEOskA/osa-proof"
            value={repo.data?.ok ? `main ${repo.data.mainSha?.slice(0, 7) ?? "?"}` : "UNKNOWN"}
            sub={repo.data?.ok ? `${repo.data.pulls.length} otwartych PR, odczyt na żywo` : "GitHub API nie odpowiada"}
            chip={repo.data?.ok ? "WORKING" : "NOT WORKING"}
            onClick={() => setView("repo")}
          />
          <Row
            icon={<Users size={24} />}
            label="Fleet · model-mesh"
            value={`${data.fleet.agents.length} agentów`}
            sub={`aktywny ${settings.agentName}; wątki i receipti z agentem-autorem`}
            chip={agentStatusLabel(settings.agentStatus)}
            onClick={() => setView("fleet")}
          />
          <Row
            icon={<Puzzle size={24} />}
            label="Plugins"
            value={`${data.plugins.enabledCount}/${data.plugins.items.length} wł.`}
            sub={`manifest webhookowy, log dostaw ${data.plugins.okDeliveries}/${data.plugins.totalDeliveries}`}
            chip={agentStatusLabel(data.plugins.status)}
            onClick={() => setView("plugins")}
          />
          <Row
            icon={<Plug size={24} />}
            label="MCP (NeurOSA)"
            value={data.mcp.status === "working" ? `${data.mcp.tools.length} narzędzi` : undefined}
            sub={
              data.mcp.status === "unconnected"
                ? `NIEPODPIĘTY — wpisz URL serwera MCP · N8 HISTORY w repo (${N8.commitShort})`
                : data.mcp.status === "working"
                  ? `${data.mcp.serverName || "Serwer MCP"} odpowiada, tools/call gate'em · N8 ${N8.commitShort}`
                  : `zrób Test połączenia initialize + tools/list · N8 HISTORY w repo (${N8.commitShort})`
            }
            chip={mcpStatusLabel(data.mcp.status)}
            onClick={() => setView("mcp")}
            last
          />
        </Card>
        <SectionLabel>Work</SectionLabel>
        <Card>
          <Row
            icon={<MessageSquare size={24} />}
            label={`Czat z ${settings.agentName}`}
            value={lastConv ? `${convs.data?.conversations.length ?? 0} wątków` : "nowy"}
            sub={`widzi stan łańcucha z pełnymi hashami; połączenie: ${agentStatusLabel(settings.agentStatus)}`}
            onClick={() => setView("chat")}
          />
          <Row
            icon={<Folder size={24} />}
            label="Receipti"
            value={String(chain.count)}
            onClick={() => setView("receipts")}
          />
          <Row
            icon={<Anchor size={24} />}
            label="Anchory Devnet"
            value={`${data.anchoredAnchors} on-chain · ${data.queuedAnchors} w kolejce`}
            chip={anchorChip}
            onClick={() => setView("anchors")}
          />
          <Row
            icon={<Terminal size={24} />}
            label="CLI Agent · OSATECH"
            value="v0.3.0"
            sub="Providers · Memory & Learning · OSA CLI terminal graffiti"
            chip="WORKING"
            onClick={() => setView("cli")}
            last
          />
        </Card>
      </>,
    );
  }

  if (view === "settings") {
    const securityLabel =
      settings.security === "immediately"
        ? "Immediately"
        : settings.security === "after-1-min"
          ? "After 1 min"
          : "After 15 min";
    return shell(
      <>
        <BackHeader title="Settings" onBack={() => setView("home")} />
        <Card>
          <Row
            icon={<Palette size={24} />}
            label="Look & Feel"
            value={settings.appearance === "system" ? "System" : settings.appearance === "light" ? "Light" : "Dark"}
            sub="Appearance · Accent · Font · Text Size · Loading Indicator"
            onClick={() => setView("lookfeel")}
          />
          <Row
            icon={<Sparkles size={24} />}
            label="Maskotka"
            sub="startowa Osy albo własna — zdjęcie, AI, galeria Twojej historii"
            wrapSub
            onClick={() => openMascot("settings")}
            last
          />
        </Card>

        <div className="pt-5">
        <button
          type="button"
          aria-label="OSA Proof Devnet — status runtime"
          onClick={() => setView("runtime")}
          className="flex w-full items-center gap-3 rounded-full px-6 py-4 text-left text-white"
          style={{
            background: "linear-gradient(90deg, color-mix(in srgb, var(--accent) 55%, black) 0%, var(--accent) 55%, color-mix(in srgb, var(--accent) 60%, #4a2a8b) 100%)",
            border: "1px solid color-mix(in srgb, var(--accent) 60%, white)",
          }}
        >
          <span className="flex-1 text-lg font-extrabold tracking-widest">
            OSA PROOF{" "}
            <span className="mono ml-1 rounded-sm border-2 border-white px-1.5 py-0.5 text-xs">DEVNET</span>
          </span>
          <ChevronRight size={22} />
        </button>
        </div>

        <div className="pt-5">
          <Card>
            <Row
              icon={<Users size={24} />}
              label="Agent"
              value={settings.agentName}
              sub={`nazwa, persona, połączenie (${connectionShortLabel(settings.agentConnection)})`}
              chip={agentStatusLabel(settings.agentStatus)}
              onClick={() => setView("agentSettings")}
            />
            <Row
              icon={<Users size={24} />}
              label="Fleet"
              value={`${data.fleet.agents.length} agentów`}
              sub={`aktywny ${settings.agentName}, test per agent`}
              chip={agentStatusLabel(settings.agentStatus)}
              onClick={() => setView("fleet")}
            />
            <Row
              icon={<Plug size={24} />}
              label="MCP"
              value={data.mcp.status === "working" ? `${data.mcp.tools.length} narzędzi` : undefined}
              sub={
                data.mcp.status === "unconnected"
                  ? `NeurOSA: NIEPODPIĘTY — wpisz URL serwera · N8 HISTORY merged (${N8.commitShort})`
                  : data.mcp.status === "working"
                    ? `NeurOSA: ${data.mcp.serverName || "serwer MCP"} odpowiada · N8 ${N8.commitShort}`
                    : `NeurOSA przez MCP — zrób Test połączenia · N8 HISTORY merged (${N8.commitShort})`
              }
              chip={mcpStatusLabel(data.mcp.status)}
              onClick={() => setView("mcp")}
            />
            <Row
              icon={<Puzzle size={24} />}
              label="Plugins"
              value={`${data.plugins.enabledCount}/${data.plugins.items.length} wł.`}
              sub={`manifest webhookowy, log dostaw ${data.plugins.okDeliveries}/${data.plugins.totalDeliveries}`}
              chip={agentStatusLabel(data.plugins.status)}
              onClick={() => setView("plugins")}
            />
            <Row
              icon={<Puzzle size={24} />}
              label="Integracje"
              value="biblioteka"
              sub="pluginy, skille, konektory, MCP, harnessy i modele; DeepSeek, 3 ustawienia globalne, Desktop Commander GATED"
              chip="WORKING"
              wrapSub
              onClick={() => setView("integrations")}
            />
            <Row
              icon={<Network size={24} />}
              label="Provider Hub"
              value="routing + koszt 0 EUR"
              sub="dostawcy, tryby routingu, limity i STOP ALL; sekrety server-side, płatny/nieznany koszt zablokowany"
              chip="WORKING"
              wrapSub
              onClick={() => setView("providers")}
            />
            <Row
              icon={<Server size={24} />}
              label="Self-Hosted Instances"
              value={`${data.selfHost.receipts} receiptów`}
              sub="eksport/import stanu bez sekretów + instrukcja docker-compose/env"
              chip={agentStatusLabel(data.selfHost.status)}
              onClick={() => setView("selfhosted")}
              last
            />
          </Card>
        </div>

        <div className="pt-5">
          <Card>
            <div
              className="flex w-full items-center gap-3 px-5 py-4"
              style={{ borderBottom: "1px solid var(--border)" }}
            >
              <button
                type="button"
                aria-label="Powiadomienia: inbox i kanały"
                onClick={() => setView("notifications")}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <span className="relative flex w-8 shrink-0 justify-center">
                  <Bell size={24} />
                  {data.notifications.unread > 0 && (
                    <span
                      aria-hidden
                      className="absolute -top-2 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-black"
                      style={notifyBadgeStyle(data.notifications.categories)}
                    >
                      {data.notifications.unread > 99 ? "99+" : data.notifications.unread}
                    </span>
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[17px] font-extrabold">Notifications</span>
                  <span className="block truncate text-sm font-semibold text-[var(--dim)]">
                    {data.notifications.unread > 0
                      ? data.notifications.categories
                          .filter((c) => c.unread > 0)
                          .map((c) => `${c.label} ${c.unread}`)
                          .join(" · ")
                      : "inbox przeczytany"}{" "}
                    · kanał zewnętrzny{" "}
                    {data.notifications.channelKind === "none"
                      ? "niepodpięty"
                      : data.notifications.channelKind}{" "}
                    · {agentStatusLabel(data.notifications.status)}
                  </span>
                </span>
                <ChevronRight size={20} className="shrink-0 text-[var(--dim)]" />
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={settings.notifications}
                aria-label="Powiadomienia"
                onClick={() => saveSettings.mutate({ notifications: !settings.notifications })}
                className="relative h-8 w-14 shrink-0 rounded-full"
                style={{ background: settings.notifications ? "var(--accent)" : "var(--border)" }}
              >
                <span
                  className="absolute top-1 h-6 w-6 rounded-full bg-white transition-all"
                  style={{ left: settings.notifications ? 26 : 4 }}
                />
              </button>
            </div>
            <Row
              icon={<Lock size={24} />}
              label="Security"
              value={securityLabel}
              onClick={() =>
                saveSettings.mutate({
                  security:
                    settings.security === "immediately"
                      ? "after-1-min"
                      : settings.security === "after-1-min"
                        ? "after-15-min"
                        : "immediately",
                })
              }
              last
            />
          </Card>
        </div>

        <div className="pt-5">
          <Card>
            <Row
              icon={<MessageSquare size={24} />}
              label={`Czat z ${settings.agentName}`}
              value={lastConv ? "teraz" : "nowy"}
              onClick={() => setView("chat")}
            />
            <Row
              icon={<MessageSquare size={24} />}
              label="Chat"
              value={settings.chatStyle === "standard" ? "Standard" : "Bubbles"}
              sub="Chat Style · Keyboard · Header · Replies · Links · Activity · Voice · Dictation"
              wrapSub
              onClick={() => setView("chatSettings")}
              last
            />
          </Card>
        </div>

        <div className="pt-5">
          <Card>
            <Row
              icon={<Network size={24} />}
              label="Pro / Console"
              value="8 paneli"
              sub="panele audytu READ_ONLY: graf, tokeny, routing, Jev, cognitive, control, repo"
              chip="WORKING"
              wrapSub
              onClick={() => setView("pro")}
            />
            <Row
              icon={<Users size={24} />}
              label="ZAKON · THE ORDER"
              value="11 postaci · szablony agentów"
              sub="OSA · Ghost · Hermes · Guardian · usługi i ekosystem · Assemble the Order za Human Gate"
              chip="WORKING"
              wrapSub
              onClick={() => setView("order")}
            />
            <Row
              icon={<Terminal size={24} />}
              label="CLI Agent · OSATECH"
              value="v0.3.0"
              sub="profil, Providers, Memory & Learning i terminal graffiti ze screenshotów"
              chip="WORKING"
              wrapSub
              onClick={() => setView("cli")}
            />
            <Row
              icon={<Code size={24} />}
              label="OSA IDE + SDK · Dev"
              value="v43"
              sub="SDK E2E/pakiet, IDE Context, CLI osa — fale z dowodu w łańcuchu"
              chip="WORKING"
              wrapSub
              onClick={() => setView("idesdk")}
            />
            <Row
              icon={<SlidersHorizontal size={24} />}
              label="Advanced"
              sub="bramka funkcji i dowody"
              onClick={() => setView("gate")}
              last
            />
          </Card>
        </div>

        <div className="pt-5">
          <Card>
            <Row
              icon={<Mail size={24} />}
              label="Contact"
              chip="SOON"
              onClick={() =>
                goSoon("Contact", "SOON", "Kanał kontaktowy niepodpięty. OSA Proof nie wysyła maili w Twoim imieniu bez bramki i dowodu.")
              }
            />
            <Row
              icon={<BookOpen size={24} />}
              label="Documentation"
              chip="WORKING"
              sub="docs/ARCHITECTURE.md i SECURITY.md na mainie (PR #74 zmergowany)"
              onClick={() => setView("repo")}
              last
            />
          </Card>
        </div>

      </>,
    );
  }

  if (view === "agentSettings") {
    return shell(
      <AgentSettingsScreen
        settings={settings}
        onBack={() => setView("settings")}
        onSave={async (patch) => {
          await saveSettings.mutateAsync(patch);
        }}
        onTest={() => testConnection.mutateAsync()}
        saving={saveSettings.isPending}
        testing={testConnection.isPending}
      />,
    );
  }

  if (view === "fleet") {
    return shell(
      <FleetScreen fleet={data.fleet} onBack={() => setView("settings")} onOpenChat={() => setView("chat")} onProfile={(id) => { setProfileAgentId(id); setView("agentprofile"); }} />,
    );
  }

  if (view === "order") {
    return shell(<OrderSection onNavigate={(v) => setView(v as View)} />);
  }

  if (view === "tavern") {
    // Karczma v1: 8 pomieszczeń na istniejących modułach, karty Zakonu
    // ze stanem tylko z runtime, live control Human Gate/numeric/STOP.
    return shell(
      <TavernScreen
        data={data}
        repo={repo.data}
        wallet={wallet.data}
        runtime={runtime.data}
        conversations={convs.data?.conversations.length ?? 0}
        go={(v) => setView(v as View)}
        onBack={() => setView("home")}
        onOpenReceipt={(id) => openReceipt(id)}
        notice={setNotice}
        sealDraft={(draft) => {
          setForm({ title: draft.title, intent: draft.intent, payloadText: draft.payloadText, gate: false });
          setFormError("");
          setNotice("Draft receiptu z Karczmy/Warsztatu gotowy. Pieczęć dalej wymaga Twojego gate człowieka.");
          setView("create");
        }}
      />,
      true,
    );
  }

  if (view === "mcp") {
    return shell(
      <McpScreen
        mcp={data.mcp}
        activeAgentName={settings.agentName}
        onBack={() => setView("settings")}
        onOpenReceipt={(id) => openReceipt(id)}
      />,
    );
  }

  if (view === "replay") {
    return shell(
      <MissionReplayScreen
        onBack={() => setView("home")}
        onOpenReceipt={(id) => openReceipt(id)}
        go={(v) => setView(v as View)}
      />,
      true,
    );
  }

  if (view === "contract") {
    return shell(<ContractRegistryScreen onBack={() => setView("home")} />);
  }

  if (view === "plugins") {
    return shell(<PluginsScreen plugins={data.plugins} onBack={() => setView("settings")} />);
  }

  if (view === "integrations") {
    return shell(
      <IntegrationsScreen
        onBack={() => setView("settings")}
        go={(v) => setView(v as View)}
      />,
    );
  }

  if (view === "providers") {
    return shell(<ProviderHubScreen onBack={() => setView("settings")} />);
  }

  if (view === "notifications") {
    return shell(
      <NotificationsScreen
        notifications={data.notifications}
        onBack={() => setView("settings")}
        onOpenReceipt={(id) => openReceipt(id)}
        onOpenChat={() => setView("chat")}
      />,
    );
  }

  if (view === "selfhosted") {
    return shell(<SelfHostedScreen selfHost={data.selfHost} onBack={() => setView("settings")} />);
  }

  if (view === "lookfeel") {
    return shell(
      <LookFeelScreen
        settings={settings}
        onBack={() => setView("settings")}
        onChange={(patch) => saveSettings.mutate(patch)}
      />,
    );
  }

  if (view === "mascot") {
    return shell(
      <MascotStudioScreen
        agentName={settings.agentName}
        onBack={() => setView(mascotReturn)}
        onNotice={setNotice}
      />,
    );
  }

  if (view === "chatSettings") {
    return shell(
      <ChatSettingsScreen
        settings={settings}
        onBack={() => setView("settings")}
        onChange={(patch) => saveSettings.mutate(patch)}
      />,
    );
  }

  if (view === "pro") {
    return shell(
      <ProConsoleScreen
        data={data}
        repo={repo.data}
        runtime={runtime.data}
        wallet={wallet.data}
        onBack={() => setView("home")}
        onOpenReceipt={(id) => openReceipt(id)}
        onNavigate={(t) => setView(t)}
        onSealDraft={(draft) => {
          setForm({ title: draft.title, intent: draft.intent, payloadText: draft.payloadText, gate: false });
          setFormError("");
          setNotice("Draft z Pro Console gotowy. Pieczęć dalej wymaga Twojego gate człowieka.");
          setView("create");
        }}
      />,
      true,
    );
  }

  if (view === "receipts") {
    return shell(
      <>
        <BackHeader
          title="Receipti"
          onBack={() => setView("home")}
          right={
            <CircleBtn label="Zapieczętuj nowy receipt" onClick={() => setView("create")}>
              <Plus size={24} />
            </CircleBtn>
          }
        />
        <div
          className="mb-5 flex items-center gap-3 rounded-full px-5 py-1"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
        >
          <Search size={20} className="shrink-0 text-[var(--dim)]" />
          <input
            aria-label="Szukaj receiptów"
            placeholder="Tytuł, intent albo hash…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="min-w-0 flex-1 bg-transparent py-3 font-semibold outline-none"
          />
        </div>
        {filtered.length === 0 ? (
          <Card>
            <div className="px-6 py-10 text-center">
              <p className="text-lg font-extrabold">
                {data.receipts.length === 0 ? "Łańcuch jest pusty." : "Nic tu nie ma pod tą frazą."}
              </p>
              <p className="pt-2 font-semibold text-[var(--dim)]">
                {data.receipts.length === 0
                  ? "Zero wymyślonych receiptów. Pierwszy dowód pieczętujesz Ty — gate, payload, podpis."
                  : "Spróbuj innego tytułu albo fragmentu hasha."}
              </p>
              {data.receipts.length === 0 && (
                <button
                  type="button"
                  onClick={() => setView("create")}
                  className="mt-6 rounded-full px-6 py-3 font-extrabold text-[var(--on-accent)]"
                  style={{ background: "var(--accent)" }}
                >
                  Zapieczętuj pierwszy receipt
                </button>
              )}
            </div>
          </Card>
        ) : (
          <Card>
            {filtered.map((r, i) => (
              <Row
                key={r.id}
                icon={<Receipt size={24} />}
                label={`#${r.id} ${r.title}`}
                sub={`${fmtTime(r.createdAt)} · ${shortHash(r.receiptHash)}`}
                value={
                  r.anchorStatus === "anchored"
                    ? "on-chain"
                    : r.anchorStatus === "queued"
                      ? "w kolejce"
                      : undefined
                }
                onClick={() => openReceipt(r.id)}
                last={i === filtered.length - 1}
              />
            ))}
          </Card>
        )}
      </>,
    );
  }

  if (view === "receipt" && selected) {
    const r = selected;
    const field = (label: string, value: string, mono = true) => (
      <div className="px-5 py-3" style={{ borderBottom: "1px solid var(--border)" }}>
        <p className="text-xs font-extrabold tracking-wide text-[var(--dim)] uppercase">{label}</p>
        <div className="flex items-start gap-2 pt-1">
          <p className={`${mono ? "mono" : ""} min-w-0 flex-1 text-sm break-all`}>{value}</p>
          <button
            type="button"
            aria-label={`Kopiuj: ${label}`}
            onClick={() => void copyText(value).then((ok) => setNotice(ok ? "Skopiowane." : "Kopiowanie niedostępne."))}
            className="shrink-0 text-[var(--dim)]"
          >
            <Copy size={18} />
          </button>
        </div>
      </div>
    );
    return shell(
      <>
        <BackHeader title={`Receipt #${r.id}`} onBack={() => setView("receipts")} />
        <Card>
          <div className="px-5 py-4" style={{ borderBottom: "1px solid var(--border)" }}>
            <p className="text-xl font-extrabold">{r.title}</p>
            <p className="pt-1 font-semibold text-[var(--dim)]">{r.intent}</p>
            <p className="pt-2 text-sm font-bold text-[var(--dim)]">
              Agent-autor: {r.agentName ?? "— (receipt sprzed fleet)"}
            </p>
            <p className="pt-1 text-sm font-bold text-[var(--dim)]">
              {fmtTime(r.createdAt)} · anchor:{" "}
              {r.anchorStatus === "anchored"
                ? `on-chain${r.anchoredAt ? ` · ${fmtTime(r.anchoredAt)}` : ""}`
                : r.anchorStatus === "queued"
                  ? "w kolejce Devnet"
                  : "niezakotwiczony"}
            </p>
          </div>
          {field("Receipt hash", r.receiptHash)}
          {field("Payload hash", r.payloadHash)}
          {field("Prev hash", r.prevHash)}
          {field("Merkle root", r.merkleRoot)}
          {field("Podpis Ed25519 (base64)", r.signature)}
          {r.anchorTx && field("Anchor tx (Solana Devnet)", r.anchorTx)}
          {field("Payload (canonical JSON)", r.payload)}
        </Card>

        {verifyChecks && (
          <div className="pt-5">
            <Card>
              <div className="px-5 py-4" style={{ borderBottom: "1px solid var(--border)" }}>
                <p
                  className="mono text-lg font-bold"
                  style={{ color: verifyChecks.result === "pass" ? "var(--working)" : "var(--broken)" }}
                >
                  {verifyChecks.result === "pass" ? "PASS" : "FAIL"}
                </p>
              </div>
              {verifyChecks.checks.map((c, i) => (
                <div
                  key={c.name}
                  className="flex items-center gap-3 px-5 py-3"
                  style={i === verifyChecks.checks.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}
                >
                  <span style={{ color: c.ok ? "var(--working)" : "var(--broken)" }}>
                    {c.ok ? <Check size={20} /> : <X size={20} />}
                  </span>
                  <span className="flex-1 font-bold">{c.name}</span>
                  <span className="mono text-xs text-[var(--dim)]">{c.detail}</span>
                </div>
              ))}
            </Card>
          </div>
        )}

        <div className="flex flex-col gap-3 pt-6">
          {(verify.isPending || anchor.isPending || queue.isPending) && (
            <MascotActivityRow
              state={verify.isPending ? "verifying" : "analyzing"}
              activity={
                verify.isPending
                  ? "Weryfikuję dowód…"
                  : anchor.isPending
                    ? "Kotwiczę na Devnecie…"
                    : "Dodaję do kolejki anchorów…"
              }
              detail={
                verify.isPending
                  ? "hashe · podpis Ed25519 · Merkle root · tx on-chain"
                  : "transakcja memo z hashem receiptu i Merkle rootem"
              }
            />
          )}
          <button
            type="button"
            disabled={verify.isPending}
            onClick={() => verify.mutate(r.id)}
            className="rounded-full py-4 text-lg font-extrabold text-[var(--on-accent)] disabled:opacity-50"
            style={{ background: "var(--accent)" }}
          >
            {verify.isPending ? "Przeliczam…" : "Zweryfikuj dowód"}
          </button>
          {r.anchorStatus === "anchored" && r.anchorTx ? (
            <a
              href={`https://explorer.solana.com/tx/${r.anchorTx}?cluster=devnet`}
              target="_blank"
              rel="noreferrer"
              aria-label="Zobacz transakcję anchora w Solana Explorer (Devnet)"
              className="rounded-full py-4 text-center text-lg font-extrabold"
              style={{ background: "var(--surface)", border: "1px solid var(--working)", color: "var(--working)" }}
            >
              Anchor on-chain · Solana Explorer
            </a>
          ) : (
            <button
              type="button"
              disabled={anchor.isPending}
              onClick={() => anchor.mutate(r.id)}
              className="rounded-full py-4 text-lg font-extrabold disabled:opacity-50"
              style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
            >
              {anchor.isPending
                ? "Kotwiczę na Devnecie…"
                : wallet.data?.funded
                  ? "Anchor · wyślij na Solana Devnet"
                  : wallet.data?.ok
                    ? "Anchor · portfel NOT FUNDED"
                    : "Anchor · saldo UNKNOWN (RPC)"}
            </button>
          )}
          <div className="flex gap-3">
            <button
              type="button"
              disabled={r.anchorStatus !== "none" || queue.isPending}
              onClick={() => queue.mutate(r.id)}
              className="flex-1 rounded-full py-3 font-extrabold disabled:opacity-40"
              style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
            >
              {r.anchorStatus === "anchored"
                ? "Zakotwiczony"
                : r.anchorStatus === "queued"
                  ? "W kolejce anchorów"
                  : "Do kolejki anchorów"}
            </button>
            <button
              type="button"
              aria-label="Kopiuj eksport receiptu JSON"
              onClick={() =>
                void copyText(exportJson(r)).then((ok) =>
                  setNotice(ok ? "Eksport JSON skopiowany — weryfikowalny bez bazy." : "Kopiowanie niedostępne."),
                )
              }
              className="flex items-center gap-2 rounded-full px-5 py-3 font-extrabold"
              style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
            >
              <Copy size={18} /> Eksport
            </button>
            <button
              type="button"
              aria-label="Pobierz eksport receiptu JSON"
              onClick={() => {
                const url = URL.createObjectURL(new Blob([exportJson(r)], { type: "application/json" }));
                const a = document.createElement("a");
                a.href = url;
                a.download = `osa-proof-receipt-${r.id}.json`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="flex items-center rounded-full px-5 py-3 font-extrabold"
              style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
            >
              <Download size={18} />
            </button>
          </div>
        </div>
      </>,
    );
  }

  if (view === "create") {
    const submit = () => {
      if (!form.title.trim()) return setFormError("Daj tytuł receiptu.");
      if (!form.intent.trim()) return setFormError("Daj intent — co agent miał zrobić.");
      if (!form.payloadText.trim()) return setFormError("Daj payload: JSON albo tekst wyniku.");
      if (!form.gate) return setFormError("Gate: mutacja wymaga zatwierdzenia człowieka. Zaznacz gate.");
      setFormError("");
      create.mutate();
    };
    const inputCls = "w-full rounded-3xl px-5 py-4 font-semibold outline-none";
    const inputStyle = { background: "var(--surface)", border: "1px solid var(--border)" };
    return shell(
      <>
        <BackHeader title="Nowy receipt" onBack={() => setView("home")} />
        <p className="px-2 pb-5 font-semibold text-[var(--dim)]">
          Intent → gate człowieka → payload → hash → podpis Ed25519 → Merkle root. Fail-closed: bez gate nie ma
          pieczęci.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="flex flex-col gap-4"
        >
          <label className="block">
            <span className="px-2 pb-2 block font-extrabold">Tytuł</span>
            <input
              aria-label="Tytuł receiptu"
              {...FIELDS.createReceipt.title}
              placeholder="np. Audyt PR #74"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className={inputCls}
              style={inputStyle}
            />
          </label>
          <label className="block">
            <span className="px-2 pb-2 block font-extrabold">Intent</span>
            <input
              aria-label="Intent receiptu"
              {...FIELDS.createReceipt.intent}
              placeholder="Co agent miał zrobić i w jakim zakresie"
              value={form.intent}
              onChange={(e) => setForm({ ...form, intent: e.target.value })}
              className={inputCls}
              style={inputStyle}
            />
          </label>
          <label className="block">
            <span className="px-2 pb-2 block font-extrabold">Payload (JSON albo tekst)</span>
            <textarea
              aria-label="Payload receiptu"
              {...FIELDS.createReceipt.payloadText}
              placeholder={'{"wynik": "PASS", "dowod": "log CI 9/9"}'}
              value={form.payloadText}
              onChange={(e) => setForm({ ...form, payloadText: e.target.value })}
              rows={6}
              className={`${inputCls} mono text-sm`}
              style={inputStyle}
            />
          </label>
          <label
            className="flex cursor-pointer items-center gap-4 rounded-3xl px-5 py-4"
            style={inputStyle}
          >
            <input
              type="checkbox"
              aria-label="Gate: zatwierdzam mutację jako człowiek"
              checked={form.gate}
              onChange={(e) => setForm({ ...form, gate: e.target.checked })}
              className="h-6 w-6 shrink-0" style={{ accentColor: "var(--accent)" }}
            />
            <span className="font-bold">
              Gate: zatwierdzam mutację jako człowiek
              <span className="block text-sm font-semibold text-[var(--dim)]">
                TARGET / SCOPE / ACTION — bez tego proof-core nie pieczętuje.
              </span>
            </span>
          </label>
          {formError && (
            <p role="alert" className="px-2 font-bold" style={{ color: "var(--broken)" }}>
              {formError}
            </p>
          )}
          {create.isPending && (
            <MascotActivityRow
              state="analyzing"
              activity="Pieczętuję receipt…"
              detail="canonical JSON · SHA-256 · podpis Ed25519 · Merkle root"
            />
          )}
          <button
            type="submit"
            disabled={create.isPending}
            className="rounded-full py-4 text-lg font-extrabold text-[var(--on-accent)] disabled:opacity-50"
            style={{ background: "var(--accent)" }}
          >
            {create.isPending ? "Pieczętuję…" : "Zapieczętuj receipt"}
          </button>
        </form>
      </>,
    );
  }

  if (view === "verify") {
    return shell(
      <>
        <BackHeader title="Weryfikacja" onBack={() => setView("home")} />
        <p className="px-2 pb-5 font-semibold text-[var(--dim)]">
          Verifier sprawdza bez payloadu z bazy: przelicza hashe i podpis. Wybierz receipt z łańcucha albo wklej
          eksport JSON.
        </p>
        {(verify.isPending || verifyExt.isPending) && (
          <div className="pb-5">
            <MascotActivityRow
              state="verifying"
              activity="Weryfikuję dowód…"
              detail="Read state → Seal receipt → Verify Ed25519 → Check integrity"
            />
          </div>
        )}
        {verifyChecks && (
          <div className="pb-5">
            <Card>
              <div className="px-5 py-4" style={{ borderBottom: "1px solid var(--border)" }}>
                <p
                  className="mono text-lg font-bold"
                  style={{ color: verifyChecks.result === "pass" ? "var(--working)" : "var(--broken)" }}
                >
                  {verifyChecks.result === "pass" ? "PASS" : "FAIL"}
                </p>
              </div>
              {verifyChecks.checks.map((c, i) => (
                <div
                  key={c.name}
                  className="flex items-center gap-3 px-5 py-3"
                  style={i === verifyChecks.checks.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}
                >
                  <span style={{ color: c.ok ? "var(--working)" : "var(--broken)" }}>
                    {c.ok ? <Check size={20} /> : <X size={20} />}
                  </span>
                  <span className="flex-1 font-bold">{c.name}</span>
                  <span className="mono text-xs text-[var(--dim)]">{c.detail}</span>
                </div>
              ))}
            </Card>
          </div>
        )}
        <SectionLabel>Z łańcucha</SectionLabel>
        {data.receipts.length === 0 ? (
          <Card>
            <p className="px-6 py-8 text-center font-bold text-[var(--dim)]">
              Łańcuch pusty — nie ma czego weryfikować. Zapieczętuj pierwszy receipt.
            </p>
          </Card>
        ) : (
          <Card>
            {data.receipts.slice(0, 10).map((r, i, arr) => (
              <Row
                key={r.id}
                icon={<ShieldCheck size={24} />}
                label={`#${r.id} ${r.title}`}
                sub={shortHash(r.receiptHash)}
                value={verify.isPending ? "…" : "sprawdź"}
                onClick={() => verify.mutate(r.id)}
                last={i === arr.length - 1}
              />
            ))}
          </Card>
        )}
        <SectionLabel>Z eksportu JSON</SectionLabel>
        <textarea
          aria-label="Eksport receiptu JSON do weryfikacji"
          {...FIELDS.verifyExternal.json}
          placeholder="Wklej eksport receiptu (JSON z kluczem publicznym)…"
          value={externalJson}
          onChange={(e) => setExternalJson(e.target.value)}
          rows={6}
          className="mono w-full rounded-3xl px-5 py-4 text-sm font-semibold outline-none"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
        />
        <button
          type="button"
          disabled={verifyExt.isPending || !externalJson.trim()}
          onClick={() => verifyExt.mutate()}
          className="mt-4 w-full rounded-full py-4 text-lg font-extrabold text-[var(--on-accent)] disabled:opacity-50"
          style={{ background: "var(--accent)" }}
        >
          {verifyExt.isPending ? "Przeliczam…" : "Zweryfikuj eksport"}
        </button>
        {data.verifications.length > 0 && (
          <>
            <SectionLabel>Historia weryfikacji</SectionLabel>
            <Card>
              {data.verifications.slice(0, 10).map((v, i, arr) => (
                <Row
                  key={v.id}
                  icon={
                    <span style={{ color: v.result === "pass" ? "var(--working)" : "var(--broken)" }}>
                      {v.result === "pass" ? <Check size={24} /> : <X size={24} />}
                    </span>
                  }
                  label={v.receiptId ? `Receipt #${v.receiptId}` : "Eksport zewnętrzny"}
                  sub={`${fmtTime(v.createdAt)} · ${shortHash(v.receiptHash)}`}
                  value={v.result.toUpperCase()}
                  last={i === arr.length - 1}
                />
              ))}
            </Card>
          </>
        )}
      </>,
    );
  }

  if (view === "anchors") {
    const anchoredList = data.receipts.filter((r) => r.anchorStatus === "anchored");
    const pendingList = data.receipts.filter((r) => r.anchorStatus !== "anchored");
    const w = wallet.data;
    return shell(
      <>
        <BackHeader
          title="Anchory"
          onBack={() => setView("home")}
          right={
            <CircleBtn
              label="Odśwież saldo portfela"
              onClick={() =>
                void Promise.all([wallet.refetch(), runtime.refetch()]).then(() =>
                  setNotice("Saldo portfela i status Devnetu odświeżone."),
                )
              }
            >
              <RefreshCw size={22} />
            </CircleBtn>
          }
        />
        <Card>
          <Row
            icon={<Anchor size={24} />}
            label="Solana Devnet"
            value={runtime.data?.slot ? `slot ${runtime.data.slot}` : "UNKNOWN"}
            sub={runtime.data?.ok ? `RPC health: ${runtime.data.health ?? "?"}` : "RPC nie odpowiada — status UNKNOWN, nie PASS"}
            chip={runtime.data?.ok ? "WORKING" : "NOT WORKING"}
          />
          <Row
            icon={<KeyRound size={24} />}
            label="Portfel anchorujący"
            value={
              wallet.isPending
                ? "sprawdzam…"
                : w?.ok
                  ? `${w.balanceSol ?? 0} SOL`
                  : "UNKNOWN"
            }
            sub={w ? shortHash(w.address) : data.anchorWalletAddress}
            chip={anchorChip}
            last
          />
        </Card>
        <div className="pt-4">
          <Card>
            <div className="px-5 py-4">
              <p className="text-xs font-extrabold tracking-wide text-[var(--dim)] uppercase">
                Adres portfela (Devnet)
              </p>
              <div className="flex items-start gap-2 pt-1">
                <p className="mono min-w-0 flex-1 text-sm break-all">
                  {w?.address ?? data.anchorWalletAddress}
                </p>
                <button
                  type="button"
                  aria-label="Kopiuj adres portfela anchorującego"
                  onClick={() =>
                    void copyText(w?.address ?? data.anchorWalletAddress).then((ok) =>
                      setNotice(ok ? "Adres portfela skopiowany." : "Kopiowanie niedostępne."),
                    )
                  }
                  className="shrink-0 text-[var(--dim)]"
                >
                  <Copy size={18} />
                </button>
              </div>
              <p className="pt-3 text-sm leading-relaxed font-semibold text-[var(--dim)]">
                {w?.funded
                  ? "Portfel zasilony. Przycisk Anchor przy receipcie wysyła prawdziwą transakcję memo z hashem receiptu i Merkle rootem."
                  : w?.ok
                    ? "NOT FUNDED: saldo odczytane z RPC i jest za niskie — bez SOL nie ma transakcji i nie udajemy anchora. RPC faucet Devnetu jest zamknięty, więc zasil ten adres testowym SOL na faucet.solana.com (sieć Devnet), wróć tu, odśwież saldo i kliknij Anchor."
                    : "Saldo UNKNOWN: RPC Devnetu nie odpowiedziało, więc nie twierdzimy, że portfel jest pusty. Odśwież za chwilę; zasilanie ma sens dopiero po udanym odczycie salda 0."}
                {w && !w.ok && w.error ? ` Błąd RPC: ${w.error}` : ""}
              </p>
              <div className="flex flex-wrap gap-3 pt-4">
                <a
                  href="https://faucet.solana.com"
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Otwórz faucet Solana Devnet"
                  className="rounded-full px-5 py-3 font-extrabold text-[var(--on-accent)]"
                  style={{ background: "var(--accent)" }}
                >
                  faucet.solana.com
                </a>
                <button
                  type="button"
                  disabled={airdrop.isPending}
                  onClick={() => airdrop.mutate()}
                  className="rounded-full px-5 py-3 font-extrabold disabled:opacity-50"
                  style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
                >
                  {airdrop.isPending ? "Próbuję airdrop…" : "Spróbuj requestAirdrop"}
                </button>
              </div>
            </div>
          </Card>
        </div>
        {(anchor.isPending || airdrop.isPending) && (
          <div className="pt-4">
            <MascotActivityRow
              state="analyzing"
              activity={anchor.isPending ? "Kotwiczę na Devnecie…" : "Próbuję airdrop Devnet…"}
              detail="Solana Devnet · transakcja memo · potwierdzenie on-chain"
            />
          </div>
        )}
        <SectionLabel>Zakotwiczone on-chain ({anchoredList.length})</SectionLabel>
        {anchoredList.length === 0 ? (
          <Card>
            <p className="px-6 py-8 text-center font-bold text-[var(--dim)]">
              Zero anchorów on-chain. Pierwszy powstanie po zasileniu portfela i kliknięciu Anchor.
            </p>
          </Card>
        ) : (
          <Card>
            {anchoredList.map((r, i) => (
              <Row
                key={r.id}
                icon={<Anchor size={24} />}
                label={`#${r.id} ${r.title}`}
                sub={r.anchorTx ? `tx ${shortHash(r.anchorTx)}` : shortHash(r.receiptHash)}
                chip="WORKING"
                onClick={() => openReceipt(r.id)}
                last={i === anchoredList.length - 1}
              />
            ))}
          </Card>
        )}
        <SectionLabel>Do zakotwiczenia ({pendingList.length})</SectionLabel>
        {pendingList.length === 0 ? (
          <Card>
            <p className="px-6 py-8 text-center font-bold text-[var(--dim)]">
              {data.receipts.length === 0
                ? "Łańcuch pusty — zapieczętuj pierwszy receipt."
                : "Wszystkie receipti są już on-chain."}
            </p>
          </Card>
        ) : (
          <Card>
            {pendingList.map((r, i) => (
              <div
                key={r.id}
                className="flex items-center gap-3 px-5 py-4"
                style={i === pendingList.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}
              >
                <span className="flex w-8 shrink-0 justify-center">
                  <Receipt size={24} />
                </span>
                <button
                  type="button"
                  aria-label={`Otwórz receipt #${r.id} ${r.title}`}
                  onClick={() => openReceipt(r.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="block truncate text-[16px] font-extrabold">
                    #{r.id} {r.title}
                  </span>
                  <span className="block truncate text-sm font-semibold text-[var(--dim)]">
                    {r.anchorStatus === "queued" ? "w kolejce · " : ""}
                    Merkle root {shortHash(r.merkleRoot)}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Anchor receipt #${r.id} na Solana Devnet`}
                  disabled={anchor.isPending}
                  onClick={() => anchor.mutate(r.id)}
                  className="shrink-0 rounded-full px-4 py-2 font-extrabold text-[var(--on-accent)] disabled:opacity-50"
                  style={{ background: "var(--accent)" }}
                >
                  {anchor.isPending ? "…" : "Anchor"}
                </button>
              </div>
            ))}
          </Card>
        )}
      </>,
    );
  }

  if (view === "repo") {
    const r = repo.data;
    return shell(
      <>
        <BackHeader
          title="Repo"
          onBack={() => setView("home")}
          right={
            <CircleBtn
              label="Odśwież status repo z GitHub API"
              onClick={() =>
                void api
                  .repoStatus({ force: true })
                  .then((fresh) => {
                    queryClient.setQueryData(["repo"], fresh);
                    setNotice(
                      fresh.ok
                        ? "Status repo pobrany na żywo z GitHub API."
                        : `GitHub API: ${fresh.error ?? "UNKNOWN"}`,
                    );
                  })
                  .catch(fail)
              }
            >
              <RefreshCw size={22} />
            </CircleBtn>
          }
        />
        <p className="px-2 pb-5 font-semibold text-[var(--dim)]">
          HazEOskA/osa-proof na żywo z publicznego GitHub API, bez tokena.
          {r?.fetchedAt ? ` Pobrano ${fmtTime(r.fetchedAt)}.` : ""}
          {r?.rateRemaining != null ? ` Limit API: zostało ${r.rateRemaining}.` : ""}
        </p>
        {repo.isFetching && !repo.isPending && (
          <div className="pb-4">
            <MascotActivityRow
              state="thinking"
              activity="Analizuję repo…"
              detail="main · otwarte PR · runy CI z GitHub API"
            />
          </div>
        )}
        {repo.isPending ? (
          <Card>
            <div className="flex flex-col items-center px-6 py-10">
              <Mascot size={168} state="thinking" activity="Analizuję repo…" label="Maskotka agenta" />
              <div className="pt-3">
                <LoadingIndicator variant={settings.loadingIndicator} size={44} />
              </div>
              <p className="pt-3 font-bold text-[var(--dim)]">Czytam GitHub API…</p>
            </div>
          </Card>
        ) : !r?.ok ? (
          <Card>
            <div className="px-6 py-8 text-center">
              <p className="mono text-lg font-bold" style={{ color: "var(--broken)" }}>
                UNKNOWN
              </p>
              <p className="pt-2 font-semibold text-[var(--dim)]">
                {r?.error ?? "GitHub API nie odpowiada."} Bez dowodu nie pokazujemy statusu repo.
              </p>
            </div>
          </Card>
        ) : (
          <>
            {r.stale && (
              <p role="alert" className="px-2 pb-4 font-bold" style={{ color: "var(--soon)" }}>
                Dane z cache — odświeżenie padło: {r.error ?? "błąd GitHub API"}
              </p>
            )}
            <SectionLabel>Main</SectionLabel>
            <Card>
              <a
                href={r.mainUrl ?? PR74_URL}
                target="_blank"
                rel="noreferrer"
                aria-label="Otwórz ostatni commit maina na GitHubie"
                className="flex w-full items-center gap-3 px-5 py-4"
              >
                <span className="flex w-8 justify-center">
                  <GitBranch size={24} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="mono block truncate text-[16px] font-extrabold">
                    main {r.mainSha?.slice(0, 7) ?? "?"}
                  </span>
                  <span className="block truncate text-sm font-semibold text-[var(--dim)]">
                    {r.mainMessage ?? ""}
                    {r.mainDate ? ` · ${fmtTime(r.mainDate)}` : ""}
                  </span>
                </span>
                <Chip status="WORKING" />
                <ChevronRight size={20} className="shrink-0 text-[var(--dim)]" />
              </a>
              <Row
                icon={<BookOpen size={24} />}
                label="ARCHITECTURE.md / SECURITY.md"
                chip="WORKING"
                sub="na mainie po merge PR #74 (squash cdbd7812, 2026-12-19)"
              />
              <Row
                icon={<Lock size={24} />}
                label="Secret-scan CI"
                chip="NOT WORKING"
                sub="nie włączony dla każdego PR — SECURITY.md mówi to wprost; opcjonalny gitleaks workflow do dodania ręcznie"
                last
              />
            </Card>
            <SectionLabel>Otwarte PR-y ({r.pulls.length})</SectionLabel>
            {r.pulls.length === 0 ? (
              <Card>
                <p className="px-6 py-8 text-center font-bold text-[var(--dim)]">
                  Brak otwartych PR-ów według GitHub API.
                </p>
              </Card>
            ) : (
              <Card>
                {r.pulls.map((p, i) => (
                  <a
                    key={p.number}
                    href={p.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Otwórz PR #${p.number} na GitHubie`}
                    className="flex w-full items-center gap-2 px-4 py-3"
                    style={i === r.pulls.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}
                  >
                    <span className="flex w-6 shrink-0 justify-center">
                      <GitBranch size={20} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] leading-snug font-extrabold break-words">
                        #{p.number} {p.title}
                      </span>
                      <span className="block truncate text-sm font-semibold text-[var(--dim)]">
                        {p.draft ? "draft · " : ""}
                        {p.headRef} · {p.headSha.slice(0, 7)} · CI:{" "}
                        {p.ciStatus ?? "brak runa w ostatnich 10"}
                      </span>
                    </span>
                    <span
                      className="mono shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide"
                      style={{
                        color:
                          p.ciStatus === "success"
                            ? "var(--working)"
                            : p.ciStatus === "failure"
                              ? "var(--broken)"
                              : "var(--dim)",
                        border: `1px solid ${
                          p.ciStatus === "success"
                            ? "var(--working)"
                            : p.ciStatus === "failure"
                              ? "var(--broken)"
                              : "var(--border)"
                        }`,
                      }}
                    >
                      {p.draft ? "DRAFT" : (p.ciStatus ?? "CI ?").toUpperCase()}
                    </span>
                  </a>
                ))}
              </Card>
            )}
            <SectionLabel>Ostatnie workflow runy</SectionLabel>
            {r.runs.length === 0 ? (
              <Card>
                <p className="px-6 py-8 text-center font-bold text-[var(--dim)]">
                  GitHub API nie zwróciło runów.
                </p>
              </Card>
            ) : (
              <Card>
                {r.runs.map((run, i) => (
                  <a
                    key={run.id}
                    href={run.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Otwórz workflow run ${run.name} na GitHubie`}
                    className="flex w-full items-center gap-2 px-4 py-3"
                    style={i === r.runs.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}
                  >
                    <span
                      className="flex w-8 shrink-0 justify-center"
                      style={{
                        color:
                          run.conclusion === "success"
                            ? "var(--working)"
                            : run.conclusion === "failure"
                              ? "var(--broken)"
                              : "var(--dim)",
                      }}
                    >
                      {run.conclusion === "success" ? <Check size={24} /> : <Activity size={24} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[16px] font-extrabold">{run.name}</span>
                      <span className="block truncate text-sm font-semibold text-[var(--dim)]">
                        {run.branch} · {run.headSha.slice(0, 7)} · {fmtTime(run.createdAt)}
                      </span>
                    </span>
                    <span className="mono shrink-0 text-xs font-bold text-[var(--dim)]">
                      {(run.conclusion ?? run.status).toUpperCase()}
                    </span>
                    <ChevronRight size={20} className="shrink-0 text-[var(--dim)]" />
                  </a>
                ))}
              </Card>
            )}
          </>
        )}
      </>,
    );
  }

  if (view === "runtime") {
    return shell(
      <>
        <BackHeader
          title="Runtime"
          onBack={() => setView("home")}
          right={
            <CircleBtn
              label="Odśwież status Devnetu"
              onClick={() => void runtime.refetch().then(() => setNotice("Status Devnetu odświeżony."))}
            >
              <RefreshCw size={22} />
            </CircleBtn>
          }
        />
        <SectionLabel>Łańcuch dowodowy</SectionLabel>
        <Card>
          <Row
            icon={<ShieldCheck size={24} />}
            label="Integralność"
            value={chain.integrity ? "PASS" : `FAIL przy #${chain.brokenAt ?? "?"}`}
            chip={chain.integrity ? "WORKING" : "NOT WORKING"}
            sub={`${chain.count} receiptów, przeliczone hashe, ogniwa i podpisy`}
          />
          <Row icon={<Hash size={24} />} label="Head" value={shortHash(chain.headHash)} />
          <Row icon={<Layers size={24} />} label="Merkle root" value={shortHash(chain.merkleRoot)} />
          <Row
            icon={<Fingerprint size={24} />}
            label="Klucz Ed25519"
            value={data.keyFingerprint}
            sub="prywatny wyłącznie server-side"
            last
          />
        </Card>
        <SectionLabel>Solana Devnet</SectionLabel>
        <Card>
          <Row
            icon={<Activity size={24} />}
            label="RPC getHealth / getSlot"
            value={
              runtime.isPending
                ? "sprawdzam…"
                : runtime.data?.ok
                  ? `${runtime.data.health ?? "?"} · slot ${runtime.data.slot ?? "?"}`
                  : "UNKNOWN"
            }
            sub={
              runtime.data
                ? `sprawdzono ${fmtTime(runtime.data.checkedAt)}${runtime.data.error ? ` · ${runtime.data.error}` : ""}`
                : "api.devnet.solana.com"
            }
            chip={runtime.data?.ok ? "WORKING" : "NOT WORKING"}
            last
          />
        </Card>
        <SectionLabel>Repo HazEOskA/osa-proof · GitHub API na żywo</SectionLabel>
        <Card>
          <Row
            icon={<GitBranch size={24} />}
            label={
              repo.data?.ok
                ? `Main ${repo.data.mainSha?.slice(0, 7) ?? "?"} · ${repo.data.pulls.length} otwartych PR`
                : "Status repo UNKNOWN"
            }
            value={repo.data?.fetchedAt ? fmtTime(repo.data.fetchedAt) : undefined}
            sub={
              repo.data?.ok
                ? (repo.data.mainMessage ?? "ostatni commit maina")
                : (repo.data?.error ?? "GitHub API nie odpowiada")
            }
            chip={repo.data?.ok ? "WORKING" : "NOT WORKING"}
            onClick={() => setView("repo")}
          />
          <Row
            icon={<Anchor size={24} />}
            label="Portfel anchorujący Devnet"
            value={wallet.data?.ok ? `${wallet.data.balanceSol ?? 0} SOL` : "UNKNOWN"}
            sub={shortHash(wallet.data?.address ?? data.anchorWalletAddress)}
            chip={anchorChip}
            onClick={() => setView("anchors")}
            last
          />
        </Card>
      </>,
    );
  }

  if (view === "gate") {
    return shell(
      <>
        <BackHeader title="Bramka funkcji" onBack={() => setView("home")} />
        <p className="px-2 pb-5 font-semibold text-[var(--dim)]">
          Audyt READ_ONLY jak z łatki: funkcja → dowód → status. Bez dowodu nie ma działającego UI, jest jasne
          oznaczenie z przyczyną.
        </p>
        <Card>
          {GATE_ROWS.map((base, i) => {
            const g =
              base.name === "Wysyłka anchora on-chain"
                ? {
                    ...base,
                    status: anchorChip,
                    proof:
                      data.anchoredAnchors > 0
                        ? `${data.anchoredAnchors} receiptów zakotwiczonych transakcją memo na Devnecie, sygnatury przy receiptach, weryfikacja sprawdza tx on-chain`
                        : wallet.data?.funded
                          ? `portfel ${shortHash(wallet.data.address)} zasilony (${wallet.data.balanceSol ?? "?"} SOL) — przycisk Anchor wysyła transakcję memo z hashem receiptu`
                          : `kod transakcji memo gotowy i zweryfikowany symulacją RPC, ale portfel ${shortHash(wallet.data?.address ?? data.anchorWalletAddress)} ma ${wallet.data?.balanceSol ?? 0} SOL; RPC faucet zamknięty, zasil na faucet.solana.com`,
                  }
                : base.name === "Repo HazEOskA/osa-proof na żywo"
                  ? {
                      ...base,
                      status: (repo.data?.ok ? "WORKING" : "UNKNOWN") as Status,
                      proof: repo.data?.ok
                        ? `main ${repo.data.mainSha?.slice(0, 7) ?? "?"}, ${repo.data.pulls.length} otwartych PR, pobrano ${repo.data.fetchedAt ? fmtTime(repo.data.fetchedAt) : "?"} z GitHub API; cache 5 min${repo.data.stale ? ", dane stale po błędzie odświeżenia" : ""}`
                        : `UNKNOWN: ${repo.data?.error ?? "GitHub API nie odpowiada"}; bez dowodu nie twierdzimy, że repo działa`,
                    }
                  : base.name === "Połączenie własnego agenta"
                    ? {
                        ...base,
                        name: `Połączenie własnego agenta (${connectionShortLabel(settings.agentConnection)})`,
                        status: agentStatusLabel(settings.agentStatus) as Status,
                        proof:
                          settings.agentStatus === "unverified"
                            ? `agent ${settings.agentName}: ${connectionLabel(settings.agentConnection)}; brak testu połączenia — bez dowodu status to NIEZWERYFIKOWANY, nie WORKING. Settings → Agent → Test połączenia`
                            : `agent ${settings.agentName}: ${settings.agentStatusDetail || connectionLabel(settings.agentConnection)}${settings.agentStatusCheckedAt ? ` Sprawdzono ${fmtTime(settings.agentStatusCheckedAt)}.` : ""}`,
                      }
                    : base.name === "Model-mesh / fleet"
                        ? {
                            ...base,
                            status: (data.fleet.agents.some((a) => a.status === "working")
                              ? "WORKING"
                              : data.fleet.agents.some((a) => a.status === "fail")
                                ? "FAIL"
                                : "NIEZWERYFIKOWANY") as Status,
                            proof: `agentów ${data.fleet.agents.length} (${data.fleet.agents.map((a) => `${a.name}: ${agentStatusLabel(a.status)}`).join("; ")}), aktywny ${settings.agentName}; aktywny wybierany w czacie, każdy wątek przypisany do agenta, receipt zapisuje agenta-autora. Settings → Fleet`,
                          }
                        : base.name === "MCP (NeurOSA)"
                          ? {
                              ...base,
                              status: mcpStatusLabel(data.mcp.status) as Status,
                              proof:
                                data.mcp.status === "unconnected"
                                  ? `NIEPODPIĘTY: brak URL serwera MCP. Settings → MCP: wpisz URL Streamable HTTP i zrób test initialize + tools/list; bez URL-a nie udajemy narzędzi. ${N8_SHORT}`
                                  : `${data.mcp.detail || "brak testu połączenia"}${data.mcp.checkedAt ? ` Sprawdzono ${fmtTime(data.mcp.checkedAt)}.` : ""} Narzędzi: ${data.mcp.tools.length}. Agent widzi listę narzędzi w kontekście, tools/call tylko gate'em człowieka w panelu Narzędzia MCP, wynik do zapieczętowania jako receipt. ${N8_SHORT}`,
                            }
                          : base.name === "Plugins"
                            ? {
                                ...base,
                                status: agentStatusLabel(data.plugins.status) as Status,
                                proof: `manifest: ${data.plugins.items.length} pluginów, włączonych ${data.plugins.enabledCount}; log dostaw ${data.plugins.okDeliveries}/${data.plugins.totalDeliveries} udanych (status HTTP + czas). Zdarzenia receipt.sealed / receipt.anchored / verification.done wysyła serwer; WORKING po pierwszej udanej dostawie/teście. Settings → Plugins`,
                              }
                            : base.name === "Push notifications"
                              ? {
                                  ...base,
                                  status: agentStatusLabel(data.notifications.status) as Status,
                                  proof: `${data.notifications.detail} Inbox: ${data.notifications.unread} nieprzeczytanych z ${data.notifications.total}, log dostaw ${data.notifications.okDeliveries}/${data.notifications.totalDeliveries} udanych; kanał zewnętrzny: ${data.notifications.channelKind === "none" ? "niepodpięty — działa tylko inbox" : data.notifications.channelKind}; zdarzenia: ${data.notifications.events.join(", ")}. Settings → Notifications`,
                                }
                              : base.name === "Self-Hosted Instances"
                                ? {
                                    ...base,
                                    status: agentStatusLabel(data.selfHost.status) as Status,
                                    proof: `${data.selfHost.detail} Receiptów ${data.selfHost.receipts}, Merkle root ${shortHash(data.selfHost.merkleRoot)}, fingerprint klucza ${data.selfHost.keyFingerprint}. Eksport/import bez sekretów i instrukcja docker-compose/env w Settings → Self-Hosted; runtime na AWS to osobna instancja użytkownika, nie deploy z tej przestrzeni`,
                                  }
                                : base.name === "Czat z agentem"
                      ? {
                          ...base,
                          name: `Czat z agentem ${settings.agentName}`,
                          proof: `${connectionLabel(settings.agentConnection)}; kontekst łańcucha z pełnymi hashami, repo z GitHub API i saldo portfela Devnet wstrzykiwane server-side; odpowiedź pieczętujesz jako receipt gate'em człowieka, agent nie wykonuje mutacji`,
                        }
                      : base;
            return (
            <Row
              key={g.name}
              icon={
                g.status === "WORKING" ? (
                  <span style={{ color: "var(--working)" }}>
                    <Check size={24} />
                  </span>
                ) : g.status === "SOON" || g.status === "GATED" || g.status === "NOT FUNDED" || g.status === "UNKNOWN" || g.status === "NIEZWERYFIKOWANY" || g.status === "NIEPODPIĘTY" ? (
                  <span style={{ color: "var(--soon)" }}>
                    <Anchor size={24} />
                  </span>
                ) : (
                  <span style={{ color: "var(--broken)" }}>
                    <X size={24} />
                  </span>
                )
              }
              label={g.name}
              sub={g.proof}
              chip={g.status}
              wrapSub
              last={i === GATE_ROWS.length - 1}
            />
            );
          })}
        </Card>
      </>,
    );
  }

  if (view === "layers") {
    return shell(
      <>
        <BackHeader title="Warstwy kanonu" onBack={() => setView("agent")} />
        <p className="px-2 pb-5 font-semibold text-[var(--dim)]">
          Mapa z PR #74: HazEOskA/osa-proof to kanoniczne monorepo. Satelity (Truman, crypto, content, Company OS)
          zostają poza kanonem i gadają przez API.
        </p>
        <Card>
          {LAYERS.map((base, i) => {
            const l =
              base.name === "memory (NeurOSA + MCP)"
                ? { ...base, status: mcpStatusLabel(data.mcp.status) as Status }
                : base.name === "authority / model-mesh / fleet"
                  ? {
                      ...base,
                      status: (data.fleet.agents.some((a) => a.status === "working")
                        ? "WORKING"
                        : data.fleet.agents.some((a) => a.status === "fail")
                          ? "FAIL"
                          : "NIEZWERYFIKOWANY") as Status,
                    }
                  : base;
            return (
              <Row
                key={l.name}
                icon={<Layers size={24} />}
                label={l.name}
                sub={l.role}
                chip={l.status}
                onClick={
                  l.name === "memory (NeurOSA + MCP)"
                    ? () => setView("mcp")
                    : l.name === "authority / model-mesh / fleet"
                      ? () => setView("fleet")
                      : undefined
                }
                last={i === LAYERS.length - 1}
              />
            );
          })}
        </Card>
        <SectionLabel>Przepływ dowodu</SectionLabel>
        <Card>
          {[
            "Agent / intent",
            "Gate: człowiek zatwierdza mutację",
            "Runtime: wykonanie w sandboxie",
            "Receipt: hash wejścia i wyjścia, podpis Ed25519",
            "Merkle root łańcucha receiptów",
            "Anchor: Solana Devnet",
            "Verifier: sprawdzenie bez payloadu",
          ].map((step, i, arr) => (
            <Row
              key={step}
              icon={<span className="mono font-bold text-[var(--dim)]">{i + 1}</span>}
              label={step}
              chip={i === 5 ? anchorChip : "WORKING"}
              last={i === arr.length - 1}
            />
          ))}
        </Card>
      </>,
    );
  }

  if (view === "code") {
    // Frontend Code jak ze screenshotów Osy (Simple/Dev, Commits/Issues/
    // Pull Requests, szuflada Tasks/Repos, Sign in), wpasowany w OSA
    // Proof: publiczne repo bez logowania, prywatne OAuth GATED, limit
    // API = UNKNOWN/stale, zadania w kolejce z gate'em człowieka,
    // kwalifikacja N8 i merge tylko człowiek. Kategoria Code w dolnym
    // pasku (Czat/CLI Agent/Code/Guardian) bez zmian.
    return shell(
      <>
      <div className="pb-3">
        <CodeSpaceEntryButton onOpen={() => setView("codespace")} />
      </div>
      <CodeScreen
        chain={chain}
        unread={data.notifications.unread}
        agentName={settings.agentName}
        repoStatus={repo.data}
        runtimeOk={runtime.isPending ? null : (runtime.data?.ok ?? false)}
        go={(v) => setView(v as View)}
        notice={setNotice}
        sealDraft={(draft) => {
          setForm({ title: draft.title, intent: draft.intent, payloadText: draft.payloadText, gate: false });
          setFormError("");
          setNotice("Draft receiptu z sekcji Code gotowy. Pieczęć dalej wymaga Twojego gate człowieka.");
          setView("create");
        }}
      />
      </>,
      true,
    );
  }

  if (view === "codespace") {
    // Etap C: Mini IDE — telefon klientem workera (Docker poza APK),
    // bez workera zakładki wykonawcze BLOCKED, Proof Center z embedded.
    return shell(
      <CodeSpaceScreen
        chain={chain}
        receipts={data.receipts}
        agentName={settings.agentName}
        go={(v) => setView(v as View)}
        notice={setNotice}
        onBack={() => setView("code")}
        sealDraft={(draft) => {
          setForm({ title: draft.title, intent: draft.intent, payloadText: draft.payloadText, gate: false });
          setFormError("");
          setNotice("Draft receiptu z CodeSpace gotowy. Pieczęć dalej wymaga Twojego gate człowieka.");
          setView("create");
        }}
      />,
      true,
    );
  }

  if (view === "guardianTab") {
    // Czwarty kafelek = Guardian: okienko samouczka/czatu nad nawigacją
    // (embedded panel) + kafelki modułów w stylu ekranu startowego.
    // Karczma zamiast Codex. Każdy kafelek = prawdziwy moduł.
    const tileIcons: Record<string, ReactNode> = {
      space: <LayoutGrid size={26} />, projects: <Folder size={26} />,
      scheduled: <CalendarClock size={26} />, tavern: <Beer size={26} />,
      plugins: <Puzzle size={26} />, customize: <SlidersHorizontal size={26} />,
      sites: <Globe size={26} />, artifacts: <Archive size={26} />, images: <Image size={26} />,
    };
    return shell(
      <>
        <div className="relative overflow-hidden rounded-3xl" style={{ border: "1px solid var(--border)" }}>
          <img src={muralGuardian} alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover" style={{ opacity: 0.32 }} />
          <div className="relative px-5 py-5" style={{ background: "linear-gradient(180deg, rgba(5,5,20,.55), rgba(5,5,20,.92))" }}>
            <h1 className="text-[28px] font-extrabold tracking-wide text-white">Guardian</h1>
            <p className="pt-1 font-semibold text-white/85">
              Twój agent naszego systemu: uczy, prowadzi, wykonuje za Human Gate i dowodzi receiptem.
              Czat chmurowy działa po podpięciu agenta — bez niego uczciwe BLOCKED, nie wydmuszka.
            </p>
            <button type="button" onClick={() => setView("chat")}
              className="mt-4 rounded-full px-5 py-3 font-extrabold text-white"
              style={{ background: "#e11d2e", minHeight: 48 }}>
              Czat z agentem
            </button>
          </div>
        </div>
        <div className="pt-4">
          <Guardian view={view} embedded onNavigate={(v) => setView(v as View)} chainIntegrity={data.chain.integrity} />
        </div>
        <h2 className="pt-7 pb-1 text-[20px] font-extrabold">Moduły</h2>
        <p className="pb-3 font-semibold text-[var(--dim)]">Przytrzymaj, aby przypiąć — kafelek otwiera prawdziwy moduł.</p>
        <div className="grid grid-cols-2 gap-3">
          {GUARDIAN_TILES.map((tile) => (
            <button key={tile.id} type="button" data-guardian-target={`tile-${tile.id}`}
              aria-label={`${tile.label} — ${tile.sub}, status ${tile.status}`}
              onClick={() => setView(tile.view as View)}
              className="flex min-h-32 flex-col items-start justify-between rounded-3xl p-4 text-left"
              style={{ background: "var(--surface-2)", border: tile.id === "tavern" ? "1px solid #e11d2e" : "1px solid var(--border)" }}>
              <span className="flex w-full items-start justify-between">
                <span className="text-[17px] font-extrabold">{tile.label}</span>
                <Chip status={tile.status} />
              </span>
              <span className="pt-2 text-[13px] font-semibold text-[var(--dim)]">{tile.sub}</span>
              <span className="pt-3" aria-hidden>{tileIcons[tile.id]}</span>
            </button>
          ))}
        </div>
      </>,
    );
  }

  if (view === "docs") {
    return shell(<DocsScreen onBack={() => setView("home")} />, true);
  }

  if (view === "networkgate") {
    return shell(<NetworkGateScreen onBack={() => setView("home")} />);
  }

  if (view === "skills") {
    return shell(<SkillsScreen onBack={() => setView("home")} />, true);
  }

  if (view === "widgets") {
    return shell(<WidgetsScreen onBack={() => setView("home")} />, true);
  }

  if (view === "globalsettings") {
    return shell(<GlobalSettingsScreen onBack={() => setView("home")} />, true);
  }

  if (view === "agentprofile") {
    return shell(
      <AgentProfileScreen
        data={data}
        agentId={profileAgentId}
        onBack={() => setView("home")}
        go={(v) => setView(v as View)}
        openReceipt={(id) => openReceipt(id)}
      />,
      true,
    );
  }

  if (view === "framework") {
    return shell(
      <FrameworkScreen
        settings={settings}
        onBack={() => setView("home")}
        onSettingsChange={(patch) => saveSettings.mutate(patch)}
      />,
    );
  }

  if (view === "ideas") {
    return shell(<IdeasScreen onBack={() => setView("home")} goFeed={() => setView("feed")} />);
  }

  if (view === "garage") {
    return shell(<AgentGarageScreen onBack={() => setView("home")} />);
  }

  if (view === "sandbox") {
    return shell(<SandboxScreen onBack={() => setView("home")} onOpenChat={() => setView("chat")} />);
  }

  if (view === "content") {
    return shell(<ContentAddonsScreen onBack={() => setView("home")} />, true);
  }

  if (view === "idesdk") {
    return shell(<IdeSdkScreen onBack={() => setView("home")} />, true);
  }

  if (view === "testhub") {
    return shell(<TestHubScreen onBack={() => setView("home")} />, true);
  }

  if (view === "connect") {
    return shell(<ConnectGateScreen onBack={() => setView("home")} onOpenSandbox={() => setView("sandbox")} onOpenChat={() => setView("chat")} />);
  }

  if (view === "feed") {
    return shell(
      <FeedScreen
        onBack={() => setView("home")}
        openReceipt={(id) => openReceipt(id)}
        goIdeas={() => setView("ideas")}
      />,
    );
  }

  // soon / not working detail
  return shell(
    <>
      <BackHeader title={soon.title} onBack={() => setView("home")} />
      <div className="flex flex-col items-center pt-12 pb-8">
        <Mascot
          size={196}
          state={soon.status === "SOON" ? "idle" : "error"}
          interactive
          label={`Maskotka agenta ${settings.agentName}`}
        />
        <div className="pt-6">
          <Chip status={soon.status} />
        </div>
      </div>
      <Card>
        <p className="px-6 py-6 text-[17px] leading-relaxed font-semibold">{soon.reason}</p>
      </Card>
      <button
        type="button"
        onClick={() => setView("gate")}
        className="mt-6 w-full rounded-full py-4 text-lg font-extrabold"
        style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
      >
        Zobacz całą bramkę funkcji
      </button>
    </>,
  );
}
