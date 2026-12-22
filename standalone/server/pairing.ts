// Strona parowania na komputerze: „1. Otwórz to na komputerze,
// 2. Zeskanuj kod QR telefonem, 3. Gotowe — połączone”.
//
// Komputer pokazuje kod QR z adresem bazy i jednorazowym kodem
// (ważnym 10 minut). Tokenu w QR NIE MA. Telefon po zeskanowaniu
// zgłasza się na /pair/claim z własnym kluczem publicznym RSA;
// komputer szyfruje nim token bazy i odsyła sam szyfrogram.
// Kod jest jednorazowy: po użyciu albo 5 błędnych próbach znika.
//
// Konfiguracja (env komputera z bazą):
//   OSA_PAIR_MCP_URL     adres bazy osiągalny z telefonu, np.
//                        https://twoj-komputer.tailXXXX.ts.net/mcp
//                        (fallback: OSA_MCP_URL)
//   OSA_PAIR_TOKEN       token bazy (fallback: OSA_MCP_TOKEN) —
//                        wyłącznie env, nigdy w QR/czacie/logach
//   OSA_PAIR_PUBLIC_URL  publiczny adres tego komputera, np.
//                        https://twoj-komputer.tailXXXX.ts.net
//                        (telefon musi tu dotrzeć; bez tego bierzemy
//                        adres z żądania strony — z localhost telefon
//                        nie dotrze i strona o tym uprzedza)
//   OSA_PAIR_NAME        nazwa komputera pokazywana na telefonie
//
// Strona i start parowania działają tylko z tego komputera
// (localhost). Zgłoszenie telefonu (/pair/claim) działa z sieci,
// ale wymaga jednorazowego kodu z ekranu.
import { buildPairingLink, type PairingPayload } from "../shared/pairing";

// qrcode: rdzeń + renderer SVG (bez fs/png), typy deklarujemy lokalnie.
// @ts-expect-error brak typów dla wewnętrznych modułów qrcode
import { create as qrCreate } from "qrcode/lib/core/qrcode.js";
// @ts-expect-error brak typów dla wewnętrznych modułów qrcode
import { render as qrRenderSvg } from "qrcode/lib/renderer/svg-tag.js";

export type PairingConfig = {
  mcpUrl: string;
  token: string;
  publicUrl: string;
  name: string;
};

export function pairingConfigFromEnv(env: Record<string, string | undefined>): PairingConfig {
  return {
    mcpUrl: (env.OSA_PAIR_MCP_URL ?? env.OSA_MCP_URL ?? "").trim(),
    token: (env.OSA_PAIR_TOKEN ?? env.OSA_MCP_TOKEN ?? "").trim(),
    publicUrl: (env.OSA_PAIR_PUBLIC_URL ?? "").trim().replace(/\/+$/, ""),
    name: (env.OSA_PAIR_NAME ?? "").trim(),
  };
}

type PendingPairing = {
  codeHash: string;
  expiresAtMs: number;
  attempts: number;
  claimedAtMs: number | null;
};

let pending: PendingPairing | null = null;

const CORS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...CORS },
  });
}

