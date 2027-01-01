// OSA CONNECT GATE (v32) — ekran „Podpinki” jeden klik.
// Użytkownik nie robi technicznych rzeczy: karta, status, jeden
// przycisk. Kreator: wybierz usługę → QR albo login → test →
// receipt podpinki. Szczegóły tylko w „dla deva”.
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { ArrowLeft, CheckCircle2, MessageSquareText, Plug, QrCode, Unplug, FlaskConical } from "lucide-react";
import { api } from "./api";
import { DockerSandboxPanel } from "./DockerSandbox";
import { startAgentCommand } from "./connectAgent";

type Card = {
  id: string; name: string; hint: string; method: string;
  status: string; statusPl: string; detail: string; source: string;
  updatedAt: string; dev: string;
};

function statusColor(s: string): string {
  if (s === "CONNECTED") return "#30D158";
  if (s === "PENDING") return "#FFD60A";
  if (s === "GATED" || s === "UNKNOWN") return "#FF9F0A";
  return "#8E8E93";
}

export function ConnectGateScreen({ onBack, onOpenSandbox, onOpenChat }: { onBack: () => void; onOpenSandbox?: () => void; onOpenChat?: () => void }) {
  const qc = useQueryClient();
  const state = useQuery({ queryKey: ["connectGate"], queryFn: () => api.connectGateState({}) });
  const [wizard, setWizard] = useState<null | {
    card: Card; step: number; qrPayload?: string; code?: string;
    steps?: string[]; result?: string; receiptHash?: string;
  }>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (wizard?.qrPayload && canvasRef.current) {
      QRCode.toCanvas(canvasRef.current, wizard.qrPayload, { width: 220, margin: 2 }).catch(() => {});
    }
  }, [wizard?.qrPayload, wizard?.step]);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["connectGate"] });
  const connect = useMutation({
    mutationFn: (card: Card) => api.connectGateConnect({ id: card.id as never, gateApproved: true }),
    onSuccess: (r, card) => {
      setWizard({ card, step: 2, qrPayload: r.qrPayload, code: r.code, steps: r.steps, receiptHash: r.receiptHash, result: r.status });
      invalidate();
    },
  });
  const test = useMutation({
    mutationFn: (card: Card) => api.connectGateTest({ id: card.id as never, gateApproved: true }),
    onSuccess: (r, card) => {
      setWizard({ card, step: 3, result: `${r.statusPl} — ${r.detail}`, receiptHash: r.receiptHash });
      invalidate();
    },
  });
  const [agentBusy, setAgentBusy] = useState<string | null>(null);
  const [devPayload, setDevPayload] = useState<Record<string, string>>({});
  const agentCommand = async (card: Card) => {
    setAgentBusy(card.id);
    try {
      await startAgentCommand(card.id, onOpenChat);
    } catch (e) {
      alert(`UNKNOWN: nie udało się przygotować polecenia dla agenta (${e instanceof Error ? e.message : String(e)})`);
    } finally {
      setAgentBusy(null);
    }
  };
  const disconnect = useMutation({
    mutationFn: (card: Card) => api.connectGateDisconnect({ id: card.id as never, gateApproved: true }),
    onSuccess: invalidate,
  });

  const cards: Card[] = state.data?.cards ?? [];
  const receipts = state.data?.receipts ?? [];

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-24 pt-4">
      <button onClick={onBack} className="mb-3 flex items-center gap-2 text-sm opacity-80">
        <ArrowLeft size={18} /> Wróć
      </button>
      <h1 className="text-2xl font-bold">Wpinka</h1>
      <p className="mb-4 text-sm opacity-70">
        Jeden klik: agent pyta o zgodę w czacie, buduje podpinkę i pieczętuje klucze.
        Zero pól technicznych, zero surowego JSON.
      </p>
      {state.isLoading && <p className="text-sm opacity-70">Ładuję statusy…</p>}
      {state.isError && <p className="text-sm text-red-400">Nie udało się pobrać statusów — UNKNOWN, spróbuj ponownie.</p>}
      <div className="grid gap-3">
        {cards.map((c) => c.id === "docker-sandbox" ? (
          <DockerSandboxPanel key={c.id} mode="connect" onOpenSandbox={onOpenSandbox} onOpenChat={onOpenChat} />
        ) : (
          <div key={c.id} className="rounded-2xl border border-white/10 bg-white/5 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-semibold">{c.name}</div>
                <div className="text-sm opacity-70">{c.hint}</div>
              </div>
              <span className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold"
                style={{ color: statusColor(c.status), border: `1px solid ${statusColor(c.status)}` }}>
                {c.statusPl}
              </span>
            </div>
            <div className="mt-2 text-sm">{c.detail}</div>
            <div className="mt-1 text-xs opacity-50">
              Źródło: {c.source} · {new Date(c.updatedAt).toLocaleString("pl-PL")}
            </div>
            <button
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-full bg-emerald-500 px-4 py-3 font-bold text-black disabled:opacity-40"
              disabled={agentBusy === c.id}
              onClick={() => void agentCommand(c)}>
              <Plug size={18} /> {agentBusy === c.id ? "Agent przygotowuje…" : `Wpinka: ${c.name}`}
            </button>
            {c.id === "meta" && (
              <button className="mt-2 w-full rounded-full border border-amber-400/50 px-3 py-2 text-sm font-bold text-amber-300"
                onClick={async () => {
                  if (!confirm("Gate 0: potwierdzasz zasadę Meta tylko ręcznie (zero botów)? Powstanie receipt, status GATED bez zmian.")) return;
                  const r = await api.acknowledgeconnectrule({ rule: "meta-manual-only", gateApproved: true });
                  alert(`${r.detail} Receipt #${r.receipt.id}`);
                  invalidate();
                }}>
                Potwierdzam: Meta tylko ręcznie (Gate 0)
              </button>
            )}
            <div className="mt-2 flex gap-2">
              <button className="flex flex-1 items-center justify-center gap-1.5 rounded-full border border-white/20 px-3 py-2 text-sm"
                onClick={() => { if (confirm(`Kod QR dla ${c.name}?`)) { setWizard({ card: c, step: 1 }); connect.mutate(c); } }}>
                <QrCode size={15} /> QR
              </button>
              <button className="flex flex-1 items-center justify-center gap-1.5 rounded-full border border-white/20 px-3 py-2 text-sm"
                onClick={() => { if (confirm(`Testować ${c.name}?`)) test.mutate(c); }}>
                <FlaskConical size={15} /> Testuj
              </button>
              {c.status === "CONNECTED" && (
                <button className="flex flex-1 items-center justify-center gap-1.5 rounded-full border border-red-400/40 px-3 py-2 text-sm text-red-300"
                  onClick={() => { if (confirm(`Odłączyć ${c.name}?`)) disconnect.mutate(c); }}>
                  <Unplug size={15} /> Odłącz
                </button>
              )}
            </div>
            <details className="mt-2 text-xs opacity-50">
              <summary>dla deva</summary>
              <div className="mt-1">{c.dev}</div>
              <div className="mt-1">Surowy JSON parowania żyje tylko tutaj — nigdy jako polecenie dla agenta.</div>
              <button
                className="mt-2 rounded-full border border-white/20 px-3 py-1.5 text-xs"
                onClick={async () => {
                  if (!confirm(`Wygenerować surowy payload parowania ${c.name} (tylko dla deva)?`)) return;
                  const r = await api.connectGateQr({ id: c.id as never, gateApproved: true });
                  setDevPayload((prev) => ({
                    ...prev,
                    [c.id]: JSON.stringify(
                      { type: "osa-connect-pair", card: c.id, qrPayload: r.qrPayload, code: r.code, expiresAt: r.expiresAt },
                      null, 2,
                    ),
                  }));
                }}>
                Pokaż surowy JSON parowania (dev)
              </button>
              {devPayload[c.id] && (
                <pre className="mt-2 whitespace-pre-wrap break-all rounded-xl bg-black/50 p-3 font-mono text-[11px]">{devPayload[c.id]}</pre>
              )}
            </details>
          </div>
        ))}
      </div>

      {receipts.length > 0 && (
        <div className="mt-6">
          <h2 className="mb-2 font-semibold">Receipty podpinek</h2>
          {receipts.map((r) => (
            <div key={r.id} className="mb-1 text-xs opacity-70">
              {r.id} · {r.cardId} · {r.action} → {r.result} · {new Date(r.at).toLocaleString("pl-PL")} · #{r.hash.slice(0, 12)}
            </div>
          ))}
        </div>
      )}

      {wizard && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center">
          <div className="w-full max-w-md rounded-3xl bg-neutral-900 p-5">
            <div className="mb-1 flex items-center gap-2 font-bold">
              <QrCode size={20} /> {wizard.card.name}
            </div>
            <div className="mb-3 text-xs opacity-60">
              Krok {wizard.step} z 3: {wizard.step === 1 ? "wybrana usługa" : wizard.step === 2 ? (wizard.card.method === "qr" ? "zeskanuj kod QR" : "login u dostawcy") : "test i receipt"}
            </div>
            {wizard.step === 1 && <p className="text-sm">Przygotowuję połączenie…</p>}
            {wizard.step === 2 && (
              <div className="text-center">
                <canvas ref={canvasRef} className="mx-auto rounded-xl bg-white p-2" />
                <div className="mt-2 text-sm">Kod jednorazowy: <b>{wizard.code}</b> (ważny 10 minut)</div>
                {(wizard.steps ?? []).map((s, i) => (
                  <div key={i} className="mt-1 text-left text-sm opacity-80">{i + 1}. {s}</div>
                ))}
                <button className="mt-4 w-full rounded-full bg-emerald-500 py-2.5 font-semibold text-black"
                  onClick={() => test.mutate(wizard.card)}>
                  Gotowe — testuj połączenie
                </button>
              </div>
            )}
            {wizard.step === 3 && (
              <div>
                <div className="flex items-center gap-2 text-sm">
                  <CheckCircle2 size={18} className="text-emerald-400" /> {wizard.result}
                </div>
                {wizard.receiptHash && (
                  <div className="mt-2 text-xs opacity-60">Receipt podpinki: #{wizard.receiptHash.slice(0, 16)}</div>
                )}
              </div>
            )}
            <button className="mt-4 w-full rounded-full border border-white/20 py-2.5 text-sm"
              onClick={() => setWizard(null)}>
              Zamknij
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
