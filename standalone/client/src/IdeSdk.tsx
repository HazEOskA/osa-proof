// OSA IDE + SDK (APK v43) — port modułu z przestrzeni osa-proof.
// Zakładki SDK / IDE / CLI, OSA Premium Dark (tokeny --surface/--text).
// SDK: fale ze statusem z dowodu w łańcuchu (idesdkstate), runner E2E
// za Gate 0 (runsdke2e), pobranie/kopiowanie pakietu osa-proof-sdk
// v0.1.0 (sdkpackage). IDE I1: prawdziwe pliki Context
// (contextList/contextUpsert), zakładki plików, podświetlenie
// składni, diff przed zapisem, zapis za Gate 0 z receiptem, sekret
// BLOCKED server-side. CLI: osa help / sdk e2e / receipt verify|seal /
// anchor status przez osacli; mutacje za Gate 0 (requiresGate →
// confirm → ponowne wywołanie z gateApproved). CLAIM ≠ PROOF.
import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft, Check, Code, Copy, Download, FileText, Play, Terminal, X,
} from "lucide-react";
import { api, type ApiResponse } from "./api";

type Wave = ApiResponse<typeof api, "idesdkstate">["waves"][number];
type CtxFile = ApiResponse<typeof api, "contextList">["files"][number];

