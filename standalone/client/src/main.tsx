import { spaceQueryClient } from "@hatch/space-sdk/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { App as CapacitorApp } from "@capacitor/app";
import { App } from "./App";
import { isNativeShell } from "./EndpointSettings";
import { PairWizard, stashPendingPairingLink, takePendingPairingLink } from "./PairWizard";
import "./theme.css";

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
  const native = isNativeShell();
  const [showInfo, setShowInfo] = useState(false);
  return (
    <>
      <App />
      <PairDeepLinkOverlay />
      {native && (
        <button
          aria-label="Informacje o trybie wbudowanym"
          onClick={() => setShowInfo((v) => !v)}
          style={{
            position: "fixed", right: 10,
            bottom: "calc(env(safe-area-inset-bottom, 0px) + 84px)",
            zIndex: 60, width: 34, height: 34, borderRadius: 999,
            border: "1px solid rgba(255,255,255,.25)",
            background: "rgba(10,10,40,.55)", color: "#fff", fontSize: 16,
          }}
        >
          ⚙
        </button>
      )}
      {native && showInfo && (
        <div style={{
          position: "fixed", right: 10, zIndex: 61,
          bottom: "calc(env(safe-area-inset-bottom, 0px) + 126px)",
          background: "#171736", color: "#f4f4ff", border: "1px solid #2a2a55",
          borderRadius: 16, padding: 16, fontFamily: "system-ui, sans-serif", maxWidth: 300,
        }}>
          <div style={{ fontWeight: 800 }}>OSA Proof — backend wbudowany</div>
          <div style={{ color: "#9a9ac0", fontSize: 13, marginTop: 4 }}>
            Cała przestrzeń działa lokalnie na tym urządzeniu: 69 akcji,
            baza SQLite w aplikacji, zero serwera i tokenu. Panel Termux
            SSH i generowanie grafik są GATED w tym trybie; MCP, anchor
            i agenty działają przez sieć urządzenia. Dane przeniesiesz
            akcjami export/import w ustawieniach.
          </div>
        </div>
      )}
    </>
  );
}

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
