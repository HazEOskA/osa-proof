import { getEndpoint, spaceQueryClient } from "@hatch/space-sdk/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { EndpointSettings, isNativeShell } from "./EndpointSettings";
import "./theme.css";

const rootEl = document.querySelector<HTMLElement>("[data-generated-space-root]");
if (!rootEl) {
  throw new Error("missing generated space root element");
}

// Standalone/APK: the exported space UI is unchanged; only a backend
// endpoint gate is added in front of it when running in the native
// shell without a configured backend (or at #/endpoint). Served by
// the backend itself, the app starts straight into the space UI.
function Root() {
  const [configured, setConfigured] = useState(
    () => !isNativeShell() || getEndpoint() !== "",
  );
  const [showSettings, setShowSettings] = useState(
    () => location.hash === "#/endpoint",
  );
  if (!configured || showSettings) {
    return (
      <EndpointSettings
        onDone={() => {
          setConfigured(true);
          setShowSettings(false);
          if (location.hash === "#/endpoint") history.replaceState(null, "", " ");
          void spaceQueryClient.invalidateQueries();
        }}
      />
    );
  }
  return (
    <>
      <App />
      {isNativeShell() && (
        <button
          aria-label="Ustawienia backendu"
          onClick={() => setShowSettings(true)}
          style={{
            position: "fixed",
            right: 10,
            bottom: "calc(env(safe-area-inset-bottom, 0px) + 84px)",
            zIndex: 60,
            width: 34,
            height: 34,
            borderRadius: 999,
            border: "1px solid rgba(255,255,255,.25)",
            background: "rgba(10,10,40,.55)",
            color: "#fff",
            fontSize: 16,
          }}
        >
          ⚙
        </button>
      )}
    </>
  );
}

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={spaceQueryClient}>
      <div className="hatch-space-root" data-hatch-space-root>
        <Root />
      </div>
    </QueryClientProvider>
  </StrictMode>,
);
