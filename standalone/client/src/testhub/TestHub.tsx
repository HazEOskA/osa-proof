// HUB TESTOWY v36 — ekran testów v1–v35. Zero nowych funkcji:
// tylko lista co wprowadzaliśmy vs co faktycznie działa.
// Czerwone światło BLOCKED na górze dopóki cokolwiek nie jest
// WORKING (rozkaz Osy 25.12.2026 16:08 CET: STOP nowe funkcje).
// Sondy w apce są read-only (zero mutacji danych); pełne ścieżki
// mutujące pokrywają suite'y lokalne wpisane jako źródło wiersza.
import { useMemo, useState } from "react";
import { ArrowLeft, FlaskConical, Play, ShieldAlert } from "lucide-react";
import { api } from "../api";
import { HUB_ROWS, hubCounts, hubRedLight, type HubRow, type HubStatus } from "./registry";

type ResultKind = "PASS" | "FAIL" | "GATED" | "BLOCKED" | "UNKNOWN" | "RUNNING";
type RowResult = { kind: ResultKind; evidence: string; at: string; ms: number };

const STATUS_COLOR: Record<HubStatus, string> = {
  WORKING: "#30D158",
  GATED: "#FF9F0A",
  BLOCKED: "#FF453A",
  UNKNOWN: "#8E8E93",
};
const RESULT_COLOR: Record<ResultKind, string> = {
  PASS: "#30D158",
  FAIL: "#FF453A",
  GATED: "#FF9F0A",
  BLOCKED: "#FF453A",
  UNKNOWN: "#8E8E93",
  RUNNING: "#0A84FF",
};

function evidenceOf(value: unknown): string {
  try {
    const s = JSON.stringify(value);
    if (!s) return String(value);
    return s.length > 280 ? `${s.slice(0, 280)}…` : s;
  } catch {
    return String(value);
  }
}

async function runProbe(row: HubRow): Promise<RowResult> {
  const t0 = performance.now();
  const at = new Date().toLocaleString("pl-PL");
  const done = (kind: ResultKind, evidence: string): RowResult => ({
    kind, evidence, at, ms: Math.round(performance.now() - t0),
  });
  if (!row.probeAction) {
    // Brak bezpiecznej sondy read-only: wynik = status z dowodu
    // suite'a/ręcznego sprawdzenia, bez udawania PASS z apki.
    if (row.status === "WORKING")
      return done("UNKNOWN", `brak sondy w apce — dowód tylko z suite'a: ${row.source}`);
    return done(row.status, row.gap ?? row.source);
  }
  try {
    const fn = (api as unknown as Record<string, (a: unknown) => Promise<unknown>>)[row.probeAction];
    if (!fn) return done("FAIL", `brak akcji embedded ${row.probeAction}`);
    const res = await fn({});
    const ev = evidenceOf(res);
    if (row.status === "WORKING") {
      const shapeOk = res != null && typeof res === "object" && Object.keys(res as object).length > 0;
      return shapeOk
        ? done("PASS", `${row.probeAction} → ${ev}`)
        : done("FAIL", `${row.probeAction} zwróciła pustą odpowiedź — brak dowodu`);
    }
    // Wiersz GATED/BLOCKED/UNKNOWN: sonda potwierdza stan, nie
    // zamienia go w PASS. POŁĄCZONE/WORKING tylko z prawdziwego
    // sygnału w odpowiedzi.
    const connected = /"connected"\s*:\s*true|"status"\s*:\s*"WORKING"|POŁĄCZONE/.test(ev);
    if (connected && row.status === "GATED")
      return done("PASS", `${row.probeAction} pokazuje prawdziwy sygnał połączenia → ${ev}`);
    return done(row.status, `${row.probeAction} → ${ev}${row.gap ? ` · brakuje: ${row.gap}` : ""}`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/GATED/i.test(msg) && row.status !== "WORKING") return done("GATED", msg);
    if (/BLOCKED/i.test(msg) && row.status !== "WORKING") return done("BLOCKED", msg);
    return done("FAIL", `${row.probeAction} błąd: ${msg}`);
  }
}

