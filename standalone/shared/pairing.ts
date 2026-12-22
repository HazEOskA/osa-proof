// Parowanie QR: wspólny format kodu QR między komputerem a telefonem.
//
// W kodzie QR NIGDY nie ma tokenu. Jest tylko:
//   m — adres bazy na komputerze (endpoint MCP, https),
//   c — adres, pod który telefon zgłasza się po połączenie (claim),
//   k — jednorazowy kod ważny 10 minut,
//   e — termin ważności (sekundy od epoki),
//   n — nazwa komputera pokazywana człowiekowi.
// Token leci dopiero po zeskanowaniu, zaszyfrowany kluczem RSA telefonu
// (RSA-OAEP-256, jak dotychczasowa synchronizacja) — patrz
// server/pairing.ts (komputer) i akcja pairMcpFromQr (telefon).

export type PairingPayload = {
  v: 1;
  /** Adres bazy (endpoint MCP) na komputerze. */
  mcpUrl: string;
  /** Adres zgłoszenia parowania na komputerze. */
  claimUrl: string;
  /** Jednorazowy kod parowania, np. AB3D-EF7H. */
  code: string;
  /** Termin ważności, ms od epoki. */
  expiresAtMs: number;
  /** Nazwa komputera dla człowieka (opcjonalna). */
  name: string;
};

function b64urlEncode(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(raw: string): string {
  const b64 = raw.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

/** Link, który trafia do kodu QR. Skan aparatem telefonu otwiera aplikację. */
export function buildPairingLink(p: PairingPayload): string {
  const compact: Record<string, unknown> = {
    v: 1,
    m: p.mcpUrl,
    c: p.claimUrl,
    k: p.code,
    e: Math.floor(p.expiresAtMs / 1000),
  };
  if (p.name) compact.n = p.name.slice(0, 60);
  return `osaproof://pair?d=${b64urlEncode(JSON.stringify(compact))}`;
}

function payloadFromObject(o: Record<string, unknown>): PairingPayload {
  const mcpUrl = typeof o.m === "string" ? o.m : typeof o.mcpUrl === "string" ? o.mcpUrl : "";
  const claimUrl =
    typeof o.c === "string" ? o.c : typeof o.claimUrl === "string" ? o.claimUrl : "";
  const code = typeof o.k === "string" ? o.k : typeof o.code === "string" ? o.code : "";
  const expRaw = typeof o.e === "number" ? o.e : typeof o.expiresAtMs === "number" ? o.expiresAtMs / 1000 : 0;
  const name = typeof o.n === "string" ? o.n : typeof o.name === "string" ? o.name : "";
  if (!mcpUrl || !claimUrl || !code) {
    throw new Error("To nie jest kod parowania OSA Proof. Zeskanuj kod z ekranu komputera.");
  }
  return { v: 1, mcpUrl, claimUrl, code, expiresAtMs: expRaw * 1000, name };
}

/**
 * Czyta zeskanowany/wklejony tekst: link osaproof://pair?d=…, link https
 * z parametrem d albo sam JSON. Rzuca błędem prostym polskim.
 */
export function parsePairingText(raw: string): PairingPayload {
  const text = raw.trim();
  if (!text) throw new Error("Pusty kod. Zeskanuj kod QR z ekranu komputera.");
  try {
    if (text.startsWith("{")) {
      return payloadFromObject(JSON.parse(text) as Record<string, unknown>);
    }
    const url = new URL(text);
    const d = url.searchParams.get("d");
    if (!d) throw new Error("brak d");
    return payloadFromObject(JSON.parse(b64urlDecode(d)) as Record<string, unknown>);
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("To nie jest kod parowania")) throw e;
    throw new Error("Nie rozpoznaję tego kodu. Zeskanuj kod QR z ekranu komputera albo wklej cały link.");
  }
}

export function pairingExpired(p: PairingPayload, nowMs = Date.now()): boolean {
  return p.expiresAtMs > 0 && p.expiresAtMs <= nowMs;
}

/** Krótka nazwa hosta do pokazania człowiekowi, np. „osa.tail1234.ts.net”. */
export function pairingHostLabel(p: PairingPayload): string {
  if (p.name) return p.name;
  try {
    return new URL(p.mcpUrl).hostname;
  } catch {
    return "komputer";
  }
}
