// Sekcja Code — frontend w stylu screenshotów Osy (19.12.2026: czarny
// top bar OSA Simple/Dev, GitHub stars, menu profilu, zakładki
// Commits/Issues/Pull Requests, karty commitów z sha chipem, szuflada
// Tasks/Repos, modal Sign in), ale wpasowany w OSA Proof: dane na żywo
// z publicznego GitHub API bez logowania, repo prywatne = OAuth GATED,
// limit API = UNKNOWN/stale, zadania w prawdziwej kolejce tej
// przestrzeni (wykonawca niepodpięty, status tylko gate'em człowieka),
// commit/zadanie do zapieczętowania jako receipt, merge tylko człowiek.

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertCircle,
  Bot,
  Calendar,
  Check,
  ChevronRight,
  Cloud,
  Copy,
  GitBranch,
  GitFork,
  Github,
  KeyRound,
  Layers,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  MoreVertical,
  Network,
  Plus,
  Puzzle,
  Receipt,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Terminal,
  Trash2,
  Triangle,
  User,
  Wrench,
  X,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();
import { N8 } from "./n8";
import { GlobalSettingsPanel } from "./Integrations";
import mascotIdle from "./assets/mascot-idle.jpg";

type Hub = ApiResponse<typeof api, "codeHub">;
type RepoStatus = ApiResponse<typeof api, "repoStatus">;
type CodeTask = ApiResponse<typeof api, "listCodeTasks">["tasks"][number];

export const CODE_MODELS = [
  "OSA Auto",
  "Auto",
  "Cloud",
  "opencode",
  "DeepSeek Chat · coding",
  "DeepSeek Reasoner · coding",
  "Gemini 3 Pro Preview",
  "nvidia/nemotron-3.5-lightning-free",
] as const;
type CodeModel = (typeof CODE_MODELS)[number];

export const CODE_HARNESSES = ["OSA Auto", "opencode", "DeepSeek Harness", "Cloud", "Auto"] as const;
type CodeHarness = (typeof CODE_HARNESSES)[number];

// Migawka ze screenshotów Osy (inna aplikacja na Vercelu, zalogowana
// sesja GitHub). Pokazywana wyłącznie jako migawka: repo prywatnych nie
// da się tu odczytać bez OAuth/tokenu server-side, a zadania z tamtej
// aplikacji nie są kolejką tej przestrzeni.
const PRIVATE_REPOS_SNAPSHOT = [
  "HazEOskA/neurora-session-…",
  "HazEOskA/Osa-old-friends-…",
  "HazEOskA/Dyrektor-AI",
  "HazEOskA/vercel-agent95",
  "HazEOskA/osa-claw",
  "HazEOskA/hydra-labs",
  "HazEOskA/Proof-testing-ui",
  "HazEOskA/osa-platform-…",
  "HazEOskA/ProdTrack",
];
const PUBLIC_REPOS_SNAPSHOT = [
  "HazEOskA/osa-proof",
  "HazEOskA/boxfork",
  "HazEOskA/gear",
  "HazEOskA/minijail",
  "HazEOskA/free-video-ai-generator-OSA",
  "HazEOskA/ARTEX",
  "HazEOskA/HazEOskA",
];
const TASKS_SNAPSHOT: { title: string; repo: string; model: string; failed?: boolean }[] = [
  { title: "test", repo: "HazEOskA/test", model: "nvidia/nemotron-3.5-lightning-free" },
  {
    title: "Wykonaj audyt READ_ONLY mojego konta A…",
    repo: "HazEOskA/test",
    model: "nvidia/nemotron-3.5-lightning-free",
  },
  {
    title: "Dokoncz generator cv ma byc premium p…",
    repo: "HazEOskA/generator-cv",
    model: "nvidia/nemotron-3.5-lightning-free",
    failed: true,
  },
  { title: "stary preview pokazowej stronki wyrzuc i zo…", repo: "HazEOskA/IFB-AI-LAB", model: "Auto" },
  {
    title: "Polacz to w jeden przepływ jeden produkt",
    repo: "HazEOskA/neurosa-human-brain",
    model: "Gemini 3 Pro Preview",
    failed: true,
  },
  { title: "Polacz to w jeden przepływ jeden produkt", repo: "HazEOskA/neurosa-human-brain", model: "Auto" },
  {
    title: "Polacz to w jeden przepływ jeden produkt",
    repo: "HazEOskA/neurosa-human-brain",
    model: "Auto",
    failed: true,
  },
  {
    title: "Polacz to w jeden przepływ jeden produkt",
    repo: "HazEOskA/neurosa-human-brain",
    model: "Auto",
    failed: true,
  },
  {
    title: "Polacz to w jeden przepływ jeden produkt",
    repo: "HazEOskA/mafia-ai-studio",
    model: "nvidia/nemotron-3.5-lightning-free",
    failed: true,
  },
  {
    title: "Polacz to w jeden przepływ jeden produkt",
    repo: "HazEOskA/neurosa-human-brain",
    model: "nvidia/nemotron-3.5-lightning-free",
    failed: true,
  },
];

const BLUE = "#6ea8ff";
const cardStyle = {
  background: "color-mix(in srgb, var(--surface) 72%, black)",
  border: "1px solid var(--border)",
} as const;

function fmtStars(n: number | null | undefined): string {
  if (n == null) return "—";
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(n);
}

