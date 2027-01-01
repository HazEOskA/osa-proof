// Skills (OSA-SKILL-ENGINE-001 REV1, Faza 1): biblioteka 25 skilli,
// inspector manifestu/uprawnień, RUN za bramką człowieka, historia wykonań
// z receiptami i artefaktami, import manifestu/SKILL.md (nieaktywny
// domyślnie) i globalny STOP. Dane tylko z akcji sk* — brak danych to
// błąd/UNKNOWN, nigdy fikcja. Faza 4: Composer/Passport/Replay/Genome/Dojo/Marketplace.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ArrowLeft,
  BookOpen,
  Check,
  Code,
  Cpu,
  Download,
  FlaskConical,
  GitBranch,
  Globe,
  Hash,
  KeyRound,
  Layers,
  Lock,
  MessageSquare,
  Mic,
  Network,
  OctagonX,
  PenLine,
  Play,
  Puzzle,
  Receipt,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  Upload,
  Wand,
  Workflow,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { api, type ApiResponse } from "../api";

type SkState = ApiResponse<typeof api, "skGetState">;

// ---- normalizacja (backend może zwracać JSON-stringi albo tablice) ----
type Skill = {
  id: string;
  code: string;
  name: string;
  description: string;
  version: string;
  status: string;
  active: boolean;
  executor: string | null;
  manifestJson: unknown;
  integrityHash: string | null;
  grantedPermissions: string[];
  requestedPermissions: string[];
  lastTest: unknown;
  runCount: number;
};
type Execution = {
  id: string;
  skillId: string;
  projectId: string;
  executorId: string;
  verifierId: string;
  status: string;
  inputJson: unknown;
  outputJson: unknown;
  artifactHash: string | null;
  receiptId: string | null;
  receiptHash: string | null;
  attempts: number;
  costCents: number;
  error: string | null;
  createdAt: unknown;
};
type Artifact = {
  id: string;
  executionId: string;
  projectId: string;
  kind: string;
  hash: string;
  contentJson: unknown;
  createdAt: unknown;
};

const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {};
const str = (v: unknown, fb = ""): string =>
  v == null ? fb : typeof v === "string" ? v : String(v);
