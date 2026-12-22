// Standalone addition (not in the Muse space): backend endpoint
// configuration for the APK. The app UI itself is the exported space
// 1:1; this screen only stores where the owner's backend lives and
// the bearer token for it. Termux/MCP/provider secrets stay server-side.
import { useState } from "react";
import { ENDPOINT_KEY, TOKEN_KEY, getEndpoint, getToken } from "../../shim/space-sdk/client";

export function isNativeShell(): boolean {
  return (
    location.protocol === "capacitor:" ||
    (location.hostname === "localhost" && location.port === "") ||
    location.hash === "#/endpoint"
  );
}

export function EndpointSettings({ onDone }: { onDone: () => void }) {
  const [endpoint, setEndpoint] = useState(getEndpoint());
  const [token, setToken] = useState(getToken());
  const [status, setStatus] = useState<string>("");

  async function testAndSave() {
    const clean = endpoint.trim().replace(/\/+$/, "");
    setStatus("Sprawdzam backend…");
    try {
      const res = await fetch(`${clean}/health`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || data?.ok !== true) {
        setStatus(`Backend nie odpowiada poprawnie (HTTP ${res.status}). Sprawdź adres i token.`);
        return;
      }
      localStorage.setItem(ENDPOINT_KEY, clean);
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
      setStatus(`Połączono: ${data.service} · akcji: ${data.actions}`);
      setTimeout(onDone, 600);
    } catch (e) {
      setStatus(`Brak połączenia: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return (
    <div
      style={{
        minHeight: "100dvh",
        background: "#05051f",
        color: "#f4f4ff",
        padding: "calc(env(safe-area-inset-top, 0px) + 24px) 20px 24px",
        fontFamily: "system-ui, sans-serif",
      }}
    >
      <h1 style={{ fontSize: 24, margin: "0 0 8px" }}>OSA Proof — backend</h1>
      <p style={{ color: "#9a9ac0", lineHeight: 1.5 }}>
        Aplikacja gada z Twoim backendem OSA Proof (akcje, baza, Termux, MCP
        zostają po stronie serwera). Podaj adres serwera, np. przez Tailscale
        albo tunel HTTPS, i token dostępu ustawiony na serwerze.
      </p>
      <label style={{ display: "block", marginTop: 20, fontWeight: 700 }}>
        Adres backendu
        <input
          value={endpoint}
          onChange={(e) => setEndpoint(e.target.value)}
          placeholder="https://osa.tailnet.ts.net:8787"
          autoCapitalize="none"
          autoCorrect="off"
          style={{
            display: "block",
            width: "100%",
            marginTop: 8,
            padding: 14,
            borderRadius: 14,
            border: "1px solid #2a2a55",
            background: "#171736",
            color: "#f4f4ff",
            fontSize: 16,
            boxSizing: "border-box",
          }}
        />
      </label>
      <label style={{ display: "block", marginTop: 16, fontWeight: 700 }}>
        Token dostępu (OSA_API_TOKEN)
        <input
          value={token}
          onChange={(e) => setToken(e.target.value)}
          type="password"
          autoCapitalize="none"
          autoCorrect="off"
          style={{
            display: "block",
            width: "100%",
            marginTop: 8,
            padding: 14,
            borderRadius: 14,
            border: "1px solid #2a2a55",
            background: "#171736",
            color: "#f4f4ff",
            fontSize: 16,
            boxSizing: "border-box",
          }}
        />
      </label>
      <button
        onClick={testAndSave}
        style={{
          marginTop: 24,
          width: "100%",
          padding: 16,
          borderRadius: 16,
          border: 0,
          background: "#2b4bff",
          color: "#fff",
          fontSize: 17,
          fontWeight: 800,
        }}
      >
        Testuj i zapisz
      </button>
      {status && <p style={{ marginTop: 16, color: "#9a9ac0" }}>{status}</p>}
    </div>
  );
}
