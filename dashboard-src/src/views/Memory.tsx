import { useEffect, useState } from "react";
import { requestJson } from "../data/data";
import { canon, sha256, verifyRun } from "../lib/verify";
import type { Run } from "../data/types";

export interface MemoryStatus {
  state: "UNCONFIGURED" | "ACCESS_REQUIRED" | "AVAILABLE" | "UNAVAILABLE";
  message: string;
  checked_at?: string;
  brain_id?: string;
  diagnostic_code?: string;
  persistence_verified: boolean;
}
const LABEL: Record<MemoryStatus["state"], string> = {
  UNCONFIGURED: "Pamięć niepołączona", ACCESS_REQUIRED: "Pamięć wymaga dostępu",
  AVAILABLE: "Pamięć odpowiada", UNAVAILABLE: "Pamięć niedostępna",
};
export function useMemoryStatus() {
  const [status, setStatus] = useState<MemoryStatus | null>(null);
  const [error, setError] = useState("");
  async function refresh() {
    try { setStatus(await requestJson<MemoryStatus>("/memory/status")); setError(""); }
    catch { setStatus(null); setError("Nie udało się sprawdzić stanu pamięci."); }
  }
  useEffect(() => { void refresh(); }, []);
  return { status, error, refresh };
}
export function MemoryStatusLine({ status }: { status: MemoryStatus | null }) {
  return <span>{status ? LABEL[status.state] ?? "Nieznany stan pamięci" : "Sprawdzanie pamięci…"}</span>;
}
export default function Memory() {
  const { status, error, refresh } = useMemoryStatus();
  const [localProfile, setLocalProfile] = useState(false);
  useEffect(() => {
    let active = true;
    void requestJson<{ profile?: string }>("/build/status").then(value => { if (active) setLocalProfile(value.profile === "local-memory"); }).catch(() => {});
    return () => { active = false; };
  }, []);
  return <section className="mx-auto max-w-[900px] space-y-4 px-4 py-6 md:px-8">
    <h1 className="text-2xl">Pamięć NeurOSA</h1>
    <p role="status"><MemoryStatusLine status={status} /></p>
    <p className="text-sm text-dim">{error || status?.message}</p>
    {status?.diagnostic_code && <p role="alert" className="break-all font-mono text-xs text-warn">Diagnostyka: {status.diagnostic_code}</p>}
    {status?.checked_at && <p className="text-xs text-dim">Sprawdzono: {new Date(status.checked_at).toLocaleString("pl-PL")}</p>}
    <p className="text-sm">{localProfile
      ? "Lokalny profil operatora: wspólna pamięć NeurOSA, serwerowy projekt i uwierzytelniona sesja. Modele oraz pozostałe integracje są wyłączone."
      : "Produkcyjna NeurOSA wymaga aktywnej bazy na trwałym wolumenie, zweryfikowanego odczytu po restarcie, poprawnej sesji operatora GitHub i zgodnego zakresu organizacji/projektu. Kod adaptera jest scalony, ale dopóki backend zwraca UNCONFIGURED, pamięć nie jest połączona."}</p>
    <p className="text-sm text-dim">Status „Pamięć odpowiada” potwierdza jedynie bieżący kontakt z NeurOSA. Trwałość po restarcie i pełny test E2E wymagają odrębnego dowodu.</p>
    <button className="rounded border border-line px-3 py-2 text-sm" onClick={() => void refresh()}>Sprawdź ponownie</button>
    {localProfile && <LocalMemoryControls available={status?.state === "AVAILABLE"} />}
  </section>;
}

