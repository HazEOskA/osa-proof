// MARTWE (v51 mapa dedup): zero importów, plik zostaje (snapshot bez
// deletions), nie wpinać bez decyzji Osy. Kolor tylko na token accent.
// Standalone addition (not in the Muse space): backend endpoint
// configuration for the APK. The app UI itself is the exported space
// 1:1; this screen only stores where the owner's backend lives and
// the bearer token for it. Termux/MCP/provider secrets stay server-side.
import { durableRemove, durableSet, exportDurableConfig, importDurableConfig } from "./durable-config";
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
  const [configJson, setConfigJson] = useState<string>("");
  const [includeSecrets, setIncludeSecrets] = useState(false);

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
      durableSet(ENDPOINT_KEY, clean);
      if (token) durableSet(TOKEN_KEY, token);
      else durableRemove(TOKEN_KEY);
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
          placeholder="https://twoj-komputer.tailXXXX.ts.net:8787"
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
          background: "var(--accent)",
          color: "#fff",
          fontSize: 17,
          fontWeight: 800,
        }}
      >
        Testuj i zapisz
      </button>
      {status && <p style={{ marginTop: 16, color: "#9a9ac0" }}>{status}</p>}
      <h2 style={{ fontSize: 18, margin: "32px 0 8px" }}>Backup konfiguracji</h2>
      <p style={{ color: "#9a9ac0", lineHeight: 1.5 }}>
        Konfiguracja API żyje w trwałym magazynie apki i przeżywa aktualizację.
        Po odinstalowaniu Android kasuje dane apki — wtedy ratuje tylko ten plik.
        Domyślnie tokeny są zredagowane.
      </p>
      <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12 }}>
        <input type="checkbox" checked={includeSecrets} onChange={(e) => setIncludeSecrets(e.target.checked)} />
        Dołącz tokeny (plik trzymaj jak hasło)
      </label>
      <button
        onClick={async () => setConfigJson(await exportDurableConfig(includeSecrets))}
        style={{ marginTop: 12, width: "100%", padding: 14, borderRadius: 14, border: "1px solid #2a2a55", background: "#171736", color: "#f4f4ff", fontWeight: 700 }}
      >
        Eksportuj konfigurację
      </button>
      <textarea
        value={configJson}
        onChange={(e) => setConfigJson(e.target.value)}
        placeholder="Tu pojawi się eksport; albo wklej plik konfiguracji do importu"
        rows={6}
        style={{ display: "block", width: "100%", marginTop: 12, padding: 12, borderRadius: 14, border: "1px solid #2a2a55", background: "#0b0b26", color: "#f4f4ff", fontSize: 12, boxSizing: "border-box" }}
      />
      <button
        onClick={async () => {
          try {
            const r = await importDurableConfig(configJson);
            setStatus(`Zaimportowano konfigurację: ${r.imported} kluczy, pominięto ${r.skipped} (w tym zredagowane tokeny). Zrestartuj apkę.`);
          } catch (e) {
            setStatus(`Import odrzucony: ${e instanceof Error ? e.message : String(e)}`);
          }
        }}
        style={{ marginTop: 12, width: "100%", padding: 14, borderRadius: 14, border: "1px solid #2a2a55", background: "#171736", color: "#f4f4ff", fontWeight: 700 }}
      >
        Importuj konfigurację
      </button>
    </div>
  );
}
