// Test naprawy MCP v49: błąd DNS Tailscale (.ts.net) klasyfikowany
// po polsku z krokami, bez auto-retry i bez fallbacku IP.
// Stub globalnego fetch (transport MCP w APK = fetch WebView/Android).
// Dowodzi: FAIL z instrukcją PL + errorKind, mcp_url/token/tools bez
// zmian, DNS nie-ts.net / timeout / TLS osobno, 401 bez zmian,
// sukces po błędzie = WORKING i errorKind "".
// Uruchom: bun scripts/test-mcp-dns.ts
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions, mcpTransportErrorPl } from "../server/src/actions";
import * as schema from "../server/src/schema";

const SQL = await initSqlJs();
const sqlite = new SQL.Database();
sqlite.exec("PRAGMA foreign_keys=ON;");
for (const file of readdirSync(join(import.meta.dir, "..", "drizzle"))
  .filter((f) => f.endsWith(".sql")).sort()) {
  const sql = readFileSync(join(import.meta.dir, "..", "drizzle", file), "utf8");
  for (const stmt of sql.split("--> statement-breakpoint")) {
    if (stmt.trim()) sqlite.exec(stmt.trim());
  }
}
const db = drizzle(sqlite, { schema });
const ctx: any = {
  db: () => db,
  viewer: { isOwner: true, id: "owner" },
  invalidateQueries() {},
  async executePrivileged() { throw new Error("GATED"); },
  inference: { async complete() { throw new Error("GATED"); } },
  tool: { async generate_media() { throw new Error("GATED"); } },
  blobs: { async put() {}, async getUrl() { return ""; }, async delete() {} },
};
let pass = 0; let fail = 0;
async function check(name: string, fn: () => Promise<void>) {
  try { await fn(); pass++; console.log(`PASS ${name}`); }
  catch (e) { fail++; console.log(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
function assert(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }
async function call(action: string, args: unknown = {}) {
  const def = (Actions as Record<string, any>)[action];
  assert(def, `brak akcji ${action}`);
  const result = await def.handler(ctx, def.request.parse(args));
  const parsed = def.response.safeParse(result);
  assert(parsed.success, `schema mismatch ${action}`);
  return parsed.data;
}
const setting = (key: string) =>
  sqlite.exec(`SELECT value FROM settings WHERE key='${key}'`)[0]?.values[0]?.[0] as string | undefined;

const TOKEN = "test-token-mcp-dns-1234567890";
const TS_URL = "https://osa.example.ts.net:10000/mcp";
const realFetch = globalThis.fetch;
let fetchMode: "ok" | "dns" | "timeout" | "tls" | "401" = "ok";
let fetchCalls = 0;
globalThis.fetch = (async (_url: unknown, init?: { body?: string }) => {
  fetchCalls++;
  if (fetchMode === "dns")
    throw new Error("Unable to resolve host \"osa.example.ts.net\": No address associated with hostname");
  if (fetchMode === "timeout") {
    const e = new Error("The operation timed out");
    e.name = "TimeoutError";
    throw e;
  }
  if (fetchMode === "tls") throw new Error("SSL certificate problem: unable to get local issuer certificate");
  if (fetchMode === "401")
    return new Response(JSON.stringify({ error: "Bearer required" }), { status: 401 });
  const body = JSON.parse(init?.body ?? "{}") as { id?: number; method?: string };
  if (body.method === "initialize")
    return Response.json({ jsonrpc: "2.0", id: body.id, result: {
      protocolVersion: "2025-03-26",
      serverInfo: { name: "NeurOSA test", version: "0.0.1" }, capabilities: {},
    } });
  if (body.method === "tools/list")
    return Response.json({ jsonrpc: "2.0", id: body.id, result: { tools: [
      { name: "remember", description: "zapamiętaj", inputSchema: { type: "object" } },
      { name: "recall", description: "przypomnij", inputSchema: { type: "object" } },
    ] } });
  if (body.method === "tools/call")
    return Response.json({ jsonrpc: "2.0", id: body.id, result: {
      content: [{ type: "text", text: "ok" }], isError: false,
    } });
  return new Response(null, { status: 202 });
}) as typeof fetch;

await check("klasyfikator czysty: dns_tailscale/dns/timeout/tls/other + redakcja", async () => {
  const a = mcpTransportErrorPl(new Error("Unable to resolve host x.ts.net"), TS_URL, TOKEN);
  assert(a.kind === "dns_tailscale" && a.detail.includes("MagicDNS") && a.detail.includes("Prywatny DNS"), "ts.net kroki");
  assert(a.detail.includes("nie paruj od nowa"), "nie paruj");
  const b = mcpTransportErrorPl(new Error("getaddrinfo ENOTFOUND mcp.example.com"), "https://mcp.example.com/mcp");
  assert(b.kind === "dns" && !b.detail.includes("MagicDNS"), "dns nie-ts");
  const t = new Error("timed out"); t.name = "TimeoutError";
  assert(mcpTransportErrorPl(t, TS_URL).kind === "timeout", "timeout");
  assert(mcpTransportErrorPl(new Error("TLS handshake failed"), TS_URL).kind === "tls", "tls");
  assert(mcpTransportErrorPl(new Error("Failed to fetch"), TS_URL).kind === "other", "other");
  const leak = mcpTransportErrorPl(new Error(`Unable to resolve host x.ts.net ${TOKEN}`), TS_URL, TOKEN);
  assert(!leak.detail.includes(TOKEN), "token zredagowany w szczególe");
});

await check("seed: test OK = WORKING, tools zapisane, errorKind pusty (stary zapis bez klucza)", async () => {
  await call("updateMcpSettings", { url: TS_URL, token: TOKEN });
  const before = await call("getState");
  assert(before.mcp.errorKind === "", "brak mcp_error_kind = pusty kind");
  fetchMode = "ok";
  const r = await call("testMcpConnection");
  assert(r.status === "working" && r.tools.length === 2, "working+tools");
  const s = await call("getState");
  assert(s.mcp.status === "working" && s.mcp.errorKind === "" && s.mcp.tools.length === 2, "stan working");
});

await check("DNS ts.net: FAIL PL instrukcja+kind, url/token/tools bez zmian, bez retry", async () => {
  fetchMode = "dns";
  const callsBefore = fetchCalls;
  const r = await call("testMcpConnection");
  assert(fetchCalls === callsBefore + 1, `zero auto-retry (wywołań ${fetchCalls - callsBefore})`);
  assert(r.status === "fail", "fail");
  for (const s of ["Tailscale", "MagicDNS", "Prywatny DNS", "Automatyczny", "Ponów test połączenia", "nie paruj od nowa"])
    assert(r.detail.includes(s), `instrukcja zawiera: ${s}`);
  assert(r.detail.length <= 600 && !r.detail.includes(TOKEN), "limit/redakcja");
  const s = await call("getState");
  assert(s.mcp.status === "fail" && s.mcp.errorKind === "dns_tailscale", "kind w stanie");
  assert(s.mcp.url === TS_URL && s.mcp.tokenSet && s.mcp.tools.length === 2, "url/token/tools bez zmian");
  assert(setting("mcp_url") === TS_URL && setting("mcp_token") === TOKEN, "settings bez zmian");
  assert(setting("mcp_error_kind") === "dns_tailscale", "klucz mcp_error_kind");
  assert((setting("mcp_detail") ?? "").length <= 600, "mcp_detail <=600");
});

await check("callMcpTool DNS ts.net: błąd PL + kind, token bez zmian", async () => {
  fetchMode = "dns";
  const r = await call("callMcpTool", { name: "recall", argumentsJson: "{}", gateApproved: true });
  assert(!r.ok && r.error.includes("MagicDNS") && !r.error.includes(TOKEN), "call PL");
  const s = await call("getState");
  assert(s.mcp.errorKind === "dns_tailscale" && s.mcp.tokenSet, "kind po call");
});

await check("DNS nie-ts.net / timeout / TLS: osobne kindy", async () => {
  await call("updateMcpSettings", { url: "https://mcp.example.com/mcp" });
  fetchMode = "dns";
  let r = await call("testMcpConnection");
  let s = await call("getState");
  assert(r.status === "fail" && s.mcp.errorKind === "dns" && !r.detail.includes("MagicDNS"), "dns");
  fetchMode = "timeout";
  r = await call("testMcpConnection");
  s = await call("getState");
  assert(s.mcp.errorKind === "timeout" && r.detail.includes("30 s"), "timeout");
  fetchMode = "tls";
  r = await call("testMcpConnection");
  s = await call("getState");
  assert(s.mcp.errorKind === "tls" && r.detail.includes("certyfikat"), "tls");
});

await check("401 bez zmian: HTTP 401 + hint tokenu, kind pusty (nie-transport)", async () => {
  fetchMode = "401";
  const r = await call("testMcpConnection");
  assert(r.status === "fail" && r.detail.includes("HTTP 401"), "401 detail");
  assert(r.detail.includes("odrzucił") && !r.detail.includes(TOKEN), "hint bez tokenu");
  const s = await call("getState");
  assert(s.mcp.errorKind === "", "401 kind pusty");
});

await check("sukces po błędzie: WORKING, kind wyczyszczony", async () => {
  fetchMode = "dns";
  await call("testMcpConnection");
  let s = await call("getState");
  assert(s.mcp.errorKind === "dns", "kind przed sukcesem");
  fetchMode = "ok";
  const r = await call("testMcpConnection");
  assert(r.status === "working", "working po błędzie");
  s = await call("getState");
  assert(s.mcp.status === "working" && s.mcp.errorKind === "" && setting("mcp_error_kind") === "", "kind wyczyszczony");
});

globalThis.fetch = realFetch;
console.log(`\nmcp-dns (stub fetch): ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
