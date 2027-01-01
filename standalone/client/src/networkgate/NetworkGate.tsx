// Network Gate (v22): koordynacja agentów — sygnalizacja GO/WAIT/STOP,
// budżety tokenów/kosztów per agent i globalny, kill switch, przepływ
// propose -> bramka człowieka -> commit -> receipt Ed25519, audit log.
// Koncepcja inspirowana Network-AI (MIT, Jovan Marinovic); implementacja
// własna OSA Proof, bez kodu upstream. Dane tylko z akcji ng* — brak
// danych to błąd/UNKNOWN, nigdy fikcja.
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  OctagonX,
  Plus,
  RefreshCw,
  ShieldAlert,
  TrafficCone,
  X,
} from "lucide-react";
import { api, type ApiResponse } from "../api";

type NgState = ApiResponse<typeof api, "ngGetState">;
type NgAgent = NgState["agents"][number];
type NgProposal = NgState["proposals"][number];
type Signal = NgAgent["signal"];

const SIGNAL_COLOR: Record<Signal, string> = {
  GO: "#30D158",
  WAIT: "#FF9F0A",
  STOP: "#FF453A",
};

function Card({ children }: { children: ReactNode }) {
  return (
    <div
      className="overflow-hidden rounded-[28px] px-5 py-4"
      style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
    >
      {children}
    </div>
  );
}
function SectionLabel({ children }: { children: ReactNode }) {
  return <h2 className="px-2 pt-6 pb-2 text-[15px] font-extrabold text-[var(--dim)]">{children}</h2>;
}
function fmtTime(iso: string): string {
  return new Date(iso).toLocaleString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
function BudgetBar({ label, used, budget, unit }: { label: string; used: number; budget: number; unit: string }) {
  const pct = budget > 0 ? Math.min(100, Math.round((used / budget) * 100)) : 0;
  const over = budget > 0 && used > budget;
  return (
    <div className="pt-2">
      <div className="flex justify-between text-[13px] font-semibold text-[var(--dim)]">
        <span>{label}</span>
        <span>
          {used.toLocaleString("pl-PL")} / {budget > 0 ? budget.toLocaleString("pl-PL") : "∞"} {unit}
          {budget > 0 ? ` · ${pct}%` : " · bez limitu"}
        </span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full" style={{ background: "var(--surface-2)" }}>
        <div
          className="h-full rounded-full"
          style={{ width: `${budget > 0 ? pct : 0}%`, background: over ? "#FF453A" : pct >= 80 ? "#FF9F0A" : "#30D158" }}
        />
      </div>
    </div>
  );
}
function SignalLights({ signal }: { signal: Signal }) {
  return (
    <span className="flex shrink-0 gap-1" aria-label={`Sygnał ${signal}`}>
      {(["STOP", "WAIT", "GO"] as Signal[]).map((s) => (
        <span
          key={s}
          aria-hidden
          className="h-3.5 w-3.5 rounded-full"
          style={{
            background: signal === s ? SIGNAL_COLOR[s] : "var(--surface-2)",
            border: `1px solid ${signal === s ? SIGNAL_COLOR[s] : "var(--border)"}`,
            boxShadow: signal === s ? `0 0 8px ${SIGNAL_COLOR[s]}` : "none",
          }}
        />
      ))}
    </span>
  );
}
const inputCls =
  "w-full rounded-2xl px-4 py-3 text-[15px] font-semibold text-[var(--text)] outline-none";
const inputStyle = { background: "var(--surface-2)", border: "1px solid var(--border)" } as const;

export function NetworkGateScreen({ onBack }: { onBack: () => void }) {
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: ["network-gate"], queryFn: () => api.ngGetState({}) });
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  // Bramka człowieka w UI: akcja krytyczna wymaga drugiego, jawnego kliknięcia.
  const [confirm, setConfirm] = useState<string | null>(null);

  const [propAgent, setPropAgent] = useState("osman");
  const [propTitle, setPropTitle] = useState("");
  const [propIntent, setPropIntent] = useState("");
  const [propPayload, setPropPayload] = useState("");
  const [propTokens, setPropTokens] = useState("1000");
  const [propCost, setPropCost] = useState("0");
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState("");
  const [budgetDraft, setBudgetDraft] = useState<Record<string, { tok: string; cost: string }>>({});
  const [globalDraft, setGlobalDraft] = useState<{ tok: string; cost: string } | null>(null);
  const [goalTitle, setGoalTitle] = useState("");
  const goalsQ = useQuery({ queryKey: ["ng-goals"], queryFn: () => api.getnetworkgate({}) });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["network-gate"] });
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

  const data = state.data;
  const pending = data?.proposals.filter((p) => p.status === "pending") ?? [];
  const decided = data?.proposals.filter((p) => p.status !== "pending") ?? [];

  const decide = (p: NgProposal, decision: "approve" | "reject") =>
    run.mutate(async () => {
      const r = await api.ngDecideProposal({ proposalId: p.id, decision, gateApproved: true });
      if (!r.ok) throw new Error(r.detail);
      return r.detail;
    });

  return (
    <>
      <div className="flex items-center gap-4 pt-2 pb-4">
        <button
          type="button"
          aria-label="Wróć"
          onClick={onBack}
          className="flex h-12 w-12 items-center justify-center rounded-full text-[var(--text)]"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
        >
          <ArrowLeft size={22} />
        </button>
        <h1 className="flex-1 text-2xl font-extrabold">Network Gate</h1>
        <button
          type="button"
          aria-label="Odśwież Network Gate"
          onClick={() => void state.refetch()}
          className="flex h-12 w-12 items-center justify-center rounded-full text-[var(--text)]"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
        >
          <RefreshCw size={20} />
        </button>
      </div>
      <p className="px-2 pb-2 text-[14px] leading-snug font-semibold text-[var(--dim)]">
        Koordynacja agentów: sygnalizacja GO/WAIT/STOP, budżety, kill switch i przepływ
        propose → bramka człowieka → commit → receipt Ed25519. Propose samo niczego nie commituje.
      </p>
      <p className="px-2 pb-2 text-[12px] leading-snug font-semibold text-[var(--dim)]">
        {data?.attribution ??
          "Koncepcja inspirowana Network-AI (MIT, Jovan Marinovic); implementacja własna OSA Proof."}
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
      {state.isPending && <p className="px-2 pt-6 font-bold text-[var(--dim)]">Ładuję Network Gate…</p>}
      {state.isError && (
        <p className="px-2 pt-6 font-bold" style={{ color: "var(--broken)" }}>
          UNKNOWN: nie udało się odczytać Network Gate ({state.error instanceof Error ? state.error.message : "błąd"}).
        </p>
      )}

      {data && (
        <>
          <SectionLabel>Kill switch · globalny STOP</SectionLabel>
          <Card>
            <div className="flex items-center gap-3">
              <span
                className="grid h-12 w-12 shrink-0 place-items-center rounded-full"
                style={{ background: data.killSwitch ? "#FF453A" : "var(--surface-2)", color: data.killSwitch ? "#fff" : "var(--text)" }}
              >
                <OctagonX size={24} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[17px] font-extrabold">
                  {data.killSwitch ? "STOP — commity zablokowane" : "Wyłączony — commity za bramką"}
                </p>
                <p className="text-[13px] font-semibold text-[var(--dim)]">
                  Włączony kill switch blokuje każdy commit propozycji, niezależnie od sygnałów i budżetów.
                </p>
              </div>
            </div>
            {confirm === "kill" ? (
              <div className="flex gap-2 pt-4">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    run.mutate(async () => {
                      const r = await api.ngSetKillSwitch({ enabled: !data.killSwitch, gateApproved: true });
                      return r.killSwitch ? "Kill switch WŁĄCZONY — globalny STOP." : "Kill switch wyłączony.";
                    })
                  }
                  className="flex-1 rounded-full py-3 font-extrabold text-white"
                  style={{ background: data.killSwitch ? "#30D158" : "#FF453A", minHeight: 48 }}
                >
                  Bramka człowieka: {data.killSwitch ? "wyłącz STOP" : "włącz STOP"}
                </button>
                <button type="button" onClick={() => setConfirm(null)} className="rounded-full px-5 font-extrabold" style={{ background: "var(--surface-2)", border: "1px solid var(--border)", minHeight: 48 }}>
                  Anuluj
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirm("kill")}
                className="mt-4 w-full rounded-full py-3 font-extrabold"
                style={{ background: "var(--surface-2)", border: `1px solid ${data.killSwitch ? "#30D158" : "#FF453A"}`, color: data.killSwitch ? "#30D158" : "#FF453A", minHeight: 48 }}
              >
                {data.killSwitch ? "Wyłącz kill switch" : "Włącz kill switch (STOP)"}
              </button>
            )}
            <BudgetBar label="Budżet globalny · tokeny" used={data.global.tokensUsed} budget={data.global.tokenBudget} unit="tok." />
            <BudgetBar label="Budżet globalny · koszt" used={data.global.costUsedCents} budget={data.global.costBudgetCents} unit="centów" />
            <div className="flex gap-2 pt-3">
              <input
                aria-label="Globalny budżet tokenów (0 = bez limitu)"
                inputMode="numeric"
                className={inputCls}
                style={inputStyle}
                value={globalDraft?.tok ?? String(data.global.tokenBudget)}
                onChange={(e) => setGlobalDraft({ tok: e.target.value, cost: globalDraft?.cost ?? String(data.global.costBudgetCents) })}
              />
              <input
                aria-label="Globalny budżet kosztu w centach (0 = bez limitu)"
                inputMode="numeric"
                className={inputCls}
                style={inputStyle}
                value={globalDraft?.cost ?? String(data.global.costBudgetCents)}
                onChange={(e) => setGlobalDraft({ tok: globalDraft?.tok ?? String(data.global.tokenBudget), cost: e.target.value })}
              />
              <button
                type="button"
                disabled={busy || !globalDraft}
                onClick={() =>
                  run.mutate(async () => {
                    const r = await api.ngSetBudgets({
                      globalTokenBudget: Math.max(0, parseInt(globalDraft?.tok ?? "0", 10) || 0),
                      globalCostBudgetCents: Math.max(0, parseInt(globalDraft?.cost ?? "0", 10) || 0),
                      gateApproved: true,
                    });
                    setGlobalDraft(null);
                    return r.detail;
                  })
                }
                className="shrink-0 rounded-full px-5 font-extrabold"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)", minHeight: 48 }}
              >
                Zapisz
              </button>
            </div>
            <p className="pt-1 text-[12px] font-semibold text-[var(--dim)]">Tokeny / koszt w centach. 0 = bez limitu.</p>
          </Card>

          <SectionLabel>Agenci · sygnalizacja i budżety</SectionLabel>
          <div className="flex flex-col gap-3">
            {data.agents.map((a) => {
              const draft = budgetDraft[a.id];
              return (
                <Card key={a.id}>
                  <div className="flex items-center gap-3">
                    <SignalLights signal={a.signal} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[17px] font-extrabold">{a.name}</p>
                      <p className="truncate text-[13px] font-semibold text-[var(--dim)]">
                        {a.role || "agent"} · {a.id} · sygnał {a.signal}
                      </p>
                    </div>
                    <span
                      className="mono shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold"
                      style={{ color: SIGNAL_COLOR[a.signal], border: `1px solid ${SIGNAL_COLOR[a.signal]}` }}
                    >
                      {a.signal}
                    </span>
                  </div>
                  <BudgetBar label="Tokeny" used={a.tokensUsed} budget={a.tokenBudget} unit="tok." />
                  <BudgetBar label="Koszt" used={a.costUsedCents} budget={a.costBudgetCents} unit="centów" />
                  <div className="flex gap-2 pt-3" role="group" aria-label={`Sygnał agenta ${a.name}`}>
                    {(["GO", "WAIT", "STOP"] as Signal[]).map((s) => (
                      <button
                        key={s}
                        type="button"
                        disabled={busy || a.signal === s}
                        aria-label={`Ustaw sygnał ${s} dla ${a.name}`}
                        onClick={() =>
                          run.mutate(async () => {
                            const r = await api.ngSetSignal({ agentId: a.id, signal: s, gateApproved: true });
                            return `Sygnał ${r.agent.name}: ${r.agent.signal}.`;
                          })
                        }
                        className="flex-1 rounded-full py-2.5 font-extrabold"
                        style={{
                          background: a.signal === s ? SIGNAL_COLOR[s] : "var(--surface-2)",
                          color: a.signal === s ? "#fff" : SIGNAL_COLOR[s],
                          border: `1px solid ${SIGNAL_COLOR[s]}`,
                          minHeight: 44,
                          opacity: busy ? 0.6 : 1,
                        }}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2 pt-2">
                    <input
                      aria-label={`Budżet tokenów agenta ${a.name} (0 = bez limitu)`}
                      inputMode="numeric"
                      className={inputCls}
                      style={inputStyle}
                      value={draft?.tok ?? String(a.tokenBudget)}
                      onChange={(e) => setBudgetDraft({ ...budgetDraft, [a.id]: { tok: e.target.value, cost: draft?.cost ?? String(a.costBudgetCents) } })}
                    />
                    <input
                      aria-label={`Budżet kosztu agenta ${a.name} w centach (0 = bez limitu)`}
                      inputMode="numeric"
                      className={inputCls}
                      style={inputStyle}
                      value={draft?.cost ?? String(a.costBudgetCents)}
                      onChange={(e) => setBudgetDraft({ ...budgetDraft, [a.id]: { tok: draft?.tok ?? String(a.tokenBudget), cost: e.target.value } })}
                    />
                    <button
                      type="button"
                      disabled={busy || !draft}
                      onClick={() =>
                        run.mutate(async () => {
                          const r = await api.ngSetBudgets({
                            agentId: a.id,
                            tokenBudget: Math.max(0, parseInt(draft?.tok ?? "0", 10) || 0),
                            costBudgetCents: Math.max(0, parseInt(draft?.cost ?? "0", 10) || 0),
                            gateApproved: true,
                          });
                          setBudgetDraft({ ...budgetDraft, [a.id]: undefined as never });
                          return r.detail;
                        })
                      }
                      className="shrink-0 rounded-full px-5 font-extrabold"
                      style={{ background: "var(--surface-2)", border: "1px solid var(--border)", minHeight: 48 }}
                    >
                      Zapisz
                    </button>
                  </div>
                </Card>
              );
            })}
          </div>
          <Card>
            <p className="flex items-center gap-2 font-extrabold"><Plus size={18} /> Dodaj agenta</p>
            <div className="flex flex-col gap-2 pt-3">
              <input aria-label="Nazwa nowego agenta" placeholder="Nazwa agenta" className={inputCls} style={inputStyle} value={newName} onChange={(e) => setNewName(e.target.value)} />
              <input aria-label="Rola nowego agenta" placeholder="Rola (np. builder)" className={inputCls} style={inputStyle} value={newRole} onChange={(e) => setNewRole(e.target.value)} />
              <button
                type="button"
                disabled={busy || !newName.trim()}
                onClick={() =>
                  run.mutate(async () => {
                    const r = await api.ngUpsertAgent({ name: newName.trim(), role: newRole.trim(), signal: "WAIT", gateApproved: true });
                    setNewName("");
                    setNewRole("");
                    return `Agent ${r.agent.name} dodany (sygnał WAIT).`;
                  })
                }
                className="rounded-full py-3 font-extrabold"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)", minHeight: 48 }}
              >
                Dodaj (start: WAIT)
              </button>
            </div>
          </Card>

          <SectionLabel>Nowa propozycja (propose — bez commita)</SectionLabel>
          <Card>
            <div className="flex flex-col gap-2">
              <select aria-label="Agent proponujący" className={inputCls} style={inputStyle} value={propAgent} onChange={(e) => setPropAgent(e.target.value)}>
                {data.agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.signal})
                  </option>
                ))}
              </select>
              <input aria-label="Tytuł propozycji" placeholder="Tytuł zmiany/akcji" className={inputCls} style={inputStyle} value={propTitle} onChange={(e) => setPropTitle(e.target.value)} />
              <input aria-label="Intencja propozycji" placeholder="Intencja — po co ta zmiana" className={inputCls} style={inputStyle} value={propIntent} onChange={(e) => setPropIntent(e.target.value)} />
              <textarea aria-label="Payload propozycji" placeholder='Payload (JSON albo tekst), np. {"change":"..."}' className={inputCls} style={inputStyle} rows={3} value={propPayload} onChange={(e) => setPropPayload(e.target.value)} />
              <div className="flex gap-2">
                <input aria-label="Estymata tokenów" inputMode="numeric" placeholder="Est. tokeny" className={inputCls} style={inputStyle} value={propTokens} onChange={(e) => setPropTokens(e.target.value)} />
                <input aria-label="Estymata kosztu w centach" inputMode="numeric" placeholder="Est. koszt (centy)" className={inputCls} style={inputStyle} value={propCost} onChange={(e) => setPropCost(e.target.value)} />
              </div>
              <button
                type="button"
                disabled={busy || !propTitle.trim() || !propIntent.trim() || !propPayload.trim()}
                onClick={() =>
                  run.mutate(async () => {
                    const r = await api.ngPropose({
                      agentId: propAgent,
                      title: propTitle.trim(),
                      intent: propIntent.trim(),
                      payloadText: propPayload.trim(),
                      estTokens: Math.max(0, parseInt(propTokens, 10) || 0),
                      estCostCents: Math.max(0, parseInt(propCost, 10) || 0),
                    });
                    setPropTitle("");
                    setPropIntent("");
                    setPropPayload("");
                    return `Propozycja „${r.proposal.title}” zapisana jako pending — czeka na bramkę człowieka, bez commita.`;
                  })
                }
                className="rounded-full py-3 font-extrabold text-white"
                style={{ background: "#0A84FF", minHeight: 48 }}
              >
                Proponuj (bez commita)
              </button>
              <p className="text-[12px] font-semibold text-[var(--dim)]">
                Agent ze sygnałem STOP nie może proponować. Commit wymaga sygnału GO, budżetu i bramki człowieka.
              </p>
            </div>
          </Card>

          <SectionLabel>Bramka człowieka · oczekujące ({pending.length})</SectionLabel>
          {pending.length === 0 && (
            <Card><p className="font-semibold text-[var(--dim)]">Brak propozycji oczekujących na bramkę.</p></Card>
          )}
          <div className="flex flex-col gap-3">
            {pending.map((p) => (
              <Card key={p.id}>
                <p className="text-[16px] font-extrabold">{p.title}</p>
                <p className="pt-0.5 text-[13px] font-semibold text-[var(--dim)]">
                  {p.agentName} · {fmtTime(p.createdAt)} · est. {p.estTokens.toLocaleString("pl-PL")} tok. / {p.estCostCents} centów
                </p>
                <p className="pt-1 text-[14px] font-semibold">{p.intent}</p>
                <p className="mono pt-1 text-[12px] break-all text-[var(--dim)]">{p.payload.slice(0, 300)}</p>
                {confirm === `approve:${p.id}` || confirm === `reject:${p.id}` ? (
                  <div className="flex gap-2 pt-3">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => decide(p, confirm.startsWith("approve") ? "approve" : "reject")}
                      className="flex flex-1 items-center justify-center gap-2 rounded-full py-3 font-extrabold text-white"
                      style={{ background: confirm.startsWith("approve") ? "#30D158" : "#FF453A", minHeight: 48 }}
                    >
                      {confirm.startsWith("approve") ? <Check size={18} /> : <X size={18} />}
                      Bramka człowieka: {confirm.startsWith("approve") ? "zatwierdzam — commit + receipt" : "odrzucam — bez commita"}
                    </button>
                    <button type="button" onClick={() => setConfirm(null)} className="rounded-full px-5 font-extrabold" style={{ background: "var(--surface-2)", border: "1px solid var(--border)", minHeight: 48 }}>
                      Anuluj
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2 pt-3">
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Zatwierdź propozycję ${p.title}`}
                      onClick={() => setConfirm(`approve:${p.id}`)}
                      className="flex flex-1 items-center justify-center gap-2 rounded-full py-3 font-extrabold"
                      style={{ background: "var(--surface-2)", border: "1px solid #30D158", color: "#30D158", minHeight: 48 }}
                    >
                      <Check size={18} /> Zatwierdź (commit)
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Odrzuć propozycję ${p.title}`}
                      onClick={() => setConfirm(`reject:${p.id}`)}
                      className="flex flex-1 items-center justify-center gap-2 rounded-full py-3 font-extrabold"
                      style={{ background: "var(--surface-2)", border: "1px solid #FF453A", color: "#FF453A", minHeight: 48 }}
                    >
                      <X size={18} /> Odrzuć
                    </button>
                  </div>
                )}
              </Card>
            ))}
          </div>

          {decided.length > 0 && (
            <>
              <SectionLabel>Rozstrzygnięte</SectionLabel>
              <Card>
                {decided.map((p, i) => (
                  <div key={p.id} className="py-2.5" style={i ? { borderTop: "1px solid var(--border)" } : undefined}>
                    <p className="font-extrabold">
                      {p.title}{" "}
                      <span className="mono text-[11px]" style={{ color: p.status === "committed" ? "#30D158" : "#FF453A" }}>
                        {p.status === "committed" ? "COMMITTED" : "REJECTED"}
                      </span>
                    </p>
                    <p className="text-[13px] font-semibold text-[var(--dim)]">
                      {p.agentName} · {fmtTime(p.decidedAt ?? p.createdAt)}
                      {p.receiptId ? ` · receipt #${p.receiptId} ${p.receiptHash?.slice(0, 16)}…` : " · bez receiptu"}
                    </p>
                  </div>
                ))}
              </Card>
            </>
          )}

          <SectionLabel>Cele Network Gate ({(goalsQ.data as any)?.goals?.length ?? 0})</SectionLabel>
          <Card>
            {(((goalsQ.data as any)?.goals ?? []) as any[]).map((g: any) => (
              <div key={g.id} className="flex items-center gap-2 py-2">
                <p className="min-w-0 flex-1 font-extrabold">{g.title}
                  <span className="mono pl-2 text-[11px] text-[var(--dim)]">{g.status}</span></p>
                <button type="button" disabled={busy} className="rounded-full px-3 py-1.5 text-[12px] font-extrabold"
                  style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
                  onClick={() => { if (window.confirm(`Gate 0: oznaczyć cel „${g.title}” jako done?`))
                    run.mutate(async () => { const r = await api.updatenetworkgoal({ id: g.id, status: "done", gateApproved: true });
                      void queryClient.invalidateQueries({ queryKey: ["ng-goals"] });
                      return `Cel done · receipt #${r.receipt.id}`; }); }}>Done</button>
                <button type="button" disabled={busy} className="rounded-full px-3 py-1.5 text-[12px] font-extrabold"
                  style={{ background: "var(--surface-2)", border: "1px solid #FF453A", color: "#FF453A" }}
                  onClick={() => { if (window.confirm(`Gate 0: usunąć cel „${g.title}”?`))
                    run.mutate(async () => { const r = await api.deletenetworkgoal({ id: g.id, gateApproved: true });
                      void queryClient.invalidateQueries({ queryKey: ["ng-goals"] });
                      return `Cel usunięty · receipt #${r.receipt.id}`; }); }}>Usuń</button>
              </div>
            ))}
            <div className="flex gap-2 pt-2">
              <input aria-label="Nowy cel Network Gate" value={goalTitle}
                onChange={(e) => setGoalTitle(e.target.value)} placeholder="Nowy cel…"
                className={inputCls} style={inputStyle} />
              <button type="button" disabled={busy || !goalTitle.trim()}
                className="shrink-0 rounded-full px-4 font-extrabold text-white disabled:opacity-40"
                style={{ background: "#0A84FF" }}
                onClick={() => { if (window.confirm("Gate 0: utworzyć cel Network Gate? Powstanie receipt."))
                  run.mutate(async () => { const r = await api.createnetworkgoal({ title: goalTitle.trim(), description: "", gateApproved: true });
                    setGoalTitle(""); void queryClient.invalidateQueries({ queryKey: ["ng-goals"] });
                    return `Cel utworzony · receipt #${r.receipt.id}`; }); }}>Dodaj cel</button>
            </div>
          </Card>

          <SectionLabel>Audit log</SectionLabel>
          <Card>
            {data.audit.length === 0 && <p className="font-semibold text-[var(--dim)]">Brak zdarzeń.</p>}
            {data.audit.map((a, i) => (
              <div key={a.id} className="py-2.5" style={i ? { borderTop: "1px solid var(--border)" } : undefined}>
                <p className="flex flex-wrap items-baseline gap-2">
                  <span
                    className="mono rounded-full px-2 py-0.5 text-[11px] font-bold"
                    style={{
                      color:
                        a.event === "commit" || a.event === "approve"
                          ? "#30D158"
                          : a.event === "kill" || a.event === "reject" || a.event.includes("block")
                            ? "#FF453A"
                            : "var(--dim)",
                      border: "1px solid var(--border)",
                    }}
                  >
                    {a.event}
                  </span>
                  <span className="text-[12px] font-semibold text-[var(--dim)]">{fmtTime(a.createdAt)}</span>
                </p>
                <p className="pt-1 text-[13px] leading-snug font-semibold">{a.detail}</p>
              </div>
            ))}
          </Card>
          <p className="flex items-center gap-2 px-2 pt-4 pb-2 text-[12px] font-semibold text-[var(--dim)]">
            <TrafficCone size={14} /> GO = commit możliwy za bramką · WAIT = czeka · STOP = blokada.
            <ShieldAlert size={14} /> CLAIM ≠ PROOF — commit dowodzi receipt w łańcuchu.
          </p>
        </>
      )}
    </>
  );
}
