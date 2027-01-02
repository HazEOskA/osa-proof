// OSA Workspace — Loops UI w standalone APK.
// v39: domyślny backend = Docker Sandbox (samo-spięcie, jeden klik
// Podłącz, zero pól technicznych w głównym przepływie). Worker PC
// (adres+token) tylko w opcjach zaawansowanych. Bez PAT/sesji:
// GATED/BLOCKED z przyczyną — zero fikcyjnych wyników, zero
// udawanego PASS. Lokalnie (embedded): łańcuch receiptów + kolejka
// zadań Code (Proof Center / Agent Chat).

import { durableSet } from "../durable-config";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  ChevronRight,
  Eye,
  File,
  FileCode2,
  FlaskConical,
  Folder,
  FolderTree,
  GitBranch,
  Hammer,
  History,
  Lock,
  Play,
  Plug,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Terminal,
  Wifi,
  WifiOff,
  XCircle,
} from "lucide-react";
import { api } from "../api";
import { DockerSandboxPanel } from "../DockerSandbox";
import {
  agentOnWorker,
  execOnWorker,
  fetchCheckpoints,
  fetchDiff,
  fetchFile,
  fetchPreviewUrl,
  fetchProblems,
  fetchTree,
  hasWorkerToken,
  loadWorkerConfig,
  normalizeWorkerUrl,
  probeWorker,
  saveFile,
  saveWorkerConfig,
  type Checkpoint,
  type ExecResult,
  type Problem,
  type TreeEntry,
  type WorkerConfig,
  type WorkerState,
} from "./worker";
import "./codespace.css";

export type CodeSpaceReceipt = {
  id: number;
  title: string;
  receiptHash: string;
  anchorStatus: "none" | "queued" | "anchored";
  createdAt: string;
};

export type CodeSpaceProps = {
  chain: { count: number; integrity: boolean; merkleRoot: string; headHash: string };
  receipts: CodeSpaceReceipt[];
  agentName: string;
  go: (view: string) => void;
  notice: (msg: string) => void;
  sealDraft: (draft: { title: string; intent: string; payloadText: string }) => void;
  onBack: () => void;
};

type TabId =
  | "explorer" | "editor" | "terminal" | "diff" | "build" | "test"
  | "problems" | "preview" | "agent" | "checkpoints" | "proof";

const TABS: { id: TabId; label: string; icon: ReactNode; needsWorker: boolean }[] = [
  { id: "explorer", label: "Explorer", icon: <FolderTree size={20} />, needsWorker: true },
  { id: "editor", label: "Editor", icon: <FileCode2 size={20} />, needsWorker: true },
  { id: "terminal", label: "Terminal", icon: <Terminal size={20} />, needsWorker: true },
  { id: "diff", label: "Git Diff", icon: <GitBranch size={20} />, needsWorker: true },
  { id: "build", label: "Build", icon: <Hammer size={20} />, needsWorker: true },
  { id: "test", label: "Test", icon: <FlaskConical size={20} />, needsWorker: true },
  { id: "problems", label: "Problems", icon: <AlertTriangle size={20} />, needsWorker: true },
  { id: "preview", label: "Preview", icon: <Eye size={20} />, needsWorker: true },
  { id: "agent", label: "Agent Chat", icon: <Bot size={20} />, needsWorker: false },
  { id: "checkpoints", label: "Checkpoints", icon: <History size={20} />, needsWorker: false },
  { id: "proof", label: "Proof Center", icon: <ShieldCheck size={20} />, needsWorker: false },
];

type Async<T> =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ok"; data: T }
  | { kind: "blocked"; detail: string };

const idle = <T,>(): Async<T> => ({ kind: "idle" });

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
function shortHash(h: string): string {
  return h.length > 18 ? `${h.slice(0, 10)}…${h.slice(-6)}` : h;
}
function fmtTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isFinite(d.getTime())
    ? d.toLocaleString("pl-PL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    : iso;
}

function Chip({ label, tone, pulse }: { label: string; tone: "ok" | "warn" | "bad" | "dim"; pulse?: boolean }) {
  const color =
    tone === "ok" ? "var(--working)" : tone === "warn" ? "var(--soon)" : tone === "bad" ? "var(--broken)" : "var(--dim)";
  return (
    <span className="cs-chip mono" style={{ color }}>
      <span className={`cs-dot${pulse ? " cs-dot-pulse" : ""}`} aria-hidden />
      {label}
    </span>
  );
}

function Blocked({ title, detail, children }: { title: string; detail: string; children?: ReactNode }) {
  return (
    <div className="cs-blocked" role="status">
      <div className="flex flex-wrap items-center gap-2">
        <Lock size={18} style={{ color: "var(--soon)" }} aria-hidden />
        <strong className="text-[15px]">{title}</strong>
        <Chip label="BLOCKED" tone="warn" />
      </div>
      <p className="pt-2 text-sm leading-relaxed text-[var(--dim)]">{detail}</p>
      {children}
    </div>
  );
}

