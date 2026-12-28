// Workspace Loops (APK v41) — przebudowa CodeSpace Mini IDE na
// Workspace 1:1 wygląd Google Stitch Loop demo: ciemny panel,
// przełącznik workspace, zakładki Loops/Context/Skills, karty loopów
// ze sparkline z prawdziwych metryk, szczegóły loopa (wykres, delta,
// Tasks/Skills/Activity, skill .md), czat z chipem kontekstu i
// sugestiami za Gate 0. Dane wyłącznie z akcji embedded
// workspace*/loops*/loop*/context*/skillFromTask + skGetState
// (katalog S01–S25). Brak danych = uczciwy pusty stan/UNKNOWN/GATED.
import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft, Check, ChevronDown, Copy, Download, FileText, Layers,
  Plus, RefreshCw, Repeat, Send, Sparkles, Terminal,
} from "lucide-react";
import { api, type ApiResponse } from "../api";

type Loop = ApiResponse<typeof api, "loopsList">["loops"][number];
type CtxFile = ApiResponse<typeof api, "contextList">["files"][number];

const BG = "#101216", PANEL = "#171a21", PANEL2 = "#1e222c", LINE = "#2a2f3a";
const TXT = "#f2f4f8", DIM = "#9aa3b2", ACC = "#7dd3fc";
const STATUS_COLOR: Record<Loop["status"], string> = {
  WORKING: "#30d158", GATED: "#ffd60a", BLOCKED: "#ff453a", UNKNOWN: "#9aa3b2",
};
const fmt = (iso: string | null) => iso
  ? new Date(iso).toLocaleString("pl-PL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
  : "— (brak w bazie)";

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
async function copyText(text: string, done: (m: string) => void) {
  try { await navigator.clipboard.writeText(text); done("Skopiowano do schowka."); }
  catch { done("Schowek niedostępny — użyj Pobierz."); }
}

function Sparkline({ series, big }: { series: Loop["series"]; big?: boolean }) {
  if (!series.length) return null;
  const w = big ? 640 : 160, h = big ? 180 : 44, pad = 6;
  const max = Math.max(1, ...series.map((p) => p.value));
  const pts = series.map((p, i) =>
    `${pad + (i * (w - pad * 2)) / Math.max(1, series.length - 1)},${h - pad - (p.value / max) * (h - pad * 2)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img"
      aria-label={`Wykres 14 dni, maks. ${max} dziennie`}>
      {big && [0.25, 0.5, 0.75].map((f) => (
        <line key={f} x1={pad} x2={w - pad} y1={h * f} y2={h * f} stroke={LINE} strokeDasharray="3 4" />
      ))}
      <polyline points={pts} fill="none" stroke={ACC} strokeWidth={big ? 3 : 2} strokeLinejoin="round" />
      {big && series.map((p, i) => (
        <circle key={p.day} cx={pad + (i * (w - pad * 2)) / Math.max(1, series.length - 1)}
          cy={h - pad - (p.value / max) * (h - pad * 2)} r={3.5} fill={ACC}>
          <title>{p.day}: {p.value}</title>
        </circle>
      ))}
    </svg>
  );
}

function Chip({ status }: { status: Loop["status"] }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-extrabold"
      style={{ background: PANEL2, color: STATUS_COLOR[status], border: `1px solid ${LINE}` }}>
      <span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLOR[status] }} />{status}
    </span>
  );
}
function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-3xl p-4 ${className}`}
    style={{ background: PANEL, border: `1px solid ${LINE}`, color: TXT }}>{children}</div>;
}
const inputCls = "w-full rounded-2xl px-4 py-3 text-[15px] font-semibold outline-none";
const inputStyle = { background: PANEL2, border: `1px solid ${LINE}`, color: TXT } as const;
const btnCls = "inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-extrabold disabled:opacity-40";
const btnStyle = { background: TXT, color: BG } as const;
const ghostStyle = { background: PANEL2, color: TXT, border: `1px solid ${LINE}` } as const;

export function WorkspaceLoopsScreen({ onBack, onOpenMiniIde, notice }: {
  onBack: () => void; onOpenMiniIde: () => void; notice: (m: string) => void;
}) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<"loops" | "context" | "skills">("loops");
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<"tasks" | "skills" | "activity">("tasks");
  const [showCreate, setShowCreate] = useState(false);
  const [showSwitcher, setShowSwitcher] = useState(false);
  const [name, setName] = useState(""); const [desc, setDesc] = useState("");
  const [incLoops, setIncLoops] = useState(true); const [incCtx, setIncCtx] = useState(true);
  const [msg, setMsg] = useState("");
  const [ctxName, setCtxName] = useState("product.md");
  const [chat, setChat] = useState(""); const [answer, setAnswer] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [editCtx, setEditCtx] = useState<string | null>(null);
  const [importJson, setImportJson] = useState("");

  const ws = useQuery({ queryKey: ["workspaceList"], queryFn: () => api.workspaceList({}) });
  const activeId = ws.data?.activeWorkspaceId;
  const loops = useQuery({
    queryKey: ["loopsList", activeId], enabled: !!activeId,
    queryFn: () => api.loopsList({ workspaceId: activeId }),
  });
  const context = useQuery({
    queryKey: ["contextList", activeId], enabled: !!activeId,
    queryFn: () => api.contextList({ workspaceId: activeId }),
  });
  const skills = useQuery({ queryKey: ["skills"], queryFn: () => api.skGetState({}) });
  const detail = useQuery({
    queryKey: ["loopDetail", detailId], enabled: !!detailId,
    queryFn: () => api.loopDetail({ loopId: detailId! }),
  });
  const invalidate = () => {
    for (const k of ["workspaceList", "loopsList", "contextList", "loopDetail", "skills"])
      qc.invalidateQueries({ queryKey: [k] });
  };
  const fail = (e: unknown) => setMsg(e instanceof Error ? e.message : String(e));
  const createWs = useMutation({
    mutationFn: () => api.workspaceCreate({
      name: name.trim(), description: desc.trim(),
      includeLoops: incLoops, includeContext: incCtx, gateApproved: true,
    }),
    onSuccess: (r) => {
      setShowCreate(false); setName(""); setDesc(""); setDetailId(null);
      setMsg(`Workspace „${r.workspace.name}” utworzony · receipt #${r.receipt.id} ${r.receipt.receiptHash.slice(0, 12)}…`);
      invalidate();
    }, onError: fail,
  });
  const selectWs = useMutation({
    mutationFn: (id: string) => api.workspaceSelect({ workspaceId: id }),
    onSuccess: () => { setShowSwitcher(false); setDetailId(null); invalidate(); }, onError: fail,
  });
  const addTask = useMutation({
    mutationFn: () => api.loopTaskCreate({ loopId: detailId!, title: taskTitle.trim(), gateApproved: true }),
    onSuccess: (r) => { setTaskTitle(""); setMsg(`Zadanie dodane · receipt #${r.receipt.id}`); invalidate(); },
    onError: fail,
  });
  const updTask = useMutation({
    mutationFn: (a: { taskId: string; status: "open" | "done" | "blocked" }) =>
      api.loopTaskUpdate({ ...a, gateApproved: true }),
    onSuccess: (r) => { setMsg(`Status zapisany · receipt #${r.receipt.id}`); invalidate(); }, onError: fail,
  });
  const saveCtx = useMutation({
    mutationFn: (f: CtxFile) => api.contextUpsert({
      workspaceId: activeId, name: f.name, content: editCtx ?? f.content, gateApproved: true,
    }),
    onSuccess: (r) => { setEditCtx(null); setMsg(`Kontekst zapisany · receipt #${r.receipt.id}`); invalidate(); },
    onError: fail,
  });
  const skillFromTask = useMutation({
    mutationFn: (a: { taskTitle: string; taskRef: string; loopId?: string }) =>
      api.skillFromTask({ workspaceId: activeId, gateApproved: true, ...a }),
    onSuccess: (r) => {
      setMsg(`Draft skillu „${r.skill.name}” (nieaktywny) · receipt #${r.receipt.id}. Aktywacja w Skill Engine za bramką.`);
      setTab("skills"); invalidate();
    }, onError: fail,
  });
  const importWs = useMutation({
    mutationFn: () => api.workspaceImport({ json: importJson, gateApproved: true }),
    onSuccess: (r) => { setImportJson(""); setMsg(`${r.detail} Receipt #${r.receipt.id}.`); invalidate(); },
    onError: fail,
  });

  const activeWs = ws.data?.workspaces.find((w) => w.id === activeId);
  const loopRows = loops.data?.loops ?? [];
  const ctxFiles = context.data?.files ?? [];
  const selectedCtx = ctxFiles.find((f) => f.name === ctxName) ?? ctxFiles[0];
  const detailLoop = detail.data?.loop;
  const catalog = (skills.data as { skills?: { code: string; name: string; status: string; active: boolean; runCount: number }[] } | undefined)?.skills ?? [];

  const localAnswer = (q: string) => {
    const open = loopRows.reduce((s, l) => s + l.taskCounts.open, 0);
    const blocked = loopRows.reduce((s, l) => s + l.taskCounts.blocked, 0);
    const byStatus = loopRows.map((l) => `${l.name}: ${l.status} (${l.metricValue} ${l.metricLabel}, zadania otwarte ${l.taskCounts.open})`).join("\n");
    setAnswer(
      `Odpowiedź lokalna z danych embedded (nie model), kontekst: ${selectedCtx?.name ?? "brak"} · ${new Date().toLocaleString("pl-PL")}\n` +
      `Pytanie: ${q}\nLoopy: ${loopRows.length}, zadania otwarte: ${open}, BLOCKED: ${blocked}.\n${byStatus}\n` +
      `Źródło: ${loops.data?.source ?? "loopsList"} · wygenerowano ${loops.data?.generatedAt ?? "—"}.`);
  };
  const suggestionSkill = () => {
    const loop = detailLoop ?? loopRows[0];
    const task = loop?.tasks.find((t) => t.status === "open") ?? loop?.tasks[0];
    if (!loop || !task) { setMsg("Brak zadania w loopach — najpierw dodaj zadanie, potem utwórz z niego skill."); return; }
    if (window.confirm(`Gate 0: utworzyć draft skillu .md z zadania „${task.title}” (loop ${loop.name})? Draft będzie nieaktywny.`))
      skillFromTask.mutate({ taskTitle: task.title, taskRef: task.ref, loopId: loop.id });
  };

  const tabs = useMemo(() => ([
    { id: "loops" as const, label: "Loops", icon: <Repeat size={16} /> },
    { id: "context" as const, label: "Context", icon: <FileText size={16} /> },
    { id: "skills" as const, label: "Skills", icon: <Sparkles size={16} /> },
  ]), []);

  return (
    <div className="space-y-4 pb-6" style={{ color: TXT }}>
      {/* Nagłówek + przełącznik workspace (Stitch Loop) */}
      <div className="rounded-[28px] p-4" style={{ background: BG, border: `1px solid ${LINE}` }}>
        <div className="flex items-center gap-3">
          <button type="button" aria-label="Wróć" onClick={detailId ? () => setDetailId(null) : onBack}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full" style={ghostStyle}>
            <ArrowLeft size={20} />
          </button>
          <button type="button" onClick={() => setShowSwitcher(!showSwitcher)}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-4 py-3 text-left" style={ghostStyle}
            aria-label="Przełącz workspace">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl font-extrabold"
              style={{ background: ACC, color: BG }}>{(activeWs?.name ?? "O").slice(0, 1)}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[17px] font-extrabold">{activeWs?.name ?? "Ładowanie workspace…"}</span>
              <span className="block truncate text-[12px] font-semibold" style={{ color: DIM }}>
                {activeWs ? `${activeWs.loops} loopów · ${activeWs.contextFiles} plików kontekstu` : "embedded SQLite"}
              </span>
            </span>
            <ChevronDown size={18} aria-hidden />
          </button>
          <button type="button" aria-label="Nowy workspace" onClick={() => setShowCreate(!showCreate)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full" style={btnStyle}>
            <Plus size={20} />
          </button>
        </div>
        {showSwitcher && (
          <div className="mt-3 space-y-2">
            {(ws.data?.workspaces ?? []).map((w) => (
              <button key={w.id} type="button" onClick={() => selectWs.mutate(w.id)}
                className="flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left" style={ghostStyle}>
                <span><strong>{w.name}</strong>{w.isDefault ? " · domyślny" : ""}
                  <span className="block text-[12px]" style={{ color: DIM }}>{w.description || "bez opisu"}</span></span>
                {w.id === activeId && <Check size={18} color={ACC} />}
              </button>
            ))}
            <p className="text-[12px] font-semibold" style={{ color: DIM }}>
              Źródło: {ws.data?.source} · {ws.data?.generatedAt}
            </p>
          </div>
        )}
        {showCreate && (
          <div className="mt-3 space-y-2 rounded-3xl p-4" style={{ background: PANEL, border: `1px solid ${LINE}` }}>
            <h2 className="text-lg font-extrabold">Nowy workspace</h2>
            <input className={inputCls} style={inputStyle} value={name} maxLength={80}
              onChange={(e) => setName(e.target.value)} placeholder="Nazwa workspace'a" />
            <input className={inputCls} style={inputStyle} value={desc} maxLength={400}
              onChange={(e) => setDesc(e.target.value)} placeholder="Opis (opcjonalnie)" />
            {([
              ["Loops — szablony loopów OSA (hub, podpinki, sandbox, content, sprzedaż, receipti)", incLoops, setIncLoops],
              ["Context — product.md, kontrakt contentu, mapa funkcji, gate-0", incCtx, setIncCtx],
            ] as const).map(([label, val, set]) => (
              <button key={label} type="button" onClick={() => set(!val)}
                className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-sm font-bold" style={ghostStyle}>
                <span className="flex h-6 w-6 items-center justify-center rounded-full"
                  style={{ background: val ? "#30d158" : PANEL2, border: `1px solid ${LINE}` }}>
                  {val && <Check size={14} color="#fff" />}
                </span>{label}
              </button>
            ))}
            <p className="text-[12px] font-semibold" style={{ color: DIM }}>
              Skills: katalog S01–S25 jest globalny (Skill Engine), drafty skilli loopów per workspace.
            </p>
            <button type="button" disabled={!name.trim() || createWs.isPending} className={btnCls} style={btnStyle}
              onClick={() => { if (window.confirm(`Gate 0: utworzyć workspace „${name.trim()}”? Powstanie receipt.`)) createWs.mutate(); }}>
              <Plus size={16} /> Utwórz workspace (Gate 0)
            </button>
          </div>
        )}
        {/* Zakładki Loops / Context / Skills */}
        <div className="mt-4 grid grid-cols-3 gap-1 rounded-full p-1" style={{ background: PANEL, border: `1px solid ${LINE}` }}>
          {tabs.map((t) => (
            <button key={t.id} type="button" onClick={() => { setTab(t.id); setDetailId(null); }}
              className="flex items-center justify-center gap-2 rounded-full py-2.5 text-sm font-extrabold"
              style={tab === t.id && !detailId ? { background: TXT, color: BG } : { color: DIM }}>
              {t.icon}{t.label}
            </button>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={btnCls} style={ghostStyle} onClick={onOpenMiniIde}>
            <Terminal size={15} /> Mini IDE (legacy)
          </button>
          <button type="button" className={btnCls} style={ghostStyle} onClick={async () => {
            const r = await api.workspaceExport({}); await copyText(r.exportJson, setMsg); notice(r.detail);
          }}><Download size={15} /> Eksport workspace</button>
          <button type="button" className={btnCls} style={ghostStyle} onClick={() => invalidate()}>
            <RefreshCw size={15} /> Odśwież dane
          </button>
        </div>
      </div>

      {msg && <Panel><p className="text-sm font-bold">{msg}</p></Panel>}
      {(ws.isError || loops.isError) && (
        <Panel><p className="text-sm font-bold" style={{ color: "#ff453a" }}>
          Błąd odczytu embedded: {String((ws.error ?? loops.error) instanceof Error ? (ws.error ?? loops.error)?.message : "UNKNOWN")}
        </p></Panel>
      )}

      {/* SZCZEGÓŁY LOOPA */}
      {detailId && detailLoop ? (
        <div className="space-y-4">
          <Panel>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-2xl font-extrabold">{detailLoop.name}</h1>
                <p className="pt-1 text-sm font-semibold" style={{ color: DIM }}>{detailLoop.description}</p>
              </div>
              <Chip status={detailLoop.status} />
            </div>
            <p className="pt-3 text-sm font-bold">{detailLoop.statusReason}</p>
            <div className="grid grid-cols-2 gap-3 pt-4 text-sm">
              <div><p style={{ color: DIM }} className="font-semibold">Last run</p>
                <p className="font-extrabold">{fmt(detailLoop.lastRunAt)}</p></div>
              <div><p style={{ color: DIM }} className="font-semibold">{detailLoop.metricLabel}</p>
                <p className="font-extrabold">{detailLoop.metricValue}
                  <span style={{ color: detailLoop.delta7 >= 0 ? "#30d158" : "#ff453a" }}>
                    {" "}({detailLoop.delta7 >= 0 ? "+" : ""}{detailLoop.delta7} / 7d
                    {detailLoop.deltaPct !== null ? `, ${detailLoop.deltaPct >= 0 ? "+" : ""}${detailLoop.deltaPct}%` : ", delta % UNKNOWN (poprzednie 7d = 0)"})
                  </span></p></div>
              <div><p style={{ color: DIM }} className="font-semibold">Zadania</p>
                <p className="font-extrabold">otwarte {detailLoop.taskCounts.open} · done {detailLoop.taskCounts.done} · blocked {detailLoop.taskCounts.blocked}</p></div>
              <div><p style={{ color: DIM }} className="font-semibold">Skill loopa</p>
                <p className="font-extrabold">{detailLoop.skillCode} · {detail.data?.skillFileName}</p></div>
            </div>
            <div className="pt-4">
              {detailLoop.series.length
                ? <><Sparkline series={detailLoop.series} big />
                    <div className="flex justify-between text-[11px] font-bold" style={{ color: DIM }}>
                      <span>{detailLoop.series[0]?.day}</span><span>14 dni · prawdziwe zdarzenia dziennie</span>
                      <span>{detailLoop.series.at(-1)?.day}</span></div></>
                : <p className="rounded-2xl px-4 py-6 text-center text-sm font-bold" style={{ background: PANEL2, color: DIM }}>
                    {detailLoop.emptyReason ?? "Pusty stan — brak danych do wykresu."}</p>}
            </div>
            <p className="pt-3 text-[12px] font-semibold" style={{ color: DIM }}>
              Źródło: {detail.data?.source} · wygenerowano {detail.data?.generatedAt}
            </p>
          </Panel>
          <div className="grid grid-cols-3 gap-1 rounded-full p-1" style={{ background: PANEL, border: `1px solid ${LINE}` }}>
            {([["tasks", "Tasks"], ["skills", "Skills"], ["activity", "Activity"]] as const).map(([id, label]) => (
              <button key={id} type="button" onClick={() => setDetailTab(id)}
                className="rounded-full py-2.5 text-sm font-extrabold"
                style={detailTab === id ? { background: TXT, color: BG } : { color: DIM }}>{label}</button>
            ))}
          </div>
          {detailTab === "tasks" && (
            <Panel>
              <div className="flex gap-2">
                <input className={inputCls} style={inputStyle} value={taskTitle} maxLength={200}
                  onChange={(e) => setTaskTitle(e.target.value)} placeholder="Nowe zadanie loopa" />
                <button type="button" disabled={!taskTitle.trim() || addTask.isPending} className={btnCls} style={btnStyle}
                  onClick={() => { if (window.confirm("Gate 0: dodać zadanie do loopa? Powstanie receipt.")) addTask.mutate(); }}>
                  <Plus size={16} /> Dodaj
                </button>
              </div>
              <div className="space-y-2 pt-4">
                {detailLoop.tasks.length === 0 && (
                  <p className="text-sm font-bold" style={{ color: DIM }}>Brak zadań — ani ręcznych, ani pochodnych z tabel.</p>)}
                {detailLoop.tasks.map((t) => (
                  <div key={t.id} className="flex items-start justify-between gap-3 rounded-2xl px-4 py-3" style={ghostStyle}>
                    <div className="min-w-0">
                      <p className="font-bold">{t.title}</p>
                      <p className="text-[12px] font-semibold" style={{ color: DIM }}>
                        {t.status} · {t.source} · {fmt(t.createdAt)}</p>
                    </div>
                    {t.source.startsWith("workspace_loop_tasks") && t.status !== "done" && (
                      <button type="button" className="shrink-0 rounded-full px-3 py-1.5 text-[12px] font-extrabold" style={btnStyle}
                        onClick={() => { if (window.confirm("Gate 0: oznaczyć zadanie jako done?")) updTask.mutate({ taskId: t.id, status: "done" }); }}>
                        Done</button>
                    )}
                  </div>
                ))}
              </div>
            </Panel>
          )}
          {detailTab === "skills" && detail.data && (
            <Panel>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-extrabold">{detail.data.skillFileName}</h2>
                <span className="flex gap-2">
                  <button type="button" className={btnCls} style={ghostStyle}
                    onClick={() => copyText(detail.data!.skillMd, setMsg)}><Copy size={15} /> Kopiuj .md</button>
                  <button type="button" className={btnCls} style={btnStyle}
                    onClick={() => download(detail.data!.skillFileName, detail.data!.skillMd)}>
                    <Download size={15} /> Pobierz / eksport</button>
                </span>
              </div>
              <pre className="mt-3 overflow-x-auto whitespace-pre-wrap rounded-2xl p-4 text-[13px] leading-relaxed"
                style={{ background: BG, border: `1px solid ${LINE}` }}>{detail.data.skillMd}</pre>
            </Panel>
          )}
          {detailTab === "activity" && detail.data && (
            <Panel>
              <div className="space-y-2">
                {detail.data.activity.length === 0 && (
                  <p className="text-sm font-bold" style={{ color: DIM }}>Brak aktywności w bazie dla tego loopa.</p>)}
                {detail.data.activity.map((a) => (
                  <div key={a.id} className="rounded-2xl px-4 py-3" style={ghostStyle}>
                    <p className="font-bold">{a.title}</p>
                    <p className="text-[12px] font-semibold" style={{ color: DIM }}>
                      {a.detail} · {a.source} · {fmt(a.at)}
                      {a.receiptHash ? ` · receipt ${a.receiptHash.slice(0, 12)}…` : ""}</p>
                  </div>
                ))}
              </div>
            </Panel>
          )}
        </div>
      ) : tab === "loops" ? (
        <div className="space-y-3">
          {loops.isPending && <Panel><p className="font-bold">Ładowanie loopów z embedded…</p></Panel>}
          {!loops.isPending && loopRows.length === 0 && (
            <Panel><p className="font-bold">Ten workspace nie ma loopów (nie wybrano szablonów przy tworzeniu).</p></Panel>)}
          {loopRows.map((l) => (
            <button key={l.id} type="button" onClick={() => { setDetailId(l.id); setDetailTab("tasks"); }}
              className="block w-full rounded-3xl p-4 text-left"
              style={{ background: PANEL, border: `1px solid ${LINE}`, color: TXT }}>
              <span className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-[17px] font-extrabold">
                    <Repeat size={17} color={ACC} />{l.name}</span>
                  <span className="block pt-1 text-[13px] font-semibold" style={{ color: DIM }}>{l.description}</span>
                </span>
                <Chip status={l.status} />
              </span>
              <span className="mt-3 flex items-end justify-between gap-4">
                <span>
                  <span className="block text-2xl font-extrabold">{l.metricValue}</span>
                  <span className="block text-[12px] font-bold" style={{ color: DIM }}>
                    {l.metricLabel} · delta 7d {l.delta7 >= 0 ? "+" : ""}{l.delta7}
                    {l.deltaPct !== null ? ` (${l.deltaPct >= 0 ? "+" : ""}${l.deltaPct}%)` : ""}</span>
                  <span className="block pt-1 text-[12px] font-bold" style={{ color: DIM }}>
                    Zadania: otwarte {l.taskCounts.open} · done {l.taskCounts.done} · blocked {l.taskCounts.blocked}
                    {" "}· last run {fmt(l.lastRunAt)}</span>
                </span>
                <span className="w-36 shrink-0">
                  {l.series.length ? <Sparkline series={l.series} />
                    : <span className="block text-right text-[11px] font-bold" style={{ color: DIM }}>
                        {l.emptyReason ?? "brak danych"}</span>}
                </span>
              </span>
              <span className="block pt-2 text-[11px] font-semibold" style={{ color: DIM }}>
                {l.statusReason} · źródło: {l.source}</span>
            </button>
          ))}
          <p className="px-1 text-[12px] font-semibold" style={{ color: DIM }}>
            Źródło: {loops.data?.source} · wygenerowano {loops.data?.generatedAt}
          </p>
        </div>
      ) : tab === "context" ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {ctxFiles.map((f) => (
              <button key={f.id} type="button" onClick={() => { setCtxName(f.name); setEditCtx(null); }}
                className="rounded-full px-4 py-2 text-sm font-extrabold"
                style={selectedCtx?.id === f.id ? btnStyle : ghostStyle}>
                <FileText size={14} className="mr-1 inline" />{f.name}
              </button>
            ))}
            {ctxFiles.length === 0 && <Panel><p className="font-bold">Brak plików kontekstu w tym workspace.</p></Panel>}
          </div>
          {selectedCtx && (
            <Panel>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><h2 className="font-extrabold">{selectedCtx.name}</h2>
                  <p className="text-[12px] font-semibold" style={{ color: DIM }}>
                    {selectedCtx.source} · zaktualizowano {fmt(selectedCtx.updatedAt)}</p></div>
                <span className="flex flex-wrap gap-2">
                  <button type="button" className={btnCls} style={ghostStyle}
                    onClick={() => copyText(selectedCtx.content, setMsg)}><Copy size={15} /> Kopiuj</button>
                  <button type="button" className={btnCls} style={ghostStyle}
                    onClick={() => download(selectedCtx.name, selectedCtx.content)}>
                    <Download size={15} /> Pobierz</button>
                  <button type="button" className={btnCls} style={btnStyle}
                    onClick={() => setEditCtx(editCtx === null ? selectedCtx.content : null)}>
                    {editCtx === null ? "Edytuj (Gate 0)" : "Anuluj edycję"}</button>
                </span>
              </div>
              {editCtx === null
                ? <pre className="mt-3 overflow-x-auto whitespace-pre-wrap rounded-2xl p-4 text-[13px] leading-relaxed"
                    style={{ background: BG, border: `1px solid ${LINE}` }}>{selectedCtx.content}</pre>
                : <>
                    <textarea className={`${inputCls} mt-3 min-h-56`} style={inputStyle} value={editCtx}
                      onChange={(e) => setEditCtx(e.target.value)} maxLength={20000} />
                    <button type="button" className={`${btnCls} mt-3`} style={btnStyle}
                      onClick={() => { if (window.confirm(`Gate 0: zapisać ${selectedCtx.name}? Powstanie receipt.`)) saveCtx.mutate(selectedCtx); }}>
                      Zapisz kontekst (Gate 0)</button>
                  </>}
            </Panel>
          )}
          <Panel>
            <h2 className="flex items-center gap-2 font-extrabold"><Layers size={17} /> Import workspace</h2>
            <textarea className={`${inputCls} mt-3 min-h-24`} style={inputStyle} value={importJson}
              onChange={(e) => setImportJson(e.target.value)}
              placeholder="Wklej JSON osa-workspace-loops.v1 z eksportu" />
            <button type="button" disabled={importJson.trim().length < 2 || importWs.isPending}
              className={`${btnCls} mt-3`} style={btnStyle}
              onClick={() => { if (window.confirm("Gate 0: importować workspace? Istniejące id zostaną pominięte, powstanie receipt.")) importWs.mutate(); }}>
              Importuj (Gate 0)</button>
          </Panel>
        </div>
      ) : (
        <div className="space-y-3">
          <Panel>
            <h2 className="font-extrabold">Katalog Skill Engine S01–S25</h2>
            <p className="pt-1 text-[12px] font-semibold" style={{ color: DIM }}>
              Źródło: skGetState (tabela skills). Aktywacja/RUN w ekranie Skills za bramką.
              {skills.isPending ? " Ładowanie…" : catalog.length === 0 ? " Katalog pusty w bazie — otwórz ekran Skills, żeby go zasiać." : ""}
            </p>
            <div className="grid grid-cols-1 gap-2 pt-3 sm:grid-cols-2">
              {catalog.map((s) => (
                <div key={s.code} className="rounded-2xl px-4 py-3" style={ghostStyle}>
                  <p className="font-extrabold">{s.code} · {s.name}</p>
                  <p className="text-[12px] font-bold" style={{ color: DIM }}>
                    {s.status} · {s.active ? "aktywny" : "nieaktywny"} · wykonań {s.runCount}</p>
                </div>
              ))}
            </div>
          </Panel>
          <Panel>
            <h2 className="font-extrabold">Skille loopów + drafty z zadań</h2>
            <div className="space-y-2 pt-3">
              {loopRows.map((l) => (
                <button key={l.id} type="button" className="flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left" style={ghostStyle}
                  onClick={() => { setDetailId(l.id); setDetailTab("skills"); }}>
                  <span className="font-bold">{l.slug}.skill.md</span>
                  <span className="text-[12px] font-bold" style={{ color: DIM }}>{l.skillCode} · loop {l.name}</span>
                </button>
              ))}
              {(loops.data?.loopSkills ?? []).map((s) => (
                <div key={s.id} className="rounded-2xl px-4 py-3" style={ghostStyle}>
                  <p className="font-bold">{s.name}</p>
                  <p className="text-[12px] font-bold" style={{ color: DIM }}>
                    {s.status} (nieaktywny) · źródło: {s.sourceRef ?? "—"} · {fmt(s.createdAt)}</p>
                </div>
              ))}
              {(loops.data?.loopSkills.length ?? 0) === 0 && (
                <p className="text-sm font-bold" style={{ color: DIM }}>
                  Brak draftów — użyj sugestii czatu „Utwórz skill z mojego ostatniego zadania”.</p>)}
            </div>
          </Panel>
        </div>
      )}

      {/* Czat z chipem kontekstu + sugestie (Gate 0 dla mutacji) */}
      <div className="rounded-[28px] p-4" style={{ background: BG, border: `1px solid ${LINE}` }}>
        <div className="flex flex-wrap gap-2">
          {["Utwórz skill z mojego ostatniego zadania", "Podsumuj loopy z dowodami", "Pokaż zadania BLOCKED"].map((s) => (
            <button key={s} type="button" className="rounded-full px-3.5 py-2 text-[13px] font-extrabold" style={ghostStyle}
              onClick={() => s.startsWith("Utwórz") ? suggestionSkill() : localAnswer(s)}>
              <Sparkles size={13} className="mr-1 inline" />{s}
            </button>
          ))}
        </div>
        {answer && (
          <pre className="mt-3 whitespace-pre-wrap rounded-2xl p-4 text-[13px] leading-relaxed"
            style={{ background: PANEL, border: `1px solid ${LINE}` }}>{answer}</pre>
        )}
        <div className="mt-3 flex items-center gap-2">
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-[12px] font-extrabold"
            style={{ background: PANEL2, color: ACC, border: `1px solid ${LINE}` }}>
            <FileText size={13} />{selectedCtx?.name ?? "brak kontekstu"}
          </span>
          <input className={inputCls} style={inputStyle} value={chat}
            onChange={(e) => setChat(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && chat.trim()) { localAnswer(chat.trim()); setChat(""); } }}
            placeholder="Zapytaj o loopy (odpowiedź lokalna z danych embedded)…" />
          <button type="button" aria-label="Wyślij" disabled={!chat.trim()} className={btnCls} style={btnStyle}
            onClick={() => { localAnswer(chat.trim()); setChat(""); }}>
            <Send size={16} />
          </button>
        </div>
        <p className="pt-2 text-[11px] font-semibold" style={{ color: DIM }}>
          Chip kontekstu: {selectedCtx?.name ?? "—"} (zmienisz w zakładce Context). Mutujące sugestie przechodzą Gate 0 i kończą się receiptem; odpowiedzi czatu liczone lokalnie z tabel, bez modelu i bez fikcyjnych metryk.
        </p>
      </div>
    </div>
  );
}
