// Test parowania QR end-to-end na mocku komputera z bazą.
// Uruchom: bun scripts/test-pair-qr.ts
//
// Mock komputera = prawdziwy handler server/pairing.ts (strona,
// start, claim z szyfrowaniem RSA) + mock bazy MCP (initialize +
// tools/list, wymaga tokenu testowego). Telefon = akcja
// pairMcpFromQr na wbudowanym backendzie (sql.js), jak w APK.
// Token testowy nie może pojawić się w linku QR ani w odpowiedzi claim.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";
import { handlePairRequest, resetPendingPairingForTests } from "../server/pairing";
import { parsePairingText } from "../shared/pairing";

const TEST_TOKEN = "test-token-qr-0123456789abcdef";
let pass = 0;
let fail = 0;
async function check(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    pass++;
    console.log(`PASS ${name}`);
  } catch (e) {
    fail++;
    console.log(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}
function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

// --- mock komputera: /pair* z prawdziwego handlera + baza MCP /mcp
let mcpAuthSeen = "";
const computer = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(req) {
    const url = new URL(req.url);
    const config = {
      mcpUrl: `http://127.0.0.1:${computer.port}/mcp`,
      token: TEST_TOKEN,
      publicUrl: `http://127.0.0.1:${computer.port}`,
      name: "Komputer testowy",
    };
    const pairRes = await handlePairRequest(req, { isLocal: true, config });
    if (pairRes) return pairRes;
    if (url.pathname === "/mcp" && req.method === "POST") {
      mcpAuthSeen = req.headers.get("authorization") ?? "";
      if (mcpAuthSeen !== `Bearer ${TEST_TOKEN}`) {
        return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
      }
      const body = (await req.json()) as { id?: number; method?: string };
      if (body.method === "initialize") {
        return Response.json({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            protocolVersion: "2025-03-26",
            serverInfo: { name: "NeurOSA test", version: "0.0.1" },
            capabilities: {},
          },
        });
      }
      if (body.method === "tools/list") {
        return Response.json({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            tools: [
              { name: "remember", description: "zapamiętaj", inputSchema: { type: "object" } },
              { name: "recall", description: "przypomnij", inputSchema: { type: "object" } },
            ],
          },
        });
      }
      return new Response(null, { status: 202 });
    }
    return new Response("not found", { status: 404 });
  },
});
const base = `http://127.0.0.1:${computer.port}`;

// --- telefon: wbudowany backend jak w APK
const SQL = await initSqlJs();
const sqlite = new SQL.Database();
sqlite.exec("PRAGMA foreign_keys=ON;");
for (const file of readdirSync(join(import.meta.dir, "..", "drizzle"))
  .filter((f) => f.endsWith(".sql"))
  .sort()) {
  const sql = readFileSync(join(import.meta.dir, "..", "drizzle", file), "utf8");
  for (const stmt of sql.split("--> statement-breakpoint")) {
    const trimmed = stmt.trim();
    if (trimmed) sqlite.exec(trimmed);
  }
}
const db = drizzle(sqlite, { schema });
const ctx: any = {
  db: () => db,
  viewer: { isOwner: true, id: "owner" },
  invalidateQueries() {},
  async executePrivileged() {
    throw new Error("GATED");
  },
  inference: {
    async complete() {
      throw new Error("GATED");
    },
  },
  tool: {
    async generate_media() {
      throw new Error("GATED");
    },
  },
  blobs: {
    async put() {},
    async getUrl() {
      return "";
    },
    async delete() {},
  },
};
async function call(action: string, args: unknown = {}) {
  const def = (Actions as Record<string, any>)[action];
  const parsedArgs = def.request.parse(args);
  const result = await def.handler(ctx, parsedArgs);
  const parsed = def.response.safeParse(result);
  assert(parsed.success, `response schema mismatch ${action}`);
  return parsed.data;
}

async function startOnComputer() {
  const res = await fetch(`${base}/pair/start`, { method: "POST" });
  assert(res.ok, `start HTTP ${res.status}`);
  return (await res.json()) as { code: string; link: string; qrSvg: string; expiresAt: string };
}

await check("strona komputera: 3 kroki prostym polskim", async () => {
  const res = await fetch(`${base}/pair`);
  const html = await res.text();
  assert(res.ok, `HTTP ${res.status}`);
  for (const s of ["1. Otwórz to na komputerze", "2. Zeskanuj kod QR telefonem", "3. Gotowe — połączone"]) {
    assert(html.includes(s), `brak kroku: ${s}`);
  }
  assert(!html.includes(TEST_TOKEN), "token na stronie parowania!");
});

let firstLink = "";
await check("kod QR: link bez tokenu, SVG wygenerowany, payload czytelny", async () => {
  resetPendingPairingForTests();
  const started = await startOnComputer();
  firstLink = started.link;
  assert(started.link.startsWith("osaproof://pair?d="), started.link);
  assert(!started.link.includes(TEST_TOKEN), "token w linku QR!");
  assert(started.qrSvg.startsWith("<svg"), "brak SVG kodu QR");
  assert(started.qrSvg.length > 500, "podejrzanie mały SVG");
  const payload = parsePairingText(started.link);
  assert(payload.code === started.code, "kod z payloadu != kod ze startu");
  assert(payload.mcpUrl === `${base}/mcp`, payload.mcpUrl);
  assert(payload.claimUrl === `${base}/pair/claim`, payload.claimUrl);
  assert(payload.expiresAtMs > Date.now(), "payload już wygasł");
});