function LocalMemoryControls({ available }: { available: boolean }) {
  const [note, setNote] = useState("");
  const [query, setQuery] = useState("");
  const [nativeText, setNativeText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [saved, setSaved] = useState<MemoryPointer | null>(null);
  const [recalled, setRecalled] = useState<{ text: string; references: unknown[]; truncated: boolean; context_sha256: string } | null>(null);
  const [execution, setExecution] = useState<{ hash: string; receipt: MemoryPointer } | null>(null);
  async function perform(action: () => Promise<void>) {
    setBusy(true); setProblem("");
    try { await action(); } catch (reason) { setProblem(reason instanceof Error ? reason.message : "Operacja niepotwierdzona."); }
    finally { setBusy(false); }
  }
  async function save() {
    setSaved(null);
    const text = note.trim();
    const pointer = await requestJson<MemoryPointer>("/memory/remember", { method: "POST",
      body: JSON.stringify({ conversation_id: crypto.randomUUID(), text }) });
    const { event } = await readVerifiedMemory(pointer);
    if (event.kind !== "AUTHENTICATED_USER_STATEMENT" || (event.data as Record<string, unknown>).text !== text) throw Error("Nie potwierdzono treści zapisu.");
    setSaved(pointer);
  }
  async function recall() {
    setRecalled(null);
    const context = await requestJson<{ text: string; references: unknown[]; truncated: boolean; context_sha256: string; read_policy: { mode: string } }>("/memory/recall",
      { method: "POST", body: JSON.stringify({ conversation_id: crypto.randomUUID(), query: query.trim(), options: { mode: "HISTORY" } }) });
    const { context_sha256, ...body } = context;
    if (context.read_policy?.mode !== "HISTORY" || context_sha256 !== await sha256(canon(body))) throw Error("Niezgodny hash kontekstu HISTORY.");
    setRecalled(context);
  }
  async function execute() {
    setExecution(null);
    const value = await requestJson<{ status: string; provider: string; run: Run; memory_write: MemoryPointer }>("/unified/execute", {
      method: "POST", body: JSON.stringify({ message: "Oblicz SHA-256 tekstu: " + nativeText, execution_id: "exec_" + crypto.randomUUID() }),
    });
    const checks = await verifyRun(value.run), output = value.run.final_output as { sha256?: string };
    if (value.status !== "EXECUTED" || value.provider !== "NONE" || checks.some(check => !check.ok) || output.sha256 !== await sha256(nativeText))
      throw Error("Nie potwierdzono wykonania SHA-256.");
    const { event } = await readVerifiedMemory(value.memory_write);
    if (event.kind !== "VERIFIED_RUNTIME" || (event.data as Record<string, unknown>).proof_receipt_sha256 !== value.run.proof.receipt_sha256)
      throw Error("Nie potwierdzono zapisu dowodu wykonania.");
    setExecution({ hash: output.sha256, receipt: value.memory_write });
  }
  const button = "rounded border border-line px-3 py-2 text-sm disabled:opacity-50";
  const field = "w-full rounded border border-line bg-panel p-2 text-sm";
  return <div className="space-y-5 border-t border-line pt-5" data-testid="local-memory-controls">
    <p className="text-sm text-dim">Notatki trafiają do HISTORY. Zapis nie zatwierdza faktów CURRENT ani działań ACTIONABLE. Odczyt korzysta z nowej sesji, bez historii czatu.</p>
    <div className="space-y-2">
      <label className="block text-sm" htmlFor="local-memory-note">Notatka do pamięci</label>
      <textarea id="local-memory-note" className={field} rows={3} value={note} onChange={event => setNote(event.target.value)} maxLength={20000}/>
      <button className={button} disabled={!available || busy || !note.trim()} onClick={() => void perform(save)}>Zapisz notatkę w NeurOSA</button>
      {saved && <p role="status" data-testid="local-memory-saved" className="break-all text-xs text-cyan">Zapis i odczyt potwierdzone. Dokument: {saved.document_id}<br/>Dowód: {saved.receipt_sha256}</p>}
    </div>
    <div className="space-y-2">
      <label className="block text-sm" htmlFor="local-memory-query">Zapytanie HISTORY</label>
      <input id="local-memory-query" className={field} value={query} onChange={event => setQuery(event.target.value)} maxLength={20000}/>
      <button className={button} disabled={!available || busy || !query.trim()} onClick={() => void perform(recall)}>Odczytaj HISTORY w nowej sesji</button>
      {recalled && <div data-testid="local-memory-recalled" className="space-y-2 text-xs">
        <p>Integralność kontekstu potwierdzona. {recalled.truncated ? "Fragment skrócony — pełną treść zawiera dokument źródłowy." : "Kontekst mieści się w limicie."}</p>
        <pre className="whitespace-pre-wrap break-words rounded border border-line p-3">{recalled.text}</pre>
        <p className="break-all">Hash kontekstu: {recalled.context_sha256}</p>
        <details><summary>Źródła odczytu</summary><pre className="whitespace-pre-wrap break-all">{JSON.stringify(recalled.references, null, 2)}</pre></details>
      </div>}
    </div>
    <div className="space-y-2">
      <label className="block text-sm" htmlFor="local-memory-sha">Tekst do SHA-256</label>
      <input id="local-memory-sha" className={field} value={nativeText} onChange={event => setNativeText(event.target.value)} maxLength={19000}/>
      <button className={button} disabled={!available || busy || !nativeText} onClick={() => void perform(execute)}>Oblicz SHA-256 i zapisz dowód</button>
      {execution && <p role="status" data-testid="local-memory-executed" className="break-all text-xs text-cyan">Wykonanie i zapis dowodu potwierdzone. SHA-256: {execution.hash}<br/>Dokument: {execution.receipt.document_id}<br/>Dowód: {execution.receipt.receipt_sha256}</p>}
    </div>
    {problem && <p role="alert" className="text-sm text-warn">{problem}</p>}
  </div>;
}

export interface MemoryPointer { document_id: string; receipt_sha256: string }
async function readVerifiedMemory(pointer: MemoryPointer) {
  const value = await requestJson<{ receipt: Record<string, unknown>; event: Record<string, unknown> }>(`/memory/receipts/${encodeURIComponent(pointer.document_id)}`);
  const { receipt_sha256, ...receipt } = value.receipt;
  const { event_sha256, ...event } = value.event;
  if (receipt_sha256 !== pointer.receipt_sha256 || receipt.document_id !== pointer.document_id ||
      receipt_sha256 !== await sha256(canon(receipt)) || event_sha256 !== await sha256(canon(event)) ||
      receipt.event_sha256 !== event_sha256 || receipt.content_sha256 !== await sha256(canon(value.event)) ||
      canon(receipt.scope) !== canon(event.scope)) throw Error("Niezgodny dowód");
  return { receipt, event };
}
export function MemoryStatementEvidence({ pointer, statement }: { pointer: MemoryPointer; statement: string }) {
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);
  async function verify() {
    setBusy(true); setDetail("");
    try {
      const { receipt, event } = await readVerifiedMemory(pointer);
      if (event.kind !== "AUTHENTICATED_USER_STATEMENT" || (event.data as Record<string, unknown>).text !== statement.trim()) throw Error("Niezgodna wiadomość");
      setDetail("Potwierdzono zapis tej wiadomości. Brain: " + receipt.brain_id + "\nDokument: " + pointer.document_id + "\nDowód: " + pointer.receipt_sha256);
    } catch { setDetail("Nie udało się ponownie zweryfikować zapisu wiadomości w NeurOSA."); }
    finally { setBusy(false); }
  }
  return <div className="mt-2 text-xs"><button className="underline" disabled={busy} onClick={() => void verify()}>{busy ? "Weryfikowanie…" : "Sprawdź zapis wiadomości w NeurOSA"}</button>{detail && <p role="status" className="mt-2 whitespace-pre-wrap break-all">{detail}</p>}</div>;
}
export function MemoryEvidence({ pointer, answer }: { pointer: MemoryPointer; answer: string }) {
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);
  async function verify() {
    setBusy(true); setDetail("");
    try {
      const { receipt, event } = await readVerifiedMemory(pointer);
      const data = event.data as Record<string, unknown>;
      const memory = data.memory as Record<string, unknown>;
      const { context_sha256, ...context } = memory;
      const response = data.response as { text: string };
      if (event.kind !== "CHAT_PROVENANCE" ||
          canon(memory.scope) !== canon(event.scope) || memory.brain_id !== receipt.brain_id ||
          context_sha256 !== await sha256(canon(context)) || response.text !== answer || data.response_sha256 !== await sha256(canon(answer)))
        throw Error("Niezgodny dowód");
      setDetail("Integralność dowodu potwierdzona. Źródło: " + memory.brain_id +
        "\nŹródła dokumentów: " + JSON.stringify(memory.references, null, 2) +
        "\nLedger: " + memory.ledger_head + "\nDowód: " + pointer.receipt_sha256 +
        "\nPotwierdzenie integralności nie oznacza prawdziwości odpowiedzi modelu.");
    } catch { setDetail("Nie udało się odzyskać i zweryfikować dowodu. Sprawdź dostęp do pamięci; odpowiedź pozostaje niezweryfikowana."); }
    finally { setBusy(false); }
  }
  return <div className="mt-3 border-t border-white/10 pt-2 text-xs">
    <button className="underline" disabled={busy} onClick={() => void verify()}>{busy ? "Weryfikowanie…" : "Sprawdź źródła i dowód w NeurOSA"}</button>
    {detail && <p role="status" className="mt-2 whitespace-pre-wrap break-all text-dim">{detail}</p>}
  </div>;
}
