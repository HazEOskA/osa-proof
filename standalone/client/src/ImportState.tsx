// Import stanu przestrzeni (v44 P0): pierwszy start przy pustej bazie
// + wejście w ustawieniach. Plik eksportu JSON (exportState z
// przestrzeni/APK) albo wklejka, zawsze za Gate 0 człowieka;
// importState waliduje łańcuch przed zapisem. QR: istniejący mechanizm
// parowania (osaproof://pair) przenosi dane połączenia MCP, nie cały
// eksport stanu (za duży na kod QR) — dlatego plik, nie QR.
import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download, Upload } from "lucide-react";
import { api } from "./api";

export function ImportStatePanel({ compact = false }: { compact?: boolean }) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [json, setJson] = useState("");
  const [fileName, setFileName] = useState("");
  const [gate, setGate] = useState(false);
  const [replace, setReplace] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");

  const imp = useMutation({
    mutationFn: () => api.importState({
      json: json.trim(), gateApproved: true, replaceLocalChain: replace,
    }),
    onSuccess: (r) => {
      setResult(r.detail);
      setError("");
      if (r.conflict) setReplace(true);
      if (r.ok) {
        setJson(""); setFileName(""); setGate(false);
        void qc.invalidateQueries();
      }
    },
    onError: (e) => {
      setError(e instanceof Error ? e.message : String(e));
      setResult("");
    },
  });
  const exp = useMutation({
    mutationFn: () => api.exportState({}),
    onSuccess: (r) => {
      const url = URL.createObjectURL(new Blob([r.json], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url; a.download = r.filename; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setResult(r.detail);
    },
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  });

  return (
    <div className="rounded-3xl p-5"
      style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
      <p className="text-lg font-extrabold">Import stanu przestrzeni</p>
      <p className="pt-1 text-sm font-semibold" style={{ color: "var(--dim)" }}>
        Wgraj plik eksportu JSON z przestrzeni OSA Proof (Settings →
        Self-Hosted → Eksport) albo wklej jego treść. Po imporcie dane,
        SOUL/MEMORY, dock, motyw i View biorą się z eksportu (pola obecne
        w pliku). Bez importu apka startuje uczciwie pusta — zero fikcji.
        Kod QR tego nie przeniesie: parowanie QR niesie tylko dane
        połączenia, cały eksport jest za duży na QR, dlatego plik.
      </p>
      <input ref={fileRef} type="file" accept=".json,application/json" className="hidden"
        aria-label="Plik eksportu stanu przestrzeni"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          setFileName(f.name);
          void f.text().then((t) => { setJson(t); setError(""); setResult(""); })
            .catch(() => setError("Nie udało się odczytać pliku."));
        }} />
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => fileRef.current?.click()}
          className="inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-extrabold"
          style={{ background: "var(--text)", color: "var(--bg)" }}>
          <Upload size={16} /> Wybierz plik eksportu
        </button>
        {!compact && (
          <button type="button" disabled={exp.isPending} onClick={() => exp.mutate()}
            className="inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-extrabold disabled:opacity-40"
            style={{ background: "var(--surface-2)", color: "var(--text)", border: "1px solid var(--border)" }}>
            <Download size={16} /> {exp.isPending ? "Eksportuję…" : "Eksportuj stan tej apki"}
          </button>
        )}
      </div>
      {fileName && <p className="pt-2 text-xs font-bold" style={{ color: "var(--dim)" }}>
        Plik: {fileName} · {json.length} znaków
      </p>}
      <textarea value={json} onChange={(e) => setJson(e.target.value)} rows={compact ? 2 : 5}
        aria-label="Treść eksportu JSON (wklejka zamiast pliku)"
        placeholder="…albo wklej tu treść eksportu JSON"
        className="mono mt-3 w-full rounded-2xl p-3 text-xs"
        style={{ background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--text)" }} />
      <label className="mt-3 flex items-start gap-2 text-sm font-bold">
        <input type="checkbox" checked={gate} onChange={(e) => setGate(e.target.checked)}
          className="mt-1 h-4 w-4" />
        Gate 0: zatwierdzam import tego eksportu do tej apki (łańcuch
        zostanie zwalidowany przed zapisem; sekrety nie są w eksporcie).
      </label>
      <label className="mt-2 flex items-start gap-2 text-sm font-bold">
        <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)}
          className="mt-1 h-4 w-4" />
        Przy konflikcie łańcuchów zastąp lokalny łańcuch eksportem
        (tylko gdy lokalny to seed/startowy albo świadomie tak chcesz).
      </label>
      <button type="button" disabled={!gate || !json.trim() || imp.isPending}
        onClick={() => imp.mutate()}
        className="mt-4 w-full rounded-full py-3 font-extrabold disabled:opacity-40"
        style={{ background: "var(--accent)", color: "var(--on-accent, #fff)" }}>
        {imp.isPending ? "Importuję i waliduję łańcuch…" : "Importuj za Gate 0"}
      </button>
      {result && <p role="status" className="pt-3 text-sm font-semibold">{result}</p>}
      {error && <p role="alert" className="pt-3 text-sm font-bold text-red-400">{error}</p>}
    </div>
  );
}
