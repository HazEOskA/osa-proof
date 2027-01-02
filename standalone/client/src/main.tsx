import { spaceQueryClient } from "@hatch/space-sdk/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { App as CapacitorApp } from "@capacitor/app";
import { App } from "./App";
import { getSecureStoreStatus, hydrateDurableConfig } from "./durable-config";
import { PairWizard, stashPendingPairingLink, takePendingPairingLink } from "./PairWizard";
import "./theme.css";
import "./desktop.css";

// Skan kodu QR zwykłym aparatem telefonu otwiera link osaproof://pair.
// Kreator parowania pokazuje się od razu i kończy połączenie sam.
function PairDeepLinkOverlay() {
  const [link, setLink] = useState("");
  useEffect(() => {
    const onPending = () => {
      const pending = takePendingPairingLink();
      if (pending) setLink(pending);
    };
    window.addEventListener("osa-pair-pending", onPending);
    const handle = (url: string | undefined) => {
      if (url && url.startsWith("osaproof://pair")) stashPendingPairingLink(url);
    };
    void CapacitorApp.getLaunchUrl()
      .then((r) => handle(r?.url))
      .catch(() => {});
    const listener = CapacitorApp.addListener("appUrlOpen", (event) => handle(event.url));
    // Web: link w adresie strony też działa (wklejenie/otwarcie w przeglądarce).
    if (window.location.hash.startsWith("#pair=")) {
      stashPendingPairingLink(decodeURIComponent(window.location.hash.slice("#pair=".length)));
    }
    return () => {
      window.removeEventListener("osa-pair-pending", onPending);
      void listener.then((l) => l.remove()).catch(() => {});
    };
  }, []);
  if (!link) return null;
  return (
    <div
      style={{
        position: "fixed", inset: 0, zIndex: 80, overflowY: "auto",
        background: "rgba(5,5,20,.92)", padding: "24px 12px",
      }}
    >
      <div
        style={{
          maxWidth: 560, margin: "0 auto", borderRadius: 28,
          background: "var(--surface, #171736)", border: "1px solid var(--border, #2a2a55)",
          color: "var(--text, #f4f4ff)",
        }}
      >
        <PairWizard initialLink={link} />
        <button
          type="button"
          aria-label="Zamknij kreator parowania"
          onClick={() => setLink("")}
          style={{
            display: "block", margin: "0 auto 20px", padding: "12px 28px",
            borderRadius: 999, border: "1px solid var(--border, #2a2a55)",
            background: "transparent", color: "inherit", fontWeight: 800,
          }}
        >
          Zamknij
        </button>
      </div>
    </div>
  );
}


// Błąd bezpiecznego magazynu musi być widoczny. Błąd ze startu powstaje
// przed renderem (czytamy status), późniejsze przychodzą zdarzeniem.
function SecureStoreAlert() {
  const [detail, setDetail] = useState("");
  useEffect(() => {
    const onError = (e: Event) => setDetail(String((e as CustomEvent).detail));
    window.addEventListener("osa-secure-store-error", onError);
    const status = getSecureStoreStatus();
    if (status.mode === "unavailable") setDetail(status.detail);
    return () => window.removeEventListener("osa-secure-store-error", onError);
  }, []);
  if (!detail) return null;
  return (
    <div role="alert" data-testid="secure-store-alert" style={{
      position: "fixed", left: 12, right: 12, top: "calc(env(safe-area-inset-top, 0px) + 12px)",
      zIndex: 150, maxWidth: 640, maxHeight: "50vh", overflowY: "auto", margin: "0 auto",
      padding: "14px 18px", borderRadius: 18, background: "#261616", color: "#f3e9e2",
      border: "1px solid #e05a3a", fontFamily: "system-ui, sans-serif", fontSize: 14,
    }}>
      <strong>Bezpieczny magazyn sekretów: błąd</strong>
      <p style={{ margin: "6px 0 10px", lineHeight: 1.45, wordBreak: "break-word" }}>{detail}</p>
      <button type="button" onClick={() => setDetail("")} style={{
        padding: "8px 18px", borderRadius: 999, fontWeight: 800,
        background: "transparent", color: "inherit", border: "1px solid #e05a3a",
      }}>
        Zamknij
      </button>
    </div>
  );
}

