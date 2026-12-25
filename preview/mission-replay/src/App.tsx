import { useEffect, useRef, useState } from "react";
import { MissionReplayScreen } from "./MissionReplay";
import { parseSnapshot, type Snapshot } from "./snapshot";

export function App() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sourceName, setSourceName] = useState("demo-snapshot.json (wbudowany)");
  const fileRef = useRef<HTMLInputElement>(null);
  const loadGeneration = useRef(0);

  useEffect(() => {
    const generation = ++loadGeneration.current;
    fetch("./demo-snapshot.json")
      .then((r) => r.json())
      .then((j) => {
        if (generation !== loadGeneration.current) return;
        setSnapshot(parseSnapshot(j));
      })
      .catch((e) => {
        if (generation === loadGeneration.current) setError(String(e));
      });
  }, []);

  const onFile = async (f: File) => {
    const generation = ++loadGeneration.current;
    try {
      const snap = parseSnapshot(JSON.parse(await f.text()));
      if (generation !== loadGeneration.current) return;
      setSnapshot(snap); setSourceName(f.name); setError(null);
    } catch (e) {
      if (generation === loadGeneration.current) setError(String(e));
    }
  };

  return (
    <main className="mx-auto max-w-3xl px-4 pb-10">
      <header className="pt-5">
        <p className="mono text-[11px] font-bold tracking-widest text-[var(--soon)]">
          PODGLĄD OFFLINE — TO NIE JEST PEŁNE OSA PROOF
        </p>
        <h1 className="pt-1 text-2xl font-black">OSA Mission Replay</h1>
        <p className="pt-1 text-sm font-semibold text-[var(--dim)]">
          Replay kroków, graf dowodów i workflowy ze snapshotu. Bez serwera, bez żywych danych,
          bez zapisów. Weryfikacja receiptów: wynik zapisany przy eksporcie snapshotu.
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-3">
          <button type="button" onClick={() => fileRef.current?.click()}
            className="rounded-full px-4 py-2 text-sm font-extrabold text-[var(--on-accent)]"
            style={{ background: "var(--accent)" }}>
            Importuj snapshot JSON
          </button>
          <span className="mono text-xs text-[var(--dim)]">{sourceName}</span>
          <input ref={fileRef} type="file" accept="application/json" className="hidden"
            aria-label="Plik snapshotu" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); }} />
        </div>
        {error && <p className="pt-3 text-sm font-bold text-[var(--broken)]">{error}</p>}
      </header>
      {snapshot ? (
        <MissionReplayScreen data={snapshot.data} verifications={snapshot.verifications} exportedAt={snapshot.exportedAt} />
      ) : (
        !error && <p className="pt-10 text-center font-bold text-[var(--dim)]">Wczytuję snapshot demo…</p>
      )}
    </main>
  );
}
