// Hub "Framework" — uzupełnienie braków apki względem dokumentacji
// OSA Framework (osa-proof-three.vercel.app/docs). Dane wyłącznie z akcji
// fw* backendu (fwApi.ts): brak akcji/danych = BLOCKED/GATED z przyczyną
// na ekranie, zero fikcyjnych list. Mutacje tylko jawnym przyciskiem
// (run/drain/delivery z potwierdzeniem), nic nie wykonuje się samo przy
// wejściu na ekran poza odczytami list/statusów.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  ArrowLeft, BookOpen, Check, Copy, Database, FlaskConical, Layers, LayoutGrid,
  ListTodo, MessagesSquare, Palette, Play, Plus, Rocket, Search, ShieldCheck,
  SlidersHorizontal, Sparkles, Trash2,
} from "lucide-react";
import type { Settings, SettingsPatch } from "../LookFeel";
import { fwCall, isObj, pickId, pickList, pickStr, prettyJson, type FwResult } from "./fwApi";
import {
  FW_PRESETS, addCommunityTheme, applyThemeVars, readActiveTheme,
  readCommunityThemes, removeCommunityTheme, saveActiveTheme, validateTheme,
  type FwTheme,
} from "./themes";

// strict:false w tsconfig wyłącza narrowing unii dyskryminowanych — casty jawne.
const fwReason = (r: FwResult): string => (r as Extract<FwResult, { ok: false }>).reason;

/* ---------- wspólne klocki w stylu apki (Card/Row/Chip z App.tsx) ---------- */

function Card({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-[28px]" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
      {children}
    </div>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return <h2 className="px-2 pt-6 pb-2 text-[15px] font-extrabold text-[var(--dim)]">{children}</h2>;
}

function StatusChip({ status }: { status: string }) {
  const s = status.toUpperCase();
  const color =
    s === "WORKING" || s === "LIVE" || s === "PASS" || s === "ACTIVE" || s === "OK" || s === "VERIFIED"
      ? "var(--working, #34d399)"
      : s === "FAIL" || s === "BLOCKED" || s === "ERROR" || s === "NOT WORKING"
        ? "var(--broken, #f87171)"
        : "var(--soon, #fbbf24)";
  return (
    <span className="mono shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide" style={{ color, border: `1px solid ${color}` }}>
      {s}
    </span>
  );
}

function BlockedCard({ action, reason, gated }: { action: string; reason: string; gated?: boolean }) {
  return (
    <Card>
      <div className="px-5 py-4">
        <p className="flex flex-wrap items-center gap-2 text-[16px] font-extrabold">
          {gated ? "GATED" : "BLOCKED"} <StatusChip status={gated ? "GATED" : "BLOCKED"} />
          <span className="mono text-[12px] font-bold text-[var(--dim)]">{action}</span>
        </p>
        <p className="pt-1 text-sm leading-snug font-semibold break-words text-[var(--dim)]">{reason}</p>
      </div>
    </Card>
  );
}

function ResultCard({ result, title }: { result: FwResult; title: string }) {
  if (!result.ok) return <BlockedCard action={result.action} reason={fwReason(result)} />;
  const hash = isObj(result.data)
    ? pickStr(result.data, ["hash", "proofHash", "receiptHash", "outputHash", "rootHash", "graphSha256", "missionSha256", "documentSha256", "retrievalSha256", "versionSha256"])
    : undefined;
  return (
    <Card>
      <div className="px-5 py-4">
        <p className="flex flex-wrap items-center gap-2 text-[16px] font-extrabold">
          {title} <StatusChip status="WORKING" />
          <span className="mono text-[12px] font-bold text-[var(--dim)]">{result.action}</span>
        </p>
        {hash && <p className="mono pt-2 text-[12px] font-bold break-all">hash: {hash}</p>}
        <details className="pt-2">
          <summary className="flex min-h-12 cursor-pointer items-center text-sm font-extrabold text-[var(--dim)]">
            Surowa odpowiedź akcji (dowód, nie streszczenie)
          </summary>
          <pre className="mono overflow-x-auto rounded-2xl p-3 text-[11px] leading-relaxed break-all whitespace-pre-wrap" style={{ background: "var(--surface-2)" }}>
            {prettyJson(result.data)}
          </pre>
        </details>
      </div>
    </Card>
  );
}

const inputCls = "w-full rounded-2xl px-4 py-3 text-[16px] font-semibold outline-none";
const inputStyle = { background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--text)", minHeight: 48 } as const;

function Field({ label, value, onChange, placeholder, multiline }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; multiline?: boolean;
}) {
  return (
    <label className="block">
      <span className="block px-1 pb-1 text-[13px] font-extrabold text-[var(--dim)]">{label}</span>
      {multiline ? (
        <textarea aria-label={label} value={value} placeholder={placeholder} rows={4}
          onChange={(e) => onChange(e.target.value)} className={inputCls} style={inputStyle} />
      ) : (
        <input aria-label={label} value={value} placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)} className={inputCls} style={inputStyle} />
      )}
    </label>
  );
}

function ActionBtn({ label, icon, onClick, busy, disabled, primary }: {
  label: string; icon?: ReactNode; onClick: () => void; busy?: boolean; disabled?: boolean; primary?: boolean;
}) {
  return (
    <button type="button" aria-label={label} disabled={busy || disabled} onClick={onClick}
      className="flex items-center justify-center gap-2 rounded-full px-5 py-3 text-[15px] font-extrabold disabled:opacity-45"
      style={{
        minHeight: 48,
        background: primary ? "var(--accent)" : "var(--surface-2)",
        color: primary ? "var(--on-accent)" : "var(--text)",
        border: "1px solid var(--border)",
      }}>
      {icon}{busy ? "Czekam na akcję…" : label}
    </button>
  );
}

/** Przycisk mutacji z potwierdzeniem (gate człowieka): klik → potwierdź/anuluj. */
function ConfirmBtn({ label, confirmLabel, icon, busy, onConfirm }: {
  label: string; confirmLabel: string; icon?: ReactNode; busy?: boolean; onConfirm: () => void;
}) {
  const [armed, setArmed] = useState(false);
  if (!armed) return <ActionBtn label={label} icon={icon} busy={busy} onClick={() => setArmed(true)} />;
  return (
    <span className="flex flex-wrap gap-2">
      <ActionBtn primary label={confirmLabel} icon={<Check size={18} />} busy={busy}
        onClick={() => { setArmed(false); onConfirm(); }} />
      <ActionBtn label="Anuluj" onClick={() => setArmed(false)} />
    </span>
  );
}

/** Odczyt akcji przy wejściu w sekcję; odświeżanie jawnym przyciskiem. */
function useFwRead(action: string, args?: Record<string, unknown>) {
  const [result, setResult] = useState<FwResult | null>(null);
  const [busy, setBusy] = useState(false);
  const reload = useCallback(async () => {
    setBusy(true);
    setResult(await fwCall(action, args));
    setBusy(false);
    // args celowo poza deps: odczyt startowy bez parametrów dynamicznych
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action]);
  useEffect(() => { void reload(); }, [reload]);
  return { result, busy, reload };
}