function sha256Hex(text: string): Promise<string> {
  return crypto.subtle
    .digest("SHA-256", new TextEncoder().encode(text))
    .then((buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join(""));
}

function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function newPairingCode(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const raw = [...bytes].map((b) => alphabet[b % alphabet.length] ?? "A").join("");
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

function pemDecode(pem: string): Uint8Array {
  const bin = atob(pem.replace(/-----BEGIN [^-]+-----/, "").replace(/-----END [^-]+-----/, "").replace(/\s/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64encode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function pairingQrSvg(link: string): string {
  const qr = qrCreate(link, { errorCorrectionLevel: "M" });
  return qrRenderSvg(qr, { margin: 2 }) as string;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function pairPage(config: PairingConfig): string {
  const configured = Boolean(config.mcpUrl && config.token);
  const setup = configured
    ? `<p class="ok">Baza gotowa do połączenia${config.name ? `: <b>${escapeHtml(config.name)}</b>` : ""}.</p>`
    : `<p class="warn">Komputer nie jest jeszcze przygotowany. Ustaw na nim
       <code>OSA_PAIR_MCP_URL</code> (adres bazy) i <code>OSA_PAIR_TOKEN</code>
       (token bazy) i uruchom jeszcze raz. Tokenu nie wpisuj tutaj ani w czacie.</p>`;
  const publicWarn = config.publicUrl
    ? ""
    : `<p class="warn">Uwaga: nie ustawiono <code>OSA_PAIR_PUBLIC_URL</code> — telefon
       musi dotrzeć do tego komputera po sieci (np. przez Tailscale Funnel).
       Jeśli kod QR nie zadziała, ustaw ten adres i pokaż nowy kod.</p>`;
  return `<!doctype html>
<html lang="pl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Połącz telefon z bazą — OSA Proof</title>
<style>
  body{font-family:system-ui,sans-serif;background:#0b0b1e;color:#f4f4ff;margin:0;padding:32px 16px}
  main{max-width:560px;margin:0 auto}
  h1{font-size:28px} .step{background:#171736;border:1px solid #2a2a55;border-radius:20px;padding:18px 20px;margin:14px 0}
  .step b{font-size:18px} p{line-height:1.5;color:#c9c9e8}
  button{background:#7c5cff;color:#fff;border:0;border-radius:999px;padding:16px 28px;font-size:18px;font-weight:800;cursor:pointer;width:100%}
  button:disabled{opacity:.4} #qr{background:#fff;border-radius:20px;padding:16px;margin:16px auto;max-width:340px;display:none}
  #qr svg{width:100%;height:auto;display:block}
  .code{font-size:30px;font-weight:900;letter-spacing:4px;text-align:center}
  .ok{color:#34d399}.warn{color:#fbbf24} code{background:#23234d;padding:2px 6px;border-radius:6px}
  #status{font-size:18px;font-weight:800;text-align:center;min-height:28px}
</style></head><body><main>
<h1>Połącz telefon z bazą na tym komputerze</h1>
<div class="step"><b>1. Otwórz to na komputerze</b>
<p>Ta strona już jest otwarta — krok 1 za Tobą. ${setup}${publicWarn}</p></div>
<div class="step"><b>2. Zeskanuj kod QR telefonem</b>
<p>Kliknij przycisk, potem skieruj aparat telefonu na kod. Albo w aplikacji
OSA Proof wybierz „Połącz z komputerem” i zeskanuj kod tam. Kod działa 10 minut
i tylko raz. Tokenu w kodzie QR nie ma.</p>
<button id="start" ${configured ? "" : "disabled"}>Pokaż kod QR</button>
<div id="qr"></div><p class="code" id="code"></p><p id="until" style="text-align:center"></p></div>
<div class="step"><b>3. Gotowe — połączone</b>
<p id="status">Czekam na telefon…</p></div>
<script>
let code = "";
document.getElementById("start").onclick = async () => {
  const btn = document.getElementById("start");
  btn.disabled = true; btn.textContent = "Przygotowuję kod…";
  try {
    const r = await fetch("/pair/start", {method:"POST"});
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || "Coś padło.");
    code = d.code;
    document.getElementById("qr").innerHTML = d.qrSvg;
    document.getElementById("qr").style.display = "block";
    document.getElementById("code").textContent = d.code;
    document.getElementById("until").textContent =
      "Kod ważny do " + new Date(d.expiresAt).toLocaleTimeString("pl-PL") +
      ". Nie działa? Pokaż nowy kod.";
    btn.disabled = false; btn.textContent = "Pokaż nowy kod QR";
    poll();
  } catch (e) {
    document.getElementById("status").textContent = e.message;
    btn.disabled = false; btn.textContent = "Pokaż kod QR";
  }
};
async function poll() {
  if (!code) return;
  try {
    const r = await fetch("/pair/status", {method:"POST",
      headers:{"content-type":"application/json"}, body: JSON.stringify({code})});
    const d = await r.json();
    if (d.claimed) {
      document.getElementById("status").textContent =
        "Gotowe — telefon połączony. Możesz zamknąć tę stronę.";
      document.getElementById("status").className = "ok";
      code = ""; return;
    }
    if (d.expired) {
      document.getElementById("status").textContent =
        "Kod wygasł. Pokaż nowy kod QR i zeskanuj jeszcze raz.";
      code = ""; return;
    }
  } catch {}
  setTimeout(poll, 2000);
}
</script></main></body></html>`;
}

async function startPairing(req: Request, config: PairingConfig): Promise<Response> {
  if (!config.mcpUrl || !config.token) {
    return json(
      { error: "Komputer nie jest przygotowany: ustaw OSA_PAIR_MCP_URL i OSA_PAIR_TOKEN." },
      503,
    );
  }
  let mcp: URL;
  try {
    mcp = new URL(config.mcpUrl);
  } catch {
    return json({ error: "Adres bazy (OSA_PAIR_MCP_URL) jest niepoprawny." }, 503);
  }
  if (mcp.protocol !== "https:" && mcp.hostname !== "localhost" && mcp.hostname !== "127.0.0.1") {
    return json(
      { error: "Adres bazy musi zaczynać się od https://, żeby telefon mógł się bezpiecznie połączyć." },
      503,
    );
  }
  const base = config.publicUrl || new URL(req.url).origin;
  const code = newPairingCode();
  const expiresAtMs = Date.now() + 10 * 60_000;
  pending = {
    codeHash: await sha256Hex(normalizeCode(code)),
    expiresAtMs,
    attempts: 0,
    claimedAtMs: null,
  };
  const payload: PairingPayload = {
    v: 1,
    mcpUrl: config.mcpUrl,
    claimUrl: `${base}/pair/claim`,
    code,
    expiresAtMs,
    name: config.name,
  };
  const link = buildPairingLink(payload);
  return json({
    code,
    expiresAt: new Date(expiresAtMs).toISOString(),
    link,
    qrSvg: pairingQrSvg(link),
  });
}

async function claimPairing(req: Request, config: PairingConfig): Promise<Response> {
  let body: { code?: unknown; publicKeyPem?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return json({ error: "Niepoprawne zgłoszenie telefonu." }, 400);
  }
  const code = typeof body.code === "string" ? body.code : "";
  const publicKeyPem = typeof body.publicKeyPem === "string" ? body.publicKeyPem : "";
  if (!pending || pending.claimedAtMs || pending.expiresAtMs <= Date.now()) {
    pending = null;
    return json(
      { error: "Kod wygasł albo został już użyty. Pokaż nowy kod QR na komputerze." },
      410,
    );
  }
  if ((await sha256Hex(normalizeCode(code))) !== pending.codeHash) {
    pending.attempts += 1;
    if (pending.attempts >= 5) pending = null;
    return json({ error: "Kod nie pasuje. Zeskanuj kod QR jeszcze raz." }, 403);
  }
  if (!publicKeyPem.includes("BEGIN PUBLIC KEY")) {
    return json({ error: "Telefon nie przysłał klucza. Spróbuj jeszcze raz." }, 400);
  }
  // Kod zużywamy przed szyfrowaniem: jedna próba, zero powtórek.
  const current = pending;
  pending = { ...current, claimedAtMs: Date.now() };
  try {
    const publicKey = await crypto.subtle.importKey(
      "spki",
      pemDecode(publicKeyPem),
      { name: "RSA-OAEP", hash: "SHA-256" },
      false,
      ["encrypt"],
    );
    const ciphertext = await crypto.subtle.encrypt(
      { name: "RSA-OAEP" },
      publicKey,
      new TextEncoder().encode(config.token),
    );
    return json({
      ok: true,
      mcpUrl: config.mcpUrl,
      name: config.name,
      // Sam szyfrogram RSA-OAEP-256; odszyfruje go tylko telefon.
      encryptedToken: b64encode(new Uint8Array(ciphertext)),
    });
  } catch {
    pending = null;
    return json(
      { error: "Nie udało się przygotować połączenia. Pokaż nowy kod QR na komputerze." },
      400,
    );
  }
}

async function pairingStatus(req: Request): Promise<Response> {
  let body: { code?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return json({ error: "Niepoprawne zapytanie." }, 400);
  }
  const code = typeof body.code === "string" ? body.code : "";
  if (!pending || (await sha256Hex(normalizeCode(code))) !== pending.codeHash) {
    return json({ claimed: false, expired: true });
  }
  return json({
    claimed: Boolean(pending.claimedAtMs),
    expired: pending.expiresAtMs <= Date.now() && !pending.claimedAtMs,
  });
}

/**
 * Obsługa /pair* dla backendu standalone i skryptu pair-computer.
 * Zwraca null, gdy ścieżka nie należy do parowania.
 * `isLocal` = żądanie z tego samego komputera (strona i start).
 */
export async function handlePairRequest(
  req: Request,
  opts: { isLocal: boolean; config?: PairingConfig },
): Promise<Response | null> {
  const url = new URL(req.url);
  if (!url.pathname.startsWith("/pair")) return null;
  const config = opts.config ?? pairingConfigFromEnv(process.env);
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (url.pathname === "/pair" && req.method === "GET") {
    if (!opts.isLocal) {
      return new Response("Otwórz tę stronę na komputerze z bazą.", { status: 403 });
    }
    return new Response(pairPage(config), {
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
    });
  }
  if (url.pathname === "/pair/start" && req.method === "POST") {
    if (!opts.isLocal) {
      return json({ error: "Kod QR pokazuje się tylko na komputerze z bazą." }, 403);
    }
    return startPairing(req, config);
  }
  if (url.pathname === "/pair/status" && req.method === "POST") {
    if (!opts.isLocal) return json({ error: "Tylko na komputerze z bazą." }, 403);
    return pairingStatus(req);
  }
  if (url.pathname === "/pair/claim" && req.method === "POST") {
    return claimPairing(req, config);
  }
  return json({ error: "Nie ma takiej strony parowania." }, 404);
}

/** Tylko do testów: czyści oczekujące parowanie. */
export function resetPendingPairingForTests(): void {
  pending = null;
}
