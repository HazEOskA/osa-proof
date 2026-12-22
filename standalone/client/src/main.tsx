import { clearSession, getEndpoint, getSession, spaceQueryClient } from "@hatch/space-sdk/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { isNativeShell } from "./EndpointSettings";
import { Login, fetchMe } from "./Login";
import "./theme.css";

const rootEl = document.querySelector<HTMLElement>("[data-generated-space-root]");
if (!rootEl) {
  throw new Error("missing generated space root element");
}

// Standalone/APK: social login gate in front of the exported space UI.
// Served by the backend itself (same origin, loopback dev) the app
// starts straight into the space UI; in the native shell a backend
// session (GitHub/Google) or the admin fallback token is required.
function Root() {
  const native = isNativeShell();
  const [authed, setAuthed] = useState<boolean | null>(() => (native ? null : true));
  const [userLabel, setUserLabel] = useState("");
  const [showAccount, setShowAccount] = useState(false);

  useEffect(() => {
    if (!native) return;
    let alive = true;
    void fetchMe().then((me) => {
      if (!alive) return;
      setAuthed(Boolean(me));
      setUserLabel(me ? `${me.login} · ${me.role}` : "");
    });
    const onExpired = () => { setAuthed(false); setUserLabel(""); };
    window.addEventListener("osa-auth-expired", onExpired);
    return () => { alive = false; window.removeEventListener("osa-auth-expired", onExpired); };
  }, [native]);

  async function logout() {
    try {
      await fetch(`${getEndpoint()}/auth/logout`, {
        method: "POST",
        headers: { authorization: `Bearer ${getSession()}` },
      });
    } catch { /* session cleared locally regardless */ }
    clearSession();
    localStorage.removeItem("osa-proof-token");
    setShowAccount(false);
    setAuthed(false);
    setUserLabel("");
    void spaceQueryClient.clear();
  }

  if (authed === null) {
    return (
      <div style={{ minHeight: "100dvh", background: "#05051f", color: "#9a9ac0", padding: 48, fontFamily: "system-ui, sans-serif" }}>
        Sprawdzam sesję…
      </div>
    );
  }
  if (!authed) {
    return (
      <Login
        onDone={() => {
          setAuthed(true);
          void fetchMe().then((me) => setUserLabel(me ? `${me.login} · ${me.role}` : ""));
          void spaceQueryClient.invalidateQueries();
        }}
      />
    );
  }
  return (
    <>
      <App />
      {native && (
        <button
          aria-label="Konto i ustawienia backendu"
          onClick={() => setShowAccount((v) => !v)}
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
      {native && showAccount && (
        <div style={{
          position: "fixed", right: 10, zIndex: 61,
          bottom: "calc(env(safe-area-inset-bottom, 0px) + 126px)",
          background: "#171736", color: "#f4f4ff", border: "1px solid #2a2a55",
          borderRadius: 16, padding: 16, fontFamily: "system-ui, sans-serif", maxWidth: 300,
        }}>
          <div style={{ fontWeight: 800 }}>OSA Proof</div>
          <div style={{ color: "#9a9ac0", fontSize: 13, marginTop: 4, wordBreak: "break-all" }}>
            {userLabel || "zalogowano"}<br />{getEndpoint()}
          </div>
          <button
            onClick={() => void logout()}
            style={{
              marginTop: 12, width: "100%", padding: 12, borderRadius: 12, border: 0,
              background: "#2b4bff", color: "#fff", fontWeight: 800,
            }}
          >
            Wyloguj
          </button>
        </div>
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