function WorkerSetup({
  config,
  state,
  onSaved,
}: {
  config: WorkerConfig;
  state: WorkerState;
  onSaved: (cfg: WorkerConfig) => void;
}) {
  const [url, setUrl] = useState(config.url);
  const [token, setToken] = useState("");
  const [invalid, setInvalid] = useState(false);
  useEffect(() => setUrl(config.url), [config.url]);
  return (
    <div className="cs-card">
      <div className="flex flex-wrap items-center gap-2">
        <Plug size={18} aria-hidden />
        <strong>Worker CodeSpace</strong>
        {state.status === "online" ? (
          <Chip label="WORKER ONLINE" tone="ok" />
        ) : state.status === "checking" ? (
          <Chip label="SPRAWDZAM…" tone="dim" pulse />
        ) : state.status === "unconfigured" ? (
          <Chip label="NIEPODPIĘTY" tone="warn" />
        ) : (
          <Chip label="BLOCKED" tone="bad" />
        )}
      </div>
      <p className="pt-2 text-sm leading-relaxed text-[var(--dim)]">{state.detail}</p>
      <ol className="list-decimal space-y-1 pt-3 pl-5 text-sm leading-relaxed text-[var(--dim)]">
        <li>Uruchom workera CodeSpace na PC/VPS (tam żyje Docker — nie w APK).</li>
        <li>Upewnij się, że telefon go widzi (ta sama sieć albo Tailscale).</li>
        <li>Wpisz adres workera, np. <span className="mono">http://100.x.y.z:PORT</span>, i zapisz — apka sprawdzi <span className="mono">GET /health</span>.</li>
      </ol>
      <label className="block pt-4 text-sm font-bold" htmlFor="cs-worker-url">Adres workera</label>
      <input
        id="cs-worker-url"
        className="cs-input mono mt-1"
        inputMode="url"
        autoCapitalize="off"
        autoCorrect="off"
        placeholder="http://100.64.0.1:8788"
        value={url}
        onChange={(e) => { setUrl(e.target.value); setInvalid(false); }}
      />
      <label className="block pt-3 text-sm font-bold" htmlFor="cs-worker-token">
        Token sesji (opcjonalny{hasWorkerToken() ? ", ustawiony" : ""})
      </label>
      <input
        id="cs-worker-token"
        className="cs-input mono mt-1"
        type="password"
        autoComplete="off"
        placeholder="Bearer token — trzymany tylko w sessionStorage"
        value={token}
        onChange={(e) => setToken(e.target.value)}
      />
      {invalid && (
        <p className="pt-2 text-sm font-bold" style={{ color: "var(--broken)" }}>
          Niepoprawny adres: wymagany pełny http(s)://host:port.
        </p>
      )}
      <div className="flex flex-wrap gap-2 pt-4">
        <button
          type="button"
          className="cs-btn cs-btn-primary"
          onClick={() => {
            const clean = normalizeWorkerUrl(url);
            if (url.trim() && !clean) { setInvalid(true); return; }
            saveWorkerConfig(clean, token);
            setToken("");
            onSaved({ url: clean });
          }}
        >
          <Plug size={18} /> Zapisz i sprawdź workera
        </button>
        {config.url && (
          <button
            type="button"
            className="cs-btn cs-btn-danger"
            onClick={() => { saveWorkerConfig("", ""); setUrl(""); onSaved({ url: "" }); }}
          >
            Odepnij workera
          </button>
        )}
      </div>
    </div>
  );
}

// v39: główny przepływ Mini IDE — domyślny backend Docker Sandbox,
// samo-spięcie, zero pól technicznych (adres/token workera PC tylko
// w opcjach zaawansowanych niżej). Status ze źródłem i czasem;
// bez PAT fail-closed GATED + jeden klik „Podłącz”.
function CodingBackendCard({ notice }: { notice: (msg: string) => void }) {
  const qc = useQueryClient();
  const backend = useQuery({
    queryKey: ["codingBackend"],
    queryFn: () => api.codingBackendState({}),
    refetchInterval: 30_000,
  });
  const [task, setTask] = useState("");
  const [command, setCommand] = useState("echo osa-coding-framework && uname -a");
  const [armed, setArmed] = useState(false);
  const [result, setResult] = useState("");
  const run = useMutation({
    mutationFn: () => api.codingTaskRun({
      task: task.trim(), command: command.trim(), gateApproved: true,
    }),
    onSuccess: (r) => {
      setArmed(false);
      setResult(`${r.status} exit=${r.exitCode ?? "—"} · receipt #${r.receiptHash.slice(0, 12)} — ${r.detail}`);
      notice(`Zadanie kodowe: ${r.status} (receipt #${r.receiptHash.slice(0, 12)})`);
      void qc.invalidateQueries({ queryKey: ["codingBackend"] });
      void qc.invalidateQueries({ queryKey: ["listCodeTasks"] });
      void qc.invalidateQueries({ queryKey: ["dockerSandbox"] });
    },
    onError: (e) => { setArmed(false); setResult(`UNKNOWN: ${errText(e)}`); },
  });
  const d = backend.data;
  return (
    <div className="cs-card">
      <div className="flex flex-wrap items-center gap-2">
        <Plug size={18} aria-hidden />
        <strong>Backend Mini IDE: Docker Sandbox (domyślny)</strong>
        {backend.isPending ? <Chip label="SPRAWDZAM…" tone="dim" pulse />
          : backend.isError ? <Chip label="UNKNOWN" tone="bad" />
          : d?.status === "CONNECTED" ? <Chip label="POŁĄCZONE" tone="ok" />
          : <Chip label={d?.status ?? "UNKNOWN"} tone="warn" />}
      </div>
      <p className="pt-2 text-sm leading-relaxed text-[var(--dim)]">
        {backend.isError
          ? `Status UNKNOWN: ${errText(backend.error)}`
          : d?.detail ?? "Sprawdzam domyślny backend…"}
      </p>
      {d && (
        <p className="mono pt-1 text-xs text-[var(--dim)]">
          źródło: {d.source} · {fmtTime(d.updatedAt)} · framework: {d.framework.join(" → ")}
        </p>
      )}
      {d && !d.tokenSet && (
        <button
          type="button"
          className="cs-btn cs-btn-primary mt-3"
          onClick={() => document.getElementById("cs-docker-panel")?.scrollIntoView({ behavior: "smooth" })}
        >
          <Plug size={18} /> Podłącz
        </button>
      )}
      <div className="space-y-2 pt-4">
        <strong className="text-sm">Zadanie kodowe (S05 → Harness → Gate 0 → sandbox → receipt)</strong>
        <input
          className="cs-input"
          aria-label="Zadanie kodowe"
          placeholder="Co ma zrobić agent kodujący? np. Sprawdź środowisko sandboxa"
          value={task}
          onChange={(e) => { setTask(e.target.value); setArmed(false); }}
        />
        <input
          className="cs-input mono"
          aria-label="Komenda w sandboxie"
          placeholder="Komenda do wykonania w Docker Sandbox"
          value={command}
          onChange={(e) => { setCommand(e.target.value); setArmed(false); }}
        />
        <button
          type="button"
          className="cs-btn cs-btn-primary"
          disabled={run.isPending || !task.trim() || !command.trim()}
          onClick={() => { if (!armed) { setArmed(true); return; } run.mutate(); }}
        >
          <Play size={18} /> {run.isPending ? "Wykonuję w sandboxie…" : armed ? "Gate 0: zatwierdzam wykonanie" : "Wykonaj zadanie (Gate 0)"}
        </button>
        {result && <p className="text-sm leading-relaxed" role="status">{result}</p>}
      </div>
    </div>
  );
}