const STATUS_COLOR: Record<Wave["status"], string> = {
  WORKING: "#30d158", GATED: "#ffd60a", BLOCKED: "#ff453a", UNKNOWN: "#9aa3b2",
};
function Card({ children }: { children: ReactNode }) {
  return <div className="rounded-[28px] px-5 py-4"
    style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>{children}</div>;
}
function Chip({ status }: { status: Wave["status"] }) {
  return <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-extrabold"
    style={{ color: STATUS_COLOR[status], border: `1px solid ${STATUS_COLOR[status]}` }}>
    <span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLOR[status] }} />{status}
  </span>;
}
function download(name: string, text: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
async function copyText(text: string, done: (m: string) => void) {
  try { await navigator.clipboard.writeText(text); done("Skopiowano do schowka."); }
  catch { done("Schowek niedostępny — użyj Pobierz."); }
}
const btnCls = "inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-extrabold disabled:opacity-40";
const btnStyle = { background: "var(--text)", color: "var(--bg)" } as const;
const ghostStyle = { background: "var(--surface-2)", color: "var(--text)", border: "1px solid var(--border)" } as const;
const monoCls = "mono whitespace-pre-wrap break-words text-[12px] leading-relaxed";

// Podświetlenie składni markdown/tekstu: nagłówki, listy, kod, bold,
// linki — renderowane jako React, zero innerHTML.
function Highlighted({ text }: { text: string }) {
  return (
    <pre className={`${monoCls} overflow-x-auto rounded-2xl p-4`}
      style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
      {text.split("\n").map((line, i) => {
        const color = line.startsWith("#") ? "#7dd3fc"
          : line.startsWith("- ") || line.startsWith("* ") ? "#a7f3d0"
          : line.startsWith("```") ? "#f0abfc"
          : line.startsWith(">") ? "#fcd34d" : "var(--text)";
        const bold = line.startsWith("#");
        return <div key={i} style={{ color, fontWeight: bold ? 800 : 500 }}>{line || " "}</div>;
      })}
    </pre>
  );
}
// Diff liniowy przed zapisem: usunięte czerwone, dodane zielone.
function Diff({ before, after }: { before: string; after: string }) {
  const a = before.split("\n"), b = after.split("\n");
  const aSet = new Set(a), bSet = new Set(b);
  const rows: { kind: "same" | "add" | "del"; text: string }[] = [];
  for (const l of a) if (!bSet.has(l)) rows.push({ kind: "del", text: l });
  for (const l of b) rows.push({ kind: aSet.has(l) ? "same" : "add", text: l });
  const changed = rows.filter((r) => r.kind !== "same").length;
  if (!changed) return <p className="text-sm font-bold text-[var(--dim)]">Brak zmian względem zapisanego pliku.</p>;
  return (
    <pre className={`${monoCls} max-h-72 overflow-auto rounded-2xl p-4`}
      style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
      {rows.map((r, i) => (
        <div key={i} style={{
          color: r.kind === "add" ? "#30d158" : r.kind === "del" ? "#ff453a" : "var(--dim)",
        }}>{r.kind === "add" ? "+ " : r.kind === "del" ? "- " : "  "}{r.text || " "}</div>
      ))}
    </pre>
  );
}

export function IdeSdkScreen({ onBack }: { onBack: () => void }) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<"sdk" | "ide" | "cli">("sdk");
  const [msg, setMsg] = useState("");
  const state = useQuery({ queryKey: ["idesdkstate"], queryFn: () => api.idesdkstate({}) });
  const pkg = useQuery({ queryKey: ["sdkpackage"], queryFn: () => api.sdkpackage({}), enabled: tab === "sdk" });
  const context = useQuery({ queryKey: ["contextList"], queryFn: () => api.contextList({}), enabled: tab === "ide" });
  const invalidate = () => {
    for (const k of ["idesdkstate", "contextList", "getState"])
      qc.invalidateQueries({ queryKey: [k] });
  };
  const fail = (e: unknown) => setMsg(e instanceof Error ? e.message : String(e));

  const [e2e, setE2e] = useState<ApiResponse<typeof api, "runsdke2e"> | null>(null);
  const runE2e = useMutation({
    mutationFn: () => api.runsdke2e({ gateApproved: true }),
    onSuccess: (r) => {
      setE2e(r);
      setMsg(`E2E SDK: ${r.verdict} · receipt testowy #${r.testReceipt.id} · werdykt receipt #${r.verdictReceipt.id}`);
      invalidate();
    }, onError: fail,
  });

  // IDE
  const files = context.data?.files ?? [];
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [activeName, setActiveName] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [showDiff, setShowDiff] = useState(false);
  const active: CtxFile | undefined = files.find((f) => f.name === activeName) ?? files[0];
  const draft = active ? (drafts[active.name] ?? active.content) : "";
  const openFile = (f: CtxFile) => {
    setActiveName(f.name);
    setOpenTabs((t) => (t.includes(f.name) ? t : [...t, f.name]));
    setShowDiff(false);
  };
  const saveCtx = useMutation({
    mutationFn: () => api.contextUpsert({ name: active!.name, content: draft, gateApproved: true }),
    onSuccess: (r) => {
      setMsg(`Zapisano ${active!.name} za Gate 0 · receipt #${r.receipt.id} ${r.receipt.receiptHash.slice(0, 12)}…`);
      setDrafts((d) => { const n = { ...d }; delete n[active!.name]; return n; });
      setShowDiff(false); invalidate();
    }, onError: fail,
  });

  // CLI
  const [cliInput, setCliInput] = useState("osa help");
  const [cliLog, setCliLog] = useState<{ cmd: string; out: string; ok: boolean }[]>([]);
  const cli = useMutation({
    mutationFn: async (command: string) => {
      let r = await api.osacli({ command, gateApproved: false });
      if (r.requiresGate) {
        if (!window.confirm(`Gate 0: wykonać „${command}”? Powstanie receipt.`))
          return { ...r, output: "Gate 0 odrzucona — nic nie wykonano." };
        r = await api.osacli({ command, gateApproved: true });
      }
      return r;
    },
    onSuccess: (r, command) => {
      setCliLog((l) => [...l, { cmd: command, out: r.output, ok: r.ok }]);
      invalidate();
    }, onError: fail,
  });

  const tabs = useMemo(() => ([
    { id: "sdk" as const, label: "SDK S1", icon: <Code size={16} /> },
    { id: "ide" as const, label: "IDE I1", icon: <FileText size={16} /> },
    { id: "cli" as const, label: "CLI", icon: <Terminal size={16} /> },
  ]), []);

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center gap-4 pt-2">
        <button type="button" aria-label="Wróć" onClick={onBack}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[var(--text)]"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
          <ArrowLeft size={22} />
        </button>
        <div>
          <h1 className="text-2xl font-extrabold">OSA IDE + SDK</h1>
          <p className="text-[13px] font-semibold text-[var(--dim)]">
            Jedna powierzchnia API, trzy twarze: SDK S1, IDE I1 i CLI osa —
            dowód w łańcuchu, CLAIM ≠ PROOF
          </p>
          {state.data && (
            <p className="pt-1 text-[12px] font-bold text-[var(--dim)]">
              Łańcuch: {state.data.chain.count} receiptów · head{" "}
              {state.data.chain.headHash.slice(0, 12)}… · klucz {state.data.keyFingerprint}
              {state.data.lastE2e
                ? ` · ostatni E2E ${state.data.lastE2e.verdict} (werdykt receipt #${state.data.lastE2e.verdictReceiptId})`
                : " · brak werdyktu E2E w tej bazie"}
            </p>
          )}
        </div>
      </div>
      {msg && <Card><p className="text-sm font-bold">{msg}</p></Card>}
      <div className="flex gap-2" role="tablist" aria-label="Zakładki OSA IDE + SDK">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id}
            onClick={() => setTab(t.id)} className={btnCls}
            style={tab === t.id ? btnStyle : ghostStyle}>{t.icon} {t.label}</button>
        ))}
      </div>

      {tab === "sdk" && (
        <>
          <Card>
            <h2 className="text-lg font-extrabold">Fale SDK S1 / IDE I1 / CLI</h2>
            <p className="pt-1 text-[13px] font-semibold text-[var(--dim)]">
              WORKING tylko po dowodzie w łańcuchu tej bazy
              {state.data ? ` · receiptów: ${state.data.chain.count} · klucz ${state.data.keyFingerprint}` : ""}
              {state.data?.lastE2e
                ? ` · ostatni E2E: ${state.data.lastE2e.verdict} (werdykt receipt #${state.data.lastE2e.verdictReceiptId})`
                : " · brak werdyktu E2E w tej bazie"}
            </p>
            <div className="mt-3 space-y-3">
              {(state.data?.waves ?? []).map((w) => (
                <div key={w.id} className="rounded-2xl p-3"
                  style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                  <div className="flex items-center justify-between gap-3">
                    <p className="font-extrabold">{w.label}</p><Chip status={w.status} />
                  </div>
                  <p className="pt-1 text-[13px] font-semibold text-[var(--dim)]">{w.reason}</p>
                  <p className="text-[11px] font-semibold text-[var(--dim)]">
                    Źródło: {w.source} · {new Date(w.checkedAt).toLocaleString("pl-PL")}
                    {" · receipt: "}
                    {(() => {
                      const m = w.reason.match(/receipt #(\d+)/);
                      return m ? `#${m[1]}` : "brak w tej bazie";
                    })()}
                  </p>
                </div>
              ))}
              {state.isPending && <p className="text-sm font-bold text-[var(--dim)]">Czytam stan z łańcucha…</p>}
              {state.isError && <p className="text-sm font-bold">Błąd odczytu stanu: {String(state.error)}</p>}
            </div>
          </Card>
          <Card>
            <h2 className="text-lg font-extrabold">Runner E2E SDK (5 kroków)</h2>
            <p className="pt-1 text-[13px] font-semibold text-[var(--dim)]">
              Seal → verify w łańcuchu → verify eksportu bez bazy → tamper musi FAIL →
              wektor starszego receiptu. Werdykt pieczętowany receiptem.
            </p>
            <button type="button" disabled={runE2e.isPending} className={`${btnCls} mt-3`} style={btnStyle}
              onClick={() => {
                if (window.confirm("Gate 0: uruchomić E2E SDK? Powstaną receipt testowy i werdykt."))
                  runE2e.mutate();
              }}>
              <Play size={16} /> {runE2e.isPending ? "Wykonuję E2E…" : "Uruchom E2E (Gate 0)"}
            </button>
            {e2e && (
              <div className="mt-3 space-y-1.5">
                {e2e.steps.map((s) => (
                  <p key={s.id} className="flex items-start gap-2 text-sm font-semibold">
                    {s.ok ? <Check size={16} color="#30d158" /> : <X size={16} color="#ff453a" />}
                    <span><strong>{s.label}</strong> — {s.detail}</span>
                  </p>
                ))}
                <p className="pt-1 font-extrabold">
                  Werdykt: {e2e.verdict} · test #{e2e.testReceipt.id} · werdykt receipt #{e2e.verdictReceipt.id}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button type="button" className={btnCls} style={ghostStyle}
                    onClick={() => download(`osa-receipt-${e2e.testReceipt.id}.json`, e2e.exportJson, "application/json")}>
                    <Download size={15} /> Pobierz eksport receiptu
                  </button>
                  <button type="button" className={btnCls} style={ghostStyle}
                    onClick={() => copyText(e2e.exportJson, setMsg)}>
                    <Copy size={15} /> Kopiuj eksport
                  </button>
                </div>
              </div>
            )}
          </Card>
          <Card>
            <h2 className="text-lg font-extrabold">Pakiet osa-proof-sdk core v0.1.0</h2>
            <p className="pt-1 text-[13px] font-semibold text-[var(--dim)]">
              src/index.ts (zero zależności) + README quickstart + package.json.
              Publikacja npm GATED (S3) — pobierasz z apki.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" disabled={!pkg.data} className={btnCls} style={btnStyle}
                onClick={() => pkg.data && download("osa-proof-sdk-0.1.0.json", pkg.data.bundleJson, "application/json")}>
                <Download size={15} /> Pobierz pakiet (JSON z plikami)
              </button>
              {(pkg.data?.files ?? []).map((f) => (
                <button key={f.path} type="button" className={btnCls} style={ghostStyle}
                  onClick={() => download(f.path.split("/").pop()!, f.content)}>
                  <Download size={15} /> {f.path}
                </button>
              ))}
              <button type="button" disabled={!pkg.data} className={btnCls} style={ghostStyle}
                onClick={() => pkg.data && copyText(pkg.data.bundleJson, setMsg)}>
                <Copy size={15} /> Kopiuj pakiet
              </button>
            </div>
            {pkg.data && <div className="mt-3"><Highlighted text={pkg.data.files[1]?.content ?? ""} /></div>}
          </Card>
        </>
      )}

      {tab === "ide" && (
        <Card>
          <h2 className="text-lg font-extrabold">IDE · pliki Context</h2>
          <p className="pt-1 text-[13px] font-semibold text-[var(--dim)]">
            Prawdziwe pliki workspace Context. Zapis za Gate 0 z receiptem;
            sekret w treści = BLOCKED.
            {context.data ? ` Źródło: ${context.data.source}.` : ""}
          </p>
          {context.isPending && <p className="pt-3 text-sm font-bold text-[var(--dim)]">Czytam pliki Context…</p>}
          {context.isError && <p className="pt-3 text-sm font-bold">Błąd: {String(context.error)}</p>}
          <div className="mt-3 flex flex-wrap gap-2" role="tablist" aria-label="Pliki Context">
            {files.map((f) => (
              <button key={f.id} type="button" role="tab" aria-selected={active?.name === f.name}
                onClick={() => openFile(f)} className={btnCls}
                style={active?.name === f.name ? btnStyle : ghostStyle}>
                <FileText size={14} /> {f.name}
                {drafts[f.name] !== undefined && drafts[f.name] !== f.content ? " •" : ""}
              </button>
            ))}
          </div>
          {openTabs.length > 0 && (
            <p className="pt-2 text-[12px] font-semibold text-[var(--dim)]">
              Otwarte zakładki: {openTabs.join(" · ")}
            </p>
          )}
          {active && (
            <div className="mt-3 space-y-3">
              <p className="text-[12px] font-semibold text-[var(--dim)]">
                {active.name} · źródło: {active.source} · akt. {new Date(active.updatedAt).toLocaleString("pl-PL")}
              </p>
              <Highlighted text={draft} />
              <textarea aria-label={`Edytor ${active.name}`} value={draft} rows={14}
                onChange={(e) => setDrafts((d) => ({ ...d, [active.name]: e.target.value }))}
                className="mono w-full rounded-2xl px-4 py-3 text-[13px] font-medium outline-none"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--text)" }} />
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btnCls} style={ghostStyle}
                  onClick={() => setShowDiff((v) => !v)}>
                  {showDiff ? "Ukryj diff" : "Pokaż diff przed zapisem"}
                </button>
                <button type="button" disabled={saveCtx.isPending || draft === active.content}
                  className={btnCls} style={btnStyle}
                  onClick={() => {
                    setShowDiff(true);
                    if (window.confirm(`Gate 0: zapisać ${active.name}? Powstanie receipt.`))
                      saveCtx.mutate();
                  }}>
                  Zapisz za Gate 0
                </button>
              </div>
              {showDiff && <Diff before={active.content} after={draft} />}
            </div>
          )}
          {context.data && files.length === 0 && (
            <p className="pt-3 text-sm font-semibold text-[var(--dim)]">
              Brak plików Context w tej bazie — seed workspace utworzy je przy pierwszym odczycie Loops/Context.
            </p>
          )}
        </Card>
      )}

      {tab === "cli" && (
        <Card>
          <h2 className="text-lg font-extrabold">CLI · osa</h2>
          <p className="pt-1 text-[13px] font-semibold text-[var(--dim)]">
            osa help · osa sdk e2e (Gate 0) · osa receipt verify &lt;id&gt; ·
            osa receipt seal &lt;tekst&gt; (Gate 0) · osa anchor status
          </p>
          <div className="mono mt-3 max-h-96 space-y-3 overflow-auto rounded-2xl p-4 text-[12px]"
            style={{ background: "#0a0a0f", border: "1px solid var(--border)", color: "#e5e7eb" }}
            aria-label="Terminal OSA CLI">
            {cliLog.length === 0 && <p className="text-[#9aa3b2]">$ osa help — wpisz komendę poniżej.</p>}
            {cliLog.map((l, i) => (
              <div key={i}>
                <p style={{ color: "#7dd3fc" }}>$ {l.cmd}</p>
                <pre className="whitespace-pre-wrap break-words"
                  style={{ color: l.ok ? "#e5e7eb" : "#ff8a80" }}>{l.out}</pre>
              </div>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <input aria-label="Komenda OSA CLI" value={cliInput}
              onChange={(e) => setCliInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && cliInput.trim()) cli.mutate(cliInput.trim()); }}
              className="mono min-w-0 flex-1 rounded-full px-4 py-3 text-[14px] font-semibold outline-none"
              style={{ background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--text)" }} />
            <button type="button" disabled={cli.isPending || !cliInput.trim()} className={btnCls} style={btnStyle}
              onClick={() => cli.mutate(cliInput.trim())}>
              <Terminal size={15} /> {cli.isPending ? "Wykonuję…" : "Wykonaj"}
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {(state.data?.cliCommands ?? ["osa help", "osa sdk e2e", "osa anchor status"]).map((c) => (
              <button key={c} type="button" className={btnCls} style={ghostStyle}
                onClick={() => setCliInput(c)}>{c}</button>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
