// Strona parowania na komputerze z bazą — jeden proces, zero bazy danych.
//
//   OSA_PAIR_MCP_URL=https://twoj-komputer.tailXXXX.ts.net/mcp \
//   OSA_PAIR_TOKEN=<token bazy> \
//   OSA_PAIR_PUBLIC_URL=https://twoj-komputer.tailXXXX.ts.net \
//   bun scripts/pair-computer.ts
//
// Potem otwórz http://127.0.0.1:8790/pair na tym komputerze,
// kliknij „Pokaż kod QR” i zeskanuj kod telefonem. Tokenu nie ma
// w kodzie QR; telefon dostaje go zaszyfrowanego własnym kluczem RSA.
// Telefon musi dotrzeć do OSA_PAIR_PUBLIC_URL (np. Tailscale Funnel
// wystawiający ten port) i do OSA_PAIR_MCP_URL.
import { handlePairRequest, pairingConfigFromEnv } from "../server/pairing";

const config = pairingConfigFromEnv(process.env);
const port = Number(process.env.OSA_PAIR_PORT ?? 8790);
const host = process.env.OSA_PAIR_HOST ?? "127.0.0.1";

if (!config.mcpUrl || !config.token) {
  console.error(
    "Brakuje ustawień. Ustaw OSA_PAIR_MCP_URL (adres bazy) i OSA_PAIR_TOKEN (token bazy) w env i uruchom jeszcze raz.",
  );
  process.exit(1);
}

const server = Bun.serve({
  port,
  hostname: host,
  async fetch(req, srv) {
    const ip = srv.requestIP(req)?.address ?? "";
    const isLocal = ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1";
    const res = await handlePairRequest(req, { isLocal, config });
    return res ?? new Response("Otwórz /pair na tym komputerze.", { status: 404 });
  },
});

console.log(`1. Otwórz na tym komputerze: http://127.0.0.1:${server.port}/pair`);
console.log("2. Kliknij „Pokaż kod QR” i zeskanuj kod telefonem.");
console.log("3. Gotowe — połączone. Ctrl+C zamyka stronę parowania.");
if (!config.publicUrl) {
  console.log(
    "Uwaga: ustaw OSA_PAIR_PUBLIC_URL na publiczny adres tego komputera (np. Tailscale Funnel), inaczej telefon nie dotrze po połączenie.",
  );
}