type ExecEntry = { label: string; at: string; result?: ExecResult; blocked?: string };

function ExecPanel({
  kind,
  title,
  hint,
  config,
  online,
  workerDetail,
  onSeal,
}: {
  kind: "terminal" | "build" | "test";
  title: string;
  hint: string;
  config: WorkerConfig;
  online: boolean;
  workerDetail: string;
  onSeal: (entry: ExecEntry) => void;
}) {
  const [command, setCommand] = useState("");
  const [running, setRunning] = useState(false);
  const [history, setHistory] = useState<ExecEntry[]>([]);
  const run = async () => {
    if (kind === "terminal" && !command.trim()) return;
    setRunning(true);
    const label = kind === "terminal" ? `$ ${command.trim()}` : kind.toUpperCase();
    try {
      const result = await execOnWorker(config, kind, kind === "terminal" ? command.trim() : undefined);
      setHistory((h) => [{ label, at: new Date().toISOString(), result }, ...h]);
      if (kind === "terminal") setCommand("");
    } catch (e) {
      setHistory((h) => [{ label, at: new Date().toISOString(), blocked: errText(e) }, ...h]);
    } finally {
      setRunning(false);
    }
  };
  if (!online) {
    return (
      <Blocked
        title={`${title} wymaga workera`}
        detail={`${workerDetail} ${hint} W APK nie ma Dockera ani shella — nic tu nie wykona się lokalnie i nie pokażę wymyślonego wyniku.`}
      />
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--dim)]">{hint} Wykonanie: worker, nie telefon.</p>
      {kind === "terminal" ? (
        <div className="flex gap-2">
          <input
            className="cs-input mono"
            aria-label="Komenda terminala na workerze"
            placeholder="np. git status --short"
            autoCapitalize="off"
            autoCorrect="off"
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void run(); }}
          />
          <button type="button" className="cs-btn cs-btn-primary shrink-0" disabled={running || !command.trim()} onClick={() => void run()}>
            {running ? <RefreshCw size={18} className="animate-spin" /> : <Play size={18} />} Run
          </button>
        </div>
      ) : (
        <button type="button" className="cs-btn cs-btn-primary" disabled={running} onClick={() => void run()}>
          {running ? <RefreshCw size={18} className="animate-spin" /> : <Play size={18} />}
          {running ? "Worker pracuje…" : `Uruchom ${title.toLowerCase()} na workerze`}
        </button>
      )}
      {history.length === 0 && (
        <p className="text-sm text-[var(--dim)]">Brak uruchomień w tej sesji. Wynik pojawi się tu dopiero z odpowiedzi workera.</p>
      )}
      {history.map((entry, i) => (
        <div key={`${entry.at}-${i}`} className="cs-card">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mono text-sm font-bold break-all">{entry.label}</span>
            <span className="text-xs text-[var(--dim)]">{fmtTime(entry.at)}</span>
            {entry.result &&
              (entry.result.exitCode === 0 ? (
                <Chip label="EXIT 0" tone="ok" />
              ) : entry.result.exitCode === null ? (
                <Chip label="EXIT UNKNOWN" tone="warn" />
              ) : (
                <Chip label={`EXIT ${entry.result.exitCode}`} tone="bad" />
              ))}
            {entry.result?.durationMs != null && (
              <span className="mono text-xs text-[var(--dim)]">{entry.result.durationMs} ms</span>
            )}
          </div>
          {entry.blocked ? (
            <p className="pt-2 text-sm" style={{ color: "var(--soon)" }}>BLOCKED: {entry.blocked}</p>
          ) : (
            <>
              {(entry.result?.stdout || entry.result?.stderr) ? (
                <pre className="cs-code mt-3">{[entry.result?.stdout, entry.result?.stderr].filter(Boolean).join("\n")}</pre>
              ) : (
                <p className="pt-2 text-sm text-[var(--dim)]">Worker zwrócił pusty stdout/stderr.</p>
              )}
              <button type="button" className="cs-btn mt-3" onClick={() => onSeal(entry)}>
                <ShieldCheck size={18} /> Draft receiptu z tego wyniku
              </button>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

export function CodeSpaceScreen(props: CodeSpaceProps) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<TabId>(() => {
    try {
      const saved = window.localStorage.getItem("osa-codespace-tab");
      return TABS.some((t) => t.id === saved) ? (saved as TabId) : "explorer";
    } catch { return "explorer"; }
  });
  const [config, setConfig] = useState<WorkerConfig>(() => loadWorkerConfig());
  const [worker, setWorker] = useState<WorkerState>({ status: "checking", detail: "Sprawdzam workera…" });
  const [isOnline, setIsOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  const probeSeq = useRef(0);

  const probe = useCallback(async (cfg: WorkerConfig) => {
    const seq = ++probeSeq.current;
    setWorker({ status: "checking", detail: cfg.url ? `Sprawdzam ${cfg.url}/health…` : "Sprawdzam konfigurację workera…" });
    const next = await probeWorker(cfg);
    if (probeSeq.current === seq) setWorker(next);
  }, []);

  useEffect(() => { void probe(config); }, [config, probe]);
  useEffect(() => {
    const on = () => { setIsOnline(true); void probe(config); };
    const off = () => setWorker({ status: "blocked", detail: "Telefon offline. Worker nieosiągalny — zakładki wykonawcze BLOCKED, lokalny Proof Center działa dalej." });
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, [config, probe]);
  useEffect(() => {
    try { durableSet("osa-codespace-tab", tab); } catch { /* ignore */ }
  }, [tab]);

  const workerOnline = worker.status === "online" && isOnline;

  // --- dane z workera (ładowane leniwie per zakładka, tylko gdy online) ---
  const [tree, setTree] = useState<Async<{ root: string; entries: TreeEntry[] }>>(idle);
  const [diff, setDiff] = useState<Async<{ diff: string; branch: string | null; filesChanged: number | null }>>(idle);
  const [problems, setProblems] = useState<Async<Problem[]>>(idle);
  const [checkpoints, setCheckpoints] = useState<Async<Checkpoint[]>>(idle);
  const [preview, setPreview] = useState<Async<string>>(idle);
  const [filter, setFilter] = useState("");

  const load = useCallback(
    async <T,>(setter: (a: Async<T>) => void, fn: () => Promise<T>) => {
      setter({ kind: "loading" });
      try { setter({ kind: "ok", data: await fn() }); }
      catch (e) { setter({ kind: "blocked", detail: errText(e) }); }
    },
    [],
  );

  useEffect(() => {
    if (!workerOnline) return;
    if (tab === "explorer" && tree.kind === "idle") void load(setTree, () => fetchTree(config));
    if (tab === "diff" && diff.kind === "idle") void load(setDiff, () => fetchDiff(config));
    if (tab === "problems" && problems.kind === "idle") void load(setProblems, () => fetchProblems(config));
    if (tab === "checkpoints" && checkpoints.kind === "idle") void load(setCheckpoints, () => fetchCheckpoints(config));
    if (tab === "preview" && preview.kind === "idle") void load(setPreview, () => fetchPreviewUrl(config));
  }, [tab, workerOnline, config, tree.kind, diff.kind, problems.kind, checkpoints.kind, preview.kind, load]);

  // reset cache workera po zmianie adresu / odzyskaniu połączenia
  useEffect(() => {
    setTree(idle()); setDiff(idle()); setProblems(idle()); setCheckpoints(idle()); setPreview(idle());
  }, [config.url]);

  // --- edytor ---
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [editorText, setEditorText] = useState("");
  const [editorBase, setEditorBase] = useState("");
  const [editorState, setEditorState] = useState<Async<{ language: string | null }>>(idle);
  const [saveArmed, setSaveArmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const dirty = openPath !== null && editorText !== editorBase;

  const openFile = async (path: string) => {
    setOpenPath(path);
    setTab("editor");
    setSaveArmed(false);
    setEditorState({ kind: "loading" });
    try {
      const file = await fetchFile(config, path);
      setEditorText(file.content);
      setEditorBase(file.content);
      setEditorState({ kind: "ok", data: { language: file.language } });
    } catch (e) {
      setEditorText(""); setEditorBase("");
      setEditorState({ kind: "blocked", detail: errText(e) });
    }
  };

  const saveOpenFile = async () => {
    if (!openPath) return;
    if (!saveArmed) { setSaveArmed(true); return; }
    setSaving(true);
    try {
      await saveFile(config, openPath, editorText);
      setEditorBase(editorText);
      setSaveArmed(false);
      setDiff(idle()); setProblems(idle());
      props.notice(`Zapisano na workerze: ${openPath} (potwierdzone { ok:true }).`);
    } catch (e) {
      props.notice(`Zapis BLOCKED: ${errText(e)}`);
    } finally { setSaving(false); }
  };

  // --- lokalne dane embedded: kolejka zadań Code ---
  const tasks = useQuery({
    queryKey: ["listCodeTasks"],
    queryFn: async (): Promise<{ tasks: { id: number; title: string; repo: string; status: "queued" | "blocked" | "done" }[] }> =>
      api.listCodeTasks({}),
  });
  const taskList = tasks.data?.tasks ?? [];
  const queueTask = useMutation({
    mutationFn: (title: string) =>
      api.createCodeTask({ title: title.slice(0, 280), repo: "HazEOskA/osa-proof", model: "OSA Auto" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["listCodeTasks"] });
      props.notice("Zadanie w lokalnej kolejce Code (queued). Wykonanie: karta Backend Mini IDE (Docker Sandbox) za Gate 0 — nic nie wykonało się samo.");
    },
    onError: (e) => props.notice(`Kolejka lokalna: błąd zapisu (${errText(e)}).`),
  });

  // --- agent chat ---
  const [agentInput, setAgentInput] = useState("");
  const [agentLog, setAgentLog] = useState<{ role: "user" | "agent" | "system"; text: string }[]>([]);
  const [agentBusy, setAgentBusy] = useState(false);
  const sendAgent = async () => {
    const prompt = agentInput.trim();
    if (!prompt || agentBusy) return;
    setAgentInput("");
    setAgentLog((l) => [...l, { role: "user", text: prompt }]);
    if (!workerOnline) {
      queueTask.mutate(prompt);
      setAgentLog((l) => [...l, {
        role: "system",
        text: "Wiadomość zapisana jako zadanie w lokalnej kolejce Code (queued), bez udawanej odpowiedzi agenta. Wykonanie kodowe: karta Backend Mini IDE → Docker Sandbox za Gate 0 (bez PAT: jeden klik Podłącz).",
      }]);
      return;
    }
    setAgentBusy(true);
    try {
      const reply = await agentOnWorker(config, prompt);
      setAgentLog((l) => [...l, { role: "agent", text: reply }]);
    } catch (e) {
      setAgentLog((l) => [...l, { role: "system", text: `BLOCKED: ${errText(e)}` }]);
    } finally { setAgentBusy(false); }
  };

  const sealExec = (entry: ExecEntry) => {
    props.sealDraft({
      title: `CodeSpace: ${entry.label}`.slice(0, 120),
      intent: "Dowód wykonania na workerze CodeSpace (wynik zaraportowany przez workera, gate człowieka przed pieczęcią).",
      payloadText: JSON.stringify(
        { source: "osa-codespace", worker: config.url, label: entry.label, at: entry.at, result: entry.result ?? null },
        null, 2,
      ).slice(0, 20000),
    });
  };

  const problemsCount = problems.kind === "ok" ? problems.data.length : null;
  const anchored = useMemo(() => props.receipts.filter((r) => r.anchorStatus === "anchored").length, [props.receipts]);
  const filteredTree = useMemo(() => {
    if (tree.kind !== "ok") return [];
    const q = filter.trim().toLowerCase();
    return q ? tree.data.entries.filter((e) => e.path.toLowerCase().includes(q)) : tree.data.entries;
  }, [tree, filter]);

  const workerBlockedDetail =
    worker.status === "online" && !isOnline
      ? "Telefon offline."
      : worker.status === "checking"
        ? "Sprawdzam workera…"
        : worker.detail;

  const pane = (content: ReactNode) => <section className="cs-pane" aria-label={TABS.find((t) => t.id === tab)?.label}>{content}</section>;
  const loading = (what: string) => (
    <p className="flex items-center gap-2 text-sm text-[var(--dim)]">
      <RefreshCw size={16} className="animate-spin" aria-hidden /> Pobieram {what} z workera…
    </p>
  );
  const refreshBtn = (onClick: () => void) => (
    <button type="button" className="cs-btn" onClick={onClick}>
      <RefreshCw size={16} /> Odśwież z workera
    </button>
  );

  let body: ReactNode = null;
  if (tab === "explorer") {
    body = !workerOnline ? (
      <Blocked title="Explorer wymaga workera" detail={`${workerBlockedDetail} Drzewo plików żyje na workerze — w APK nie ma workspace'u do pokazania.`} />
    ) : tree.kind === "loading" || tree.kind === "idle" ? loading("drzewo plików") :
      tree.kind === "blocked" ? <Blocked title="Explorer" detail={tree.detail}>{refreshBtn(() => void load(setTree, () => fetchTree(config)))}</Blocked> : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mono text-sm font-bold break-all">{tree.data.root}</span>
            <Chip label={`${tree.data.entries.length} WPISÓW`} tone="dim" />
            <span className="ml-auto">{refreshBtn(() => void load(setTree, () => fetchTree(config)))}</span>
          </div>
          <div className="relative">
            <Search size={18} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--dim)]" aria-hidden />
            <input className="cs-input pl-10" aria-label="Filtruj pliki" placeholder="Filtruj ścieżki…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          </div>
          {filteredTree.length === 0 ? (
            <p className="text-sm text-[var(--dim)]">Worker zaraportował pustą listę dla tego filtra.</p>
          ) : (
            <ul className="divide-y" style={{ borderColor: "var(--border)" }}>
              {filteredTree.slice(0, 400).map((entry) => (
                <li key={entry.path}>
                  <button
                    type="button"
                    className="cs-row-btn"
                    disabled={entry.kind === "dir"}
                    onClick={() => void openFile(entry.path)}
                    aria-label={entry.kind === "dir" ? `Katalog ${entry.path}` : `Otwórz ${entry.path} w edytorze`}
                  >
                    {entry.kind === "dir" ? <Folder size={18} style={{ color: "var(--cs-spray)" }} /> : <File size={18} className="text-[var(--dim)]" />}
                    <span className="mono min-w-0 flex-1 truncate text-[13px]">{entry.path}</span>
                    {entry.size != null && <span className="mono text-xs text-[var(--dim)]">{entry.size} B</span>}
                    {entry.kind === "file" && <ChevronRight size={16} className="text-[var(--dim)]" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {filteredTree.length > 400 && <p className="text-xs text-[var(--dim)]">Pokazuję pierwsze 400 z {filteredTree.length} — zawęź filtrem.</p>}
        </div>
      );
  } else if (tab === "editor") {
    body = !workerOnline ? (
      <Blocked title="Editor wymaga workera" detail={`${workerBlockedDetail} Pliki edytujesz na workerze; telefon pokazuje tylko to, co worker zwróci.`} />
    ) : !openPath ? (
      <Blocked title="Brak otwartego pliku" detail="Wybierz plik w Explorerze. Edytor nie wymyśla zawartości — pokazuje wyłącznie treść zwróconą przez workera.">
        <button type="button" className="cs-btn cs-btn-primary mt-3" onClick={() => setTab("explorer")}>
          <FolderTree size={18} /> Idź do Explorera
        </button>
      </Blocked>
    ) : editorState.kind === "loading" ? loading(openPath) :
      editorState.kind === "blocked" ? <Blocked title={openPath} detail={editorState.detail} /> : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mono text-sm font-bold break-all">{openPath}</span>
            {editorState.kind === "ok" && editorState.data.language && <Chip label={editorState.data.language.toUpperCase()} tone="dim" />}
            <Chip label={dirty ? "NIEZAPISANE ZMIANY" : "ZGODNY Z WORKEREM"} tone={dirty ? "warn" : "ok"} />
            <span className="mono text-xs text-[var(--dim)]">{editorText.split("\n").length} linii · {editorText.length} znaków</span>
          </div>
          <textarea
            className="cs-editor"
            aria-label={`Edytor pliku ${openPath}`}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            value={editorText}
            onChange={(e) => { setEditorText(e.target.value); setSaveArmed(false); }}
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" className={`cs-btn ${saveArmed ? "cs-btn-danger" : "cs-btn-primary"}`} disabled={!dirty || saving} onClick={() => void saveOpenFile()}>
              {saving ? <RefreshCw size={18} className="animate-spin" /> : <Save size={18} />}
              {saveArmed ? "Gate: potwierdź zapis na workerze" : "Zapisz na workerze"}
            </button>
            <button type="button" className="cs-btn" disabled={!dirty} onClick={() => { setEditorText(editorBase); setSaveArmed(false); }}>
              Cofnij zmiany lokalne
            </button>
          </div>
          <p className="text-xs leading-relaxed text-[var(--dim)]">
            Zapis idzie na workera dopiero po potwierdzeniu gate'a. Sukces ogłaszam tylko po odpowiedzi workera {"{ ok:true }"}.
          </p>
        </div>
      );
  } else if (tab === "terminal" || tab === "build" || tab === "test") {
    body = (
      <ExecPanel
        key={tab}
        kind={tab}
        title={tab === "terminal" ? "Terminal" : tab === "build" ? "Build" : "Test"}
        hint={
          tab === "terminal"
            ? "Shell na workerze (POST /exec kind=terminal)."
            : tab === "build"
              ? "Komenda builda skonfigurowana na workerze (POST /exec kind=build, np. w Dockerze workera)."
              : "Testy skonfigurowane na workerze (POST /exec kind=test). PASS tylko z exitCode=0 workera."
        }
        config={config}
        online={workerOnline}
        workerDetail={workerBlockedDetail}
        onSeal={sealExec}
      />
    );
  } else if (tab === "diff") {
    body = !workerOnline ? (
      <Blocked title="Git Diff wymaga workera" detail={`${workerBlockedDetail} Diff liczy git na workerze — telefon nie ma repo.`} />
    ) : diff.kind === "loading" || diff.kind === "idle" ? loading("diff") :
      diff.kind === "blocked" ? <Blocked title="Git Diff" detail={diff.detail}>{refreshBtn(() => void load(setDiff, () => fetchDiff(config)))}</Blocked> : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {diff.data.branch && <Chip label={`BRANCH ${diff.data.branch}`} tone="dim" />}
            {diff.data.filesChanged != null && <Chip label={`${diff.data.filesChanged} PLIKÓW`} tone="dim" />}
            <span className="ml-auto">{refreshBtn(() => void load(setDiff, () => fetchDiff(config)))}</span>
          </div>
          {diff.data.diff.trim() === "" ? (
            <p className="flex items-center gap-2 text-sm"><CheckCircle2 size={18} style={{ color: "var(--working)" }} /> Worker zaraportował pusty diff (czysto).</p>
          ) : (
            <pre className="cs-code" aria-label="Git diff z workera">
              {diff.data.diff.split("\n").map((line, i) => (
                <div key={i} className={line.startsWith("+") && !line.startsWith("+++") ? "cs-diff-add" : line.startsWith("-") && !line.startsWith("---") ? "cs-diff-del" : line.startsWith("@@") ? "cs-diff-hunk" : undefined}>
                  {line || " "}
                </div>
              ))}
            </pre>
          )}
          <p className="text-xs text-[var(--dim)]">Merge/push tylko człowiek, poza tą zakładką — tu wyłącznie podgląd diffu z workera.</p>
        </div>
      );
  } else if (tab === "problems") {
    body = !workerOnline ? (
      <Blocked title="Problems wymaga workera" detail={`${workerBlockedDetail} Diagnostykę (typecheck/lint) liczy worker. Brak workera ≠ zero problemów.`} />
    ) : problems.kind === "loading" || problems.kind === "idle" ? loading("problemy") :
      problems.kind === "blocked" ? <Blocked title="Problems" detail={problems.detail}>{refreshBtn(() => void load(setProblems, () => fetchProblems(config)))}</Blocked> : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Chip label={`${problems.data.length} PROBLEMÓW`} tone={problems.data.some((p) => p.severity === "error") ? "bad" : problems.data.length ? "warn" : "ok"} />
            <span className="ml-auto">{refreshBtn(() => void load(setProblems, () => fetchProblems(config)))}</span>
          </div>
          {problems.data.length === 0 ? (
            <p className="flex items-center gap-2 text-sm"><CheckCircle2 size={18} style={{ color: "var(--working)" }} /> Worker zaraportował 0 problemów.</p>
          ) : (
            <ul className="space-y-2">
              {problems.data.map((p, i) => (
                <li key={i} className="cs-card">
                  <div className="flex flex-wrap items-center gap-2">
                    {p.severity === "error" ? <XCircle size={16} style={{ color: "var(--broken)" }} /> : <AlertTriangle size={16} style={{ color: "var(--soon)" }} />}
                    <span className="mono text-[13px] font-bold break-all">{p.path}{p.line != null ? `:${p.line}` : ""}</span>
                    <Chip label={p.severity.toUpperCase()} tone={p.severity === "error" ? "bad" : p.severity === "warning" ? "warn" : "dim"} />
                    {p.source && <span className="mono text-xs text-[var(--dim)]">{p.source}</span>}
                  </div>
                  <p className="pt-1 text-sm leading-relaxed">{p.message}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      );
  } else if (tab === "preview") {
    body = !workerOnline ? (
      <Blocked title="Preview wymaga workera" detail={`${workerBlockedDetail} Podgląd serwuje worker (dev server u niego), telefon tylko wyświetla iframe.`} />
    ) : preview.kind === "loading" || preview.kind === "idle" ? loading("adres podglądu") :
      preview.kind === "blocked" ? <Blocked title="Preview" detail={preview.detail}>{refreshBtn(() => void load(setPreview, () => fetchPreviewUrl(config)))}</Blocked> : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mono text-sm break-all">{preview.data}</span>
            <span className="ml-auto">{refreshBtn(() => void load(setPreview, () => fetchPreviewUrl(config)))}</span>
          </div>
          <iframe
            title="Podgląd z workera CodeSpace"
            src={preview.data}
            sandbox="allow-scripts allow-same-origin allow-forms"
            className="w-full rounded-2xl"
            style={{ height: "62dvh", border: "1px solid var(--border)", background: "#fff" }}
          />
          <p className="text-xs text-[var(--dim)]">Iframe z adresu zaraportowanego przez workera. Pusty/biały podgląd = worker nie serwuje aplikacji, nie sukces.</p>
        </div>
      );
  } else if (tab === "agent") {
    body = (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <strong>Agent: {props.agentName}</strong>
          {workerOnline ? <Chip label="LIVE PRZEZ WORKERA" tone="ok" /> : <Chip label="WORKER BLOCKED — TRYB KOLEJKI LOKALNEJ" tone="warn" />}
        </div>
        {!workerOnline && (
          <p className="text-sm leading-relaxed text-[var(--dim)]">
            {workerBlockedDetail} Wiadomość zapiszę jako zadanie w lokalnej kolejce Code (embedded, prawdziwy zapis w apce),
            ale odpowiedzi agenta nie będzie, dopóki worker nie wstanie. Zero udawanej rozmowy.
          </p>
        )}
        <div className="space-y-2" aria-live="polite">
          {agentLog.length === 0 && <p className="text-sm text-[var(--dim)]">Brak wiadomości w tej sesji.</p>}
          {agentLog.map((m, i) => (
            <div key={i} className="cs-card" style={m.role === "user" ? { marginLeft: "12%" } : { marginRight: "12%" }}>
              <p className="mono text-[10px] font-black tracking-widest text-[var(--dim)]">
                {m.role === "user" ? "TY" : m.role === "agent" ? props.agentName.toUpperCase() : "SYSTEM"}
              </p>
              <p className="pt-1 text-sm leading-relaxed whitespace-pre-wrap break-words">{m.text}</p>
            </div>
          ))}
          {agentBusy && <p className="flex items-center gap-2 text-sm text-[var(--dim)]"><RefreshCw size={16} className="animate-spin" /> Agent na workerze myśli…</p>}
        </div>
        <div className="flex gap-2">
          <input
            className="cs-input"
            aria-label="Wiadomość do agenta"
            placeholder={workerOnline ? "Napisz do agenta na workerze…" : "Zadanie do lokalnej kolejki Code…"}
            value={agentInput}
            onChange={(e) => setAgentInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void sendAgent(); }}
          />
          <button type="button" className="cs-btn cs-btn-primary shrink-0" disabled={agentBusy || !agentInput.trim()} onClick={() => void sendAgent()}>
            <Send size={18} /> {workerOnline ? "Wyślij" : "Kolejkuj"}
          </button>
        </div>
        <div className="cs-card">
          <strong className="text-sm">Lokalna kolejka Code (embedded)</strong>
          {tasks.isPending ? <p className="pt-1 text-sm text-[var(--dim)]">Ładuję kolejkę z apki…</p> :
            tasks.isError ? <p className="pt-1 text-sm" style={{ color: "var(--broken)" }}>Błąd odczytu kolejki: {errText(tasks.error)}</p> :
            taskList.length === 0 ? <p className="pt-1 text-sm text-[var(--dim)]">Kolejka pusta.</p> : (
              <ul className="space-y-1 pt-2">
                {taskList.slice(0, 8).map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">{t.title}</span>
                    <span className="mono text-xs text-[var(--dim)]">{t.repo}</span>
                    <Chip label={t.status.toUpperCase()} tone={t.status === "done" ? "ok" : t.status === "blocked" ? "bad" : "warn"} />
                  </li>
                ))}
              </ul>
            )}
        </div>
      </div>
    );
  } else if (tab === "checkpoints") {
    body = (
      <div className="space-y-4">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <strong>Checkpointy workera</strong>
            {workerOnline && <span className="ml-auto">{refreshBtn(() => void load(setCheckpoints, () => fetchCheckpoints(config)))}</span>}
          </div>
          {!workerOnline ? (
            <Blocked title="Checkpointy workera" detail={`${workerBlockedDetail} Snapshoty workspace'u robi worker — bez niego lista jest BLOCKED, nie pusta.`} />
          ) : checkpoints.kind === "loading" || checkpoints.kind === "idle" ? loading("checkpointy") :
            checkpoints.kind === "blocked" ? <Blocked title="Checkpointy workera" detail={checkpoints.detail} /> :
            checkpoints.data.length === 0 ? <p className="text-sm text-[var(--dim)]">Worker zaraportował 0 checkpointów.</p> : (
              <ul className="space-y-2">
                {checkpoints.data.map((c) => (
                  <li key={c.id} className="cs-card">
                    <div className="flex flex-wrap items-center gap-2">
                      <History size={16} aria-hidden />
                      <strong className="text-sm">{c.label}</strong>
                      <span className="mono text-xs text-[var(--dim)]">{c.id}</span>
                      <span className="text-xs text-[var(--dim)]">{fmtTime(c.createdAt)}</span>
                    </div>
                    {c.receiptHash && <p className="mono pt-1 text-xs break-all text-[var(--dim)]">receipt: {shortHash(c.receiptHash)}</p>}
                    <button
                      type="button"
                      className="cs-btn mt-2"
                      onClick={() => props.sealDraft({
                        title: `Checkpoint CodeSpace: ${c.label}`.slice(0, 120),
                        intent: "Dowód checkpointu workspace'u zaraportowanego przez workera CodeSpace.",
                        payloadText: JSON.stringify({ source: "osa-codespace", worker: config.url, checkpoint: c }, null, 2),
                      })}
                    >
                      <ShieldCheck size={16} /> Draft receiptu checkpointu
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </div>
        <div className="space-y-2">
          <strong>Checkpointy dowodowe (lokalnie, embedded)</strong>
          <p className="text-sm text-[var(--dim)]">Ostatnie receipti z łańcucha apki — działają offline, bez workera.</p>
          {props.receipts.length === 0 ? (
            <p className="text-sm text-[var(--dim)]">Łańcuch pusty — brak receiptów.</p>
          ) : (
            <ul className="space-y-2">
              {props.receipts.slice(0, 6).map((r) => (
                <li key={r.id} className="cs-card flex flex-wrap items-center gap-2">
                  <span className="mono text-sm font-bold">#{r.id}</span>
                  <span className="min-w-0 flex-1 truncate text-sm">{r.title}</span>
                  <span className="mono text-xs text-[var(--dim)]">{shortHash(r.receiptHash)}</span>
                  <Chip label={r.anchorStatus.toUpperCase()} tone={r.anchorStatus === "anchored" ? "ok" : r.anchorStatus === "queued" ? "warn" : "dim"} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  } else if (tab === "proof") {
    body = (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <strong>Proof Center</strong>
          <Chip label={props.chain.integrity ? "CHAIN INTEGRITY PASS" : "CHAIN INTEGRITY FAIL"} tone={props.chain.integrity ? "ok" : "bad"} />
          <Chip label="ŹRÓDŁO: EMBEDDED (OFFLINE OK)" tone="dim" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            ["Receiptów", String(props.chain.count)],
            ["Zakotwiczonych", String(anchored)],
            ["Worker", workerOnline ? "ONLINE" : "BLOCKED"],
            ["Telefon", isOnline ? "ONLINE" : "OFFLINE"],
          ].map(([label, value]) => (
            <div key={label} className="cs-card text-center">
              <p className="text-[11px] font-black tracking-widest text-[var(--dim)] uppercase">{label}</p>
              <p className="pt-1 text-lg font-black">{value}</p>
            </div>
          ))}
        </div>
        <div className="cs-card space-y-1">
          <p className="mono text-xs break-all"><span className="text-[var(--dim)]">head&nbsp;&nbsp;</span>{props.chain.headHash || "—"}</p>
          <p className="mono text-xs break-all"><span className="text-[var(--dim)]">merkle</span> {props.chain.merkleRoot || "—"}</p>
        </div>
        <p className="text-sm leading-relaxed text-[var(--dim)]">
          CLAIM ≠ PROOF: wynik builda/testu/terminala staje się dowodem dopiero jako receipt zapieczętowany Twoim gate'em.
          Drafty z zakładek Build/Test/Terminal/Checkpoints lądują w formularzu receiptu — pieczęć zawsze ręką człowieka.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="cs-btn cs-btn-primary" onClick={() => props.go("receipts")}>
            <ShieldCheck size={18} /> Receipti i weryfikacja
          </button>
          <button type="button" className="cs-btn" onClick={() => props.go("create")}>
            Nowy receipt (gate)
          </button>
          <button type="button" className="cs-btn" onClick={() => setTab("checkpoints")}>
            <History size={18} /> Checkpointy
          </button>
        </div>
        {props.receipts.length > 0 && (
          <ul className="space-y-2">
            {props.receipts.slice(0, 5).map((r) => (
              <li key={r.id} className="cs-card flex flex-wrap items-center gap-2">
                <span className="mono text-sm font-bold">#{r.id}</span>
                <span className="min-w-0 flex-1 truncate text-sm">{r.title}</span>
                <span className="text-xs text-[var(--dim)]">{fmtTime(r.createdAt)}</span>
                <Chip label={r.anchorStatus.toUpperCase()} tone={r.anchorStatus === "anchored" ? "ok" : r.anchorStatus === "queued" ? "warn" : "dim"} />
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <div className="cs-root space-y-3 pt-2">
      <header className="cs-hero">
        <div className="relative z-[1] flex flex-wrap items-start gap-3">
          <button type="button" className="cs-btn shrink-0" onClick={props.onBack} aria-label="Wróć do sekcji Code">
            <ArrowLeft size={18} /> Code
          </button>
          <div className="min-w-0 flex-1">
            <span className="cs-tag text-[11px]">OSA CodeSpace</span>
            <h1 className="cs-title pt-2 text-[26px] leading-none">Mini IDE</h1>
            <p className="pt-2 text-sm leading-relaxed text-[var(--dim)]">
              Domyślny backend: Docker Sandbox (samo-spięcie, jeden klik Podłącz).
              Bez PAT: GATED fail-closed, nie teatr. Worker PC tylko jako opcja zaawansowana.
            </p>
          </div>
          <div className="flex flex-col items-end gap-1.5">
            {workerOnline ? <Chip label="WORKER ONLINE" tone="ok" /> : <Chip label="WORKER BLOCKED" tone="warn" />}
            {isOnline ? (
              <span className="flex items-center gap-1 text-xs font-bold text-[var(--dim)]"><Wifi size={14} /> telefon online</span>
            ) : (
              <span className="flex items-center gap-1 text-xs font-bold" style={{ color: "var(--soon)" }}><WifiOff size={14} /> telefon offline</span>
            )}
          </div>
        </div>
      </header>

      {/* v51: jeden status backendu = CodingBackendCard; panel niżej tylko link do Providers */}
      <CodingBackendCard notice={props.notice} />

      <div id="cs-docker-panel">
        <DockerSandboxPanel mode="codespace" onOpenSandbox={() => props.go("providers")} onOpenChat={() => props.go("chat")} />
      </div>

      <details className="cs-card">
        <summary className="cursor-pointer text-sm font-bold">
          Opcje zaawansowane: worker PC (adres + token) — niepotrzebne w głównym przepływie
        </summary>
        <div className="pt-3">
          <WorkerSetup config={config} state={worker} onSaved={setConfig} />
        </div>
      </details>

      <div className="cs-layout">
        <nav className="cs-tabs" role="tablist" aria-label="Zakładki CodeSpace">
          {TABS.map((t) => {
            const blockedBadge = t.needsWorker && !workerOnline;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className="cs-tab"
                onClick={() => setTab(t.id)}
              >
                {t.icon}
                <span>{t.label}</span>
                {t.id === "problems" && problemsCount !== null && problemsCount > 0 ? (
                  <span className="cs-tab-badge" style={{ color: "var(--broken)" }}>{problemsCount}</span>
                ) : blockedBadge ? (
                  <span className="cs-tab-badge" style={{ color: "var(--soon)" }}>BLOCKED</span>
                ) : null}
              </button>
            );
          })}
        </nav>
        {pane(body)}
      </div>
    </div>
  );
}

/** Wejście do CodeSpace z sekcji Code (minimalne wpięcie w App.tsx). */
export function CodeSpaceEntryButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className="cs-entry" onClick={onOpen} aria-label="Otwórz OSA Workspace — Loops, Context, Skills">
      <span className="flex flex-wrap items-center gap-3">
        <span className="cs-tag text-[10px]">v41</span>
        <span className="min-w-0 flex-1">
          <span className="cs-title block text-[17px]">OSA Workspace — Loops</span>
          <span className="block pt-0.5 text-sm text-[var(--dim)]">
            Loops · Context · Skills — prawdziwe metryki, zadania i receipty; Mini IDE jako legacy w środku.
          </span>
        </span>
        <ChevronRight size={22} aria-hidden />
      </span>
    </button>
  );
}