await check("parowanie QR end-to-end: skan -> połączone, baza sprawdzona", async () => {
  const payload = parsePairingText(firstLink);
  const r = await call("pairMcpFromQr", {
    mcpUrl: payload.mcpUrl,
    claimUrl: payload.claimUrl,
    pairingCode: payload.code,
    gateApproved: true,
  });
  assert(r.ok === true, `ok=false detail=${r.detail}`);
  assert(r.status === "working", r.status);
  assert(r.tools.length === 2, `narzędzi ${r.tools.length}`);
  assert(r.mcp.url === `${base}/mcp`, `zapisany adres ${r.mcp.url}`);
  assert(r.mcp.tokenSet === true, "token niezapisany");
  assert(!JSON.stringify(r).includes(TEST_TOKEN), "token wrócił do klienta!");
  assert(mcpAuthSeen === `Bearer ${TEST_TOKEN}`, "baza nie widziała tokenu z parowania");
  const statusRes = await fetch(`${base}/pair/status`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: payload.code }),
  });
  const status = (await statusRes.json()) as { claimed: boolean };
  assert(status.claimed === true, "komputer nie widzi połączenia telefonu");
});

await check("ten sam kod QR drugi raz: odrzucony, stare połączenie bez zmian", async () => {
  const payload = parsePairingText(firstLink);
  let message = "";
  try {
    await call("pairMcpFromQr", {
      mcpUrl: payload.mcpUrl,
      claimUrl: payload.claimUrl,
      pairingCode: payload.code,
      gateApproved: true,
    });
  } catch (e) {
    message = e instanceof Error ? e.message : String(e);
  }
  assert(/wygasł|użyty|nowy kod QR/.test(message), `komunikat: ${message}`);
  const state = await call("getState");
  assert(state.mcp.status === "working", `status po odrzuceniu: ${state.mcp.status}`);
  assert(state.mcp.url === `${base}/mcp`, "adres bazy podmieniony przy porażce");
});

await check("zły kod: odrzucony prostym komunikatem, bez tokenu w odpowiedzi", async () => {
  resetPendingPairingForTests();
  const started = await startOnComputer();
  const payload = parsePairingText(started.link);
  let message = "";
  try {
    await call("pairMcpFromQr", {
      mcpUrl: payload.mcpUrl,
      claimUrl: payload.claimUrl,
      pairingCode: "ZZZZ-ZZZZ",
      gateApproved: true,
    });
  } catch (e) {
    message = e instanceof Error ? e.message : String(e);
  }
  assert(/nie pasuje|zeskanuj/.test(message), `komunikat: ${message}`);
  assert(!message.includes(TEST_TOKEN), "token w komunikacie błędu!");
});

await check("claim bez kodu z ekranu: brak szyfrogramu", async () => {
  const res = await fetch(`${base}/pair/claim`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: "AAAA-AAAA", publicKeyPem: "-----BEGIN PUBLIC KEY-----\nx\n-----END PUBLIC KEY-----" }),
  });
  const text = await res.text();
  assert(!res.ok, `claim HTTP ${res.status}`);
  assert(!text.includes(TEST_TOKEN), "token w odpowiedzi claim!");
  assert(!text.includes("encryptedToken"), "szyfrogram mimo złego kodu");
});


// --- regresje luk wykrytych na żywo 23.12.2026 (skrypt PC + docs).
// Bez Windows/Dockera sprawdzamy kontrakt statycznie: nazwy, fallback
// i komunikaty muszą istnieć w skrypcie i README, inaczej flow na
// klik znowu padnie u świeżego użytkownika.
const ps1 = readFileSync(join(import.meta.dir, "Start-OSAProof.ps1"), "utf8");
const readmePc = readFileSync(join(import.meta.dir, "README-PC.md"), "utf8");

await check("luka 1: skrypt zna token MCP_HTTP_TOKEN (env i kontener)", async () => {
  const hits = ps1.split("MCP_HTTP_TOKEN").length - 1;
  assert(hits >= 2, `MCP_HTTP_TOKEN występuje ${hits}x, oczekiwano env + docker inspect`);
});

await check("luka 2: /pair/start ma fallback docker exec wewnątrz kontenera", async () => {
  assert(ps1.includes("docker exec osa-proof-backend bun -e"), "brak fallbacku docker exec");
  assert(ps1.includes("/pair/start"), "brak wywołania /pair/start");
});

await check("luka 3: adres zgłoszenia https przez Tailscale Serve", async () => {
  assert(ps1.includes("tailscale serve --bg --https=8443"), "brak auto-Serve https");
  assert(ps1.includes("OSA_PAIR_PUBLIC_URL"), "brak override OSA_PAIR_PUBLIC_URL");
  assert(readmePc.includes("musi być https"), "README nie mówi o wymogu https");
});

await check("luka 4: CORS originu aplikacji udokumentowany i diagnozowany", async () => {
  for (const origin of ["https://localhost", "http://localhost", "capacitor://localhost"]) {
    assert(readmePc.includes(origin), `README bez originu ${origin}`);
  }
  assert(readmePc.includes("MCP_HTTP_ALLOWED_ORIGINS"), "README bez MCP_HTTP_ALLOWED_ORIGINS");
  assert(ps1.includes("Test-BridgeCors"), "skrypt bez diagnostyki preflight CORS");
});

console.log(`\npair-qr test: ${pass} PASS, ${fail} FAIL`);
computer.stop(true);
process.exit(fail ? 1 : 0);