const strOrNull = (v: unknown): string | null => {
  const s = str(v).trim();
  return s ? s : null;
};
const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const bool = (v: unknown): boolean => v === true || v === 1 || v === "true" || v === "1";
function arrStr(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => str(x)).filter(Boolean);
  if (typeof v === "string" && v.trim()) {
    try {
      const p: unknown = JSON.parse(v);
      if (Array.isArray(p)) return p.map((x) => str(x)).filter(Boolean);
    } catch {
      /* nie JSON — lista po przecinku */
    }
    return v.split(",").map((x) => x.trim()).filter(Boolean);
  }
  if (v && typeof v === "object") return Object.keys(rec(v));
  return [];
}
function parseMaybeJson(v: unknown): unknown {
  if (typeof v !== "string" || !v.trim()) return v;
  try {
    return JSON.parse(v) as unknown;
  } catch {
    return v;
  }
}
function pretty(v: unknown): string {
  if (v == null || v === "") return "—";
  const p = parseMaybeJson(v);
  return typeof p === "string" ? p : JSON.stringify(p, null, 2);
}
function fmtTime(v: unknown): string {
  const d = new Date(str(v));
  return Number.isNaN(d.getTime())
    ? str(v, "—")
    : d.toLocaleString("pl-PL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}
function msgFrom(r: unknown, fallback: string): string {
  const o = rec(r);
  const m = str(o.detail) || str(o.message) || str(o.status);
  if (o.ok === false) throw new Error(m || fallback);
  return m || fallback;
}

function normSkill(raw: unknown): Skill {
  const s = rec(raw);
  return {
    id: str(s.id),
    code: str(s.code, "S??"),
    name: str(s.name, str(s.id, "Skill")),
    description: str(s.description),
    version: str(s.version, "—"),
    status: str(s.status, "BRAK"),
    active: bool(s.active),
    executor: strOrNull(s.executor),
    manifestJson: s.manifestJson ?? s.manifest ?? null,
    integrityHash: strOrNull(s.integrityHash),
    grantedPermissions: arrStr(s.grantedPermissions),
    requestedPermissions: arrStr(s.requestedPermissions),
    lastTest: s.lastTest ?? null,
    runCount: num(s.runCount),
  };
}
function normExecution(raw: unknown): Execution {
  const e = rec(raw);
  return {
    id: str(e.id),
    skillId: str(e.skillId),
    projectId: str(e.projectId),
    executorId: str(e.executorId),
    verifierId: str(e.verifierId),
    status: str(e.status, "UNKNOWN"),
    inputJson: e.inputJson ?? null,
    outputJson: e.outputJson ?? null,
    artifactHash: strOrNull(e.artifactHash),
    receiptId: strOrNull(e.receiptId),
    receiptHash: strOrNull(e.receiptHash),
    attempts: num(e.attempts),
    costCents: num(e.costCents),
    error: strOrNull(e.error),
    createdAt: e.createdAt ?? null,
  };
}
function normArtifact(raw: unknown): Artifact {
  const a = rec(raw);
  return {
    id: str(a.id),
    executionId: str(a.executionId),
    projectId: str(a.projectId),
    kind: str(a.kind, "artefakt"),
    hash: str(a.hash),
    contentJson: a.contentJson ?? null,
    createdAt: a.createdAt ?? null,
  };
}

// ---- status / ikony / przykłady wejścia ----
type StatusChip = "WORKING" | "ADAPTER" | "GATED" | "BRAK";
function statusChip(status: string): StatusChip {
  const s = status.trim().toUpperCase();
  if (s === "WORKING" || s === "ACTIVE" || s === "READY" || s === "OK") return "WORKING";
  if (s === "ADAPTER") return "ADAPTER";
  if (s === "GATED" || s === "DISABLED" || s === "INACTIVE") return "GATED";
  return "BRAK"; // BRAK / MISSING / NONE / nieznany — uczciwie, bez udawania
}
const CHIP_COLOR: Record<StatusChip, string> = {
  WORKING: "#30D158",
  ADAPTER: "#0A84FF",
  GATED: "#FF9F0A",
  BRAK: "#FF453A",
};
const SKILL_ICONS: LucideIcon[] = [
  Sparkles, Search, Code, ShieldCheck, BookOpen, PenLine, Mic, Globe,
  Terminal, Workflow, Layers, MessageSquare, Cpu, GitBranch, Hash,
  KeyRound, Lock, Network, Puzzle, Receipt, Activity, Zap, Wand,
  FlaskConical, RefreshCw,
];
function skillIcon(code: string): LucideIcon {
  const n = parseInt(code.replace(/\D/g, ""), 10);
  return SKILL_ICONS[(Number.isFinite(n) ? n - 1 : 0) % SKILL_ICONS.length] ?? Sparkles;
}
function exampleInput(code: string): string {
  switch (code.trim().toUpperCase()) {
    case "S20":
      return JSON.stringify({ documents: [{ name: "notatka.md", kind: "text", text: "# Tytuł\nStatus: gotowe\nTermin: 2026-12-24" }] }, null, 2);
    case "S19":
      return JSON.stringify({ transcript: "Wklej transkrypt rozmowy…" }, null, 2);
    case "S15":
      return JSON.stringify({ sources: [{ title: "Źródło 1", text: "Wklej tekst źródła…" }] }, null, 2);
    case "S18":
      return JSON.stringify({ text: "TODO tekst do iteracji", iterations: 3, models: ["local-a", "local-b"], budgetCents: 0, criteria: { minLength: 20 } }, null, 2);
    case "S05":
      return JSON.stringify({ task: "Opisz zadanie kodowe…", mode: "queue", repo: "HazEOskA/osa-proof", model: "OSA Auto" }, null, 2);
    case "S13":
      return JSON.stringify({ question: "Pytanie do rady…", positions: [
        { agent: "agent-a", stance: "za", text: "Stanowisko z dowodem: 3 testy PASS.", confidence: 0.8 },
        { agent: "agent-b", stance: "przeciw", text: "Stanowisko przeciwne: ryzyko 1 blokera." },
      ] }, null, 2);
    case "S21":
      return JSON.stringify({ task: "Powtarzalne zadanie do zamiany w skill…", name: "Mój skill" }, null, 2);
    case "S01": return JSON.stringify({ transcript: "Osa, otwórz CodeSpace i pokaż status" }, null, 2);
    case "S02": return JSON.stringify({ brief: "Landing OSA Proof premium dark", variants: 3 }, null, 2);
    case "S03": return JSON.stringify({ title: "Rolka OSA", story: "Agent pyta przed działaniem. Receipt dowodzi wykonania. Człowiek zatwierdza bramkę." }, null, 2);
    case "S04": return JSON.stringify({ product: "OSA Proof", audience: "firmy z agentami AI", benefit: "dowód każdego wykonania" }, null, 2);
    case "S06": return JSON.stringify({ html: "<title>OSA Proof — weryfikowalni agenci AI</title><meta name=\"description\" content=\"Receipti i bramka człowieka\"><h1>OSA Proof</h1><p>Agent pyta przed działaniem i dowodzi receiptem.</p>", keywords: ["agent", "receipt"] }, null, 2);
    case "S07": return JSON.stringify({ brief: "Strona audytu bezpieczeństwa agentów AI", title: "OSA Audit", services: ["Audyt", "Wdrożenie", "Wsparcie"] }, null, 2);
    case "S08": return JSON.stringify({ snapshots: [{ name: "Rywal A", features: ["czat", "api"], previousFeatures: ["czat"], price: 49, previousPrice: 39 }] }, null, 2);
    case "S09": return JSON.stringify({ title: "Receipti", data: [{ label: "anchored", value: 24 }, { label: "pending", value: 4 }] }, null, 2);
    case "S10": return JSON.stringify({ concept: "Klikaj czerwone cele OSA na czas", title: "OSA Target" }, null, 2);
    case "S11": return JSON.stringify({ style: "drill", bpm: 142, key: "D minor" }, null, 2);
    case "S12": return JSON.stringify({ transcript: "Klient: potrzebujemy kontroli agentów.\nKlient: to za drogie, budżet 5000 zł.\nKlient: ryzyko wdrożenia jest duże." }, null, 2);
    case "S14": return JSON.stringify({ story: "Hook: agent pyta. Dowód: receipt. Finał: bramka człowieka." }, null, 2);
    case "S16": return JSON.stringify({ product: "OSA Proof" }, null, 2);
    case "S17": return JSON.stringify({ name: "OSA Guardian", size: 16 }, null, 2);
    case "S22": return JSON.stringify({ agentName: "Osman" }, null, 2);
    case "S23": return JSON.stringify({ executionId: "wklej-id-wykonania", mode: "replay" }, null, 2);
    case "S24": return JSON.stringify({ components: [{ code: "S20", permissions: ["read:project", "write:artifact"] }, { code: "S19", permissions: ["read:project", "write:artifact"] }] }, null, 2);
    case "S25": return JSON.stringify({ results: [{ agent: "osman", skill: "S20", score: 100, passed: true }] }, null, 2);
    default:
      return "{}";
  }
}
function runBlockReason(skill: Skill, stop: boolean): string | null {
  if (stop) return "Globalny STOP włączony";
  if (!skill.executor) return "Brak executora — skill nie ma czym wykonać";
  if (!skill.active) return "Skill nieaktywny — aktywuj w inspectorze";
  return null;
}

// ---- drobne komponenty (design premium dark jak NetworkGate) ----
function Card({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-[28px] px-5 py-4" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
      {children}
    </div>
  );
}
function SectionLabel({ children }: { children: ReactNode }) {
  return <h2 className="px-2 pt-6 pb-2 text-[15px] font-extrabold text-[var(--dim)]">{children}</h2>;
}
function Chip({ label, color }: { label: string; color: string }) {
  return (
    <span className="mono shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ color, border: `1px solid ${color}` }}>
      {label}
    </span>
  );
}
function Kv({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex gap-3 py-1.5 text-[13px] font-semibold">
      <span className="w-36 shrink-0 text-[var(--dim)]">{k}</span>
      <span className="min-w-0 flex-1 break-words">{v}</span>
    </div>
  );
}
const inputCls = "w-full rounded-2xl px-4 py-3 text-[15px] font-semibold text-[var(--text)] outline-none";
const inputStyle = { background: "var(--surface-2)", border: "1px solid var(--border)" } as const;
const monoCls = `${inputCls} mono text-[13px] leading-relaxed`;

export function SkillsScreen({ onBack }: { onBack: () => void }) {
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: ["skills"], queryFn: () => api.skGetState({}) });
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"ALL" | StatusChip | "ACTIVE">("ALL");

  // RUN panel
  const [inputJson, setInputJson] = useState("{}");
  const [projectId, setProjectId] = useState("osa-proof");
  const [executorId, setExecutorId] = useState("osman");
  const [verifierId, setVerifierId] = useState("osa-reviewer");
  const [estCost, setEstCost] = useState("0");
  const [gate, setGate] = useState(false);
  const [runResult, setRunResult] = useState("");

  // inspector / import
  const [grantDraft, setGrantDraft] = useState<string[]>([]);
  const [exportText, setExportText] = useState("");
  const [rollbackVersion, setRollbackVersion] = useState("");
  const [importMode, setImportMode] = useState<"manifest" | "skillmd">("manifest");
  const [importText, setImportText] = useState("");
  const [phase4Result, setPhase4Result] = useState("");

  const inspectorRef = useRef<HTMLDivElement>(null);
  const runRef = useRef<HTMLDivElement>(null);

  const data: SkState | undefined = state.data;
  const skills = useMemo(() => (data?.skills ?? []).map(normSkill), [data]);
  const executions = useMemo(() => (data?.executions ?? []).map(normExecution), [data]);
  const artifacts = useMemo(() => (data?.artifacts ?? []).map(normArtifact), [data]);
  const stop = bool(rec(data).stop);
  const selected = skills.find((s) => s.id === selectedId) ?? null;

  const selectSkill = (skill: Skill, scroll: "inspector" | "run" | null) => {
    setSelectedId(skill.id);
    setGrantDraft(skill.grantedPermissions.length ? skill.grantedPermissions : skill.requestedPermissions);
    setInputJson(exampleInput(skill.code));
    setExportText("");
    setRollbackVersion(skill.version === "—" ? "" : skill.version);
    setConfirm(null);
    if (scroll) {
      window.setTimeout(() => {
        (scroll === "run" ? runRef : inspectorRef).current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    }
  };
  // Domyślnie pierwszy skill w inspectorze (bez scrolla i bez nadpisywania RUN-a po wyborze użytkownika).
  useEffect(() => {
    if (!selectedId && skills.length > 0) {
      const first = skills[0]!;
      setSelectedId(first.id);
      setGrantDraft(first.grantedPermissions.length ? first.grantedPermissions : first.requestedPermissions);
      setInputJson(exampleInput(first.code));
      setRollbackVersion(first.version === "—" ? "" : first.version);
    }
  }, [skills, selectedId]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["skills"] });
    void queryClient.invalidateQueries({ queryKey: ["state"] });
  };
  const run = useMutation({
    mutationFn: async (fn: () => Promise<string>) => fn(),
    onSuccess: (msg) => {
      setNotice(msg);
      setError("");
      setConfirm(null);
      invalidate();
    },
    onError: (e) => {
      setError(e instanceof Error ? e.message : String(e));
      setNotice("");
      setConfirm(null);
      invalidate();
    },
  });
  const busy = run.isPending;

  const visible = skills.filter((s) => {
    if (filter === "ACTIVE" && !s.active) return false;
    if (filter !== "ALL" && filter !== "ACTIVE" && statusChip(s.status) !== filter) return false;
    const q = search.trim().toLowerCase();
    return !q || `${s.code} ${s.name} ${s.description} ${s.executor ?? ""}`.toLowerCase().includes(q);
  });
  const skillExecutions = selected ? executions.filter((e) => e.skillId === selected.id) : [];
  const skillArtifacts = artifacts.filter((a) => skillExecutions.some((e) => e.id === a.executionId));
  const manifest = selected ? rec(parseMaybeJson(selected.manifestJson)) : {};
  const manifestKeys = Object.keys(manifest).filter(
    (k) => !["description", "instructions", "prompt", "body"].includes(k.toLowerCase()),
  );

  const doRun = () => {
    if (!selected) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(inputJson) as unknown;
    } catch {
      setError("Input RUN nie jest poprawnym JSON-em — popraw i spróbuj jeszcze raz.");
      return;
    }
    void parsed;
    run.mutate(async () => {
      const r = await api.skRunSkill({
        skillId: selected.id,
        inputJson,
        projectId: projectId.trim(),
        executorId: executorId.trim(),
        verifierId: verifierId.trim(),
        estCostCents: Math.max(0, parseInt(estCost, 10) || 0),
        gateApproved: gate,
      });
      setRunResult(pretty(r));
      setGate(false);
      return msgFrom(r, `Wykonanie ${selected.code} zakończone — wynik w panelu RUN, dowód w historii.`);
    });
  };

  return (
    <>
      <div className="flex items-center gap-4 pt-2 pb-4">
        <button type="button" aria-label="Wróć" onClick={onBack} className="flex h-12 w-12 items-center justify-center rounded-full text-[var(--text)]" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
          <ArrowLeft size={22} />
        </button>
        <h1 className="flex-1 text-2xl font-extrabold">Skills</h1>
        <button type="button" aria-label="Odśwież Skills" onClick={() => void state.refetch()} className="flex h-12 w-12 items-center justify-center rounded-full text-[var(--text)]" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
          <RefreshCw size={20} />
        </button>
      </div>
      <p className="px-2 pb-2 text-[14px] leading-snug font-semibold text-[var(--dim)]">
        Biblioteka skilli OSA: manifest, uprawnienia, executor i dowód każdego wykonania (artefakt + receipt).
        RUN tylko dla aktywnego skillu z executorem i za bramką człowieka. CLAIM ≠ PROOF.
      </p>

      {notice && (
        <div className="mt-2 rounded-3xl px-5 py-4 font-bold" style={{ background: "var(--surface)", border: "1px solid var(--working)", color: "var(--working)" }}>
          {notice}
        </div>
      )}
      {error && (
        <div className="mt-2 rounded-3xl px-5 py-4 font-bold" style={{ background: "var(--surface)", border: "1px solid var(--broken)", color: "var(--broken)" }}>
          {error}
        </div>
      )}
      {state.isPending && <p className="px-2 pt-6 font-bold text-[var(--dim)]">Ładuję Skills…</p>}
      {state.isError && (
        <p className="px-2 pt-6 font-bold" style={{ color: "var(--broken)" }}>
          UNKNOWN: nie udało się odczytać Skills ({state.error instanceof Error ? state.error.message : "błąd"}).
        </p>
      )}

      {data && (
        <>
          {/* Globalny STOP */}
          <SectionLabel>Globalny STOP</SectionLabel>
          <Card>
            <div className="flex items-center gap-3">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full" style={{ background: stop ? "#FF453A" : "var(--surface-2)", color: stop ? "#fff" : "var(--text)" }}>
                <OctagonX size={24} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[17px] font-extrabold">{stop ? "STOP — wszystkie RUN-y zablokowane" : "Wyłączony — RUN-y za bramką człowieka"}</p>
                <p className="text-[13px] font-semibold text-[var(--dim)]">
                  Aktywnych skilli: {skills.filter((s) => s.active).length}/{skills.length} · wykonań: {executions.length} · artefaktów: {artifacts.length}
                </p>
              </div>
            </div>
            {confirm === "stop" ? (
              <div className="flex gap-2 pt-4">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    run.mutate(async () => {
                      const r = await api.skSetStop({ enabled: !stop, gateApproved: true });
                      return msgFrom(r, stop ? "Globalny STOP wyłączony." : "Globalny STOP WŁĄCZONY — RUN-y zablokowane.");
                    })
                  }
                  className="flex-1 rounded-full py-3 font-extrabold text-white"
                  style={{ background: stop ? "#30D158" : "#FF453A", minHeight: 48 }}
                >
                  Bramka człowieka: {stop ? "wyłącz STOP" : "włącz STOP"}
                </button>
                <button type="button" onClick={() => setConfirm(null)} className="rounded-full px-5 font-extrabold" style={{ background: "var(--surface-2)", border: "1px solid var(--border)", minHeight: 48 }}>
                  Anuluj
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirm("stop")}
                className="mt-4 w-full rounded-full py-3 font-extrabold"
                style={{ background: "var(--surface-2)", border: `1px solid ${stop ? "#30D158" : "#FF453A"}`, color: stop ? "#30D158" : "#FF453A", minHeight: 48 }}
              >
                {stop ? "Wyłącz globalny STOP" : "Włącz globalny STOP"}
              </button>
            )}
          </Card>

          {/* Skill Library */}
          <SectionLabel>Skill Library · {skills.length} skilli</SectionLabel>
          <div className="flex flex-col gap-2 px-1 pb-3">
            <input aria-label="Szukaj skillu" placeholder="Szukaj: kod, nazwa, executor…" className={inputCls} style={inputStyle} value={search} onChange={(e) => setSearch(e.target.value)} />
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filtr statusu skilli">
              {(["ALL", "WORKING", "ADAPTER", "GATED", "BRAK", "ACTIVE"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                  className="rounded-full px-4 py-2 text-[13px] font-extrabold"
                  style={{
                    background: filter === f ? "var(--surface-2)" : "transparent",
                    border: `1px solid ${filter === f ? "var(--accent)" : "var(--border)"}`,
                    color: filter === f ? "var(--text)" : "var(--dim)",
                    minHeight: 40,
                  }}
                >
                  {f === "ALL" ? "Wszystkie" : f === "ACTIVE" ? "Aktywne" : f}
                </button>
              ))}
            </div>
          </div>
          {visible.length === 0 && (
            <Card><p className="font-semibold text-[var(--dim)]">Brak skilli dla tego filtra/szukajki{skills.length === 0 ? " — biblioteka pusta (UNKNOWN, nie zgaduję listy)" : ""}.</p></Card>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {visible.map((skill) => {
              const Icon = skillIcon(skill.code);
              const chip = statusChip(skill.status);
              const blocked = runBlockReason(skill, stop);
              const isSel = selected?.id === skill.id;
              return (
                <div
                  key={skill.id}
                  className="flex flex-col overflow-hidden rounded-[28px] px-5 py-4"
                  style={{ background: "var(--surface)", border: `1px solid ${isSel ? "var(--accent)" : "var(--border)"}` }}
                >
                  <button type="button" aria-label={`Inspector skillu ${skill.code} ${skill.name}`} onClick={() => selectSkill(skill, "inspector")} className="text-left">
                    <span className="flex items-start gap-3">
                      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl" style={{ background: "var(--surface-2)", border: "1px solid var(--border)", color: CHIP_COLOR[chip] }}>
                        <Icon size={22} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="mono text-[12px] font-bold text-[var(--dim)]">{skill.code}</span>
                          <Chip label={chip} color={CHIP_COLOR[chip]} />
                          <Chip label={skill.active ? "AKTYWNY" : "NIEAKTYWNY"} color={skill.active ? "#30D158" : "#8E8E93"} />
                        </span>
                        <span className="block truncate pt-1 text-[16px] font-extrabold">{skill.name}</span>
                      </span>
                    </span>
                    {skill.description && (
                      <span className="block pt-2 text-[13px] leading-snug font-semibold text-[var(--dim)]">{skill.description}</span>
                    )}
                    <span className="block pt-2 text-[12px] font-semibold text-[var(--dim)]">
                      v{skill.version} · executor: {skill.executor ?? "BRAK"} · RUN-ów: {skill.runCount}
                      <br />
                      uprawnienia: {skill.grantedPermissions.length}/{skill.requestedPermissions.length} nadanych
                      {skill.grantedPermissions.length > 0 ? ` (${skill.grantedPermissions.slice(0, 3).join(", ")}${skill.grantedPermissions.length > 3 ? "…" : ""})` : ""}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={busy || !!blocked}
                    aria-label={blocked ? `RUN ${skill.code} zablokowany: ${blocked}` : `RUN ${skill.code} ${skill.name}`}
                    title={blocked ?? undefined}
                    onClick={() => selectSkill(skill, "run")}
                    className="mt-3 flex items-center justify-center gap-2 rounded-full py-2.5 font-extrabold text-white disabled:opacity-45"
                    style={{ background: blocked ? "var(--surface-2)" : "#0A84FF", color: blocked ? "var(--dim)" : "#fff", minHeight: 44 }}
                  >
                    <Play size={17} /> RUN
                  </button>
                  {blocked && <p className="pt-1.5 text-center text-[12px] font-bold" style={{ color: "#FF9F0A" }}>{blocked}</p>}
                </div>
              );
            })}
          </div>

          {/* Inspector */}
          <div ref={inspectorRef} className="scroll-mt-4">
            <SectionLabel>Inspector{selected ? ` · ${selected.code} ${selected.name}` : ""}</SectionLabel>
          </div>
          {!selected && <Card><p className="font-semibold text-[var(--dim)]">Wybierz skill z biblioteki, żeby zobaczyć manifest i uprawnienia.</p></Card>}
          {selected && (
            <Card>
              <div className="flex flex-wrap items-center gap-2">
                <Chip label={statusChip(selected.status)} color={CHIP_COLOR[statusChip(selected.status)]} />
                <Chip label={selected.active ? "AKTYWNY" : "NIEAKTYWNY"} color={selected.active ? "#30D158" : "#8E8E93"} />
                <span className="mono text-[12px] font-bold text-[var(--dim)]">{selected.id} · v{selected.version}</span>
              </div>
              {selected.description && <p className="pt-2 text-[14px] leading-snug font-semibold">{selected.description}</p>}
              <div className="pt-2">
                <Kv k="Executor / model" v={selected.executor ?? "BRAK — RUN zablokowany"} />
                <Kv k="Integrity hash" v={<span className="mono text-[12px] break-all">{selected.integrityHash ?? "UNKNOWN"}</span>} />
                <Kv k="RUN-ów" v={selected.runCount} />
                <Kv k="Ostatni test" v={selected.lastTest == null ? "brak wyniku testu" : <span className="mono text-[12px] whitespace-pre-wrap break-words">{pretty(selected.lastTest)}</span>} />
              </div>

              <p className="pt-4 pb-1 text-[14px] font-extrabold">Manifest</p>
              {manifestKeys.length === 0 && <p className="text-[13px] font-semibold text-[var(--dim)]">Brak czytelnych pól manifestu (UNKNOWN).</p>}
              {manifestKeys.slice(0, 14).map((k) => (
                <Kv key={k} k={k} v={<span className="mono text-[12px] break-words">{pretty(manifest[k]).slice(0, 400)}</span>} />
              ))}
              <details className="pt-2">
                <summary className="cursor-pointer text-[13px] font-extrabold text-[var(--dim)]">Surowy manifest JSON</summary>
                <pre className="mono mt-2 max-h-72 overflow-auto rounded-2xl p-4 text-[12px] leading-relaxed whitespace-pre-wrap break-words" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                  {pretty(selected.manifestJson)}
                </pre>
              </details>

              <p className="pt-4 pb-1 text-[14px] font-extrabold">Uprawnienia</p>
              <Kv k="Requested" v={selected.requestedPermissions.join(", ") || "brak"} />
              <Kv k="Granted" v={selected.grantedPermissions.join(", ") || "brak"} />
              {selected.requestedPermissions.length > 0 && (
                <div className="flex flex-col gap-1 pt-2">
                  <p className="text-[12px] font-bold text-[var(--dim)]">Nadaj przy aktywacji (bramka człowieka):</p>
                  {selected.requestedPermissions.map((p) => (
                    <label key={p} className="flex items-center gap-3 rounded-2xl px-4 py-2.5 text-[14px] font-bold" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                      <input
                        type="checkbox"
                        aria-label={`Uprawnienie ${p}`}
                        checked={grantDraft.includes(p)}
                        onChange={(e) => setGrantDraft(e.target.checked ? [...grantDraft, p] : grantDraft.filter((x) => x !== p))}
                        className="h-5 w-5 shrink-0"
                      />
                      <span className="mono text-[13px] break-all">{p}</span>
                    </label>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 pt-4">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    run.mutate(async () => {
                      const r = await api.skTestSkill({ skillId: selected.id, gateApproved: true });
                      return msgFrom(r, `Test ${selected.code}: ${pretty(r).slice(0, 300)}`);
                    })
                  }
                  className="flex items-center justify-center gap-2 rounded-full py-3 font-extrabold"
                  style={{ background: "var(--surface-2)", border: "1px solid var(--border)", minHeight: 48 }}
                >
                  <FlaskConical size={17} /> Test
                </button>
                {selected.active ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      confirm === "deactivate"
                        ? run.mutate(async () => msgFrom(await api.skDeactivateSkill({ skillId: selected.id, gateApproved: true }), `${selected.code} dezaktywowany.`))
                        : setConfirm("deactivate")
                    }
                    className="flex items-center justify-center gap-2 rounded-full py-3 font-extrabold"
                    style={{ background: confirm === "deactivate" ? "#FF453A" : "var(--surface-2)", color: confirm === "deactivate" ? "#fff" : "#FF453A", border: "1px solid #FF453A", minHeight: 48 }}
                  >
                    <X size={17} /> {confirm === "deactivate" ? "Bramka: dezaktywuj" : "Dezaktywuj"}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      confirm === "activate"
                        ? run.mutate(async () =>
                            msgFrom(
                              await api.skActivateSkill({ skillId: selected.id, grantedPermissions: grantDraft, gateApproved: true }),
                              `${selected.code} aktywowany z uprawnieniami: ${grantDraft.join(", ") || "brak"}.`,
                            ),
                          )
                        : setConfirm("activate")
                    }
                    className="flex items-center justify-center gap-2 rounded-full py-3 font-extrabold"
                    style={{ background: confirm === "activate" ? "#30D158" : "var(--surface-2)", color: confirm === "activate" ? "#fff" : "#30D158", border: "1px solid #30D158", minHeight: 48 }}
                  >
                    <Check size={17} /> {confirm === "activate" ? "Bramka: aktywuj" : "Aktywuj"}
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    run.mutate(async () => {
                      const r = await api.skExportSkill({ skillId: selected.id });
                      const o = rec(r);
                      setExportText(str(o.skillMd) || str(o.manifestJson) || pretty(r));
                      return msgFrom(r, `Eksport ${selected.code} gotowy poniżej.`);
                    })
                  }
                  className="flex items-center justify-center gap-2 rounded-full py-3 font-extrabold"
                  style={{ background: "var(--surface-2)", border: "1px solid var(--border)", minHeight: 48 }}
                >
                  <Download size={17} /> Eksport
                </button>
                <div className="flex gap-2">
                  <input aria-label="Wersja do rollbacku" placeholder="wersja" className={inputCls} style={inputStyle} value={rollbackVersion} onChange={(e) => setRollbackVersion(e.target.value)} />
                  <button
                    type="button"
                    disabled={busy || !rollbackVersion.trim()}
                    onClick={() =>
                      confirm === "rollback"
                        ? run.mutate(async () =>
                            msgFrom(
                              await api.skRollbackSkill({ skillId: selected.id, version: rollbackVersion.trim(), gateApproved: true }),
                              `${selected.code} cofnięty do wersji ${rollbackVersion.trim()}.`,
                            ),
                          )
                        : setConfirm("rollback")
                    }
                    className="shrink-0 rounded-full px-4 font-extrabold disabled:opacity-45"
                    style={{ background: confirm === "rollback" ? "#FF9F0A" : "var(--surface-2)", color: confirm === "rollback" ? "#fff" : "#FF9F0A", border: "1px solid #FF9F0A", minHeight: 48 }}
                  >
                    {confirm === "rollback" ? "Bramka: rollback" : "Rollback"}
                  </button>
                </div>
              </div>
              {confirm && ["activate", "deactivate", "rollback"].includes(confirm) && (
                <button type="button" onClick={() => setConfirm(null)} className="mt-2 w-full rounded-full py-2.5 font-extrabold" style={{ background: "var(--surface-2)", border: "1px solid var(--border)", minHeight: 44 }}>
                  Anuluj
                </button>
              )}
              {exportText && (
                <textarea aria-label="Wynik eksportu skillu" readOnly rows={8} className={`${monoCls} mt-3`} style={inputStyle} value={exportText} />
              )}

              <p className="pt-5 pb-1 text-[14px] font-extrabold">Historia wykonań skillu ({skillExecutions.length})</p>
              {skillExecutions.length === 0 && <p className="text-[13px] font-semibold text-[var(--dim)]">Brak wykonań tego skillu.</p>}
              {skillExecutions.slice(0, 10).map((e, i) => (
                <div key={e.id} className="py-2.5" style={i ? { borderTop: "1px solid var(--border)" } : undefined}>
                  <p className="flex flex-wrap items-center gap-2 font-extrabold">
                    <span className="mono text-[12px]">#{e.id}</span>
                    <Chip label={e.status.toUpperCase()} color={/ok|done|success|complete/i.test(e.status) ? "#30D158" : /fail|error|block/i.test(e.status) ? "#FF453A" : "#FF9F0A"} />
                    <span className="text-[12px] font-semibold text-[var(--dim)]">{fmtTime(e.createdAt)} · {e.projectId}</span>
                  </p>
                  <p className="mono pt-1 text-[12px] break-all text-[var(--dim)]">
                    receipt: {e.receiptId ? `#${e.receiptId} ${e.receiptHash?.slice(0, 16) ?? ""}…` : "brak"} · artefakt: {e.artifactHash ? `${e.artifactHash.slice(0, 16)}…` : "brak"}
                  </p>
                  {e.error && <p className="pt-1 text-[13px] font-bold" style={{ color: "var(--broken)" }}>{e.error}</p>}
                </div>
              ))}
              <p className="pt-4 pb-1 text-[14px] font-extrabold">Artefakty skillu ({skillArtifacts.length})</p>
              {skillArtifacts.length === 0 && <p className="text-[13px] font-semibold text-[var(--dim)]">Brak artefaktów tego skillu.</p>}
              {skillArtifacts.slice(0, 10).map((a, i) => (
                <div key={a.id} className="py-2" style={i ? { borderTop: "1px solid var(--border)" } : undefined}>
                  <p className="text-[13px] font-extrabold">{a.kind} <span className="font-semibold text-[var(--dim)]">· wykonanie #{a.executionId} · {fmtTime(a.createdAt)}</span></p>
                  <p className="mono text-[12px] break-all text-[var(--dim)]">{a.hash}</p>
                </div>
              ))}
            </Card>
          )}

          {/* RUN panel */}
          <div ref={runRef} className="scroll-mt-4">
            <SectionLabel>RUN{selected ? ` · ${selected.code} ${selected.name}` : ""}</SectionLabel>
          </div>
          <Card>
            {!selected && <p className="font-semibold text-[var(--dim)]">Wybierz skill z biblioteki.</p>}
            {selected && (
              <div className="flex flex-col gap-2">
                {runBlockReason(selected, stop) && (
                  <p className="rounded-2xl px-4 py-3 text-[13px] font-extrabold" style={{ background: "var(--surface-2)", border: "1px solid #FF9F0A", color: "#FF9F0A" }}>
                    RUN zablokowany: {runBlockReason(selected, stop)}.
                  </p>
                )}
                <label className="text-[13px] font-extrabold text-[var(--dim)]" htmlFor="skills-input">Input JSON</label>
                <textarea id="skills-input" aria-label="Input JSON wykonania" rows={6} className={monoCls} style={inputStyle} value={inputJson} onChange={(e) => setInputJson(e.target.value)} />
                <button type="button" onClick={() => setInputJson(exampleInput(selected.code))} className="self-start rounded-full px-4 py-2 text-[13px] font-extrabold" style={{ background: "var(--surface-2)", border: "1px solid var(--border)", minHeight: 40 }}>
                  Wstaw przykład dla {selected.code}
                </button>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input aria-label="projectId" placeholder="projectId" className={inputCls} style={inputStyle} value={projectId} onChange={(e) => setProjectId(e.target.value)} />
                  <input aria-label="Estymata kosztu w centach" inputMode="numeric" placeholder="Est. koszt (centy)" className={inputCls} style={inputStyle} value={estCost} onChange={(e) => setEstCost(e.target.value)} />
                  <input aria-label="executorId" placeholder="executorId" className={inputCls} style={inputStyle} value={executorId} onChange={(e) => setExecutorId(e.target.value)} />
                  <input aria-label="verifierId" placeholder="verifierId" className={inputCls} style={inputStyle} value={verifierId} onChange={(e) => setVerifierId(e.target.value)} />
                </div>
                <label className="flex items-center gap-3 rounded-2xl px-4 py-3 text-[14px] font-extrabold" style={{ background: "var(--surface-2)", border: `1px solid ${gate ? "#30D158" : "var(--border)"}` }}>
                  <input type="checkbox" aria-label="Bramka człowieka zatwierdzona" checked={gate} onChange={(e) => setGate(e.target.checked)} className="h-5 w-5 shrink-0" />
                  Bramka człowieka: zatwierdzam to wykonanie
                </label>
                <button
                  type="button"
                  disabled={busy || !!runBlockReason(selected, stop) || !gate || !projectId.trim() || !executorId.trim() || !verifierId.trim()}
                  onClick={doRun}
                  className="flex items-center justify-center gap-2 rounded-full py-3 font-extrabold text-white disabled:opacity-45"
                  style={{ background: "#0A84FF", minHeight: 48 }}
                >
                  <Play size={18} /> {busy ? "Wykonuję…" : `RUN ${selected.code}`}
                </button>
                {!gate && !runBlockReason(selected, stop) && (
                  <p className="text-center text-[12px] font-bold text-[var(--dim)]">Zaznacz bramkę człowieka, żeby odblokować RUN.</p>
                )}
                {runResult && (
                  <>
                    <p className="pt-2 text-[14px] font-extrabold">Wynik wykonania</p>
                    <pre className="mono max-h-80 overflow-auto rounded-2xl p-4 text-[12px] leading-relaxed whitespace-pre-wrap break-words" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                      {runResult}
                    </pre>
                  </>
                )}
              </div>
            )}
          </Card>

          {/* Execution History */}
          <SectionLabel>Execution History · {executions.length}</SectionLabel>
          <Card>
            {executions.length === 0 && <p className="font-semibold text-[var(--dim)]">Brak wykonań. Pierwszy RUN za bramką człowieka zapisze tu dowód.</p>}
            {executions.slice(0, 30).map((e, i) => {
              const skill = skills.find((s) => s.id === e.skillId);
              return (
                <div key={e.id} className="py-3" style={i ? { borderTop: "1px solid var(--border)" } : undefined}>
                  <p className="flex flex-wrap items-center gap-2 font-extrabold">
                    <span>{skill ? `${skill.code} ${skill.name}` : e.skillId}</span>
                    <Chip label={e.status.toUpperCase()} color={/ok|done|success|complete/i.test(e.status) ? "#30D158" : /fail|error|block/i.test(e.status) ? "#FF453A" : "#FF9F0A"} />
                  </p>
                  <p className="pt-0.5 text-[13px] font-semibold text-[var(--dim)]">
                    #{e.id} · {fmtTime(e.createdAt)} · projekt {e.projectId || "—"} · executor {e.executorId || "—"} · verifier {e.verifierId || "—"} · próby {e.attempts} · koszt {e.costCents} centów
                  </p>
                  <p className="mono pt-1 text-[12px] break-all text-[var(--dim)]">
                    receipt: {e.receiptId ? `#${e.receiptId} ${e.receiptHash ?? ""}` : "brak"}<br />
                    artefakt: {e.artifactHash ?? "brak"}
                  </p>
                  {e.error && <p className="pt-1 text-[13px] font-bold" style={{ color: "var(--broken)" }}>{e.error}</p>}
                  {(e.outputJson != null && e.outputJson !== "") && (
                    <details className="pt-1">
                      <summary className="cursor-pointer text-[13px] font-extrabold text-[var(--dim)]">Output</summary>
                      <pre className="mono mt-2 max-h-56 overflow-auto rounded-2xl p-4 text-[12px] whitespace-pre-wrap break-words" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                        {pretty(e.outputJson)}
                      </pre>
                    </details>
                  )}
                </div>
              );
            })}
            {artifacts.length > 0 && (
              <>
                <p className="pt-4 pb-1 text-[14px] font-extrabold">Artefakty ({artifacts.length})</p>
                {artifacts.slice(0, 20).map((a, i) => (
                  <div key={a.id} className="py-2" style={i ? { borderTop: "1px solid var(--border)" } : undefined}>
                    <p className="text-[13px] font-extrabold">{a.kind} <span className="font-semibold text-[var(--dim)]">· wykonanie #{a.executionId} · {a.projectId} · {fmtTime(a.createdAt)}</span></p>
                    <p className="mono text-[12px] break-all text-[var(--dim)]">{a.hash}</p>
                  </div>
                ))}
              </>
            )}
          </Card>

          {/* Import */}
          <SectionLabel>Import skillu</SectionLabel>
          <Card>
            <p className="pb-3 text-[13px] leading-snug font-semibold text-[var(--dim)]">
              Zaimportowany skill ląduje <b>nieaktywny</b> — aktywacja osobno, za bramką człowieka i z jawnym
              nadaniem uprawnień w inspectorze. Import niczego nie uruchamia.
            </p>
            <div className="flex rounded-full p-1" style={{ background: "var(--surface-2)" }} role="radiogroup" aria-label="Format importu">
              {([["manifest", "Manifest JSON"], ["skillmd", "SKILL.md"]] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={importMode === id}
                  onClick={() => setImportMode(id)}
                  className="flex-1 rounded-full py-2.5 text-sm font-extrabold"
                  style={importMode === id ? { background: "var(--border)" } : { color: "var(--dim)" }}
                >
                  {label}
                </button>
              ))}
            </div>
            <textarea
              aria-label={importMode === "manifest" ? "Manifest JSON do importu" : "SKILL.md do importu"}
              rows={8}
              placeholder={importMode === "manifest" ? '{"code":"S26","name":"…","version":"1.0.0",…}' : "# Nazwa skillu\n\nOpis, instrukcje, uprawnienia…"}
              className={`${monoCls} mt-3`}
              style={inputStyle}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
            />
            {confirm === "import" ? (
              <div className="flex gap-2 pt-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    run.mutate(async () => {
                      const r = await api.skImportSkill(
                        importMode === "manifest"
                          ? { manifestJson: importText, gateApproved: true }
                          : { skillMd: importText, gateApproved: true },
                      );
                      setImportText("");
                      return msgFrom(r, "Skill zaimportowany jako NIEAKTYWNY — aktywuj go w inspectorze za bramką.");
                    })
                  }
                  className="flex flex-1 items-center justify-center gap-2 rounded-full py-3 font-extrabold text-white"
                  style={{ background: "#30D158", minHeight: 48 }}
                >
                  <Upload size={17} /> Bramka człowieka: importuj (nieaktywny)
                </button>
                <button type="button" onClick={() => setConfirm(null)} className="rounded-full px-5 font-extrabold" style={{ background: "var(--surface-2)", border: "1px solid var(--border)", minHeight: 48 }}>
                  Anuluj
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={busy || !importText.trim()}
                onClick={() => {
                  if (importMode === "manifest") {
                    try {
                      JSON.parse(importText) as unknown;
                    } catch {
                      setError("Manifest importu nie jest poprawnym JSON-em.");
                      return;
                    }
                  }
                  setError("");
                  setConfirm("import");
                }}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-full py-3 font-extrabold disabled:opacity-45"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)", minHeight: 48 }}
              >
                <Upload size={17} /> Importuj skill (nieaktywny domyślnie)
              </button>
            )}
          </Card>

          {/* Faza 4: Composer / Passport / Replay / Genome / Dojo / Marketplace */}
          <SectionLabel>Composer · Passport · Replay · Genome · Dojo</SectionLabel>
          <Card>
            <p className="text-[13px] font-semibold text-[var(--dim)]">
              Workflow z bramkami między krokami, paszport kompetencji bez sekretów, replay zapisu vs re-execute,
              genome bez eskalacji uprawnień, benchmark Dojo i lokalny Marketplace. Każda operacja za bramką człowieka.
            </p>
            <div className="grid gap-2 pt-3 sm:grid-cols-2">
              {([
                ["Composer: S20 → S19", async () => pretty(await api.skComposeWorkflow({ name: "Dokument do raportu", projectId, executorId, verifierId, gateApproved: true, maxTotalCostCents: 0, steps: [
                  { skillId: "S20", inputJson: JSON.stringify({ text: "Faktura 2026-12-24 kwota 100 PLN. Kontakt osa@example.com." }), gateApproved: true },
                  { skillId: "S19", inputJson: JSON.stringify({ transcript: "Decyzja: wysyłamy raport. Zadanie: Osa do piątku." }), gateApproved: true },
                ] }))],
                ["Passport: eksport Osmana", async () => { const r = await api.skPassportExport({ agentName: "Osman" }); setExportText(r.packageJson); return `Passport wyeksportowany, integrity ${r.integrityHash.slice(0, 16)}… Pakiet w polu eksportu inspectora.`; }],
                ["Replay ostatniego wykonania", async () => executions[0] ? pretty(await api.skReplayExecution({ executionId: executions[0].id, mode: "replay" })) : "UNKNOWN: brak wykonań do replay."],
                ["Genome: S20+S19", async () => pretty(await api.skGenomeCompose({ name: "Dok+Spotkanie", skillId: `genome-${Date.now().toString(36)}`, componentSkillIds: ["S20", "S19"], gateApproved: true }))],
                ["Dojo: benchmark S20/S19", async () => pretty(await api.skDojoBenchmark({ projectId, executorId, verifierId, gateApproved: true, tasks: [
                  { skillId: "S20", inputJson: JSON.stringify({ text: "Kontakt osa@example.com kwota 50 PLN." }), expectedIncludes: "osa@example.com", agentLabel: executorId },
                  { skillId: "S19", inputJson: JSON.stringify({ transcript: "Decyzja: startujemy." }), expectedIncludes: "Decyzja", agentLabel: executorId },
                ] }))],
                ["Marketplace: eksport katalogu", async () => { const r = await api.skMarketplaceExport({}); setExportText(r.packageJson); return `Marketplace: ${r.count} pakietów bez sekretów, w polu eksportu inspectora.`; }],
              ] as [string, () => Promise<string>][]).map(([label, fn]) => (
                <button key={label} type="button" disabled={busy}
                  onClick={() => run.mutate(async () => { const out = await fn(); setPhase4Result(out); return `${label}: wykonane, wynik poniżej.`; })}
                  className="rounded-full px-4 py-3 text-[13px] font-extrabold disabled:opacity-45"
                  style={{ background: "var(--surface-2)", border: "1px solid var(--border)", minHeight: 48 }}>
                  Bramka: {label}
                </button>
              ))}
            </div>
            {phase4Result && (
              <textarea aria-label="Wynik Fazy 4" readOnly rows={10} className={`${monoCls} mt-3`} style={inputStyle} value={phase4Result} />
            )}
          </Card>
          <p className="flex items-center gap-2 px-2 pt-4 pb-2 text-[12px] font-semibold text-[var(--dim)]">
            <Receipt size={14} /> Każde wykonanie dowodzi artefakt + receipt w łańcuchu OSA Proof.
            <ShieldCheck size={14} /> Aktywacja i RUN zawsze za bramką człowieka.
          </p>
        </>
      )}
    </>
  );
}
