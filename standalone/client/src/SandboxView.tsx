// Widok Sandbox 1:1 jak Docker Sandboxes (v34) — screen Osy
// 25.12.2026: nazwa, Running, agent, spec, $/hr, stops in, Pause/
// Delete, terminal agenta, SSH/Ports, Connected.
// CLAIM ≠ PROOF: spec/koszt/SSH/ports tylko z API; brak pola =
// UNKNOWN/GATED z powodem. Brak PAT = GATED + jeden klik Podłącz,
// zero fikcyjnego Running. Każda komenda exec ma receipt.
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft, Container, Pause, Play, Plug, RefreshCw, Square,
  Terminal, Trash2,
} from "lucide-react";
import { api } from "./api";
import { DockerCreditLine, DockerSandboxPanel } from "./DockerSandbox";

type Tab = "terminal" | "ssh" | "ports";

function statusColor(label: string): string {
  if (label === "Running") return "var(--working)";
  if (label === "Paused") return "var(--soon)";
  if (label === "Stopped") return "var(--broken)";
  return "var(--dim)";
}
function stopsIn(stopsAt: string | null, sessionExpires: string | undefined): string {
  const target = stopsAt ?? sessionExpires;
  if (!target) return "UNKNOWN";
  const sec = Math.floor((Date.parse(target) - Date.now()) / 1000);
  if (sec <= 0) return "0m (limit minął — Odśwież z API)";
  const h = Math.floor(sec / 3600); const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m ${String(s).padStart(2, "0")}s`;
}

export function SandboxScreen({ onBack, onOpenChat, embedded = false }: {
  onBack: () => void; onOpenChat?: () => void;
  /** v51: osadzony w Providers (sekcja Sesja Sandbox) — bez własnego
   *  Wróć, żeby nie robić pętli back-stacku; wraca Providers. */
  embedded?: boolean;
}) {
  const qc = useQueryClient();
  const state = useQuery({
    queryKey: ["dockerSandbox"],
    queryFn: () => api.dockerSandboxState({}),
    refetchInterval: 30_000,
  });
  const d = state.data;
  const sb = d?.view.sandbox ?? null;
  const [tab, setTab] = useState<Tab>("terminal");
  const [command, setCommand] = useState("echo osa-sandbox-live && uname -a");
  const [notice, setNotice] = useState("");
  const [showConnect, setShowConnect] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["dockerSandbox"] });
    qc.invalidateQueries({ queryKey: ["connectGate"] });
  };
  const onResult = (r: { detail: string; receiptHash: string }) => {
    setNotice(`${r.detail} Receipt #${r.receiptHash.slice(0, 12)}`);
    invalidate();
  };
  const onError = (e: unknown) =>
    setNotice(`UNKNOWN: ${e instanceof Error ? e.message : String(e)}`);
  const pause = useMutation({ mutationFn: () => api.dockerSandboxPause({ gateApproved: true }), onSuccess: onResult, onError });
  const start = useMutation({ mutationFn: () => api.dockerSandboxStart({ gateApproved: true }), onSuccess: onResult, onError });
  const del = useMutation({ mutationFn: () => api.dockerSandboxDelete({ gateApproved: true }), onSuccess: onResult, onError });
  const refresh = useMutation({ mutationFn: () => api.dockerSandboxRefresh({ gateApproved: true }), onSuccess: onResult, onError });
  const create = useMutation({
    mutationFn: () => api.dockerSandboxSessionStart({ gateApproved: true }),
    onSuccess: onResult, onError,
  });
  const stop0 = useMutation({
    mutationFn: () => api.dockerSandboxSessionStop({ gateApproved: true }),
    onSuccess: onResult, onError,
  });
  const exec = useMutation({
    mutationFn: () => api.dockerSandboxExec({ command: command.trim(), gateApproved: true }),
    onSuccess: (r) => {
      setNotice(`${r.status} exit=${r.exitCode ?? "—"} ${r.durationMs} ms · receipt #${r.receiptHash.slice(0, 12)} — ${r.detail}`);
      invalidate();
    },
    onError,
  });
  const busy = pause.isPending || start.isPending || del.isPending
    || refresh.isPending || create.isPending || stop0.isPending || exec.isPending;

  const spec = sb
    ? [
        sb.agentLabel,
        sb.vcpu !== null ? `${sb.vcpu} vCPU` : "vCPU UNKNOWN",
        sb.ramGb !== null ? `${sb.ramGb} GB` : "RAM UNKNOWN",
        sb.arch ?? "arch UNKNOWN",
      ].join(" · ")
    : "UNKNOWN — brak sandboxa z API";

  return (
    <div className={embedded ? "w-full pb-6 pt-2" : "mx-auto w-full max-w-3xl px-4 pb-24 pt-4"}>
      {!embedded && (<>
        <button onClick={onBack} className="mb-3 flex items-center gap-2 text-sm opacity-80">
          <ArrowLeft size={18} /> Wróć
        </button>
        <div className="text-sm opacity-60">Sandboxes /</div>
      </>)}

      {state.isLoading && <p className="mt-2 text-sm opacity-70">Ładuję status…</p>}
      {state.isError && (
        <p className="mt-2 text-sm text-red-400">
          Nie udało się pobrać statusu — UNKNOWN, spróbuj ponownie.
        </p>
      )}

      {/* Nagłówek 1:1: nazwa + status + Connected */}
      <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 break-all text-2xl font-bold">
            <Container size={24} /> {sb ? sb.name : "Sandbox"}
          </h1>
          {sb && <div className="mt-0.5 break-all text-xs opacity-50">id: {sb.id}</div>}
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className="flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold"
            style={{ color: statusColor(sb?.statusLabel ?? "UNKNOWN"), border: `1px solid ${statusColor(sb?.statusLabel ?? "UNKNOWN")}` }}>
            <span className="inline-block h-2 w-2 rounded-full"
              style={{ background: statusColor(sb?.statusLabel ?? "UNKNOWN") }} />
            {d?.view.gated ? "GATED" : sb ? sb.statusLabel : "UNKNOWN"}
          </span>
          <span className="text-xs font-semibold"
            style={{ color: d?.view.connected ? "var(--working)" : "var(--soon)" }}>
            {d?.view.connectionLabel ?? "OFFLINE (UNKNOWN)"}
          </span>
        </div>
      </div>

      {sb ? (
        <>
          <div className="mt-2 text-sm">{spec}</div>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <span>
              {sb.costPerHourUsd !== null
                ? <>${sb.costPerHourUsd.toFixed(2)}/hr</>
                : <>koszt $/hr: <b>UNKNOWN</b> (brak w API)</>}
            </span>
            <span>stops in <b>{stopsIn(sb.stopsAt, d?.session?.expiresAt)}</b></span>
            <DockerCreditLine />
          </div>
          <div className="mt-1 text-xs opacity-50">
            Źródło: {sb.source} · {new Date(sb.updatedAt).toLocaleString("pl-PL")}
            {sb.statusRaw !== sb.statusLabel && <> · status API: {sb.statusRaw}</>}
          </div>
        </>
      ) : (
        <div className="mt-2 rounded-2xl border border-amber-400/30 bg-amber-400/5 p-4 text-sm">
          {d?.view.gated ? (
            <>
              <b>GATED — brak PAT.</b> {d.view.gateReason} <DockerCreditLine />.
              Zero fikcyjnego Running.
            </>
          ) : (
            <>
              <b>Brak sandboxa z API.</b> {d?.detail ?? "Kliknij Odśwież z API albo Start sesji."}{" "}
              <DockerCreditLine />.
            </>
          )}
        </div>
      )}

      {/* Akcje Pause/Delete/Start + Refresh + Komenda 0 */}
      <div className="mt-4 flex flex-wrap gap-2">
        {d?.view.gated ? (
          <button
            className="flex items-center gap-1.5 rounded-full bg-emerald-500 px-5 py-2.5 font-semibold text-black"
            onClick={() => setShowConnect(true)}>
            <Plug size={16} /> Podłącz
          </button>
        ) : sb ? (
          <>
            {sb.statusLabel === "Running" ? (
              <button disabled={busy}
                className="flex items-center gap-1.5 rounded-full border border-white/25 px-4 py-2 text-sm font-semibold disabled:opacity-40"
                onClick={() => { if (confirm(`Pause sandboxa ${sb.name} (${sb.id})?`)) pause.mutate(); }}>
                <Pause size={16} /> Pause
              </button>
            ) : (
              <button disabled={busy}
                className="flex items-center gap-1.5 rounded-full bg-emerald-500 px-4 py-2 text-sm font-semibold text-black disabled:opacity-40"
                onClick={() => { if (confirm(`Start sandboxa ${sb.name} (${sb.id})?`)) start.mutate(); }}>
                <Play size={16} /> Start
              </button>
            )}
            <button disabled={busy}
              className="flex items-center gap-1.5 rounded-full border border-red-400/50 px-4 py-2 text-sm font-semibold text-red-300 disabled:opacity-40"
              onClick={() => { if (confirm(`Delete sandboxa ${sb.name} (${sb.id})? Nieodwracalne.`)) del.mutate(); }}>
              <Trash2 size={16} /> Delete
            </button>
          </>
        ) : (
          <button disabled={busy}
            className="flex items-center gap-1.5 rounded-full bg-sky-500 px-4 py-2 text-sm font-semibold text-black disabled:opacity-40"
            onClick={() => { if (confirm("Start sesji sandboxa (micro, stop po 1h, kredyt UNKNOWN)?")) create.mutate(); }}>
            <Play size={16} /> Start sesji
          </button>
        )}
        {!d?.view.gated && (
          <button disabled={busy}
            className="flex items-center gap-1.5 rounded-full border border-white/20 px-4 py-2 text-sm disabled:opacity-40"
            onClick={() => refresh.mutate()}>
            <RefreshCw size={16} /> Odśwież z API
          </button>
        )}
        {d?.session && (
          <button disabled={busy}
            className="flex items-center gap-1.5 rounded-full border border-red-400/40 px-4 py-2 text-sm text-red-300 disabled:opacity-40"
            onClick={() => { if (confirm("Komenda 0: zatrzymać sesję teraz?")) stop0.mutate(); }}>
            <Square size={16} /> Stop / Komenda 0
          </button>
        )}
      </div>

      {/* Zakładki terminal agenta / SSH / Ports */}
      <div className="mt-5 flex gap-2 border-b border-white/10" role="tablist">
        {([
          ["terminal", sb ? `Terminal · ${sb.agentLabel}` : "Terminal agenta"],
          ["ssh", "SSH"],
          ["ports", "Ports"],
        ] as [Tab, string][]).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id}
            className={`px-3 py-2 text-sm font-semibold ${tab === id ? "border-b-2 border-sky-400" : "opacity-60"}`}
            onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "terminal" && (
        <div className="mt-3 rounded-2xl bg-black/60 p-4">
          <div className="flex items-center justify-between text-xs opacity-60">
            <span>{sb ? `${sb.agentLabel} · ${sb.id}` : "brak sandboxa"}</span>
            <span style={{ color: d?.view.connected ? "var(--working)" : "var(--soon)" }}>
              {d?.view.connectionLabel ?? "OFFLINE"}
            </span>
          </div>
          {(d?.execs ?? []).length === 0 && (
            <div className="mt-2 font-mono text-xs opacity-60">
              {d?.view.gated
                ? "GATED — podłącz PAT, potem komendy z receiptem."
                : sb?.statusLabel === "Running"
                  ? "Gotowy. Każda komenda = receipt z hashem i exit code."
                  : "Sandbox nie działa (Running) — Start, potem komendy."}
            </div>
          )}
          {[...(d?.execs ?? [])].reverse().slice(-8).map((e) => (
            <div key={e.id} className="mt-3 font-mono text-xs">
              <div className="opacity-70">$ {e.command}</div>
              {e.stdout && <pre className="whitespace-pre-wrap break-words">{e.stdout}</pre>}
              {e.stderr && <pre className="whitespace-pre-wrap break-words text-red-300">{e.stderr}</pre>}
              <div className="opacity-50">
                exit={e.exitCode ?? "—"} · {e.durationMs} ms · receipt #{e.hash.slice(0, 12)} · {new Date(e.at).toLocaleString("pl-PL")}
              </div>
            </div>
          ))}
          <div className="mt-4 flex flex-wrap gap-2">
            <input
              className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/50 p-2.5 font-mono text-sm"
              value={command} onChange={(e) => setCommand(e.target.value)}
              aria-label="Komenda w sandboxie" />
            <button disabled={busy || !command.trim()}
              className="flex items-center gap-1.5 rounded-full bg-emerald-500 px-4 py-2 text-sm font-semibold text-black disabled:opacity-40"
              onClick={() => { if (confirm("Wykonać komendę w sandboxie?")) exec.mutate(); }}>
              <Terminal size={16} /> Wykonaj
            </button>
          </div>
        </div>
      )}

      {tab === "ssh" && (
        <div className="mt-3 rounded-2xl border border-white/10 bg-white/5 p-4 text-sm">
          {sb?.sshCommand ? (
            <>
              <div className="font-semibold">SSH (z API Docker)</div>
              <code className="mt-2 block break-all rounded-xl bg-black/50 p-3 font-mono text-xs">{sb.sshCommand}</code>
              <div className="mt-1 text-xs opacity-50">Źródło: {sb.source} · {new Date(sb.updatedAt).toLocaleString("pl-PL")}</div>
            </>
          ) : (
            <>
              <b>GATED.</b> {sb ? sb.sshDetail : "Brak sandboxa z API — najpierw Podłącz/Odśwież."}
            </>
          )}
        </div>
      )}

      {tab === "ports" && (
        <div className="mt-3 rounded-2xl border border-white/10 bg-white/5 p-4 text-sm">
          {sb && sb.ports.length > 0 ? (
            sb.ports.map((p) => (
              <div key={p.port} className="flex flex-wrap justify-between gap-2 py-1">
                <span className="font-mono">{p.port}</span>
                <span>{p.status}</span>
                {p.url
                  ? <a className="break-all text-sky-300 underline" href={p.url} target="_blank" rel="noreferrer">{p.url}</a>
                  : <span className="opacity-50">URL UNKNOWN</span>}
              </div>
            ))
          ) : (
            <>
              <b>GATED.</b> {sb ? sb.portsDetail : "Brak sandboxa z API — najpierw Podłącz/Odśwież."}
            </>
          )}
          {sb && (
            <div className="mt-1 text-xs opacity-50">Źródło: {sb.source} · {new Date(sb.updatedAt).toLocaleString("pl-PL")}</div>
          )}
        </div>
      )}

      {notice && <div className="mt-4 rounded-xl bg-black/40 p-3 text-sm">{notice}</div>}
      {(d?.receipts ?? []).length > 0 && (
        <div className="mt-3 text-xs opacity-60">
          {(d?.receipts ?? []).slice(0, 6).map((r) => (
            <div key={r.id}>{r.id} · {r.action} → {r.result} · {new Date(r.at).toLocaleString("pl-PL")} · #{r.hash.slice(0, 12)}</div>
          ))}
        </div>
      )}

      {/* Karta Docker: Podłącz/Testuj/agent/sekcje/secrets (v33) */}
      <div className="mt-6">
        <button
          className="flex items-center gap-1.5 rounded-full border border-white/20 px-4 py-2 text-sm"
          onClick={() => setShowConnect((v) => !v)}>
          <Plug size={16} /> {showConnect ? "Ukryj kartę Docker" : "Karta Docker: Podłącz / agent / sekcje"}
        </button>
        {showConnect && (
          <div className="mt-3">
            <DockerSandboxPanel mode="connect-compact" onOpenChat={onOpenChat} />
          </div>
        )}
      </div>
    </div>
  );
}