function relTime(iso: string | null): string {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "";
  const diff = Date.now() - t;
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "przed chwilą";
  if (min < 60) return `${min} min temu`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} godz. temu`;
  const d = Math.floor(h / 24);
  if (d === 1) return "1 dzień temu";
  if (d < 30) return `${d} dni temu`;
  return new Date(iso).toLocaleDateString("pl-PL", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function fmtDateTime(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function Avatar({ login, size = 52 }: { login: string; size?: number }) {
  if (login === "HazEOskA") {
    return (
      <img
        src={mascotIdle}
        alt="Awatar HazEOskA — postać OSA w kapturze"
        width={size}
        height={size}
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size, border: "1px solid var(--border)" }}
      />
    );
  }
  const initials = (login || "?").slice(0, 2).toUpperCase();
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full font-black"
      style={{
        width: size,
        height: size,
        background: "var(--surface-2)",
        border: "1px solid var(--border)",
        fontSize: Math.max(12, size * 0.34),
      }}
    >
      {initials}
    </span>
  );
}

function StatusChip({ label, tone }: { label: string; tone: "ok" | "warn" | "bad" | "dim" }) {
  const color =
    tone === "ok" ? "var(--working)" : tone === "warn" ? "var(--soon)" : tone === "bad" ? "var(--broken)" : "var(--dim)";
  return (
    <span
      className="mono shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide"
      style={{ color, border: `1px solid ${color}` }}
    >
      {label}
    </span>
  );
}

export type CodeScreenProps = {
  chain: { count: number; integrity: boolean; merkleRoot: string; headHash: string };
  unread: number;
  agentName: string;
  repoStatus: RepoStatus | undefined;
  runtimeOk: boolean | null;
  go: (view: string) => void;
  notice: (msg: string) => void;
  sealDraft: (draft: { title: string; intent: string; payloadText: string }) => void;
};

export function CodeScreen(props: CodeScreenProps) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"simple" | "dev">(() =>
    typeof window !== "undefined" && window.localStorage.getItem("osa-code-mode") === "dev"
      ? "dev"
      : "simple",
  );
  const [repo, setRepo] = useState<string>(() => {
    const saved =
      typeof window !== "undefined" ? window.localStorage.getItem("osa-code-repo") : null;
    return saved && /^HazEOskA\/[A-Za-z0-9_.-]{1,100}$/.test(saved) ? saved : "HazEOskA/osa-proof";
  });
  const [tab, setTab] = useState<"commits" | "issues" | "pulls">("commits");
  const [drawer, setDrawer] = useState<null | "tasks" | "repos">(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [signInRepo, setSignInRepo] = useState<string | null>(null);
  const [kebabSha, setKebabSha] = useState<string | null>(null);
  const [repoSearch, setRepoSearch] = useState("");
  const [addRepo, setAddRepo] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskModel, setTaskModel] = useState<CodeModel>("OSA Auto");
  const [taskHarness, setTaskHarness] = useState<CodeHarness>("OSA Auto");
  const [taskModelTouched, setTaskModelTouched] = useState(false);
  const [taskHarnessTouched, setTaskHarnessTouched] = useState(false);
  const [taskError, setTaskError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    window.localStorage.setItem("osa-code-mode", mode);
  }, [mode]);
  useEffect(() => {
    window.localStorage.setItem("osa-code-repo", repo);
  }, [repo]);

  const hub = useQuery({
    queryKey: ["codeHub", repo],
    queryFn: () => api.codeHub({ repo }),
    staleTime: 5 * 60_000,
  });
  const repos = useQuery({
    queryKey: ["codeRepos"],
    queryFn: () => api.codeRepos({}),
    staleTime: 30 * 60_000,
    enabled: drawer !== null,
  });
  const tasks = useQuery({
    queryKey: ["codeTasks"],
    queryFn: () => api.listCodeTasks({}),
  });
  // 3 ustawienia globalne z backendu: domyślny model/harness zadania
  // i listy tras pickera po wyłączeniach z biblioteki integracji.
  const codeGlobals = useQuery({
    queryKey: ["codeGlobals"],
    queryFn: () => api.getCodeGlobals({}),
  });
  useEffect(() => {
    const g = codeGlobals.data?.globals;
    if (!g) return;
    if (!taskModelTouched) setTaskModel(g.model as CodeModel);
    if (!taskHarnessTouched) setTaskHarness(g.harness as CodeHarness);
  }, [codeGlobals.data, taskModelTouched, taskHarnessTouched]);

  const invalidateTasks = () => void queryClient.invalidateQueries({ queryKey: ["codeTasks"] });
  const fail = (e: unknown) =>
    props.notice(e instanceof Error ? e.message : "Nie udało się. Spróbuj jeszcze raz.");

  const createTask = useMutation({
    mutationFn: () =>
      api.createCodeTask({ title: taskTitle.trim(), repo, model: taskModel, harness: taskHarness }),
    onSuccess: ({ task }) => {
      setTaskTitle("");
      setTaskError("");
      props.notice(
        `Zadanie #${task.id} w kolejce Code (${task.repo}, model ${task.model}, harness ${task.harness || "OSA Auto"}). Wykonawca niepodpięty — status zmienia tylko Twój gate.`,
      );
    },
    onError: fail,
    onSettled: invalidateTasks,
  });
  const setTaskStatus = useMutation({
    mutationFn: (args: { id: number; status: "queued" | "blocked" | "done" }) =>
      api.updateCodeTaskStatus(args),
    onSuccess: ({ task }) =>
      props.notice(`Zadanie #${task.id}: status ${task.status} — ustawiony ręką człowieka.`),
    onError: fail,
    onSettled: invalidateTasks,
  });
  const deleteTask = useMutation({
    mutationFn: (id: number) => api.deleteCodeTask({ id }),
    onSuccess: () => props.notice("Zadanie usunięte z kolejki Code."),
    onError: fail,
    onSettled: invalidateTasks,
  });
  const clearDone = useMutation({
    mutationFn: () => api.clearDoneCodeTasks({}),
    onSuccess: ({ removed }) =>
      props.notice(
        removed ? `Usunięto zakończone zadania: ${removed}.` : "Brak zakończonych zadań do usunięcia.",
      ),
    onError: fail,
    onSettled: invalidateTasks,
  });

  const h: Hub | undefined = hub.data;
  const taskList = tasks.data?.tasks ?? [];
  const tasksByRepo = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of taskList) map.set(t.repo, (map.get(t.repo) ?? 0) + 1);
    return map;
  }, [taskList]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      const fresh = await api.codeHub({ repo, force: true });
      queryClient.setQueryData(["codeHub", repo], fresh);
      props.notice(
        fresh.ok
          ? `${repo} pobrane na żywo z GitHub API (bez logowania).`
          : fresh.partial
            ? `GitHub API: ${fresh.error ?? "UNKNOWN"} — pokazuję częściowe dane z cache, reszta UNKNOWN.`
            : `GitHub API: ${fresh.error ?? "UNKNOWN"} — status UNKNOWN, nie PASS.`,
      );
    } catch (e) {
      fail(e);
    } finally {
      setRefreshing(false);
    }
  };

  const selectRepo = (fullName: string) => {
    setRepo(fullName);
    setDrawer(null);
    setTab("commits");
    setKebabSha(null);
  };

  const submitTask = () => {
    if (!taskTitle.trim()) {
      setTaskError("Wpisz tytuł zadania — co ma zostać zrobione w tym repo.");
      return;
    }
    createTask.mutate();
  };

  const sealCommit = (c: Hub["commits"][number]) => {
    props.sealDraft({
      title: `Commit ${c.sha.slice(0, 7)} · ${repo}`,
      intent: `Dowód commita z GitHub API dla ${repo} (sekcja Code)`,
      payloadText: JSON.stringify(
        { repo, sha: c.sha, message: c.message, author: c.authorLogin, date: c.date, url: c.url },
        null,
        2,
      ),
    });
  };
  const sealTask = (t: CodeTask) => {
    props.sealDraft({
      title: `Zadanie Code #${t.id} · ${t.repo}`,
      intent: t.title,
      payloadText: JSON.stringify(
        { taskId: t.id, title: t.title, repo: t.repo, model: t.model, harness: t.harness, status: t.status },
        null,
        2,
      ),
    });
  };

  const ciForPull = (number: number): string | null => {
    if (repo !== "HazEOskA/osa-proof") return null;
    return props.repoStatus?.pulls.find((p) => p.number === number)?.ciStatus ?? null;
  };

  const repoShort = repo.replace("HazEOskA/", "");
  const unknown = !hub.isPending && (!h || !h.ok);

  return (
    <div className="relative mx-auto w-full max-w-3xl">
      {/* Top bar jak ze screena: drawer, licznik, OSA + repo, Simple/Dev,
          gwiazdki GitHub, deploy, awatar z menu profilu. */}
      <div className="flex items-center gap-1.5 pt-2 min-[480px]:gap-2">
        <button
          type="button"
          aria-label="Otwórz szufladę Tasks i Repos"
          onClick={() => setDrawer("tasks")}
          className="flex h-11 w-9 shrink-0 items-center justify-center rounded-xl min-[480px]:w-10"
        >
          <Menu size={24} />
        </button>
        <button
          type="button"
          aria-label={`Powiadomienia, nieprzeczytanych ${props.unread}`}
          onClick={() => props.go("notifications")}
          className="flex h-9 w-[34px] shrink-0 items-center justify-center rounded-[10px] text-[15px] font-black text-[#0b1226] min-[480px]:w-9"
          style={{ background: BLUE }}
        >
          {props.unread > 99 ? "99+" : props.unread}
        </button>
        <div className="flex shrink-0 items-baseline gap-1.5 whitespace-nowrap">
          <span className="text-[19px] font-black tracking-wide">OSA</span>
          <span className="hidden truncate text-[15px] font-bold text-[var(--dim)] min-[560px]:inline">
            {repoShort}
          </span>
        </div>
        <div
          role="group"
          aria-label="Tryb widoku Code"
          className="ml-auto flex shrink-0 items-center rounded-full p-1"
          style={{ border: "1px solid var(--border)", background: "var(--surface)" }}
        >
          {(["simple", "dev"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-label={m === "simple" ? "Tryb Simple" : "Tryb Dev"}
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className="rounded-full px-2.5 py-1.5 text-[14px] font-extrabold capitalize min-[480px]:px-3.5"
              style={
                mode === m
                  ? { background: BLUE, color: "#0b1226" }
                  : { color: "var(--dim)" }
              }
            >
              {m === "simple" ? "Simple" : "Dev"}
            </button>
          ))}
        </div>
        <a
          href={h?.htmlUrl ?? `https://github.com/${repo}`}
          target="_blank"
          rel="noreferrer"
          aria-label={`Repo ${repo} na GitHubie, gwiazdek ${h?.stars ?? "UNKNOWN"}`}
          className="hidden shrink-0 items-center gap-1.5 font-extrabold min-[480px]:flex"
        >
          <Github size={22} />
          {fmtStars(h?.stars)}
        </a>
        <button
          type="button"
          aria-label="Deploy i Self-Hosted"
          onClick={() => props.go("selfhosted")}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-white text-black min-[480px]:h-11 min-[480px]:w-11"
        >
          <Triangle size={20} fill="currentColor" />
        </button>
        <button
          type="button"
          aria-label="Menu profilu Bartosz OSA Osinski"
          aria-expanded={profileOpen}
          onClick={() => setProfileOpen((v) => !v)}
          className="shrink-0 rounded-full"
        >
          <Avatar login="HazEOskA" size={40} />
        </button>
      </div>

      {profileOpen && (
        <div
          className="absolute top-16 right-0 z-40 w-[min(92vw,360px)] overflow-hidden rounded-3xl shadow-2xl"
          style={cardStyle}
          role="menu"
          aria-label="Menu profilu"
        >
          <div className="px-5 pt-4 pb-3" style={{ borderBottom: "1px solid var(--border)" }}>
            <p className="text-[17px] font-extrabold">Bartosz OSA Osinski</p>
            <p className="truncate text-sm font-semibold text-[var(--dim)]">HazEOskA · GitHub</p>
            <p className="pt-1 text-sm font-semibold text-[var(--dim)]">
              receiptów: {props.chain.count} · nieprzeczytanych: {props.unread} · agent:{" "}
              {props.agentName}
            </p>
          </div>
          {(
            [
              {
                icon: <Wrench size={21} />,
                label: "OSA Mode",
                sub: "bramka funkcji i statusy z dowodem",
                go: () => props.go("gate"),
                chevron: true,
              },
              {
                icon: <Moon size={21} />,
                label: "Theme",
                sub: "Look & Feel całej aplikacji",
                go: () => props.go("lookfeel"),
                chevron: true,
              },
              {
                icon: <KeyRound size={21} />,
                label: "API Keys",
                sub: "klucze agentów tylko server-side, redacted",
                go: () => props.go("fleet"),
                chevron: false,
              },
              {
                icon: <Puzzle size={21} />,
                label: "Integrations",
                sub: "biblioteka pluginów, skilli, MCP, harnessów i modeli",
                go: () => props.go("integrations"),
                chevron: true,
              },
              {
                icon: <Server size={21} />,
                label: "Sandboxes",
                sub: "runtime, Devnet i self-hosted",
                go: () => props.go("runtime"),
                chevron: false,
              },
            ] as const
          ).map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              aria-label={`${item.label} — ${item.sub}`}
              onClick={() => {
                setProfileOpen(false);
                item.go();
              }}
              className="flex w-full items-center gap-3.5 px-5 py-3.5 text-left"
            >
              <span className="text-[var(--dim)]">{item.icon}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[16px] font-bold">{item.label}</span>
                <span className="block truncate text-[13px] font-semibold text-[var(--dim)]">
                  {item.sub}
                </span>
              </span>
              {item.chevron && <ChevronRight size={19} className="text-[var(--dim)]" />}
            </button>
          ))}
          <div style={{ borderTop: "1px solid var(--border)" }}>
            <button
              type="button"
              role="menuitem"
              aria-label="Log Out — wyczyść lokalną sesję widoku Code"
              onClick={() => {
                setProfileOpen(false);
                window.localStorage.removeItem("osa-code-repo");
                window.localStorage.removeItem("osa-code-mode");
                setRepo("HazEOskA/osa-proof");
                setMode("simple");
                props.notice(
                  "Brak sesji GitHub w tej przestrzeni — nie ma czego wylogować. Wyczyściłem lokalny wybór repo i trybu; publiczne repo dalej ładuje się bez logowania.",
                );
              }}
              className="flex w-full items-center gap-3.5 px-5 py-3.5 text-left"
            >
              <Github size={21} className="text-[var(--dim)]" />
              <span className="text-[16px] font-bold">Log Out</span>
              <LogOut size={17} className="ml-auto text-[var(--dim)]" />
            </button>
          </div>
        </div>
      )}

      {/* Zakładki Commits / Issues / Pull Requests + nowe zadanie */}
      <div
        className="mt-4 flex items-center gap-1 overflow-x-auto"
        style={{ borderBottom: "1px solid var(--border)" }}
        role="tablist"
        aria-label="Widoki repo"
      >
        {(
          [
            { id: "commits", label: "Commits", count: h && !h.commitsUnknown ? h.commits.length : undefined },
            {
              id: "issues",
              label: "Issues",
              count: h && !h.issuesUnknown ? h.issues.length : undefined,
            },
            { id: "pulls", label: "Pull Requests", count: h && !h.pullsUnknown ? h.pulls.length : undefined },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-label={`Zakładka ${t.label}`}
            onClick={() => setTab(t.id)}
            className="shrink-0 px-2 pt-2 pb-3 text-[15px] font-extrabold whitespace-nowrap min-[480px]:px-3 min-[480px]:text-[16px]"
            style={
              tab === t.id
                ? { color: "var(--text)", boxShadow: "inset 0 -3px 0 var(--text)" }
                : { color: "var(--dim)" }
            }
          >
            {t.label}
            {t.count != null && (
              <span className="mono ml-1.5 text-[12px] font-bold text-[var(--dim)]">{t.count}</span>
            )}
          </button>
        ))}
        <button
          type="button"
          aria-label="Nowe zadanie Code"
          onClick={() => setDrawer("tasks")}
          className="ml-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
        >
          <Plus size={24} />
        </button>
      </div>

      {/* Pasek dowodu OSA Proof pod zakładkami */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-1 pt-3 text-[13px] font-bold text-[var(--dim)]">
        <span className="mono">{repo}</span>
        {h?.defaultBranch && <span>branch: {h.defaultBranch}</span>}
        {h?.isPrivate === false && <StatusChip label="PUBLIC · bez logowania" tone="ok" />}
        {h?.isPrivate === true && <StatusChip label="PRIVATE" tone="warn" />}
        {h?.stale && <StatusChip label="STALE · cache" tone="warn" />}
        {unknown && <StatusChip label={h?.partial ? "PARTIAL · część UNKNOWN" : "UNKNOWN"} tone="warn" />}
        {h?.fetchedAt && <span>pobrano {fmtDateTime(h.fetchedAt)}</span>}
        {mode === "dev" && h?.rateRemaining != null && (
          <span>GitHub API: zostało {h.rateRemaining}</span>
        )}
        <span className="ml-auto inline-flex items-center gap-1">
          <button
            type="button"
            aria-label="Odśwież repo z GitHub API"
            onClick={() => void refresh()}
            disabled={refreshing}
            className="mr-1 flex h-8 w-8 items-center justify-center rounded-full disabled:opacity-50"
          >
            <RefreshCw size={16} className={refreshing ? "animate-spin" : undefined} />
          </button>
          <Star size={14} /> {fmtStars(h?.stars)}
          {h?.forks != null && (
            <>
              <GitFork size={14} className="ml-2" /> {h.forks}
            </>
          )}
        </span>
      </div>
      {h?.description && mode === "dev" && (
        <p className="px-1 pt-1.5 text-sm font-semibold text-[var(--dim)]">{h.description}</p>
      )}

      {/* N8 — kwalifikacja zawsze widoczna, w Dev pełna karta */}
      {mode === "simple" ? (
        <button
          type="button"
          aria-label={`NeurOSA N8, ${N8.qualification}. Otwórz ustawienia MCP`}
          onClick={() => props.go("mcp")}
          className="mt-3 flex w-full items-center gap-3 rounded-3xl px-4 py-3 text-left"
          style={cardStyle}
        >
          <ShieldCheck size={22} className="shrink-0" style={{ color: "var(--working)" }} />
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] leading-snug font-extrabold">
              NeurOSA N8 · {N8.qualification}
            </span>
            <span className="block text-[13px] leading-snug font-semibold text-[var(--dim)]">
              PR #{N8.pr} zmergowany · commit {N8.commitShort} · merge tylko człowiek
            </span>
          </span>
          <ChevronRight size={19} className="shrink-0 text-[var(--dim)]" />
        </button>
      ) : (
        <div className="mt-3 rounded-3xl px-5 py-4" style={cardStyle}>
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheck size={22} style={{ color: "var(--working)" }} />
            <p className="text-[16px] font-extrabold">NeurOSA N8 · HISTORY contract</p>
            <StatusChip label="WORKING" tone="ok" />
            <StatusChip label="native Windows UNKNOWN" tone="warn" />
          </div>
          <p className="pt-2 text-sm leading-snug font-semibold text-[var(--dim)]">
            {N8.qualification}. PR #{N8.pr} „{N8.title}” zmergowany {N8.mergedAt}, commit{" "}
            {N8.commitShort}, {N8.diff}, {N8.commits} commitów, {N8.checks} checks. Kontrakt w
            repo ≠ live integracja: produkcyjne MCP nadal wymaga URL-a/tokenu i testu.
          </p>
          <div className="flex flex-wrap gap-2 pt-3">
            <a
              href={N8.url}
              target="_blank"
              rel="noreferrer"
              aria-label={`Otwórz PR #${N8.pr} N8 na GitHubie`}
              className="rounded-full px-4 py-2 text-sm font-extrabold text-[#0b1226]"
              style={{ background: BLUE }}
            >
              PR #{N8.pr} na GitHubie
            </a>
            <button
              type="button"
              aria-label="Otwórz ustawienia MCP NeurOSA"
              onClick={() => props.go("mcp")}
              className="rounded-full px-4 py-2 text-sm font-extrabold"
              style={{ border: "1px solid var(--border)" }}
            >
              Settings → MCP
            </button>
          </div>
        </div>
      )}

      {/* 3 ustawienia globalne + biblioteka integracji (backend) */}
      <div className="pt-3">
        <GlobalSettingsPanel compact notice={props.notice} />
        <button
          type="button"
          aria-label="Otwórz bibliotekę integracji: pluginy, skille, MCP, harnessy i modele"
          onClick={() => props.go("integrations")}
          className="mt-2.5 flex w-full items-center gap-3 rounded-3xl px-4 py-3 text-left"
          style={cardStyle}
        >
          <Puzzle size={21} className="shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-extrabold">Biblioteka integracji</span>
            <span className="block text-[13px] leading-snug font-semibold text-[var(--dim)]">
              Pluginy, skille, konektory, MCP, harnessy i modele — DeepSeek Harness GATED do klucza
              i dowodu, sekrety tylko server-side.
            </span>
          </span>
          <ChevronRight size={19} className="shrink-0 text-[var(--dim)]" />
        </button>
      </div>

      {mode === "dev" && (
        <div className="grid gap-3 pt-3 min-[640px]:grid-cols-2">
          <div className="rounded-3xl px-5 py-4" style={cardStyle}>
            <div className="flex items-center gap-2">
              <Receipt size={20} />
              <p className="font-extrabold">Łańcuch receiptów</p>
              <StatusChip
                label={props.chain.integrity ? "PASS" : "FAIL"}
                tone={props.chain.integrity ? "ok" : "bad"}
              />
            </div>
            <p className="mono pt-2 text-[12px] leading-relaxed break-all text-[var(--dim)]">
              receiptów: {props.chain.count}
              <br />
              head: {props.chain.headHash.slice(0, 24)}…
              <br />
              merkle: {props.chain.merkleRoot.slice(0, 24)}…
            </p>
            <button
              type="button"
              aria-label="Nowy receipt — gate człowieka"
              onClick={() => props.go("create")}
              className="mt-3 rounded-full px-4 py-2 text-sm font-extrabold text-[var(--on-accent)]"
              style={{ background: "var(--accent)" }}
            >
              Zapieczętuj receipt (gate)
            </button>
          </div>
          <div className="rounded-3xl px-5 py-4" style={cardStyle}>
            <div className="flex items-center gap-2">
              <Activity size={20} />
              <p className="font-extrabold">Runtime i checki</p>
              <StatusChip
                label={props.runtimeOk == null ? "UNKNOWN" : props.runtimeOk ? "Devnet OK" : "UNKNOWN"}
                tone={props.runtimeOk ? "ok" : "warn"}
              />
            </div>
            <p className="pt-2 text-sm leading-snug font-semibold text-[var(--dim)]">
              {props.repoStatus?.ok
                ? `osa-proof main ${props.repoStatus.mainSha?.slice(0, 7) ?? "?"}, otwartych PR ${props.repoStatus.pulls.length}, ostatni run: ${props.repoStatus.runs[0]?.name ?? "brak"} = ${(props.repoStatus.runs[0]?.conclusion ?? props.repoStatus.runs[0]?.status ?? "brak").toUpperCase()}.`
                : "Status repo UNKNOWN — GitHub API nie odpowiada, bez dowodu nie pokazujemy PASS."}{" "}
              Secret-scan CI: NOT WORKING (gitleaks do dodania ręcznie).
            </p>
            <div className="flex flex-wrap gap-2 pt-3">
              {(
                [
                  ["Repo · szczegóły", "repo"],
                  ["Warstwy kanonu", "layers"],
                  ["Bramka funkcji", "gate"],
                  ["Panele Pro", "pro"],
                ] as const
              ).map(([label, view]) => (
                <button
                  key={view}
                  type="button"
                  aria-label={`Otwórz: ${label}`}
                  onClick={() => props.go(view)}
                  className="rounded-full px-3.5 py-2 text-[13px] font-extrabold"
                  style={{ border: "1px solid var(--border)" }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Treść zakładek */}
      <div className="pt-4 pb-2">
        {hub.isPending ? (
          <div className="rounded-3xl px-6 py-12 text-center" style={cardStyle}>
            <RefreshCw size={30} className="mx-auto animate-spin text-[var(--dim)]" />
            <p className="pt-3 font-extrabold">Czytam {repo} z GitHub API…</p>
            <p className="pt-1 text-sm font-semibold text-[var(--dim)]">
              Publiczne repo ładuje się bez logowania.
            </p>
          </div>
        ) : tab === "commits" ? (
          h && !h.commitsUnknown && h.commits.length === 0 ? (
            <EmptyCard
              title="Brak commitów"
              body={`GitHub API dla ${repo} nie zwraca commitów.`}
            />
          ) : h && h.commits.length > 0 ? (
            <div className="grid gap-3">
              {h.partial && (
                <p role="alert" className="px-1 text-sm leading-snug font-bold" style={{ color: "var(--soon)" }}>
                  Część danych UNKNOWN
                  {h.errorKind === "rate_limit" ? " — limit GitHub API (403/429)" : ""}. Pokazuję
                  tylko to, co API zwróciło naprawdę.
                  {mode === "dev" && h.error ? (
                    <span className="mono block pt-1 text-[11px] font-semibold break-words text-[var(--dim)]">
                      {h.error}
                    </span>
                  ) : null}
                </p>
              )}
              {h.commits.map((c) => (
                <article key={c.sha} className="relative rounded-3xl px-5 py-4" style={cardStyle}>
                  <div className="flex items-center gap-3">
                    <Avatar login={c.authorLogin || "HazEOskA"} size={46} />
                    <p className="min-w-0 flex-1 text-sm font-semibold text-[var(--dim)]">
                      <span className="flex items-center gap-1.5 truncate">
                        <User size={15} className="shrink-0" />
                        {c.authorLogin || c.authorName || "nieznany autor"}
                      </span>
                      <span className="flex items-center gap-1.5 pt-0.5">
                        <Calendar size={15} className="shrink-0" /> {relTime(c.date)}
                      </span>
                    </p>
                    <span
                      className="mono shrink-0 rounded-lg px-2.5 py-1.5 text-[13px] font-bold"
                      style={{ background: "var(--surface-2)", color: "var(--dim)" }}
                    >
                      {c.sha.slice(0, 7)}
                    </span>
                    <button
                      type="button"
                      aria-label={`Akcje commita ${c.sha.slice(0, 7)}`}
                      aria-expanded={kebabSha === c.sha}
                      onClick={() => setKebabSha(kebabSha === c.sha ? null : c.sha)}
                      className="flex h-10 w-8 shrink-0 items-center justify-center rounded-full"
                    >
                      <MoreVertical size={21} />
                    </button>
                  </div>
                  <a
                    href={c.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Otwórz commit ${c.sha.slice(0, 7)} na GitHubie`}
                    className="block pt-3 text-[17px] leading-snug font-extrabold break-words"
                  >
                    {c.message || "(commit bez tytułu)"}
                  </a>
                  {mode === "dev" && (
                    <p className="mono pt-1.5 text-[11px] break-all text-[var(--dim)]">{c.sha}</p>
                  )}
                  {kebabSha === c.sha && (
                    <div
                      className="mt-3 flex flex-wrap gap-2 pt-3"
                      style={{ borderTop: "1px solid var(--border)" }}
                    >
                      <a
                        href={c.url}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Otwórz commit ${c.sha.slice(0, 7)} na GitHubie`}
                        className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-extrabold"
                        style={{ border: "1px solid var(--border)" }}
                      >
                        <Github size={15} /> GitHub
                      </a>
                      <button
                        type="button"
                        aria-label={`Kopiuj SHA commita ${c.sha.slice(0, 7)}`}
                        onClick={() =>
                          void navigator.clipboard
                            .writeText(c.sha)
                            .then(() => props.notice(`SHA ${c.sha.slice(0, 7)} skopiowane.`))
                            .catch(() => props.notice("Nie udało się skopiować SHA."))
                        }
                        className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-extrabold"
                        style={{ border: "1px solid var(--border)" }}
                      >
                        <Copy size={15} /> Kopiuj SHA
                      </button>
                      <button
                        type="button"
                        aria-label={`Zapieczętuj commit ${c.sha.slice(0, 7)} jako receipt, gate człowieka`}
                        onClick={() => sealCommit(c)}
                        className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-extrabold text-[var(--on-accent)]"
                        style={{ background: "var(--accent)" }}
                      >
                        <Receipt size={15} /> Receipt (gate)
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <ErrorLoading
              title="Error Loading Commits"
              hub={h}
              repo={repo}
              onRetry={() => void refresh()}
              retrying={refreshing}
              onSignIn={() => setSignInRepo(repo)}
            />
          )
        ) : tab === "issues" ? (
          h && !h.issuesUnknown ? (
            h.issues.length ? (
              <div className="grid gap-3">
                {h.issues.map((i) => (
                  <a
                    key={i.number}
                    href={i.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Otwórz issue #${i.number} na GitHubie`}
                    className="block rounded-3xl px-5 py-4"
                    style={cardStyle}
                  >
                    <div className="flex items-start gap-3.5">
                      <Avatar login={i.authorLogin || "?"} size={44} />
                      <div className="min-w-0 flex-1">
                        <p className="text-[16px] leading-snug font-extrabold break-words">
                          <span className="text-[var(--dim)]">#{i.number}</span> {i.title}
                        </p>
                        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1.5 text-sm font-semibold text-[var(--dim)]">
                          <span className="inline-flex items-center gap-1.5">
                            <User size={15} /> {i.authorLogin || "?"}
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <MessageSquare size={15} /> {i.comments}
                          </span>
                          <span>{relTime(i.updatedAt)}</span>
                        </p>
                        {i.labels.length > 0 && (
                          <p className="flex flex-wrap gap-1.5 pt-2">
                            {i.labels.map((l) => (
                              <span
                                key={l}
                                className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                                style={{ background: "var(--surface-2)", color: "var(--dim)" }}
                              >
                                {l}
                              </span>
                            ))}
                          </p>
                        )}
                      </div>
                      <ChevronRight size={19} className="mt-1 shrink-0 text-[var(--dim)]" />
                    </div>
                  </a>
                ))}
              </div>
            ) : (
              <EmptyCard
                title="Brak otwartych issues"
                body={`GitHub API dla ${repo} nie zwraca otwartych issues (PR-y liczone osobno).`}
              />
            )
          ) : (
            <ErrorLoading
              title="Error Loading Issues"
              hub={h}
              repo={repo}
              onRetry={() => void refresh()}
              retrying={refreshing}
              onSignIn={() => setSignInRepo(repo)}
            />
          )
        ) : h && !h.pullsUnknown ? (
          h.pulls.length ? (
            <div className="grid gap-3">
              <p className="px-1 text-sm font-bold text-[var(--dim)]">
                Merge tylko człowiek na GitHubie — ta przestrzeń nie merguje i nie udaje, że może.
              </p>
              {h.pulls.map((p) => {
                const ci = ciForPull(p.number);
                return (
                  <a
                    key={p.number}
                    href={p.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Otwórz PR #${p.number} na GitHubie`}
                    className="block rounded-3xl px-5 py-4"
                    style={cardStyle}
                  >
                    <div className="flex items-start gap-3.5">
                      <Avatar login={p.authorLogin || "HazEOskA"} size={44} />
                      <div className="min-w-0 flex-1">
                        <p className="text-[16px] leading-snug font-extrabold break-words">
                          <span className="text-[var(--dim)]">#{p.number}</span> {p.title}
                        </p>
                        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1.5 text-sm font-semibold text-[var(--dim)]">
                          <span className="inline-flex items-center gap-1.5">
                            <GitBranch size={15} /> {p.headRef} · {p.headSha.slice(0, 7)}
                          </span>
                          <span>{relTime(p.updatedAt)}</span>
                        </p>
                      </div>
                      <span className="flex shrink-0 flex-col items-end gap-1.5">
                        {p.draft && <StatusChip label="DRAFT" tone="warn" />}
                        {ci && (
                          <StatusChip
                            label={`CI ${ci.toUpperCase()}`}
                            tone={ci === "success" ? "ok" : ci === "failure" ? "bad" : "dim"}
                          />
                        )}
                      </span>
                    </div>
                  </a>
                );
              })}
            </div>
          ) : (
            <EmptyCard
              title="Brak otwartych Pull Requestów"
              body={`GitHub API dla ${repo} nie zwraca otwartych PR-ów.`}
            />
          )
        ) : (
          <ErrorLoading
            title="Error Loading Pull Requests"
            hub={h}
            repo={repo}
            onRetry={() => void refresh()}
            retrying={refreshing}
            onSignIn={() => setSignInRepo(repo)}
          />
        )}
      </div>

      {/* Szuflada Tasks / Repos jak ze screena */}
      {drawer && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Szuflada Tasks i Repos">
          <button
            type="button"
            aria-label="Zamknij szufladę"
            onClick={() => setDrawer(null)}
            className="absolute inset-0 h-full w-full"
            style={{ background: "rgba(0,0,0,0.62)" }}
          />
          <aside
            className="code-drawer absolute top-0 bottom-0 left-0 flex w-[min(88vw,430px)] flex-col"
            style={{
              background: "color-mix(in srgb, var(--surface) 88%, black)",
              borderRight: "1px solid var(--border)",
            }}
          >
            <div className="flex items-center gap-4 px-5 pt-safe-offset-4 pb-3">
              {(
                [
                  ["tasks", "Tasks"],
                  ["repos", "Repos"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-label={`Szuflada: ${label}`}
                  aria-pressed={drawer === id}
                  onClick={() => setDrawer(id)}
                  className="shrink-0 text-[19px] font-extrabold whitespace-nowrap"
                  style={{ color: drawer === id ? "var(--text)" : "var(--dim)" }}
                >
                  {label}
                  {id === "tasks" && taskList.length > 0 && (
                    <span className="mono ml-1.5 text-[13px] text-[var(--dim)]">{taskList.length}</span>
                  )}
                </button>
              ))}
              <span className="ml-auto flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Usuń zakończone zadania Code"
                  onClick={() => clearDone.mutate()}
                  disabled={clearDone.isPending}
                  className="flex h-11 w-11 items-center justify-center rounded-full disabled:opacity-50"
                >
                  <Trash2 size={22} />
                </button>
                <button
                  type="button"
                  aria-label={drawer === "tasks" ? "Nowe zadanie Code" : "Dodaj repo HazEOskA"}
                  onClick={() =>
                    document
                      .getElementById(drawer === "tasks" ? "code-task-title" : "code-add-repo")
                      ?.focus()
                  }
                  className="flex h-11 w-11 items-center justify-center rounded-full"
                >
                  <Plus size={26} />
                </button>
                <button
                  type="button"
                  aria-label="Zamknij szufladę Tasks i Repos"
                  onClick={() => setDrawer(null)}
                  className="flex h-11 w-11 items-center justify-center rounded-full"
                >
                  <X size={23} />
                </button>
              </span>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-safe-offset-6">
              {drawer === "tasks" ? (
                <>
                  <div className="rounded-3xl px-4 py-4" style={cardStyle}>
                    <label htmlFor="code-task-title" className="text-sm font-extrabold">
                      Nowe zadanie · {repo}
                    </label>
                    <input
                      {...FIELDS.createCodeTask.title}
                      id="code-task-title"
                      value={taskTitle}
                      onChange={(e) => setTaskTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") submitTask();
                      }}
                      placeholder="Co ma zrobić agent? Np. połącz to w jeden przepływ…"
                      aria-label="Tytuł zadania Code"
                      className="mt-2 w-full rounded-2xl px-4 py-3 font-semibold outline-none"
                      style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
                    />
                    {taskError && (
                      <p role="alert" className="pt-2 text-sm font-bold" style={{ color: "var(--broken)" }}>
                        {taskError}
                      </p>
                    )}
                    <div className="grid gap-2 pt-3">
                      <label className="flex items-center gap-2">
                        <span className="w-20 shrink-0 text-sm font-extrabold">Model</span>
                        <select
                          id="code-task-model"
                          aria-label="Model zadania Code"
                          value={taskModel}
                          onChange={(e) => {
                            setTaskModelTouched(true);
                            setTaskModel(e.target.value as CodeModel);
                          }}
                          className="min-w-0 flex-1 rounded-full px-3.5 py-2.5 text-sm font-bold outline-none"
                          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
                        >
                          {[...new Set([taskModel, ...(codeGlobals.data?.models ?? CODE_MODELS)])].map(
                            (m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ),
                          )}
                        </select>
                      </label>
                      <label className="flex items-center gap-2">
                        <span className="w-20 shrink-0 text-sm font-extrabold">Harness</span>
                        <select
                          id="code-task-harness"
                          aria-label="Harness zadania Code"
                          value={taskHarness}
                          onChange={(e) => {
                            setTaskHarnessTouched(true);
                            setTaskHarness(e.target.value as CodeHarness);
                          }}
                          className="min-w-0 flex-1 rounded-full px-3.5 py-2.5 text-sm font-bold outline-none"
                          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
                        >
                          {[
                            ...new Set([taskHarness, ...(codeGlobals.data?.harnesses ?? CODE_HARNESSES)]),
                          ].map((h) => (
                            <option key={h} value={h}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-3">
                      <button
                        type="button"
                        aria-label="Dodaj zadanie do kolejki Code"
                        onClick={submitTask}
                        disabled={createTask.isPending}
                        className="rounded-full px-5 py-2.5 font-extrabold text-[#0b1226] disabled:opacity-50"
                        style={{ background: BLUE }}
                      >
                        {createTask.isPending ? "…" : "Do kolejki"}
                      </button>
                    </div>
                    <p className="pt-2.5 text-[13px] leading-snug font-semibold text-[var(--dim)]">
                      Kolejka jest prawdziwa i zapisana w tej przestrzeni, z modelem i harnessem
                      (domyślnie z ustawień globalnych; DeepSeek Harness i modele DeepSeek coding
                      do wyboru, status GATED do klucza/wykonawcy). Wykonawca kodujący nie jest tu
                      podpięty — zadanie czeka, status zmienia tylko Twój gate, wynik pieczętujesz
                      jako receipt. Merge tylko człowiek.
                    </p>
                  </div>

                  <h3 className="px-1 pt-5 pb-2 text-[15px] font-extrabold text-[var(--dim)]">
                    Kolejka tej przestrzeni ({taskList.length})
                  </h3>
                  {tasks.isPending ? (
                    <p className="px-1 font-semibold text-[var(--dim)]">Ładuję kolejkę…</p>
                  ) : taskList.length === 0 ? (
                    <p className="rounded-3xl px-4 py-5 text-center font-bold text-[var(--dim)]" style={cardStyle}>
                      Kolejka pusta. Pierwsze zadanie dodajesz Ty — zero wymyślonych tasków.
                    </p>
                  ) : (
                    <div className="grid gap-2.5">
                      {taskList.map((t) => (
                        <div key={t.id} className="rounded-3xl px-4 py-3.5" style={cardStyle}>
                          <div className="flex items-start gap-2">
                            <p className="min-w-0 flex-1 text-[15px] leading-snug font-extrabold break-words">
                              {t.title}
                            </p>
                            <StatusChip
                              label={t.status.toUpperCase()}
                              tone={t.status === "done" ? "ok" : t.status === "blocked" ? "bad" : "warn"}
                            />
                          </div>
                          <p className="pt-1 text-sm font-semibold text-[var(--dim)]">{t.repo}</p>
                          <p className="flex items-center gap-1.5 pt-0.5 text-sm font-semibold text-[var(--dim)]">
                            <ModelIcon model={t.model} /> {t.model}
                            {t.harness ? ` · harness ${t.harness}` : ""} · {relTime(t.createdAt)}
                          </p>
                          <div className="flex flex-wrap gap-1.5 pt-2.5">
                            {t.status !== "done" && (
                              <button
                                type="button"
                                aria-label={`Oznacz zadanie ${t.id} jako wykonane, gate człowieka`}
                                onClick={() => setTaskStatus.mutate({ id: t.id, status: "done" })}
                                className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12px] font-extrabold"
                                style={{ border: "1px solid var(--border)" }}
                              >
                                <Check size={14} /> Wykonane (gate)
                              </button>
                            )}
                            {t.status === "queued" && (
                              <button
                                type="button"
                                aria-label={`Zablokuj zadanie ${t.id}`}
                                onClick={() => setTaskStatus.mutate({ id: t.id, status: "blocked" })}
                                className="rounded-full px-3 py-1.5 text-[12px] font-extrabold"
                                style={{ border: "1px solid var(--border)" }}
                              >
                                Zablokuj
                              </button>
                            )}
                            {t.status !== "queued" && (
                              <button
                                type="button"
                                aria-label={`Przywróć zadanie ${t.id} do kolejki`}
                                onClick={() => setTaskStatus.mutate({ id: t.id, status: "queued" })}
                                className="rounded-full px-3 py-1.5 text-[12px] font-extrabold"
                                style={{ border: "1px solid var(--border)" }}
                              >
                                Do kolejki
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label={`Zapieczętuj zadanie ${t.id} jako receipt, gate człowieka`}
                              onClick={() => {
                                setDrawer(null);
                                sealTask(t);
                              }}
                              className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12px] font-extrabold text-[var(--on-accent)]"
                              style={{ background: "var(--accent)" }}
                            >
                              <Receipt size={14} /> Receipt
                            </button>
                            <button
                              type="button"
                              aria-label={`Usuń zadanie ${t.id} z kolejki`}
                              onClick={() => deleteTask.mutate(t.id)}
                              className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12px] font-extrabold"
                              style={{ border: "1px solid var(--border)", color: "var(--broken)" }}
                            >
                              <Trash2 size={14} /> Usuń
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <h3 className="px-1 pt-6 pb-1 text-[15px] font-extrabold text-[var(--dim)]">
                    Migawka ze screenshota (inna aplikacja)
                  </h3>
                  <p className="px-1 pb-2 text-[13px] font-semibold text-[var(--dim)]">
                    Tylko odczyt z Twoich screenów — te zadania nie są w kolejce tej przestrzeni i
                    ich statusy tu nie żyją.
                  </p>
                  <div className="grid gap-2.5 opacity-80">
                    {TASKS_SNAPSHOT.map((t, i) => (
                      <div key={`${t.repo}-${i}`} className="rounded-3xl px-4 py-3.5" style={cardStyle}>
                        <p className="flex items-start gap-2 text-[15px] leading-snug font-extrabold">
                          <span className="min-w-0 flex-1 break-words">{t.title}</span>
                          {t.failed && (
                            <AlertCircle size={19} className="shrink-0" style={{ color: "var(--broken)" }} />
                          )}
                        </p>
                        <p className="pt-1 text-sm font-semibold text-[var(--dim)]">{t.repo}</p>
                        <p className="flex items-center gap-1.5 pt-0.5 text-sm font-semibold text-[var(--dim)]">
                          <ModelIcon model={t.model} /> {t.model}
                        </p>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <div
                    className="flex items-center gap-2.5 rounded-2xl px-4"
                    style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
                  >
                    <Search size={20} className="shrink-0 text-[var(--dim)]" />
                    <input
                      value={repoSearch}
                      onChange={(e) => setRepoSearch(e.target.value)}
                      placeholder="Search repos…"
                      aria-label="Szukaj repo"
                      className="w-full bg-transparent py-3.5 font-semibold outline-none"
                    />
                  </div>
                  <div className="flex gap-2 pt-3">
                    <input
                      id="code-add-repo"
                      value={addRepo}
                      onChange={(e) => setAddRepo(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") openAddedRepo();
                      }}
                      placeholder="Otwórz repo: nazwa albo HazEOskA/nazwa"
                      aria-label="Nazwa repo HazEOskA do otwarcia"
                      className="min-w-0 flex-1 rounded-2xl px-4 py-3 font-semibold outline-none"
                      style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
                    />
                    <button
                      type="button"
                      aria-label="Otwórz wpisane repo"
                      onClick={openAddedRepo}
                      className="shrink-0 rounded-2xl px-4 font-extrabold text-[#0b1226]"
                      style={{ background: BLUE }}
                    >
                      Otwórz
                    </button>
                  </div>

                  <h3 className="px-1 pt-5 pb-2 text-[15px] font-extrabold text-[var(--dim)]">
                    Publiczne · GitHub API bez logowania
                    {repos.data?.stale ? " · STALE" : ""}
                  </h3>
                  {repos.isPending ? (
                    <p className="px-1 font-semibold text-[var(--dim)]">Czytam listę repo z GitHub API…</p>
                  ) : repos.data?.ok || (repos.data?.repos.length ?? 0) > 0 ? (
                    <div className="grid gap-2.5">
                      {[...(repos.data?.repos ?? [])]
                        .sort((a, b) =>
                          a.fullName === "HazEOskA/osa-proof"
                            ? -1
                            : b.fullName === "HazEOskA/osa-proof"
                              ? 1
                              : 0,
                        )
                        .filter((r) =>
                          r.fullName.toLowerCase().includes(repoSearch.trim().toLowerCase()),
                        )
                        .map((r) => (
                          <RepoRow
                            key={r.fullName}
                            fullName={r.fullName}
                            sub={[
                              r.language,
                              `★ ${fmtStars(r.stars)}`,
                              relTime(r.updatedAt),
                              tasksByRepo.get(r.fullName)
                                ? `${tasksByRepo.get(r.fullName)} task`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                            active={repo === r.fullName}
                            badge={r.isPrivate ? "Private" : undefined}
                            onClick={() => selectRepo(r.fullName)}
                          />
                        ))}
                    </div>
                  ) : (
                    <>
                      <p role="alert" className="px-1 pb-2 text-sm font-bold" style={{ color: "var(--soon)" }}>
                        Lista repo UNKNOWN: {repos.data?.error ?? "GitHub API nie odpowiada"} Poniżej
                        publiczne repo z migawki screenshota — otwarcie spróbuje żywego API.
                      </p>
                      <div className="grid gap-2.5">
                        {PUBLIC_REPOS_SNAPSHOT.filter((r) =>
                          r.toLowerCase().includes(repoSearch.trim().toLowerCase()),
                        ).map((r) => (
                          <RepoRow
                            key={r}
                            fullName={r}
                            sub={
                              tasksByRepo.get(r) ? `${tasksByRepo.get(r)} task · migawka` : "migawka"
                            }
                            active={repo === r}
                            onClick={() => selectRepo(r)}
                          />
                        ))}
                      </div>
                    </>
                  )}

                  <h3 className="px-1 pt-6 pb-1 text-[15px] font-extrabold text-[var(--dim)]">
                    Prywatne · migawka ze screenshota
                  </h3>
                  <p className="px-1 pb-2 text-[13px] font-semibold text-[var(--dim)]">
                    Bez OAuth/tokenu server-side GitHub API ich tu nie pokaże (404). Kliknięcie
                    otwiera Sign in z uczciwym statusem OAuth GATED — nic nie udajemy.
                  </p>
                  <div className="grid gap-2.5">
                    {PRIVATE_REPOS_SNAPSHOT.filter((r) =>
                      r.toLowerCase().includes(repoSearch.trim().toLowerCase()),
                    ).map((r) => (
                      <RepoRow
                        key={r}
                        fullName={r}
                        badge="Private"
                        active={false}
                        onClick={() => setSignInRepo(r.replace("…", ""))}
                      />
                    ))}
                  </div>
                </>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Modal Sign in jak ze screena, z uczciwą granicą OAuth */}
      {signInRepo && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center px-4"
          role="dialog"
          aria-modal="true"
          aria-label="Sign in with GitHub"
        >
          <button
            type="button"
            aria-label="Zamknij Sign in"
            onClick={() => setSignInRepo(null)}
            className="absolute inset-0 h-full w-full"
            style={{ background: "rgba(0,0,0,0.66)" }}
          />
          <div className="relative w-full max-w-[520px] rounded-3xl px-6 py-7 text-center" style={cardStyle}>
            <button
              type="button"
              aria-label="Zamknij okno Sign in"
              onClick={() => setSignInRepo(null)}
              className="absolute top-3 right-3 flex h-10 w-10 items-center justify-center rounded-full text-[var(--dim)]"
            >
              <X size={21} />
            </button>
            <h2 className="text-[26px] font-extrabold">Sign in</h2>
            <p className="pt-2 font-semibold text-[var(--dim)]">
              Sign in with GitHub to continue.
            </p>
            <p className="pt-3 text-sm leading-snug font-semibold text-[var(--dim)]">
              Publiczne repo ładuje się tutaj bez logowania.{" "}
              <span className="mono text-[var(--text)]">{signInRepo}</span> wymaga OAuth albo
              tokenu trzymanego wyłącznie server-side — w tej przestrzeni OAuth jest{" "}
              <strong style={{ color: "var(--soon)" }}>GATED</strong> (niepodpięty), więc
              logowanie na GitHubie nie podpina tu dostępu i nie pokażemy prywatnych danych na
              niby.
            </p>
            <a
              href="https://github.com/login"
              target="_blank"
              rel="noreferrer"
              aria-label="Continue with GitHub — otwórz logowanie GitHub w nowej karcie"
              className="mt-6 flex w-full items-center justify-center gap-2.5 rounded-2xl py-4 text-[17px] font-extrabold text-[#0b1226]"
              style={{ background: BLUE }}
            >
              <Github size={24} /> Continue with GitHub
            </a>
            <button
              type="button"
              aria-label="Kontynuuj bez logowania na publicznym repo osa-proof"
              onClick={() => {
                setSignInRepo(null);
                selectRepo("HazEOskA/osa-proof");
              }}
              className="mt-3 w-full rounded-2xl py-3.5 font-extrabold"
              style={{ border: "1px solid var(--border)" }}
            >
              Kontynuuj bez logowania · publiczne osa-proof
            </button>
          </div>
        </div>
      )}
    </div>
  );

  function openAddedRepo() {
    const raw = addRepo.trim().replace(/^https:\/\/github\.com\//, "").replace(/\/$/, "");
    if (!raw) {
      props.notice("Wpisz nazwę repo, np. osa-proof albo HazEOskA/osa-proof.");
      return;
    }
    const full = raw.includes("/") ? raw : `HazEOskA/${raw}`;
    if (!/^HazEOskA\/[A-Za-z0-9_.-]{1,100}$/.test(full)) {
      props.notice("Sekcja Code otwiera repo HazEOskA/* — wpisz HazEOskA/nazwa.");
      return;
    }
    setAddRepo("");
    selectRepo(full);
  }
}

function ModelIcon({ model }: { model: string }) {
  if (model === "Auto") return <Bot size={16} className="shrink-0" />;
  if (model === "Cloud") return <Cloud size={16} className="shrink-0" />;
  if (model === "opencode") return <Terminal size={16} className="shrink-0" />;
  if (model === "OSA Auto") return <Sparkles size={16} className="shrink-0" />;
  if (model.startsWith("DeepSeek")) return <Bot size={16} className="shrink-0" />;
  if (model.startsWith("Gemini")) return <Sparkles size={16} className="shrink-0" />;
  return (
    <span
      aria-hidden
      className="mono flex h-4 w-5 shrink-0 items-center justify-center rounded-[3px] bg-black text-[8px] font-black text-white"
      style={{ border: "1px solid var(--border)" }}
    >
      OC
    </span>
  );
}

function RepoRow({
  fullName,
  sub,
  badge,
  active,
  onClick,
}: {
  fullName: string;
  sub?: string;
  badge?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={`Otwórz repo ${fullName}${badge ? `, ${badge}` : ""}`}
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-3xl px-4 py-3.5 text-left"
      style={{
        ...cardStyle,
        ...(active ? { border: `1px solid ${BLUE}` } : {}),
      }}
    >
      <GitBranch size={21} className="shrink-0 text-[var(--dim)]" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-extrabold">{fullName}</span>
        {sub && (
          <span className="block truncate text-[13px] font-semibold text-[var(--dim)]">{sub}</span>
        )}
      </span>
      {badge && (
        <span
          className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[12px] font-bold text-[var(--dim)]"
          style={{ background: "var(--surface-2)" }}
        >
          <Lock size={12} /> {badge}
        </span>
      )}
    </button>
  );
}

function EmptyCard({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-3xl px-6 py-10 text-center" style={cardStyle}>
      <p className="text-[18px] font-extrabold">{title}</p>
      <p className="pt-2 font-semibold text-[var(--dim)]">{body}</p>
    </div>
  );
}

// Błąd jak na screenie, ale naprawiony komunikat: publiczne repo nie
// wymaga sesji, więc przyczyna to limit/błąd API (UNKNOWN) albo repo
// prywatne (OAuth GATED) — nigdy wymuszony Sign in dla publicznych.
function ErrorLoading({
  title,
  hub,
  repo,
  onRetry,
  retrying,
  onSignIn,
}: {
  title: string;
  hub: Hub | undefined;
  repo: string;
  onRetry: () => void;
  retrying: boolean;
  onSignIn: () => void;
}) {
  const isPrivate = hub?.errorKind === "not_found_or_private";
  const isRate = hub?.errorKind === "rate_limit";
  return (
    <div className="px-2 py-10 text-center">
      <h2 className="text-[24px] font-extrabold text-[var(--dim)]">{title}</h2>
      <p className="pt-2 font-semibold text-[var(--dim)]">
        {isPrivate
          ? `${repo} jest prywatne albo nie istnieje — GitHub API bez OAuth/tokenu zwraca 404.`
          : isRate
            ? "GitHub API rate limit (403/429). Publiczne repo ładuje się bez logowania — to nie brak sesji, tylko limit. Status: UNKNOWN, nie PASS."
            : "Failed to fetch z GitHub API. Status: UNKNOWN, nie PASS."}
      </p>
      {hub?.error && (
        <p className="mono mx-auto max-w-[520px] pt-3 text-[12px] leading-relaxed break-words text-[var(--dim)]">
          {hub.error}
        </p>
      )}
      <div className="mx-auto mt-7 w-full max-w-[520px] rounded-3xl px-6 py-6" style={cardStyle}>
        <p className="text-[20px] font-extrabold">{isPrivate ? "Sign in" : "Spróbuj ponownie"}</p>
        <p className="pt-1.5 text-sm font-semibold text-[var(--dim)]">
          {isPrivate
            ? "Sign in with GitHub to continue — OAuth w tej przestrzeni: GATED."
            : "Odświeżenie pobierze publiczne repo bez logowania, gdy limit API wróci."}
        </p>
        {isPrivate ? (
          <button
            type="button"
            aria-label="Continue with GitHub — pokaż status OAuth"
            onClick={onSignIn}
            className="mt-5 flex w-full items-center justify-center gap-2.5 rounded-2xl py-4 text-[16px] font-extrabold text-[#0b1226]"
            style={{ background: BLUE }}
          >
            <Github size={23} /> Continue with GitHub
          </button>
        ) : (
          <button
            type="button"
            aria-label="Ponów pobieranie repo z GitHub API"
            onClick={onRetry}
            disabled={retrying}
            className="mt-5 flex w-full items-center justify-center gap-2.5 rounded-2xl py-4 text-[16px] font-extrabold text-[#0b1226] disabled:opacity-50"
            style={{ background: BLUE }}
          >
            <RefreshCw size={21} className={retrying ? "animate-spin" : undefined} /> Odśwież z
            GitHub API
          </button>
        )}
      </div>
      <p className="pt-5 text-[13px] font-semibold text-[var(--dim)]">
        <Layers size={14} className="mr-1 inline" />
        CLAIM ≠ PROOF · <Network size={14} className="mr-1 inline" />
        {N8.qualification} · <SlidersHorizontal size={14} className="mr-1 inline" />
        merge tylko człowiek
      </p>
    </div>
  );
}
