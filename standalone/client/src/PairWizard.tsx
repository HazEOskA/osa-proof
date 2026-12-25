// Kreator parowania prostym polskim: 1. Otwórz to na komputerze,
// 2. Zeskanuj kod QR telefonem, 3. Gotowe — połączone.
// Zero żargonu: każdy krok mówi, co się dzieje i co kliknąć.
// Skan aparatem telefonu (link osaproof://pair) też tu ląduje —
// patrz PairDeepLink w main.tsx. Tokenu w kodzie QR nie ma; po
// zeskanowaniu połączenie kończy się samo (akcja pairMcpFromQr).
import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Camera, CheckCircle2, ClipboardPaste, MonitorSmartphone, RotateCcw } from "lucide-react";
import { api } from "./api";
import {
  pairingExpired,
  pairingHostLabel,
  parsePairingText,
  type PairingPayload,
} from "../../shared/pairing";

type WizardState =
  | { kind: "idle" }
  | { kind: "scanning" }
  | { kind: "connecting"; host: string }
  | { kind: "done"; host: string; tools: number }
  | { kind: "error"; message: string };

const PENDING_KEY = "osa-pair-pending";

export function stashPendingPairingLink(link: string): void {
  try {
    localStorage.setItem(PENDING_KEY, link);
  } catch {
    // brak storage = kreator i tak da się otworzyć ręcznie
  }
  window.dispatchEvent(new CustomEvent("osa-pair-pending"));
}

export function takePendingPairingLink(): string | null {
  try {
    const link = localStorage.getItem(PENDING_KEY);
    if (link) localStorage.removeItem(PENDING_KEY);
    return link;
  } catch {
    return null;
  }
}

function plainError(e: unknown): string {
  const msg = e instanceof Error ? e.message : "";
  // Komunikaty akcji parowania są już prostym polskim; techniczne
  // szczegóły zamieniamy na jedną zrozumiałą instrukcję.
  if (/kod QR|komputer|Kod|telefon|internet/i.test(msg) && msg.length < 240) return msg;
  return "Nie udało się połączyć. Pokaż nowy kod QR na komputerze i zeskanuj jeszcze raz.";
}

