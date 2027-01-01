// Rich Answer Blocks: workflow/architektura SVG/repo/timeline/
// porównanie/produkty/scenariusze/symulacja lokalna. Stan symulacji
// trwały per wiadomość (localStorage, przeżywa restart/upgrade),
// eksport JSON, receipt przez istniejącą pieczęć odpowiedzi.
import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { parseRichBlocks, runSimulation, type RichBlock, type SimParams } from "./harness";

const card = { background: "rgba(16,16,36,.92)", border: "1px solid rgba(255,255,255,.12)" } as const;

export function RichBlocks({ prompt, answer, messageId }: { prompt: string; answer: string; messageId: number }) {
  const blocks = useMemo(() => parseRichBlocks(prompt, answer), [prompt, answer]);
  if (!blocks.length) return null;
  return (
    <div className="mt-2 space-y-2">
      {blocks.map((b, i) => <Block key={`${b.kind}-${i}`} block={b} messageId={messageId} />)}
    </div>
  );
}

function Block({ block, messageId }: { block: RichBlock; messageId: number }) {
  return (
    <section className="rounded-[22px] px-4 py-3 backdrop-blur" style={card} aria-label={block.title}>
      <h3 className="text-[14px] font-extrabold text-white">{block.title}</h3>
      <p className="text-[11px] font-semibold text-white/45">Źródło: {block.source}</p>
      {block.kind === "workflow" && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-[12px] font-semibold text-white/85">
            <thead><tr>{block.headers.map((h) => <th key={h} className="border-b border-white/15 px-2 py-1">{h}</th>)}</tr></thead>
            <tbody>{block.rows.map((r, i) => (
              <tr key={i}>{r.map((c, j) => <td key={j} className="border-b border-white/8 px-2 py-1">{c}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {block.kind === "architecture" && (
        <svg viewBox={`0 0 640 ${Math.ceil(block.nodes.length / 3) * 92 + 16}`} className="mt-2 w-full" role="img" aria-label="Diagram architektury">
          {block.nodes.map((n, i) => {
            const x = 12 + (i % 3) * 212, y = 12 + Math.floor(i / 3) * 92;
            return (
              <g key={`${n}-${i}`}>
                {i > 0 && <line x1={x - 24} y1={y + 34} x2={x} y2={y + 34} stroke="#2ee06f" strokeWidth="2" />}
                <rect x={x} y={y} width="188" height="68" rx="14" fill="#1c1c3d" stroke="rgba(255,255,255,.25)" />
                <text x={x + 94} y={y + 40} textAnchor="middle" fill="#fff" fontSize="13" fontWeight="700">
                  {n.length > 24 ? `${n.slice(0, 24)}…` : n}
                </text>
              </g>
            );
          })}
        </svg>
      )}
      {block.kind === "repo" && (
        <ul className="mono mt-2 space-y-1 text-[12px] font-semibold text-white/85">
          {block.paths.map((p) => <li key={p}>📁 {p}</li>)}
        </ul>
      )}
      {block.kind === "timeline" && (
        <ol className="mt-2 space-y-2 border-l-2 border-[#2ee06f]/40 pl-4">
          {block.items.map((it, i) => (
            <li key={i} className="text-[12px] font-semibold text-white/85">
              <strong className="text-white">{it.when}</strong> — {it.what}
            </li>
          ))}
        </ol>
      )}
      {block.kind === "comparison" && (
        <div className="mt-2 grid grid-cols-2 gap-3 text-[12px] font-semibold">
          <div><p className="font-extrabold text-[#2ee06f]">Plusy</p>
            {block.pros.length ? block.pros.map((x, i) => <p key={i} className="text-white/85">{x}</p>) : <p className="text-white/45">UNKNOWN — brak w odpowiedzi</p>}</div>
          <div><p className="font-extrabold text-[#ff7a7a]">Minusy/ryzyka</p>
            {block.cons.length ? block.cons.map((x, i) => <p key={i} className="text-white/85">{x}</p>) : <p className="text-white/45">UNKNOWN — brak w odpowiedzi</p>}</div>
        </div>
      )}
      {block.kind === "products" && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          {block.cards.map((c, i) => (
            <div key={i} className="rounded-2xl bg-white/6 px-3 py-2">
              <p className="text-[13px] font-extrabold text-white">{c.name}</p>
              <p className="text-[11px] font-semibold text-white/55">{c.detail}</p>
            </div>
          ))}
        </div>
      )}
      {block.kind === "scenarios" && (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[12px] font-semibold text-white/85">
          {block.items.map((x, i) => <li key={i}>{x}</li>)}
        </ul>
      )}
      {block.kind === "simulation" && <Simulation messageId={messageId} />}
    </section>
  );
}

const DEFAULT_SIM: SimParams = { pricePln: 0, customers: 0, growthPct: 0, costPln: 0, months: 12 };

function Simulation({ messageId }: { messageId: number }) {
  const key = `osa-sim-${messageId}`;
  const [params, setParams] = useState<SimParams>(() => {
    try { return { ...DEFAULT_SIM, ...JSON.parse(localStorage.getItem(key) ?? "{}") }; }
    catch { return DEFAULT_SIM; }
  });
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(params)); } catch { /* quota */ }
  }, [key, params]);
  const rows = runSimulation(params);
  const totalProfit = rows.reduce((a, r) => a + r.profit, 0);
  const field = (label: string, k: keyof SimParams) => (
    <label className="text-[11px] font-bold text-white/70">{label}
      <input type="number" value={params[k]} aria-label={label}
        onChange={(e) => setParams((p) => ({ ...p, [k]: Number(e.target.value) }))}
        className="mt-1 w-full rounded-xl border border-white/15 bg-white/6 px-2 py-1.5 text-[13px] font-bold text-white" />
    </label>
  );
  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ messageId, params, rows, source: "symulacja lokalna OSA", exportedAt: new Date().toISOString() }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `osa-symulacja-${messageId}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="mt-2">
      <div className="grid grid-cols-3 gap-2">
        {field("Cena PLN/mies.", "pricePln")}
        {field("Klienci na start", "customers")}
        {field("Wzrost %/mies.", "growthPct")}
        {field("Koszty PLN/mies.", "costPln")}
        {field("Miesiące", "months")}
      </div>
      {params.pricePln === 0 && params.customers === 0 ? (
        <p className="pt-2 text-[12px] font-semibold text-white/55">
          UNKNOWN — wpisz własne parametry; model nie wymyśla liczb za Ciebie. Wynik przelicza się lokalnie i zapisuje per wiadomość.
        </p>
      ) : (
        <>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-[12px] font-semibold text-white/85">
              <thead><tr>{["Mies.", "Klienci", "Przychód PLN", "Zysk PLN"].map((h) => <th key={h} className="border-b border-white/15 px-2 py-1">{h}</th>)}</tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.month}><td className="px-2 py-1">{r.month}</td><td className="px-2 py-1">{r.customers}</td>
                  <td className="px-2 py-1">{r.revenue}</td><td className="px-2 py-1">{r.profit}</td></tr>
              ))}</tbody>
            </table>
          </div>
          <p className="pt-1 text-[12px] font-extrabold text-white">Suma zysku: {Math.round(totalProfit * 100) / 100} PLN (symulacja, nie prognoza)</p>
        </>
      )}
      <button type="button" onClick={exportJson}
        className="mt-2 flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-[12px] font-extrabold text-white/85">
        <Download size={14} /> Eksport symulacji JSON
      </button>
      <p className="pt-1 text-[11px] font-semibold text-white/45">Receipt: zapieczętuj odpowiedź przyciskiem pod wiadomością (Gate 0).</p>
    </div>
  );
}