function ReadSection({ action, keys, emptyText, renderItem }: {
  action: string; keys: string[]; emptyText: string;
  renderItem: (item: Record<string, unknown>, i: number) => ReactNode;
}) {
  const { result, busy, reload } = useFwRead(action);
  return (
    <div className="flex flex-col gap-3">
      {result === null || busy ? (
        <Card><p className="px-5 py-4 font-bold text-[var(--dim)]">Czytam {action}…</p></Card>
      ) : !result.ok ? (
        <BlockedCard action={action} reason={fwReason(result)} />
      ) : (
        (() => {
          const items = pickList(result.data, keys);
          return items.length ? (
            <Card>{items.map((item, i) => renderItem(item, i))}</Card>
          ) : (
            <Card><p className="px-5 py-4 font-bold text-[var(--dim)]">{emptyText}</p></Card>
          );
        })()
      )}
      <div><ActionBtn label={`Odśwież (${action})`} busy={busy} onClick={() => void reload()} /></div>
    </div>
  );
}

function ItemRow({ item, last, extra }: { item: Record<string, unknown>; last?: boolean; extra?: ReactNode }) {
  const title = pickStr(item, ["name", "title", "label", "path", "teamId", "missionId", "datasetId", "evaluatorId", "deploymentId", "policyId", "jobId", "id"]) ?? "(bez nazwy)";
  const sub = pickStr(item, ["description", "sub", "objective", "purpose", "note", "role", "kind", "type", "method", "appEquivalent", "equivalent", "detail", "reason"]);
  const status = pickStr(item, ["status", "state", "mode"]);
  const hash = pickStr(item, ["hash", "proofHash", "contentHash", "receiptHash", "graphSha256", "missionSha256", "versionSha256", "evaluatorSha256", "reportSha256", "proofId"]);
  const id = pickStr(item, ["teamId", "missionId", "datasetId", "evaluatorId", "deploymentId", "policyId", "jobId", "runId", "id"]);
  return (
    <div className="px-5 py-4" style={last ? undefined : { borderBottom: "1px solid var(--border)" }}>
      <p className="flex flex-wrap items-center gap-2 text-[16px] font-extrabold break-words">
        <span className="min-w-0 flex-1">{title}</span>
        {status && <StatusChip status={status} />}
      </p>
      {sub && <p className="pt-0.5 text-sm font-semibold break-words text-[var(--dim)]">{sub}</p>}
      {id && id !== title && <p className="mono pt-0.5 text-[11px] font-bold break-all text-[var(--dim)]">id: {id}</p>}
      {hash && <p className="mono pt-0.5 text-[11px] font-bold break-all">hash: {hash}</p>}
      {extra && <div className="pt-3">{extra}</div>}
    </div>
  );
}

/* ---------- Start / First Mission ---------- */

function StartSection() {
  const [teamId, setTeamId] = useState("first-team");
  const [teamVersion, setTeamVersion] = useState("v1");
  const [missionIdInput, setMissionIdInput] = useState("first-mission");
  const [missionGoal, setMissionGoal] = useState("Zbuduj pierwszą misję Framework i udowodnij ją proofem");
  const [missionId, setMissionId] = useState("");
  const [runId, setRunId] = useState("");
  const [busy, setBusy] = useState("");
  const [results, setResults] = useState<Record<string, FwResult>>({});

  const run = async (key: string, action: string, args: Record<string, unknown>, onOk?: (data: unknown) => void) => {
    setBusy(key);
    const r = await fwCall(action, args);
    setResults((prev) => ({ ...prev, [key]: r }));
    if (r.ok) onOk?.(r.data);
    setBusy("");
  };

  return (
    <div className="flex flex-col gap-3">
      <Card>
        <div className="px-5 py-4">
          <p className="text-[17px] font-extrabold">First Mission — krok po kroku</p>
          <p className="pt-1 text-sm leading-snug font-semibold text-[var(--dim)]">
            Preset z dokumentacji: zespół planner + builder. Każdy krok to osobna akcja backendu
            i osobny przycisk — nic nie startuje samo. Brak backendu = BLOCKED z przyczyną pod krokiem.
          </p>
        </div>
      </Card>

      <SectionLabel>1 · Zespół (planner + builder)</SectionLabel>
      <Card><div className="flex flex-col gap-3 px-5 py-4">
        <Field label="teamId" value={teamId} onChange={setTeamId} placeholder="first-team" />
        <Field label="Wersja Team Graph (niemutowalna)" value={teamVersion} onChange={setTeamVersion} placeholder="v1" />
        <p className="text-sm font-semibold text-[var(--dim)]">
          Preset: planner (dev.planner.v1) → builder (dev.builder.v1), krawędź planner→builder.
          Ta sama wersja z inną treścią = 409 z backendu.
        </p>
        <ActionBtn primary label="Utwórz zespół (fwCreateTeam)" icon={<Plus size={18} />} busy={busy === "team"} disabled={!teamId.trim() || !teamVersion.trim()}
          onClick={() => void run("team", "fwCreateTeam", {
            teamId: teamId.trim(), version: teamVersion.trim(),
            agents: [
              { agentId: "planner", role: "planner", executorRef: "dev.planner.v1" },
              { agentId: "builder", role: "builder", executorRef: "dev.builder.v1" },
            ],
            edges: [{ edgeId: "planner-to-builder", fromAgentId: "planner", toAgentId: "builder", kind: "handoff" }],
          })} />
      </div></Card>
      {results.team && <ResultCard result={results.team} title="Zespół" />}

      <SectionLabel>2 · Misja</SectionLabel>
      <Card><div className="flex flex-col gap-3 px-5 py-4">
        <Field label="missionId" value={missionIdInput} onChange={setMissionIdInput} placeholder="first-mission" />
        <Field label="Objective misji" value={missionGoal} onChange={setMissionGoal} placeholder="Co ma powstać i po czym poznasz dowód?" multiline />
        <p className="text-sm font-semibold text-[var(--dim)]">
          Entry agent: planner. Requirement (wymagany przez docs): evidence artifact od buildera,
          field status == "built" — bez requirements backend odrzuca misję.
        </p>
        <ActionBtn primary label="Utwórz misję (fwCreateMission)" icon={<Plus size={18} />} busy={busy === "mission"} disabled={!teamId.trim() || !missionIdInput.trim() || !missionGoal.trim()}
          onClick={() => void run("mission", "fwCreateMission", {
            missionId: missionIdInput.trim(), teamId: teamId.trim(), teamVersion: teamVersion.trim(),
            entryAgentId: "planner", objective: missionGoal.trim(),
            requirements: [{
              requirementId: "req-builder-built", type: "evidence_field_equals",
              evidenceKind: "artifact", agentId: "builder", field: "status", expected: "built",
            }],
          }, () => setMissionId(missionIdInput.trim()))} />
        <Field label="missionId" value={missionId} onChange={setMissionId} placeholder="mission_…" />
      </div></Card>
      {results.mission && <ResultCard result={results.mission} title="Misja" />}

      <SectionLabel>3 · Uruchomienie (gate człowieka)</SectionLabel>
      <Card><div className="flex flex-col gap-3 px-5 py-4">
        <ConfirmBtn label="Uruchom misję (fwRunMission)" confirmLabel="Potwierdzam uruchomienie"
          icon={<Play size={18} />} busy={busy === "run"}
          onConfirm={() => void run("run", "fwRunMission", { missionId },
            (d) => { const id = pickId(d, ["runId"]); if (id) setRunId(id); })} />
        {!missionId && <p className="text-sm font-bold text-[var(--dim)]">Brak missionId — uruchomienie wyśle pusty identyfikator i backend odpowie błędem (pokażemy go wprost).</p>}
        <Field label="runId" value={runId} onChange={setRunId} placeholder="run_…" />
      </div></Card>
      {results.run && <ResultCard result={results.run} title="Run" />}

      <SectionLabel>4 · Dowód runa</SectionLabel>
      <div className="flex flex-col gap-3">
        <div><ActionBtn label="Pobierz proof (fwGetRunProof)" icon={<ShieldCheck size={18} />} busy={busy === "proof"} disabled={!runId}
          onClick={() => void run("proof", "fwGetRunProof", { runId })} /></div>
        {results.proof && <ResultCard result={results.proof} title="Proof runa" />}
      </div>

      <SectionLabel>Zespoły i misje z backendu</SectionLabel>
      <ReadSection action="fwListTeams" keys={["teams", "items"]} emptyText="Backend zwrócił pustą listę zespołów."
        renderItem={(item, i) => <ItemRow key={i} item={item} />} />
      <ReadSection action="fwListMissions" keys={["missions", "items"]} emptyText="Backend zwrócił pustą listę misji."
        renderItem={(item, i) => <ItemRow key={i} item={item} />} />
    </div>
  );
}