export function PairWizard({
  autoStartPending = false,
  initialLink = "",
}: {
  autoStartPending?: boolean;
  initialLink?: string;
}) {
  const qc = useQueryClient();
  const [state, setState] = useState<WizardState>({ kind: "idle" });
  const [paste, setPaste] = useState("");
  const [cameraNote, setCameraNote] = useState("");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const busyRef = useRef(false);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const connect = useCallback(
    async (payload: PairingPayload) => {
      if (busyRef.current) return;
      busyRef.current = true;
      stopCamera();
      const host = pairingHostLabel(payload);
      try {
        if (pairingExpired(payload)) {
          setState({
            kind: "error",
            message: "Ten kod już wygasł. Pokaż nowy kod QR na komputerze i zeskanuj jeszcze raz.",
          });
          return;
        }
        setState({ kind: "connecting", host });
        const r = await api.pairMcpFromQr({
          mcpUrl: payload.mcpUrl,
          claimUrl: payload.claimUrl,
          pairingCode: payload.code,
          gateApproved: true,
        });
        if (!r.ok) {
          setState({
            kind: "error",
            message:
              "Komputer odpowiedział, ale baza nie przyjęła połączenia. Sprawdź, czy baza na komputerze działa, pokaż nowy kod QR i spróbuj jeszcze raz.",
          });
          return;
        }
        setState({ kind: "done", host: r.serverName || host, tools: r.tools.length });
        void qc.invalidateQueries({ queryKey: ["state"] });
      } catch (e) {
        setState({ kind: "error", message: plainError(e) });
      } finally {
        busyRef.current = false;
      }
    },
    [qc, stopCamera],
  );

  const connectFromText = useCallback(
    (text: string) => {
      try {
        void connect(parsePairingText(text));
      } catch (e) {
        setState({ kind: "error", message: plainError(e) });
      }
    },
    [connect],
  );

  // Link z aparatu telefonu: kończymy parowanie automatycznie.
  const initialLinkDone = useRef(false);
  useEffect(() => {
    if (initialLink && !initialLinkDone.current) {
      initialLinkDone.current = true;
      connectFromText(initialLink);
    }
  }, [initialLink, connectFromText]);
  useEffect(() => {
    const run = () => {
      const link = takePendingPairingLink();
      if (link) connectFromText(link);
    };
    if (autoStartPending) run();
    window.addEventListener("osa-pair-pending", run);
    return () => window.removeEventListener("osa-pair-pending", run);
  }, [autoStartPending, connectFromText]);

  useEffect(() => stopCamera, [stopCamera]);

  const startScan = async () => {
    setCameraNote("");
    const detectorCtor = (
      window as unknown as { BarcodeDetector?: new (o: object) => { detect: (s: unknown) => Promise<{ rawValue: string }[]> } }
    ).BarcodeDetector;
    if (!navigator.mediaDevices?.getUserMedia || !detectorCtor) {
      setCameraNote(
        "Kamera w aplikacji nie działa na tym telefonie. Zeskanuj kod zwykłym aparatem telefonu — aplikacja otworzy się sama — albo wklej link poniżej.",
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      streamRef.current = stream;
      setState({ kind: "scanning" });
      // Wideo montuje się po zmianie stanu; czekamy na element.
      await new Promise((r) => setTimeout(r, 50));
      const video = videoRef.current;
      if (!video) throw new Error("brak podglądu kamery");
      video.srcObject = stream;
      await video.play();
      const detector = new detectorCtor({ formats: ["qr_code"] });
      const deadline = Date.now() + 90_000;
      while (streamRef.current && Date.now() < deadline) {
        const codes = await detector.detect(video).catch(() => []);
        const found = codes.find((c) => c.rawValue);
        if (found) {
          connectFromText(found.rawValue);
          return;
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      stopCamera();
      setState({ kind: "idle" });
      setCameraNote("Nie widzę kodu QR. Pokaż kod na komputerze jeszcze raz i spróbuj ponownie.");
    } catch {
      stopCamera();
      setState({ kind: "idle" });
      setCameraNote(
        "Nie mam dostępu do kamery. Zezwól aplikacji na kamerę albo zeskanuj kod zwykłym aparatem telefonu.",
      );
    }
  };

  const step = (n: number, title: string, body: string, active: boolean, done: boolean) => (
    <div
      className="flex gap-3 rounded-3xl px-4 py-3"
      style={{
        background: "var(--surface-2)",
        border: `1px solid ${active ? "var(--accent)" : "var(--border)"}`,
        opacity: done || active ? 1 : 0.65,
      }}
    >
      <span
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-extrabold"
        style={{
          background: done ? "var(--working)" : "var(--accent)",
          color: "var(--on-accent)",
        }}
      >
        {done ? <CheckCircle2 size={18} /> : n}
      </span>
      <span>
        <span className="block font-extrabold">{title}</span>
        <span className="block pt-0.5 text-sm leading-relaxed font-semibold text-[var(--dim)]">
          {body}
        </span>
      </span>
    </div>
  );

  const connecting = state.kind === "connecting";
  const done = state.kind === "done";

  return (
    <div className="flex flex-col gap-3 px-5 py-4">
      <p className="flex items-center gap-2 text-lg font-extrabold">
        <MonitorSmartphone size={22} /> Połącz z komputerem
      </p>
      <p className="text-sm leading-relaxed font-semibold text-[var(--dim)]">
        Twoja baza zostaje na Twoim komputerze. Telefon tylko się z nią łączy — jeden skan
        i gotowe. Niczego nie przepisujesz i nie wklejasz haseł.
      </p>
      {step(
        1,
        "Otwórz to na komputerze",
        "Na komputerze z bazą otwórz stronę parowania i kliknij „Pokaż kod QR”. Pokaże się duży kod QR.",
        state.kind === "idle" || state.kind === "scanning" || state.kind === "error",
        connecting || done,
      )}
      {step(
        2,
        "Zeskanuj kod QR telefonem",
        "Kliknij „Skanuj kod QR” poniżej i skieruj telefon na kod z ekranu komputera. Możesz też zeskanować kod zwykłym aparatem telefonu.",
        state.kind === "scanning" || connecting,
        done,
      )}
      {step(
        3,
        "Gotowe — połączone",
        done
          ? `Połączono z bazą ${state.host}. Narzędzi bazy: ${state.tools}. Możesz korzystać z czatu i pamięci.`
          : "Po zeskanowaniu połączenie kończy się samo. Tu zobaczysz, czy się udało.",
        done,
        done,
      )}

      {state.kind === "scanning" && (
        <video
          ref={videoRef}
          playsInline
          muted
          className="w-full rounded-3xl"
          style={{ border: "1px solid var(--border)", aspectRatio: "4/3", objectFit: "cover" }}
        />
      )}
      {connecting && (
        <p role="status" className="px-1 pt-1 font-extrabold">
          Łączę z komputerem ({state.host})… Sprawdzam bazę, chwilę cierpliwości.
        </p>
      )}
      {done && (
        <p role="status" className="px-1 pt-1 font-extrabold" style={{ color: "var(--working)" }}>
          Gotowe — połączone z bazą {state.host}.
        </p>
      )}
      {state.kind === "error" && (
        <p role="alert" className="px-1 pt-1 font-bold" style={{ color: "var(--broken)" }}>
          {state.message}
        </p>
      )}
      {cameraNote && state.kind !== "scanning" && (
        <p className="px-1 pt-1 text-sm font-semibold text-[var(--dim)]">{cameraNote}</p>
      )}

      {!done && (
        <>
          <button
            type="button"
            aria-label="Skanuj kod QR z ekranu komputera"
            disabled={connecting || state.kind === "scanning"}
            onClick={() => void startScan()}
            className="mt-1 flex w-full items-center justify-center gap-2 rounded-full py-4 text-lg font-extrabold text-[var(--on-accent)] disabled:opacity-40"
            style={{ background: "var(--accent)" }}
          >
            <Camera size={20} />
            {state.kind === "scanning" ? "Szukam kodu QR…" : connecting ? "Łączę…" : "Skanuj kod QR"}
          </button>
          <label className="block">
            <span className="px-2 pb-2 block font-extrabold">
              Nie możesz skanować? Wklej link z komputera
            </span>
            <input
              aria-label="Link parowania z komputera"
              autoComplete="off"
              placeholder="osaproof://pair?d=…"
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              className="mono w-full rounded-3xl px-5 py-4 text-sm font-semibold outline-none"
              style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
            />
          </label>
          <button
            type="button"
            aria-label="Połącz z wklejonym linkiem parowania"
            disabled={connecting || !paste.trim()}
            onClick={() => connectFromText(paste)}
            className="flex w-full items-center justify-center gap-2 rounded-full py-3.5 font-extrabold disabled:opacity-40"
            style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
          >
            <ClipboardPaste size={19} /> Połącz z tym linkiem
          </button>
        </>
      )}
      {(done || state.kind === "error") && (
        <button
          type="button"
          aria-label="Połącz jeszcze raz albo z innym komputerem"
          onClick={() => {
            setState({ kind: "idle" });
            setPaste("");
            setCameraNote("");
          }}
          className="flex w-full items-center justify-center gap-2 rounded-full py-3.5 font-extrabold"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
        >
          <RotateCcw size={19} /> {done ? "Połącz z innym komputerem" : "Spróbuj jeszcze raz"}
        </button>
      )}
    </div>
  );
}
