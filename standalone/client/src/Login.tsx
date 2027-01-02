// MARTWE (v51 mapa dedup): zero importów, plik zostaje (snapshot bez
// deletions), nie wpinać bez decyzji Osy. Kolor tylko na token accent.
// Social login screen (standalone/APK addition): GitHub/Google OAuth
// in the system browser, PKCE polling collects the backend session.
// No admin token for users; it stays an emergency fallback in settings.
import { durableRemove, durableSet, getSecret } from "./durable-config";
import { useEffect, useRef, useState } from "react";
import {
  ENDPOINT_KEY,
  SESSION_KEY,
  TOKEN_KEY,
  USER_KEY,
  getEndpoint,
  getSession,
} from "../../shim/space-sdk/client";

interface Provider { id: string; label: string }
interface AuthUser { login: string; role: string; provider: string; email?: string | null }

function b64url(bytes: Uint8Array): string {
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function pkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: b64url(new Uint8Array(digest)) };
}

export async function fetchMe(): Promise<AuthUser | null> {
  const session = getSession();
  const token = getSecret(TOKEN_KEY) ?? "";
  if (!session && !token) return null;
  try {
    const res = await fetch(`${getEndpoint()}/auth/me`, {
      headers: { authorization: `Bearer ${session || token}` },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.user ?? { login: "właściciel (token admina)", role: data.role, provider: "admin" };
  } catch {
    return null;
  }
}

export function Login({ onDone }: { onDone: () => void }) {
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [endpoint, setEndpoint] = useState(getEndpoint());
  const [adminToken, setAdminToken] = useState("");
  const pollTimer = useRef<number | null>(null);

  useEffect(() => {
    fetch(`${getEndpoint()}/auth/providers`)
      .then((r) => r.json())
      .then((d) => setProviders(d.providers ?? []))
      .catch(() => setProviders([]));
    return () => { if (pollTimer.current) window.clearInterval(pollTimer.current); };
  }, []);

  async function startLogin(provider: string) {
    setBusy(true);
    setStatus("Otwieram logowanie w przeglądarce…");
    try {
      const { verifier, challenge } = await pkce();
      const res = await fetch(`${getEndpoint()}/auth/start`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider, code_challenge: challenge }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.login_url) throw new Error(data?.error ?? `HTTP ${res.status}`);
      window.open(data.login_url, "_system");
      setStatus("Zaloguj się w przeglądarce, potem wróć tutaj — aplikacja sama dokończy logowanie.");
      const deadline = Date.now() + 10 * 60 * 1000;
      pollTimer.current = window.setInterval(async () => {
        if (Date.now() > deadline) {
          if (pollTimer.current) window.clearInterval(pollTimer.current);
          setBusy(false);
          setStatus("Logowanie wygasło. Spróbuj ponownie.");
          return;
        }
        try {
          const poll = await fetch(`${getEndpoint()}/auth/poll`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ poll_id: data.poll_id, code_verifier: verifier }),
          });
          const result = await poll.json().catch(() => null);
          if (result?.status === "done" && result.session_token) {
            if (pollTimer.current) window.clearInterval(pollTimer.current);
            durableSet(SESSION_KEY, result.session_token);
            durableSet(USER_KEY, JSON.stringify(result.user ?? {}));
            setStatus(`Zalogowano: ${result.user?.login ?? ""}`);
            setTimeout(onDone, 400);
          } else if (result?.status === "expired") {
            if (pollTimer.current) window.clearInterval(pollTimer.current);
            setBusy(false);
            setStatus("Logowanie wygasło. Spróbuj ponownie.");
          }
        } catch { /* keep polling */ }
      }, 2000);
    } catch (e) {
      setBusy(false);
      setStatus(`Nie udało się rozpocząć logowania: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function adminLogin() {
    const clean = endpoint.trim().replace(/\/+$/, "");
    setStatus("Sprawdzam backend…");
    try {
      const res = await fetch(`${clean}/auth/me`, {
        headers: adminToken ? { authorization: `Bearer ${adminToken}` } : {},
      });
      if (!res.ok) { setStatus(`Backend odrzucił token (HTTP ${res.status}).`); return; }
      durableSet(ENDPOINT_KEY, clean);
      if (adminToken) durableSet(TOKEN_KEY, adminToken);
      onDone();
    } catch (e) {
      setStatus(`Brak połączenia: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const btn: React.CSSProperties = {
    width: "100%", padding: 16, borderRadius: 16, border: "1px solid #2a2a55",
    background: "#171736", color: "#f4f4ff", fontSize: 17, fontWeight: 800, marginTop: 12,
  };
  const input: React.CSSProperties = {
    display: "block", width: "100%", marginTop: 8, padding: 14, borderRadius: 14,
    border: "1px solid #2a2a55", background: "#171736", color: "#f4f4ff",
    fontSize: 16, boxSizing: "border-box",
  };

  return (
    <div style={{
      minHeight: "100dvh", background: "#05051f", color: "#f4f4ff",
      padding: "calc(env(safe-area-inset-top, 0px) + 48px) 20px 24px",
      fontFamily: "system-ui, sans-serif",
    }}>
      <h1 style={{ fontSize: 28, margin: "0 0 8px" }}>OSA Proof</h1>
      <p style={{ color: "#9a9ac0", lineHeight: 1.5 }}>
        Zaloguj się kontem social. Bez kluczy i tokenów — sesja zostaje
        w aplikacji, backend pilnuje ról i dowodów.
      </p>
      {providers === null && <p style={{ color: "#9a9ac0" }}>Sprawdzam backend…</p>}
      {providers !== null && providers.length === 0 && (
        <p style={{ color: "#ffb4b4", lineHeight: 1.5 }}>
          Backend nie ma jeszcze skonfigurowanego logowania social
          (brak kluczy OAuth w env serwera). Użyj trybu awaryjnego poniżej
          albo dokończ rejestrację aplikacji OAuth wg README.
        </p>
      )}
      {(providers ?? []).map((p) => (
        <button key={p.id} style={btn} disabled={busy} onClick={() => void startLogin(p.id)}>
          Zaloguj przez {p.label}
        </button>
      ))}
      {status && <p style={{ marginTop: 16, color: "#9a9ac0", lineHeight: 1.5 }}>{status}</p>}
      <button
        onClick={() => setShowAdvanced((v) => !v)}
        style={{ marginTop: 28, background: "none", border: 0, color: "#6f6fa8", fontSize: 14 }}
      >
        {showAdvanced ? "Ukryj ustawienia zaawansowane" : "Ustawienia zaawansowane (adres backendu / token admina)"}
      </button>
      {showAdvanced && (
        <div>
          <label style={{ display: "block", marginTop: 16, fontWeight: 700 }}>
            Adres backendu
            <input value={endpoint} onChange={(e) => setEndpoint(e.target.value)}
              autoCapitalize="none" autoCorrect="off" style={input} />
          </label>
          <label style={{ display: "block", marginTop: 16, fontWeight: 700 }}>
            Token admina (awaryjnie)
            <input value={adminToken} onChange={(e) => setAdminToken(e.target.value)}
              type="password" autoCapitalize="none" autoCorrect="off" style={input} />
          </label>
          <button style={{ ...btn, background: "var(--accent)", border: 0 }} onClick={() => void adminLogin()}>
            Wejdź tokenem admina
          </button>
        </div>
      )}
    </div>
  );
}
