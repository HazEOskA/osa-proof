// Solana Devnet RPC — transport.
//
// Diagnoza 23.12.2026 (screen Anchory, „Failed to fetch”): publiczne RPC
// https://api.devnet.solana.com zwraca 403 Forbidden dla żądań z Origin
// https://localhost / http://localhost / capacitor://localhost, czyli
// dokładnie originu WebView apki Capacitor (androidScheme: https).
// Bez originu i z obcym originem zwraca 200. Embedded backend działa
// w WebView, więc zwykły fetch zawsze dostawał 403 i apka błędnie
// pokazywała NOT FUNDED, mimo że portfel miał 10 SOL.
//
// Naprawa: transport jest wstrzykiwany. W APK embedded runtime rejestruje
// natywny CapacitorHttp (@capacitor/core) — żądanie idzie z warstwy
// natywnej Androida, bez originu WebView i bez CORS. Na serwerze Node
// (backend zdalny, testy) zostaje zwykły fetch, który originu nie wysyła.
// Żadnych kluczy API, budżet 0. RPC padnie = błąd z przyczyną, nigdy PASS.

export const DEVNET_RPC = "https://api.devnet.solana.com";

/** Minimalny kontrakt transportu: POST JSON -> status HTTP + sparsowane body. */
export type RpcTransport = (
  url: string,
  payload: unknown,
  timeoutMs: number,
  headers?: Record<string, string>,
) => Promise<{ status: number; body: unknown }>;

let transportOverride: RpcTransport | null = null;

/** Embedded runtime w APK wstrzykuje tu CapacitorHttp; null = powrót do fetch. */
export function setRpcTransport(transport: RpcTransport | null): void {
  transportOverride = transport;
}

export function rpcTransportKind(): "native" | "fetch" {
  return transportOverride ? "native" : "fetch";
}

async function fetchTransport(
  url: string,
  payload: unknown,
  timeoutMs: number,
  headers?: Record<string, string>,
): Promise<{ status: number; body: unknown }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof payload === "string" ? payload : JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text().catch(() => "");
  let body: unknown = text;
  try { body = JSON.parse(text) as unknown; } catch { /* surowe body tekstowe */ }
  return { status: res.status, body };
}

/**
 * POST JSON przez ten sam transport co RPC (v19: webhooki pluginów).
 * W APK natywny CapacitorHttp omija CORS/origin WebView, który zabijał
 * dostawy gołym „Failed to fetch”; na Node/dev zwykły fetch.
 */
export async function postJson(
  url: string,
  payload: unknown,
  timeoutMs = 10_000,
  headers?: Record<string, string>,
): Promise<{ status: number; text: string }> {
  const transport = transportOverride ?? fetchTransport;
  const { status, body } = await transport(url, payload, timeoutMs, headers);
  const text = typeof body === "string" ? body : JSON.stringify(body ?? "");
  return { status, text };
}

/**
 * POST tekstowy przez ten sam transport (v23: kanał ntfy powiadomień).
 * Wcześniej powiadomienia szły gołym fetch z WebView i padały na CORS
 * „Failed to fetch”, mimo że pluginy naprawiono w v19.
 */
export async function postText(
  url: string,
  text: string,
  timeoutMs = 10_000,
  headers?: Record<string, string>,
): Promise<{ status: number; text: string }> {
  const transport = transportOverride ?? fetchTransport;
  const { status, body } = await transport(url, text, timeoutMs, {
    "Content-Type": "text/plain; charset=utf-8",
    ...headers,
  });
  return { status, text: typeof body === "string" ? body : JSON.stringify(body ?? "") };
}

/** Jedno wywołanie JSON-RPC Devnetu przez aktywny transport. */
export async function solanaRpc(
  method: string,
  params: unknown[] = [],
  timeoutMs = 20000,
): Promise<unknown> {
  const transport = transportOverride ?? fetchTransport;
  const { status, body } = await transport(
    DEVNET_RPC,
    { jsonrpc: "2.0", id: 1, method, params },
    timeoutMs,
  );
  const parsed = (body ?? {}) as {
    result?: unknown;
    error?: { code?: number; message?: string };
  };
  if (parsed.error) {
    throw new Error(parsed.error.message ?? `Devnet RPC error (${method})`);
  }
  if (status < 200 || status >= 300) {
    throw new Error(`Devnet RPC HTTP ${status} (${method})`);
  }
  return parsed.result;
}

/**
 * Uczciwa klasyfikacja portfela: NOT FUNDED wyłącznie po udanym odczycie
 * salda poniżej minimum. Błąd RPC to UNKNOWN, nigdy NOT FUNDED.
 */
export function walletFundingState(
  ok: boolean,
  balanceLamports: number | null,
  minLamports: number,
): "FUNDED" | "NOT_FUNDED" | "UNKNOWN" {
  if (!ok || balanceLamports === null) return "UNKNOWN";
  return balanceLamports >= minLamports ? "FUNDED" : "NOT_FUNDED";
}