/* ---------- Layers ---------- */

// Katalog warstw z dokumentacji — to taksonomia docsów, nie dane live.
// Status live i wejście zawsze rozstrzyga akcja backendu.
const DOC_LAYERS: { id: string; name: string; gated?: string }[] = [
  { id: "school", name: "School" },
  { id: "dev", name: "Dev" },
  { id: "bank", name: "Bank", gated: "Warstwa regulowana (finanse) — wejście wymaga mandatu i polityki zgodności, nie samego kliknięcia." },
  { id: "financial", name: "Financial", gated: "Warstwa regulowana (finanse) — wejście wymaga mandatu i polityki zgodności." },
  { id: "cybersecurity", name: "Cybersecurity", gated: "Dual-use — wejście wymaga autoryzowanego zakresu (RoE) i mandatu." },
  { id: "army", name: "Army", gated: "Warstwa regulowana (obronność) — wejście wymaga mandatu instytucjonalnego." },
];

function LayersSection() {
  const { result, busy, reload } = useFwRead("fwGetLayers");
  const [enterResult, setEnterResult] = useState<FwResult | null>(null);
  const [entering, setEntering] = useState("");

  const enter = async (layerId: string) => {
    setEntering(layerId);
    setEnterResult(await fwCall("fwEnterLayer", { layerId }));
    setEntering("");
  };

  const liveLayers = result?.ok ? pickList(result.data, ["layers", "items"]) : [];
  return (
    <div className="flex flex-col gap-3">
      <p className="px-2 text-sm font-semibold text-[var(--dim)]">
        Warstwy Framework z dokumentacji (to nie „Warstwy kanonu" repo). Regulowane są GATED z przyczyną;
        Enter zawsze woła fwEnterLayer i pokazuje prawdziwą odpowiedź backendu.
      </p>
      {result === null || busy ? (
        <Card><p className="px-5 py-4 font-bold text-[var(--dim)]">Czytam fwGetLayers…</p></Card>
      ) : !result.ok ? (
        <BlockedCard action="fwGetLayers" reason={`${fwReason(result)} Poniżej tylko katalog z dokumentacji — status live UNKNOWN.`} />
      ) : liveLayers.length === 0 ? (
        <Card><p className="px-5 py-4 font-bold text-[var(--dim)]">Backend zwrócił pustą listę warstw — poniżej katalog z dokumentacji.</p></Card>
      ) : null}
      <Card>
        {(liveLayers.length ? liveLayers.map((l) => ({
          id: pickStr(l, ["id", "layerId", "name"]) ?? "",
          name: pickStr(l, ["name", "title", "id"]) ?? "(bez nazwy)",
          status: pickStr(l, ["status", "state"]),
          purpose: pickStr(l, ["purpose", "description"]),
          gated: pickStr(l, ["access"]) === "regulated" || pickStr(l, ["status"]) === "GATED"
            ? (pickStr(l, ["reason", "gateReason"]) ?? "Warstwa regulowana — wejście za bramką backendu.")
            : undefined,
        })) : DOC_LAYERS.map((l) => ({ ...l, status: undefined as string | undefined, purpose: undefined as string | undefined }))).map((l, i, arr) => (
          <div key={l.id || i} className="px-5 py-4" style={i === arr.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}>
            <p className="flex flex-wrap items-center gap-2 text-[17px] font-extrabold">
              <span className="flex-1">{l.name}</span>
              {l.status && <StatusChip status={l.status} />}
              {l.gated && <StatusChip status="GATED" />}
            </p>
            {l.purpose && <p className="pt-1 text-sm font-semibold text-[var(--dim)]">{l.purpose}</p>}
            {l.gated && <p className="pt-1 text-sm font-semibold text-[var(--dim)]">{l.gated}</p>}
            <div className="pt-3">
              {l.gated ? (
                <ActionBtn label={`Enter ${l.name} — sprawdź bramkę (fwEnterLayer)`} busy={entering === l.id}
                  onClick={() => void enter(l.id)} />
              ) : (
                <ConfirmBtn label={`Enter ${l.name} (fwEnterLayer)`} confirmLabel={`Potwierdzam wejście: ${l.name}`}
                  busy={entering === l.id} onConfirm={() => void enter(l.id)} />
              )}
            </div>
          </div>
        ))}
      </Card>
      {enterResult && <ResultCard result={enterResult} title="Wejście do warstwy" />}
      <div><ActionBtn label="Odśwież (fwGetLayers)" busy={busy} onClick={() => void reload()} /></div>
    </div>
  );
}

/* ---------- Intelligence ---------- */

function IntelligenceSection() {
  return (
    <div className="flex flex-col gap-3">
      <p className="px-2 text-sm font-semibold text-[var(--dim)]">
        9 modułów Intelligence z dokumentacji — nazwy, statusy SOON/PREVIEW/LIVE i proofy pokazuje
        wyłącznie backend (fwIntelligence). Bez odpowiedzi: BLOCKED, nie zgadujemy listy modułów.
      </p>
      <ReadSection action="fwIntelligence" keys={["modules", "items", "intelligence"]}
        emptyText="Backend zwrócił pustą listę modułów Intelligence."
        renderItem={(item, i) => {
          const proofs = Array.isArray(item.proofs) ? item.proofs.filter((x) => typeof x === "object" && x !== null) as Record<string, unknown>[] : [];
          return (
            <ItemRow key={i} item={item} extra={proofs.length ? (
              <span className="flex flex-col gap-1">
                {proofs.map((pr, j) => (
                  <span key={j} className="flex flex-wrap items-center gap-2 text-[13px] font-bold">
                    <StatusChip status={pr.ok === true ? "PASS" : "FAIL"} />
                    <span className="mono break-all">{pickStr(pr, ["name"]) ?? "proof"}</span>
                    <span className="font-semibold text-[var(--dim)]">{pickStr(pr, ["detail"]) ?? ""}</span>
                  </span>
                ))}
              </span>
            ) : undefined} />
          );
        }} />
    </div>
  );
}

/* ---------- Datasets + Evaluators ---------- */

function DataSection() {
  const [dsId, setDsId] = useState("first-dataset");
  const [dsName, setDsName] = useState("");
  const [dsObjective, setDsObjective] = useState("");
  const [evId, setEvId] = useState("receipt-valid");
  const [evType, setEvType] = useState("receipt_valid");
  const [runId, setRunId] = useState("");
  const [evaluatorId, setEvaluatorId] = useState("");
  const [busy, setBusy] = useState("");
  const [results, setResults] = useState<Record<string, FwResult>>({});
  const [listKey, setListKey] = useState(0);

  const run = async (key: string, action: string, args: Record<string, unknown>, refresh = false) => {
    setBusy(key);
    const r = await fwCall(action, args);
    setResults((prev) => ({ ...prev, [key]: r }));
    if (r.ok && refresh) setListKey((k) => k + 1);
    setBusy("");
  };

  return (
    <div className="flex flex-col gap-3" key={listKey}>
      <SectionLabel>Datasets (fwListDatasets)</SectionLabel>
      <ReadSection action="fwListDatasets" keys={["datasets", "items"]} emptyText="Backend zwrócił pustą listę datasetów."
        renderItem={(item, i) => {
          const id = pickStr(item, ["datasetId", "id"]);
          return (
            <ItemRow key={i} item={item} extra={id ? (
              <ActionBtn label="Weryfikuj dataset (fwVerifyDataset)" icon={<ShieldCheck size={18} />}
                busy={busy === `verify-${id}`}
                onClick={() => void run(`verify-${id}`, "fwVerifyDataset", { datasetId: id })} />
            ) : undefined} />
          );
        }} />
      {Object.entries(results).filter(([k]) => k.startsWith("verify-")).map(([k, r]) => (
        <ResultCard key={k} result={r} title="Weryfikacja datasetu" />
      ))}
      <Card><div className="flex flex-col gap-3 px-5 py-4">
        <Field label="datasetId" value={dsId} onChange={setDsId} placeholder="first-dataset" />
        <Field label="Nazwa datasetu" value={dsName} onChange={setDsName} />
        <Field label="Objective przykładu (example-1)" value={dsObjective} onChange={setDsObjective} multiline
          placeholder="Przykład wymaga min. 1 requirement — dokładamy artifact.status == built od buildera." />
        <ActionBtn primary label="Utwórz dataset (fwCreateDataset)" icon={<Plus size={18} />} busy={busy === "ds"}
          disabled={!dsId.trim() || !dsName.trim() || !dsObjective.trim()}
          onClick={() => void run("ds", "fwCreateDataset", {
            datasetId: dsId.trim(), name: dsName.trim(),
            examples: [{
              exampleId: "example-1", objective: dsObjective.trim(),
              requirements: [{
                requirementId: "req-builder-built", type: "evidence_field_equals",
                evidenceKind: "artifact", agentId: "builder", field: "status", expected: "built",
              }],
              expected: { verdict: "VERIFIED" },
            }],
          }, true)} />
      </div></Card>
      {results.ds && <ResultCard result={results.ds} title="Dataset" />}

      <SectionLabel>Evaluators (fwListEvaluators)</SectionLabel>
      <ReadSection action="fwListEvaluators" keys={["evaluators", "items"]} emptyText="Backend zwrócił pustą listę ewaluatorów."
        renderItem={(item, i) => <ItemRow key={i} item={item} />} />
      <Card><div className="flex flex-col gap-3 px-5 py-4">
        <Field label="evaluatorId" value={evId} onChange={setEvId} placeholder="receipt-valid" />
        <Field label="Typ spec (deterministic/human_label; model judge odrzucany)" value={evType} onChange={setEvType}
          placeholder="verdict_match / receipt_valid / string_check / evidence_equals / human_label" />
        <ActionBtn primary label="Utwórz ewaluator (fwCreateEvaluator)" icon={<Plus size={18} />} busy={busy === "ev"}
          disabled={!evId.trim() || !evType.trim()}
          onClick={() => void run("ev", "fwCreateEvaluator", {
            evaluatorId: evId.trim(),
            spec: evType.trim() === "human_label"
              ? { type: "human_label", choices: ["pass", "fail"] }
              : evType.trim() === "evidence_equals"
                ? { type: "evidence_equals", evidenceKind: "artifact", field: "status", expected: "built" }
                : { type: evType.trim() },
          }, true)} />
      </div></Card>
      {results.ev && <ResultCard result={results.ev} title="Ewaluator" />}

      <SectionLabel>Oceń run (fwEvaluateRun)</SectionLabel>
      <Card><div className="flex flex-col gap-3 px-5 py-4">
        <Field label="runId" value={runId} onChange={setRunId} placeholder="run_…" />
        <Field label="evaluatorIds (po przecinku)" value={evaluatorId} onChange={setEvaluatorId} placeholder="receipt-valid" />
        <ConfirmBtn label="Oceń run (fwEvaluateRun)" confirmLabel="Potwierdzam ocenę" busy={busy === "eval"}
          onConfirm={() => void run("eval", "fwEvaluateRun", { runId: runId.trim(), evaluatorIds: evaluatorId.split(",").map((x) => x.trim()).filter(Boolean) })} />
      </div></Card>
      {results.eval && <ResultCard result={results.eval} title="Ocena runa" />}
    </div>
  );
}

/* ---------- Knowledge ---------- */

function KnowledgeSection() {
  const [collection, setCollection] = useState("default");
  const [docId, setDocId] = useState("");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [addResult, setAddResult] = useState<FwResult | null>(null);
  const [searchResult, setSearchResult] = useState<FwResult | null>(null);

  const hits = searchResult?.ok ? pickList(searchResult.data, ["results", "hits", "docs", "items"]) : [];
  return (
    <div className="flex flex-col gap-3">
      <SectionLabel>Dodaj dokument (fwKnowledgeAddDoc)</SectionLabel>
      <Card><div className="flex flex-col gap-3 px-5 py-4">
        <Field label="Kolekcja" value={collection} onChange={setCollection} placeholder="default" />
        <Field label="docId" value={docId} onChange={setDocId} placeholder="doc-1" />
        <Field label="Tytuł" value={title} onChange={setTitle} />
        <Field label="Treść" value={content} onChange={setContent} multiline placeholder="Treść dokumentu — backend policzy hash i zaindeksuje BM25." />
        <ActionBtn primary label="Dodaj dokument" icon={<Plus size={18} />} busy={busy === "add"}
          disabled={!collection.trim() || !docId.trim() || !title.trim() || !content.trim()}
          onClick={async () => { setBusy("add"); setAddResult(await fwCall("fwKnowledgeAddDoc", { collection: collection.trim(), docId: docId.trim(), title: title.trim(), text: content })); setBusy(""); }} />
      </div></Card>
      {addResult && <ResultCard result={addResult} title="Dokument dodany" />}

      <SectionLabel>Szukaj BM25 (fwKnowledgeSearch)</SectionLabel>
      <Card><div className="flex flex-col gap-3 px-5 py-4">
        <Field label="Zapytanie" value={query} onChange={setQuery} placeholder="słowa kluczowe" />
        <ActionBtn primary label="Szukaj" icon={<Search size={18} />} busy={busy === "search"} disabled={!query.trim()}
          onClick={async () => { setBusy("search"); setSearchResult(await fwCall("fwKnowledgeSearch", { collection: collection.trim() || "default", query: query.trim(), k: 5 })); setBusy(""); }} />
      </div></Card>
      {searchResult && !searchResult.ok && <BlockedCard action={searchResult.action} reason={fwReason(searchResult)} />}
      {searchResult?.ok && (hits.length ? (
        <Card>
          {hits.map((hit, i) => {
            const snippet = pickStr(hit, ["text", "snippet", "excerpt", "content"]);
            const score = typeof hit.score === "number" ? hit.score : undefined;
            return (
              <div key={i} className="px-5 py-4" style={i === hits.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}>
                <p className="flex flex-wrap items-center gap-2 text-[16px] font-extrabold break-words">
                  <span className="min-w-0 flex-1">{pickStr(hit, ["title", "name", "id"]) ?? "(bez tytułu)"}</span>
                  {score !== undefined && <span className="mono text-[12px] font-bold text-[var(--dim)]">BM25 {score.toFixed(3)}</span>}
                </p>
                {snippet && <p className="pt-1 text-sm font-semibold break-words text-[var(--dim)]">{snippet.slice(0, 400)}</p>}
                <p className="mono pt-1 text-[11px] font-bold break-all">
                  chunkSha256: {pickStr(hit, ["chunkSha256", "hash"]) ?? "UNKNOWN — backend nie zwrócił hasha"}
                </p>
                <p className="mono pt-0.5 text-[11px] font-bold break-all text-[var(--dim)]">
                  documentSha256: {pickStr(hit, ["documentSha256", "docId"]) ?? "UNKNOWN"}
                </p>
              </div>
            );
          })}
        </Card>
      ) : (
        <Card><p className="px-5 py-4 font-bold text-[var(--dim)]">Backend nie zwrócił trafień dla tego zapytania.</p></Card>
      ))}
    </div>
  );
}

/* ---------- Control: deployments / policies / queue ---------- */

function ControlSection() {
  const [depId, setDepId] = useState("deploy-1");
  const [depTeamId, setDepTeamId] = useState("first-team");
  const [depTeamVersion, setDepTeamVersion] = useState("v1");
  const [depEnv, setDepEnv] = useState("preview");
  const [polId, setPolId] = useState("max-agents-8");
  const [polType, setPolType] = useState("max_agents");
  const [polValue, setPolValue] = useState("8");
  const [queueMissionId, setQueueMissionId] = useState("");
  const [busy, setBusy] = useState("");
  const [results, setResults] = useState<Record<string, FwResult>>({});
  const [listKey, setListKey] = useState(0);

  const run = async (key: string, action: string, args: Record<string, unknown>, refresh = false) => {
    setBusy(key);
    const r = await fwCall(action, args);
    setResults((prev) => ({ ...prev, [key]: r }));
    if (r.ok && refresh) setListKey((k) => k + 1);
    setBusy("");
  };

  return (
    <div className="flex flex-col gap-3" key={listKey}>
      <SectionLabel>Deployments (fwListDeployments)</SectionLabel>
      <ReadSection action="fwListDeployments" keys={["deployments", "items"]} emptyText="Backend zwrócił pustą listę deploymentów."
        renderItem={(item, i) => <ItemRow key={i} item={item} />} />
      <Card><div className="flex flex-col gap-3 px-5 py-4">
        <Field label="deploymentId" value={depId} onChange={setDepId} placeholder="deploy-1" />
        <Field label="teamId" value={depTeamId} onChange={setDepTeamId} placeholder="first-team" />
        <Field label="teamVersion" value={depTeamVersion} onChange={setDepTeamVersion} placeholder="v1" />
        <Field label="Środowisko (preview/production)" value={depEnv} onChange={setDepEnv} placeholder="preview" />
        <ConfirmBtn label="Utwórz deployment (fwCreateDeployment)" confirmLabel="Potwierdzam utworzenie" busy={busy === "dep"}
          onConfirm={() => void run("dep", "fwCreateDeployment", {
            deploymentId: depId.trim(), teamId: depTeamId.trim(), teamVersion: depTeamVersion.trim(),
            environment: depEnv.trim() === "production" ? "production" : "preview",
          }, true)} />
      </div></Card>
      {results.dep && <ResultCard result={results.dep} title="Deployment" />}

      <SectionLabel>Policies (fwListPolicies)</SectionLabel>
      <ReadSection action="fwListPolicies" keys={["policies", "items"]} emptyText="Backend zwrócił pustą listę polityk."
        renderItem={(item, i) => <ItemRow key={i} item={item} />} />
      <Card><div className="flex flex-col gap-3 px-5 py-4">
        <Field label="policyId" value={polId} onChange={setPolId} placeholder="max-agents-8" />
        <Field label="Typ reguły" value={polType} onChange={setPolType}
          placeholder="max_agents / allowed_executor_refs / min_requirements / forbidden_roles" />
        <Field label="Wartość (liczba dla max/min, lista po przecinku dla refs/roles)" value={polValue} onChange={setPolValue} />
        <p className="text-sm font-semibold text-[var(--dim)]">
          Włączone polityki backend egzekwuje przed fwRunMission (403 POLICY_DENIED).
        </p>
        <ActionBtn primary label="Utwórz politykę (fwCreatePolicy)" icon={<Plus size={18} />} busy={busy === "pol"}
          disabled={!polId.trim() || !polType.trim() || !polValue.trim()}
          onClick={() => {
            const type = polType.trim();
            const list = polValue.split(",").map((x) => x.trim()).filter(Boolean);
            const rule = type === "max_agents" ? { type, max: Number(polValue) }
              : type === "min_requirements" ? { type, min: Number(polValue) }
              : type === "allowed_executor_refs" ? { type, refs: list }
              : type === "forbidden_roles" ? { type, roles: list }
              : { type };
            void run("pol", "fwCreatePolicy", { policyId: polId.trim(), rule, enabled: true }, true);
          }} />
      </div></Card>
      {results.pol && <ResultCard result={results.pol} title="Polityka" />}

      <SectionLabel>Kolejka (fwQueueList)</SectionLabel>
      <ReadSection action="fwQueueList" keys={["jobs", "queue", "items"]} emptyText="Backend zwrócił pustą kolejkę."
        renderItem={(item, i) => <ItemRow key={i} item={item} />} />
      <Card><div className="flex flex-col gap-3 px-5 py-4">
        <Field label="missionId do kolejki (misja musi istnieć)" value={queueMissionId} onChange={setQueueMissionId} placeholder="first-mission" />
        <ActionBtn primary label="Dodaj do kolejki (fwQueueAdd)" icon={<Plus size={18} />} busy={busy === "qadd"} disabled={!queueMissionId.trim()}
          onClick={() => void run("qadd", "fwQueueAdd", { missionId: queueMissionId.trim() }, true)} />
        <ConfirmBtn label="Opróżnij kolejkę (fwQueueDrain)" confirmLabel="Potwierdzam drain kolejki" busy={busy === "qdrain"}
          onConfirm={() => void run("qdrain", "fwQueueDrain", {}, true)} />
      </div></Card>
      {results.qadd && <ResultCard result={results.qadd} title="Kolejka — dodano" />}
      {results.qdrain && <ResultCard result={results.qdrain} title="Kolejka — drain" />}
    </div>
  );
}

/* ---------- Delivery Lab ---------- */

function DeliveryLabSection() {
  const [objective, setObjective] = useState("Starter: dokument z proofem dostarczenia");
  const [kind, setKind] = useState("document");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<FwResult | null>(null);
  return (
    <div className="flex flex-col gap-3">
      <Card>
        <div className="px-5 py-4">
          <p className="text-[17px] font-extrabold">Delivery Lab — starter run</p>
          <p className="pt-1 text-sm leading-snug font-semibold text-[var(--dim)]">
            Jeden starter run z dokumentacji, wykonywany przez backend (fwDeliveryLabRun) dopiero po
            Twoim potwierdzeniu. Wynik i hash pokazujemy z odpowiedzi akcji — bez backendu BLOCKED.
          </p>
          <div className="flex flex-col gap-3 pt-4">
            <Field label="Objective" value={objective} onChange={setObjective} multiline />
            <Field label="Kind (document/webapp/other)" value={kind} onChange={setKind} placeholder="document" />
            <p className="text-sm font-semibold text-[var(--dim)]">
              Mode: starter (prawdziwe bajty artefaktu z hashami). Connected bez providera = BLOCKED z backendu.
            </p>
            <ConfirmBtn label="Uruchom starter run (fwDeliveryLabRun)" confirmLabel="Potwierdzam uruchomienie"
              icon={<FlaskConical size={18} />} busy={busy}
              onConfirm={async () => {
                setBusy(true);
                setResult(await fwCall("fwDeliveryLabRun", {
                  objective: objective.trim(),
                  kind: ["document", "webapp", "other"].includes(kind.trim()) ? kind.trim() : "other",
                  mode: "starter",
                }));
                setBusy(false);
              }} />
          </div>
        </div>
      </Card>
      {result && <ResultCard result={result} title="Delivery Lab — wynik" />}
    </div>
  );
}

/* ---------- API Catalog ---------- */

function ApiCatalogSection() {
  const { result, busy, reload } = useFwRead("fwApiCatalog");
  const [filter, setFilter] = useState("");
  const routes = result?.ok ? pickList(result.data, ["entries", "routes", "items", "catalog", "endpoints"]) : [];
  const shown = routes.filter((r) => {
    if (!filter.trim()) return true;
    return JSON.stringify(r).toLowerCase().includes(filter.trim().toLowerCase());
  });
  return (
    <div className="flex flex-col gap-3">
      <p className="px-2 text-sm font-semibold text-[var(--dim)]">
        Katalog API z dokumentacji: 93 trasy. Lista, metody i odpowiedniki w apce pochodzą z backendu
        (fwApiCatalog) — bez odpowiedzi BLOCKED, nie przepisujemy tras z głowy.
      </p>
      <Field label="Filtr tras" value={filter} onChange={setFilter} placeholder="np. missions, POST, proof…" />
      {result === null || busy ? (
        <Card><p className="px-5 py-4 font-bold text-[var(--dim)]">Czytam fwApiCatalog…</p></Card>
      ) : !result.ok ? (
        <BlockedCard action="fwApiCatalog" reason={fwReason(result)} />
      ) : shown.length ? (
        <>
          <p className="px-2 text-sm font-extrabold text-[var(--dim)]">
            Backend zwrócił {routes.length} tras{filter.trim() ? `, filtr pokazuje ${shown.length}` : ""}.
          </p>
          <Card>
            {shown.map((r, i) => {
              const method = pickStr(r, ["method", "verb"]);
              const path = pickStr(r, ["path", "route", "url", "name"]) ?? "(bez ścieżki)";
              const equiv = pickStr(r, ["appEquivalent", "equivalent", "appAction", "action"]);
              const desc = pickStr(r, ["returns", "description", "summary", "detail"]);
              const status = pickStr(r, ["status", "state"]);
              return (
                <div key={i} className="px-5 py-3" style={i === shown.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}>
                  <p className="flex flex-wrap items-center gap-2">
                    {method && <span className="mono rounded-full px-2 py-0.5 text-[11px] font-black" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>{method.toUpperCase()}</span>}
                    <span className="mono min-w-0 flex-1 text-[13px] font-bold break-all">{path}</span>
                    {status && <StatusChip status={status} />}
                  </p>
                  {desc && <p className="pt-1 text-sm font-semibold break-words text-[var(--dim)]">{desc}</p>}
                  <p className="pt-0.5 text-[13px] font-bold text-[var(--dim)]">
                    Odpowiednik w apce: {equiv ?? "UNKNOWN — backend nie podał odpowiednika"}
                  </p>
                </div>
              );
            })}
          </Card>
        </>
      ) : (
        <Card><p className="px-5 py-4 font-bold text-[var(--dim)]">
          {routes.length ? "Żadna trasa nie pasuje do filtra." : "Backend zwrócił pusty katalog tras."}
        </p></Card>
      )}
      <div><ActionBtn label="Odśwież (fwApiCatalog)" busy={busy} onClick={() => void reload()} /></div>
    </div>
  );
}

/* ---------- Status: Trust / Memory / Auth ---------- */

function StatusCard({ title, action }: { title: string; action: string }) {
  const { result, busy, reload } = useFwRead(action);
  return (
    <div className="flex flex-col gap-3">
      {result === null || busy ? (
        <Card><p className="px-5 py-4 font-bold text-[var(--dim)]">Czytam {action}…</p></Card>
      ) : !result.ok ? (
        <BlockedCard action={action} reason={fwReason(result)} />
      ) : (
        <Card>
          <div className="px-5 py-4">
            <p className="flex flex-wrap items-center gap-2 text-[16px] font-extrabold">
              {title}
              {isObj(result.data) && pickStr(result.data, ["status", "state"]) && (
                <StatusChip status={pickStr(result.data, ["status", "state"])!} />
              )}
              <span className="mono text-[12px] font-bold text-[var(--dim)]">{action}</span>
            </p>
            {isObj(result.data) && Object.entries(result.data)
              .filter(([, v]) => typeof v === "string" || typeof v === "number" || typeof v === "boolean")
              .slice(0, 12)
              .map(([k, v]) => (
                <p key={k} className="flex flex-wrap gap-x-3 pt-1 text-sm font-semibold">
                  <span className="mono font-bold text-[var(--dim)]">{k}</span>
                  <span className="min-w-0 flex-1 break-all">{String(v)}</span>
                </p>
              ))}
            <details className="pt-2">
              <summary className="flex min-h-12 cursor-pointer items-center text-sm font-extrabold text-[var(--dim)]">Surowa odpowiedź</summary>
              <pre className="mono overflow-x-auto rounded-2xl p-3 text-[11px] leading-relaxed break-all whitespace-pre-wrap" style={{ background: "var(--surface-2)" }}>
                {prettyJson(result.data)}
              </pre>
            </details>
          </div>
        </Card>
      )}
      <div><ActionBtn label={`Odśwież (${action})`} busy={busy} onClick={() => void reload()} /></div>
    </div>
  );
}

function StatusSection() {
  const [busy, setBusy] = useState(false);
  const [verify, setVerify] = useState<FwResult | null>(null);
  const [payload, setPayload] = useState("");
  const [signature, setSignature] = useState("");
  return (
    <div className="flex flex-col gap-3">
      <SectionLabel>Trust (fwTrustStatus)</SectionLabel>
      <StatusCard title="Trust" action="fwTrustStatus" />
      <Card><div className="flex flex-col gap-3 px-5 py-4">
        <Field label="Payload do weryfikacji podpisu Ed25519" value={payload} onChange={setPayload} multiline />
        <Field label="Podpis (opcjonalnie; bez podpisu backend zwraca GATED)" value={signature} onChange={setSignature} />
        <div>
          <ActionBtn label="Weryfikuj trust (fwTrustVerify)" icon={<ShieldCheck size={18} />} busy={busy} disabled={!payload.trim()}
            onClick={async () => {
              setBusy(true);
              setVerify(await fwCall("fwTrustVerify", { payload, ...(signature.trim() ? { signature: signature.trim() } : {}) }));
              setBusy(false);
            }} />
        </div>
      </div></Card>
      {verify && <ResultCard result={verify} title="Weryfikacja trust" />}
      <SectionLabel>Memory (fwMemoryStatus)</SectionLabel>
      <StatusCard title="Memory" action="fwMemoryStatus" />
      <SectionLabel>Auth (fwAuthStatus)</SectionLabel>
      <StatusCard title="Auth" action="fwAuthStatus" />
    </div>
  );
}

/* ---------- Themes ---------- */

function ThemeSwatch({ theme, active, onApply, onRemove }: {
  theme: FwTheme; active: boolean; onApply: () => void; onRemove?: () => void;
}) {
  const v = theme.vars;
  return (
    <div className="rounded-[22px] p-3" style={{
      background: v["--bg"], color: v["--text"],
      border: active ? "2.5px solid var(--accent)" : `1px solid ${v["--border"]}`,
    }}>
      <span className="block h-9 rounded-xl" style={{ background: v["--surface"], border: `1px solid ${v["--border"]}` }} aria-hidden />
      <span className="flex items-center gap-1.5 pt-2" aria-hidden>
        {[v["--accent"], v["--surface-2"], v["--dim"]].map((c, i) => (
          <span key={i} className="h-4 w-4 rounded-full" style={{ background: c, border: `1px solid ${v["--border"]}` }} />
        ))}
      </span>
      <p className="flex items-center justify-between gap-1 pt-2 text-[14px] font-extrabold">
        {theme.name}
        {active && <Check size={16} strokeWidth={3.5} />}
      </p>
      <p className="text-[12px] font-bold" style={{ color: v["--dim"] }}>{theme.mode} · {theme.id}</p>
      <div className="flex gap-2 pt-3">
        <button type="button" aria-label={`Zastosuj motyw ${theme.name}`} onClick={onApply}
          className="flex-1 rounded-full px-3 py-2 text-[13px] font-extrabold"
          style={{ minHeight: 48, background: v["--accent"], color: v["--on-accent"] }}>
          {active ? "Aktywny" : "Zastosuj"}
        </button>
        {onRemove && (
          <button type="button" aria-label={`Usuń motyw ${theme.name}`} onClick={onRemove}
            className="flex items-center justify-center rounded-full px-3"
            style={{ minHeight: 48, minWidth: 48, background: v["--surface-2"], color: v["--text"], border: `1px solid ${v["--border"]}` }}>
            <Trash2 size={17} />
          </button>
        )}
      </div>
    </div>
  );
}

function ThemesSection({ onSettingsChange }: { onSettingsChange: (patch: SettingsPatch) => void }) {
  const [active, setActive] = useState<FwTheme | null>(() => readActiveTheme());
  const [community, setCommunity] = useState<FwTheme[]>(() => readCommunityThemes());
  const [importText, setImportText] = useState("");
  const [exportText, setExportText] = useState("");
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);

  const apply = (theme: FwTheme) => {
    saveActiveTheme(theme);
    applyThemeVars(document.documentElement, theme);
    // Sync z LookFeel: appearance+accent zapisują się server-side, a App.tsx
    // reaplikuje zmienne presetu po themeVars() przy każdej zmianie settings.
    onSettingsChange({ appearance: theme.mode, accent: theme.vars["--accent"] });
    setActive(theme);
    setMsg(`Motyw „${theme.name}" aktywny (preset CSS variables + LookFeel: ${theme.mode}, akcent ${theme.vars["--accent"]}).`);
  };

  const clear = () => {
    saveActiveTheme(null);
    setActive(null);
    // Wymuś ponowne przeliczenie themeVars w App przez zapis settings.
    onSettingsChange({});
    setMsg("Preset wyłączony — wraca czysty Look & Feel z ustawień.");
  };

  const doImport = () => {
    const bytes = new TextEncoder().encode(importText).length;
    let parsed: unknown;
    try {
      parsed = JSON.parse(importText);
    } catch {
      setMsg("Import odrzucony: to nie jest poprawny JSON.");
      return;
    }
    const res = validateTheme(parsed, bytes);
    if (!res.ok) {
      setMsg(`Import odrzucony: ${(res as { reason: string }).reason}`);
      return;
    }
    const added = addCommunityTheme(res.theme);
    if (!added.ok) {
      setMsg(`Import odrzucony: ${(added as { reason: string }).reason}`);
      return;
    }
    setCommunity(added.themes);
    setImportText("");
    setMsg(`Motyw „${res.theme.name}" zaimportowany do community (${added.themes.length}/20). Zastosuj go przyciskiem na karcie.`);
  };

  const doExport = (theme: FwTheme) => {
    setExportText(JSON.stringify(theme, null, 2));
    setCopied(false);
    setMsg(`Eksport osa.theme.v1 motywu „${theme.name}" poniżej — skopiuj i udostępnij.`);
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="px-2 text-sm font-semibold text-[var(--dim)]">
        7 dark + 5 light presetów z dokumentacji jako CSS variables, zintegrowane z Look &amp; Feel
        (preset ustawia appearance i akcent w ustawieniach; font/rozmiar tekstu dalej rządzi LookFeel).
        Import/export: osa.theme.v1, hex 6-znakowy, kontrast tekstu ≥4.5:1, limit 24KB, max 20 community.
      </p>
      {msg && <Card><p role="status" className="px-5 py-4 text-sm font-bold break-words">{msg}</p></Card>}
      {active && (
        <div className="flex flex-wrap gap-2">
          <ActionBtn label={`Wyłącz preset (${active.name}) — wróć do Look & Feel`} onClick={clear} />
          <ActionBtn label="Eksportuj aktywny motyw" icon={<Copy size={17} />} onClick={() => doExport(active)} />
        </div>
      )}
      <SectionLabel>Dark (7)</SectionLabel>
      <div className="grid grid-cols-2 gap-3">
        {FW_PRESETS.filter((t) => t.mode === "dark").map((t) => (
          <ThemeSwatch key={t.id} theme={t} active={active?.id === t.id} onApply={() => apply(t)} />
        ))}
      </div>
      <SectionLabel>Light (5)</SectionLabel>
      <div className="grid grid-cols-2 gap-3">
        {FW_PRESETS.filter((t) => t.mode === "light").map((t) => (
          <ThemeSwatch key={t.id} theme={t} active={active?.id === t.id} onApply={() => apply(t)} />
        ))}
      </div>
      <SectionLabel>Community ({community.length}/20, localStorage)</SectionLabel>
      {community.length ? (
        <div className="grid grid-cols-2 gap-3">
          {community.map((t) => (
            <ThemeSwatch key={t.id} theme={t} active={active?.id === t.id} onApply={() => apply(t)}
              onRemove={() => { setCommunity(removeCommunityTheme(t.id)); setMsg(`Motyw „${t.name}" usunięty z community.`); }} />
          ))}
        </div>
      ) : (
        <Card><p className="px-5 py-4 font-bold text-[var(--dim)]">Brak motywów community — zaimportuj pierwszy poniżej.</p></Card>
      )}
      <SectionLabel>Import osa.theme.v1</SectionLabel>
      <Card><div className="flex flex-col gap-3 px-5 py-4">
        <Field label="JSON motywu" value={importText} onChange={setImportText} multiline
          placeholder='{"schema":"osa.theme.v1","name":"Mój","mode":"dark","vars":{"--bg":"#000000",…}}' />
        <ActionBtn primary label="Importuj motyw (walidacja hex/kontrast/24KB)" icon={<Plus size={18} />}
          disabled={!importText.trim()} onClick={doImport} />
      </div></Card>
      {exportText && (
        <>
          <SectionLabel>Eksport osa.theme.v1</SectionLabel>
          <Card><div className="flex flex-col gap-3 px-5 py-4">
            <Field label="JSON do skopiowania" value={exportText} onChange={setExportText} multiline />
            <ActionBtn label={copied ? "Skopiowano" : "Kopiuj JSON"} icon={<Copy size={17} />}
              onClick={async () => {
                try { await navigator.clipboard.writeText(exportText); setCopied(true); }
                catch { setMsg("Schowek niedostępny — zaznacz JSON ręcznie."); }
              }} />
          </div></Card>
        </>
      )}
    </div>
  );
}