// BRAMKA BAZY: STOP odzyskiwania = pełnoekranowy komunikat PL,
// eksport ratunkowy i świeży start wyłącznie za bramką (fraza).
// Żaden auto-reset: istniejące bajty zostają nietknięte.
function RecoveryStopOverlay() {
  const [state, setState] = useState<null | {
    status: string; reason: string;
    corrupt: { source: string; reason: string; bytes: number; sha256: string }[];
  }>(null);
  useEffect(() => {
    let mode = "embedded";
    try { mode = localStorage.getItem("osa-proof-mode") ?? "embedded"; } catch { /* ignore */ }
    if (mode === "remote") return;
    let alive = true;
    void import("./embedded/runtime").then(async (rt) => {
      const st = await rt.ensureRecoveryCheck();
      if (alive && st.status === "stop") setState(st);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, []);
  if (!state) return null;
  const downloadRescue = async () => {
    const rt = await import("./embedded/runtime");
    const bundle = await rt.exportRescueBundle();
    const url = URL.createObjectURL(new Blob([bundle], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `osa-proof-rescue-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const freshStart = async () => {
    if (!window.confirm("Świeży start usunie sloty bazy PO zapisaniu kopii w kwarantannie. Na pewno?")) return;
    const phrase = window.prompt('Wpisz dokładnie: USUWAM BAZĘ');
    if (phrase !== "USUWAM BAZĘ") return;
    const rt = await import("./embedded/runtime");
    await rt.resetDatabaseAfterGate(phrase);
    window.location.reload();
  };
  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 200, overflowY: "auto",
      background: "#190f0e", color: "#f3e9e2", padding: "32px 16px",
      fontFamily: "system-ui, sans-serif",
    }} role="alertdialog" aria-label="STOP bramki bazy">
      <div style={{ maxWidth: 640, margin: "0 auto" }}>
        <h1 style={{ fontSize: 26, fontWeight: 900 }}>STOP — baza wymaga decyzji</h1>
        <p style={{ lineHeight: 1.55 }}>{state.reason}</p>
        <p style={{ lineHeight: 1.55, color: "#b08d84" }}>
          Nic nie zostało nadpisane ani usunięte. Pobierz eksport ratunkowy
          (wszystkie kopie z hashami), a świeży start rób tylko świadomie za bramką.
        </p>
        {state.corrupt.map((c) => (
          <p key={c.source} style={{ fontFamily: "monospace", fontSize: 13, wordBreak: "break-all" }}>
            {c.source}: {c.reason} · {c.bytes} B · sha256 {c.sha256.slice(0, 16)}…
          </p>
        ))}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 20 }}>
          <button type="button" onClick={() => void downloadRescue()}
            style={{ padding: "14px 22px", borderRadius: 999, fontWeight: 800, background: "#f3e9e2", color: "#190f0e", border: 0 }}>
            Pobierz eksport ratunkowy
          </button>
          <button type="button" onClick={() => window.location.reload()}
            style={{ padding: "14px 22px", borderRadius: 999, fontWeight: 800, background: "#261616", color: "#f3e9e2", border: "1px solid #382222" }}>
            Spróbuj ponownie
          </button>
          <button type="button" onClick={() => void freshStart()}
            style={{ padding: "14px 22px", borderRadius: 999, fontWeight: 800, background: "transparent", color: "#e05a3a", border: "1px solid #e05a3a" }}>
            Świeży start za bramką
          </button>
        </div>
      </div>
    </div>
  );
}

const rootEl = document.querySelector<HTMLElement>("[data-generated-space-root]");
if (!rootEl) {
  throw new Error("missing generated space root element");
}

// v4: backend wbudowany w APK — instalujesz, klikasz, działa jak
// przestrzeń. Zero adresu backendu, zero tokenu, zero logowania na
// start; właściciel wchodzi od razu lokalnie, baza żyje na urządzeniu.
// Tryb zdalny (backend S22 + social login, role owner/member) zostaje
// jako opcja w ustawieniach zaawansowanych (osa-proof-mode=remote).
function Root() {
  // v28 korekta Osy: zero pływających overlayów w prawym dolnym rogu.
  // Status backendu wbudowanego jest w Ustawieniach/diagnostyce, nie badge.
  return (
    <>
      <App />
      <PairDeepLinkOverlay />
      <RecoveryStopOverlay />
      <SecureStoreAlert />
    </>
  );
}

// v17 trwałość: odtwórz/zmigruj konfigurację API z natywnego magazynu
// (Capacitor Preferences) zanim UI przeczyta localStorage.
void hydrateDurableConfig().finally(() => {
createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={spaceQueryClient}>
      <div
        className="hatch-space-root"
        data-hatch-space-root
        style={{
          // Safe-area: treść nie wchodzi pod status bar/notch.
          // Android: natywny WindowInsets padding w MainActivity
          // (env() w WebView daje 0); iOS/web: env() działa.
          paddingTop: "env(safe-area-inset-top, 0px)",
          paddingLeft: "env(safe-area-inset-left, 0px)",
          paddingRight: "env(safe-area-inset-right, 0px)",
          boxSizing: "border-box",
        }}
      >
        <Root />
      </div>
    </QueryClientProvider>
  </StrictMode>,
);
});
