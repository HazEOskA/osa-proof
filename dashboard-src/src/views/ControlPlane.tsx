import { useMemo, useRef, useState } from "react";
import { Section, Kv, Empty } from "../ui/primitives";
import RunPicker from "../ui/RunPicker";
import { useRun } from "../lib/hooks";
import ControlPlaneScene from "../ui/control-plane/Scene";
import {
  ANCHOR_LABEL,
  EXECUTION_LABEL,
  PROOF_LABEL,
  anchorFromRun,
  stepCount,
  worldAtStep,
} from "../ui/control-plane/world";

function webglAvailable(): boolean {
  try {
    return Boolean(document.createElement("canvas").getContext("webgl2"));
  } catch {
    return false;
  }
}

/**
 * Immersive surface over a recorded run.
 *
 * Everything shown is folded from the run's own events through
 * @osa/world-protocol. The slider replays the runtime's recorded sequence — it
 * does not simulate one — so the frame where execution is complete and proof is
 * still pending is the runtime's frame, not the surface's invention.
 */
export default function ControlPlane() {
  const run = useRun();
  const [quality, setQuality] = useState<"high" | "balanced">("high");
  const controlsRef = useRef<{ reset: () => void } | null>(null);
  const [supported] = useState(webglAvailable);

  const total = stepCount(run);
  const [step, setStep] = useState<number | null>(null);
  const effectiveStep = step === null ? total : Math.min(step, total);
  const anchor = useMemo(() => anchorFromRun(run), [run]);
  const world = useMemo(() => worldAtStep(run, effectiveStep, anchor), [run, effectiveStep, anchor]);

  const tone =
    world.proof === "VERIFIED" ? "text-ok" : world.proof === "FAILED" ? "text-bad" : "text-fg";

  return (
    <div className="grid gap-4">
      <Section title="Control Plane 3D">
        <p className="mb-3 text-[13px] text-dim">
          Świat renderuje wyłącznie zapisane zdarzenia runtime. CLAIM ≠ PROOF.
        </p>
        <RunPicker />
      </Section>

      {!run ? (
        <Empty title="Brak wybranego runu" body="Wybierz run powyżej, aby zobaczyć jego świat." />
      ) : !supported ? (
        <Empty title="Renderowanie 3D niedostępne" body="Ten widok wymaga WebGL 2." />
      ) : (
        <>
          <div className="relative h-[clamp(420px,62vh,760px)] overflow-hidden rounded-md border border-line2 bg-void">
            <ControlPlaneScene world={world} quality={quality} controlsRef={controlsRef} />

            <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="pointer-events-auto rounded-md border border-line2 bg-panel/90 px-3 py-2">
                  <p className="mono text-[10px] tracking-[0.18em] text-muted">OSA PROOF · CONTROL PLANE</p>
                  <p className="mono text-[11px] tracking-[0.12em] text-brand">CLAIM ≠ PROOF</p>
                </div>
                <div className="pointer-events-auto flex gap-2">
                  <button
                    type="button"
                    onClick={() => setQuality((value) => (value === "high" ? "balanced" : "high"))}
                    className="focus-ring tap mono rounded-md border border-line2 bg-panel px-3 py-1.5 text-[11px] tracking-[0.14em] hover:bg-raise"
                  >
                    JAKOŚĆ · {quality === "high" ? "WYSOKA" : "OSZCZĘDNA"}
                  </button>
                  <button
                    type="button"
                    onClick={() => controlsRef.current?.reset()}
                    className="focus-ring tap mono rounded-md border border-line2 bg-panel px-3 py-1.5 text-[11px] tracking-[0.14em] hover:bg-raise"
                  >
                    RESET KAMERY
                  </button>
                </div>
              </div>

              <div className="pointer-events-auto flex flex-wrap gap-px overflow-hidden rounded-md border border-line2 bg-line2">
                <div className="bg-panel px-3 py-2">
                  <p className="mono text-[9.5px] tracking-[0.16em] text-muted">WYKONANIE</p>
                  <p className="mono text-[12px]">{EXECUTION_LABEL[world.execution]}</p>
                </div>
                <div className="bg-panel px-3 py-2">
                  <p className="mono text-[9.5px] tracking-[0.16em] text-muted">WERYFIKACJA</p>
                  <p className={`mono text-[12px] ${tone}`}>{PROOF_LABEL[world.proof]}</p>
                </div>
                <div className="bg-panel px-3 py-2">
                  <p className="mono text-[9.5px] tracking-[0.16em] text-muted">ŁAŃCUCH</p>
                  <p className="mono text-[12px]">{ANCHOR_LABEL[world.anchor]}</p>
                </div>
                <div className="bg-panel px-3 py-2">
                  <p className="mono text-[9.5px] tracking-[0.16em] text-muted">NARZĘDZIA W LOCIE</p>
                  <p className="mono text-[12px]">{world.active_tool_calls}</p>
                </div>
              </div>
            </div>
          </div>

          <Section title="Odtwarzanie">
            <p className="mb-3 text-[13px] text-dim">
              Suwak przewija zapisaną sekwencję runtime. Nic tu nie jest symulowane.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <input
                id="control-plane-step"
                type="range"
                min={0}
                max={total}
                value={effectiveStep}
                onChange={(event) => setStep(Number(event.target.value))}
                className="focus-ring min-w-[220px] flex-1"
                aria-label="Krok odtwarzania"
              />
              <span className="mono text-[12px] text-muted">
                {effectiveStep} / {total}
              </span>
              <button
                type="button"
                onClick={() => setStep(null)}
                className="focus-ring tap mono rounded-md border border-line2 bg-panel px-3 py-1.5 text-[11px] tracking-[0.14em] hover:bg-raise"
              >
                KONIEC RUNU
              </button>
            </div>
          </Section>

          <Section title="Stan świata">
            <p className="mb-3 text-[13px] text-dim">Pola rozdzielone zgodnie z kontraktem world-protocol.</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <Kv k="run_id">{world.run_id ?? "—"}</Kv>
              <Kv k="execution_id">{world.execution_id ?? "—"}</Kv>
              <Kv k="mission_id">{world.mission_id ?? "—"}</Kv>
              <Kv k="sekwencja">{String(world.sequence)}</Kv>
              <Kv k="artefakty">{String(world.artifacts.length)}</Kv>
              <Kv k="kotwica">{world.anchor_reference ?? ANCHOR_LABEL[world.anchor]}</Kv>
            </div>
            {world.failure && (
              <p className="mono mt-3 rounded-md border border-bad/50 bg-bad/10 px-3 py-2 text-[12px] text-bad">
                {world.failure}
              </p>
            )}
          </Section>

          <Section title="Stanowiska">
            <p className="mb-3 text-[13px] text-dim">Role pochodzą z runtime, nie z tej sceny.</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {world.stations.map((station) => (
                <div key={station.index} className="rounded-md border border-line2 bg-panel px-3 py-2">
                  <p className="mono text-[10px] tracking-[0.16em] text-muted">STANOWISKO 0{station.index + 1}</p>
                  <p className="mono text-[12.5px]">{station.role ?? "WOLNE"}</p>
                  <p className="mono text-[10.5px] text-muted">{station.agent_id ?? "—"}</p>
                  <p className="mono text-[10.5px] text-muted">{station.status}</p>
                </div>
              ))}
            </div>
          </Section>
        </>
      )}
    </div>
  );
}