export function TestHubScreen({ onBack }: { onBack: () => void }) {
  const [results, setResults] = useState<Record<string, RowResult>>({});
  const [runningAll, setRunningAll] = useState(false);
  const [filter, setFilter] = useState<HubStatus | "ALL">("ALL");
  const counts = useMemo(() => hubCounts(), []);
  const red = hubRedLight();
  const gaps = HUB_ROWS.filter((r) => r.status !== "WORKING");
  const rows = filter === "ALL" ? HUB_ROWS : HUB_ROWS.filter((r) => r.status === filter);
  const passCount = Object.values(results).filter((r) => r.kind === "PASS").length;
  const failCount = Object.values(results).filter((r) => r.kind === "FAIL").length;

  const runOne = async (row: HubRow) => {
    setResults((p) => ({ ...p, [row.id]: { kind: "RUNNING", evidence: "sonda read-only…", at: "", ms: 0 } }));
    const r = await runProbe(row);
    setResults((p) => ({ ...p, [row.id]: r }));
  };
  const runAll = async () => {
    setRunningAll(true);
    for (const row of HUB_ROWS) await runOne(row);
    setRunningAll(false);
  };

  return (
    <div className="pb-10">
      <div className="flex items-center gap-4 pt-2 pb-4">
        <button
          type="button" aria-label="Wróć" onClick={onBack}
          className="flex h-12 w-12 items-center justify-center rounded-full text-[var(--text)]"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
        >
          <ArrowLeft size={22} />
        </button>
        <h1 className="flex-1 text-2xl font-extrabold">Hub testowy</h1>
        <FlaskConical size={24} />
      </div>

      {/* Czerwone światło */}
      <div
        role="alert"
        className="rounded-[28px] p-5"
        style={{
          background: red ? "rgba(255,69,58,0.14)" : "rgba(48,209,88,0.14)",
          border: `2px solid ${red ? "#FF453A" : "#30D158"}`,
        }}
      >
        <div className="flex items-center gap-3">
          <span
            aria-hidden
            className="h-5 w-5 shrink-0 rounded-full"
            style={{ background: red ? "#FF453A" : "#30D158", boxShadow: `0 0 14px ${red ? "#FF453A" : "#30D158"}` }}
          />
          <p className="text-lg font-extrabold" style={{ color: red ? "#FF453A" : "#30D158" }}>
            {red ? "🔴 BLOCKED — STOP nowe funkcje i zmiany" : "🟢 Wszystkie funkcje WORKING"}
          </p>
        </div>
        <p className="pt-2 text-sm leading-relaxed font-semibold text-[var(--text)]">
          Rozkaz Osy 25.12.2026 16:08 CET: dopóki nie wszystkie możliwe funkcje
          v1–v35 faktycznie działają, czerwone światło do zmian. CLAIM ≠ PROOF —
          status tylko z dowodu (suite lokalny / sonda read-only / urządzenie).
        </p>
        <p className="mono pt-3 text-sm font-bold">
          WORKING {counts.WORKING} · GATED {counts.GATED} · BLOCKED {counts.BLOCKED} · UNKNOWN {counts.UNKNOWN}
          {" "}· razem {HUB_ROWS.length}
        </p>
        {Object.keys(results).length > 0 && (
          <p className="mono pt-1 text-sm font-bold">
            Sondy w apce: PASS {passCount} · FAIL {failCount} · sprawdzono {Object.keys(results).length}/{HUB_ROWS.length}
          </p>
        )}
      </div>

      {/* Lista braków */}
      <h2 className="flex items-center gap-2 px-2 pt-6 pb-2 text-[15px] font-extrabold text-[var(--dim)]">
        <ShieldAlert size={17} /> Braki do domknięcia ({gaps.length}) — co czerwone i dlaczego
      </h2>
      <div className="overflow-hidden rounded-[28px]" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
        {gaps.map((r, i) => (
          <div key={r.id} className="px-5 py-3.5" style={i ? { borderTop: "1px solid var(--border)" } : undefined}>
            <p className="text-[15px] font-extrabold">
              <span className="mono" style={{ color: STATUS_COLOR[r.status] }}>{r.status}</span>
              {" "}{r.version} · {r.module}
            </p>
            <p className="pt-0.5 text-sm font-semibold text-[var(--dim)]">{r.gap ?? r.source}</p>
          </div>
        ))}
      </div>

      <button
        type="button" onClick={runAll} disabled={runningAll}
        className="mt-6 flex w-full items-center justify-center gap-2 rounded-full py-4 text-lg font-extrabold text-white disabled:opacity-50"
        style={{ background: "#FF453A" }}
      >
        <Play size={20} /> {runningAll ? "Testuję wszystko…" : "Testuj wszystko"}
      </button>
      {Object.keys(results).length > 0 && (
        <button type="button" className="mt-3 flex w-full items-center justify-center gap-2 rounded-full py-3 font-extrabold"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
          onClick={async () => {
            if (!window.confirm("Gate 0: zapisać wynik sond jako run hubu server-side z receiptem?")) return;
            const r = await api.recordtesthubrun({
              suite: "hub-sondy-w-apce", pass: passCount, fail: failCount,
              detail: `sondy read-only ${Object.keys(results).length}/${HUB_ROWS.length}`, gateApproved: true,
            });
            window.alert(`Run hubu zapisany · receipt #${r.receipt.id}`);
          }}>
          Zapisz wynik jako run hubu (Gate 0 + receipt)
        </button>
      )}
      <p className="px-2 pt-2 text-center text-[13px] font-semibold text-[var(--dim)]">
        Sondy są read-only: nic nie zapisują, nie wysyłają i nie publikują.
        Pełne ścieżki mutujące = suite'y lokalne w źródle każdego wiersza.
      </p>

      {/* Filtry */}
      <div className="flex flex-wrap gap-2 pt-5">
        {(["ALL", "WORKING", "GATED", "BLOCKED", "UNKNOWN"] as const).map((f) => (
          <button
            key={f} type="button" onClick={() => setFilter(f)}
            className="mono rounded-full px-3.5 py-1.5 text-[12px] font-bold"
            style={{
              border: `1px solid ${f === "ALL" ? "var(--border)" : STATUS_COLOR[f]}`,
              color: f === "ALL" ? "var(--text)" : STATUS_COLOR[f],
              background: filter === f ? "var(--surface-2)" : "transparent",
            }}
          >
            {f === "ALL" ? `WSZYSTKIE ${HUB_ROWS.length}` : `${f} ${counts[f]}`}
          </button>
        ))}
      </div>

      {/* Tabela modułów */}
      <div className="mt-4 overflow-hidden rounded-[28px]" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
        {rows.map((r, i) => {
          const res = results[r.id];
          return (
            <div key={r.id} className="px-5 py-4" style={i ? { borderTop: "1px solid var(--border)" } : undefined}>
              <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
                <span className="mono shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ border: "1px solid var(--border)" }}>
                  {r.version}
                </span>
                <p className="min-w-[160px] flex-1 text-[16px] leading-snug font-extrabold">{r.module}</p>
                <span
                  className="mono shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide"
                  style={{ color: STATUS_COLOR[r.status], border: `1px solid ${STATUS_COLOR[r.status]}` }}
                >
                  {r.status}
                </span>
              </div>
              <p className="pt-1.5 text-[13px] leading-snug font-semibold text-[var(--dim)]">
                Źródło: {r.source} · sprawdzono: {r.checkedAt}
                {r.probeNote ? ` · sonda: ${r.probeNote}` : ""}
              </p>
              {r.gap && r.status !== "WORKING" && (
                <p className="pt-1 text-[13px] leading-snug font-semibold" style={{ color: STATUS_COLOR[r.status] }}>
                  Brakuje: {r.gap}
                </p>
              )}
              {res && (
                <p className="mono pt-2 text-[12px] leading-snug font-bold break-words" style={{ color: RESULT_COLOR[res.kind] }}>
                  {res.kind}{res.at ? ` · ${res.at} · ${res.ms} ms` : ""} — {res.evidence}
                </p>
              )}
              <button
                type="button" onClick={() => runOne(r)} disabled={runningAll || res?.kind === "RUNNING"}
                className="mt-2.5 rounded-full px-4 py-2 text-sm font-extrabold disabled:opacity-50"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
              >
                {res?.kind === "RUNNING" ? "Testuję…" : "Uruchom test"}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