/* ---------- Debug forum (Planned, uczciwie) ---------- */

function DebugForumSection() {
  const fields: [string, string][] = [
    ["Tytuł", "jedno zdanie: co się dzieje i gdzie"],
    ["Kroki reprodukcji", "numerowane kroki od czystego startu"],
    ["Oczekiwane / faktyczne", "co miało się stać vs co się stało"],
    ["Dowód", "receipt/hash/runId albo screen — CLAIM ≠ PROOF"],
    ["Środowisko", "wersja APK, urządzenie, tryb (wbudowany/zdalny)"],
    ["Severity", "blokujące / poważne / drobne"],
  ];
  return (
    <div className="flex flex-col gap-3">
      <Card>
        <div className="px-5 py-4">
          <p className="flex flex-wrap items-center gap-2 text-[17px] font-extrabold">
            Debug forum <StatusChip status="SOON" />
          </p>
          <p className="pt-1 text-sm leading-snug font-semibold text-[var(--dim)]">
            PLANNED — forum z dokumentacji nie jest zaimplementowane ani w apce, ani w backendzie
            (brak akcji fw* dla forum). Nie udajemy wątków ani formularza wysyłki. Poniżej tylko opis
            pól raportu z dokumentacji, żeby przyszły formularz miał kontrakt.
          </p>
        </div>
      </Card>
      <SectionLabel>Pola raportu (opis z docs, nie formularz)</SectionLabel>
      <Card>
        {fields.map(([name, desc], i) => (
          <div key={name} className="px-5 py-3" style={i === fields.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}>
            <p className="text-[15px] font-extrabold">{name}</p>
            <p className="text-sm font-semibold text-[var(--dim)]">{desc}</p>
          </div>
        ))}
      </Card>
      <BlockedCard gated action="debug-forum"
        reason="Brak backendu forum (akcje, wątki, moderacja) — sekcja Planned do czasu dowiezienia kontraktu akcji. Raporty debug na dziś: receipt z opisem błędu w apce." />
    </div>
  );
}

/* ---------- Hub ---------- */

const TABS = [
  { id: "start", label: "Start", icon: <Rocket size={17} /> },
  { id: "layers", label: "Layers", icon: <Layers size={17} /> },
  { id: "intelligence", label: "Intelligence", icon: <Sparkles size={17} /> },
  { id: "data", label: "Datasets", icon: <Database size={17} /> },
  { id: "knowledge", label: "Knowledge", icon: <BookOpen size={17} /> },
  { id: "control", label: "Control", icon: <SlidersHorizontal size={17} /> },
  { id: "delivery", label: "Delivery Lab", icon: <FlaskConical size={17} /> },
  { id: "api", label: "API Catalog", icon: <ListTodo size={17} /> },
  { id: "status", label: "Trust/Memory/Auth", icon: <ShieldCheck size={17} /> },
  { id: "themes", label: "Themes", icon: <Palette size={17} /> },
  { id: "forum", label: "Debug forum", icon: <MessagesSquare size={17} /> },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function FrameworkScreen({ settings, onBack, onSettingsChange }: {
  settings: Settings;
  onBack: () => void;
  onSettingsChange: (patch: SettingsPatch) => void;
}) {
  const [tab, setTab] = useState<TabId>("start");
  void settings; // settings potrzebne tylko do syncu motywów przez onSettingsChange
  return (
    <div className="pb-10">
      <div className="flex items-center gap-4 pt-2 pb-2">
        <button type="button" aria-label="Wróć" onClick={onBack}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
          <ArrowLeft size={22} />
        </button>
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-2xl font-extrabold">
            <LayoutGrid size={24} /> Framework
          </h1>
          <p className="text-sm font-bold text-[var(--dim)]">
            OSA Framework wg dokumentacji — dane tylko z akcji fw*, brak = BLOCKED z przyczyną.
          </p>
        </div>
      </div>
      <nav aria-label="Sekcje Framework" className="flex gap-2 overflow-x-auto py-3" style={{ scrollbarWidth: "none" }}>
        {TABS.map((t) => (
          <button key={t.id} type="button" aria-label={`Sekcja ${t.label}`} aria-current={tab === t.id ? "page" : undefined}
            onClick={() => setTab(t.id)}
            className="flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2.5 text-[14px] font-extrabold whitespace-nowrap"
            style={{
              minHeight: 48,
              background: tab === t.id ? "var(--accent)" : "var(--surface-2)",
              color: tab === t.id ? "var(--on-accent)" : "var(--dim)",
              border: "1px solid var(--border)",
            }}>
            {t.icon}{t.label}
          </button>
        ))}
      </nav>
      {tab === "start" && <StartSection />}
      {tab === "layers" && <LayersSection />}
      {tab === "intelligence" && <IntelligenceSection />}
      {tab === "data" && <DataSection />}
      {tab === "knowledge" && <KnowledgeSection />}
      {tab === "control" && <ControlSection />}
      {tab === "delivery" && <DeliveryLabSection />}
      {tab === "api" && <ApiCatalogSection />}
      {tab === "status" && <StatusSection />}
      {tab === "themes" && <ThemesSection onSettingsChange={onSettingsChange} />}
      {tab === "forum" && <DebugForumSection />}
    </div>
  );
}
