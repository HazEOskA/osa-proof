// Test pluginów (v19): seed przykładu wyłączony, upgrade wyłącza włączony
// przykład example.com, ping/dostawa przez wstrzyknięty transport natywny
// (mock CapacitorHttp): 2xx = WORKING, 405 = FAIL z kodem, example.com
// nigdy WORKING i nie da się go włączyć. Bez sieci.
// Uruchom: bun scripts/test-plugins.ts
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";
import { setRpcTransport } from "../server/src/devnetRpc";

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
  inference: { async complete() { throw new Error("GATED"); } },
  tool: { async generate_media() { throw new Error("GATED"); } },
  blobs: {
    async put() {},
    async getUrl() { return ""; },
    async delete() {},
  },
};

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
async function call(action: string, args: unknown = {}) {
  const def = (Actions as Record<string, any>)[action];
  const parsedArgs = def.request.parse(args);
  const result = await def.handler(ctx, parsedArgs);
  const parsed = def.response.safeParse(result);
  assert(parsed.success, `response schema mismatch ${action}`);
  return parsed.data;
}

// Mock transportu natywnego: prawdziwy endpoint 200, example.com 405.
const seen: string[] = [];
setRpcTransport(async (url) => {
  seen.push(url);
  if (url.includes("example.com")) return { status: 405, body: "Method Not Allowed" };
  return { status: 200, body: { ok: true } };
});

let exampleId = 0;
await check("seed: przykład wyłączony, nic nie wysyła", async () => {
  const s = await call("getState");
  assert(s.plugins.items.length === 1, `items=${s.plugins.items.length}`);
  const ex = s.plugins.items[0];
  exampleId = ex.id;
  assert(ex.isExample && ex.enabled === false, JSON.stringify(ex));
  assert(s.plugins.enabledCount === 0, "enabledCount 0");
  assert(seen.length === 0, "zero wysyłek przy seedzie");
});

await check("włączenie przykładu example.com odrzucone", async () => {
  let err = "";
  try {
    await call("updatePlugin", { id: exampleId, enabled: true });
  } catch (e) {
    err = e instanceof Error ? e.message : String(e);
  }
  assert(err.includes("example.com"), err || "brak błędu");
});

await check("ping przykładu: example.com blokowany przed transportem, zero wysyłek", async () => {
  const before = seen.length;
  const r = await call("testPlugin", { id: exampleId });
  assert(r.ok === false && r.httpStatus === null, JSON.stringify(r));
  assert(r.detail.includes("zablokowany") && r.detail.includes("Nic nie wysłano"), r.detail);
  assert(seen.length === before, "transport nie wywołany dla example.com");
  const s = await call("getState");
  assert(s.plugins.items[0].status === "fail", s.plugins.items[0].status);
  assert(s.plugins.enabledCount === 0, "przykład dalej wyłączony");
});

await check("upgrade: włączony przykład w bazie wyłączany jednorazowo", async () => {
  // Symulacja bazy Osy sprzed v19: przykład włączony ręcznie w SQL.
  sqlite.exec(`UPDATE plugins SET enabled=1 WHERE id=${exampleId};`);
  const s = await call("getState");
  const ex = s.plugins.items[0];
  assert(ex.enabled === false, "przykład wyłączony po upgrade");
  assert(ex.statusDetail.includes("wyłączony automatycznie"), ex.statusDetail);
  assert(s.plugins.enabledCount === 0, "enabledCount 0 po upgrade");
});

let realId = 0;
await check("prawdziwy plugin: ping 2xx przez transport = WORKING", async () => {
  const added = await call("addPlugin", {
    name: "Mój webhook",
    url: "https://hooks.example.org/osa",
    events: ["receipt.sealed"],
    enabled: true,
  });
  realId = added.plugin.id;
  const r = await call("testPlugin", { id: realId });
  assert(r.ok === true && r.httpStatus === 200, JSON.stringify(r));
  const s = await call("getState");
  const real = s.plugins.items.find((p: any) => p.id === realId);
  assert(real.status === "working" && real.enabled === true, JSON.stringify(real));
  // Upgrade nie rusza prawdziwego pluginu użytkownika.
  const s2 = await call("getState");
  const real2 = s2.plugins.items.find((p: any) => p.id === realId);
  assert(real2.enabled === true && real2.status === "working", "prawdziwy plugin nietknięty");
});

await check("dostawa 405 prawdziwego endpointu = FAIL z kodem", async () => {
  setRpcTransport(async () => ({ status: 405, body: "Method Not Allowed" }));
  const r = await call("testPlugin", { id: realId });
  assert(r.ok === false && r.httpStatus === 405, JSON.stringify(r));
  assert(r.detail.includes("HTTP 405"), r.detail);
});

// --- v23: retry/backoff, timeout PL, wyłączony plugin, payload, notify ---
await check("retry: 500, 500, 200 = sukces po 3 próbach z nagłówkami dostawy", async () => {
  let calls = 0;
  const headersSeen: Record<string, string>[] = [];
  setRpcTransport(async (_url, _payload, _timeout, headers) => {
    calls++;
    headersSeen.push(headers ?? {});
    return calls < 3 ? { status: 500, body: "boom" } : { status: 200, body: { ok: true } };
  });
  const r = await call("testPlugin", { id: realId });
  assert(r.ok === true && calls === 3, `ok=${r.ok} calls=${calls}`);
  assert(r.detail.includes("próby: 3"), r.detail);
  assert(headersSeen[0]["X-OSA-Event"] === "plugin.ping", JSON.stringify(headersSeen[0]));
  assert(
    headersSeen[0]["X-OSA-Delivery"] && headersSeen[0]["X-OSA-Delivery"] === headersSeen[2]["X-OSA-Delivery"],
    "ten sam X-OSA-Delivery we wszystkich próbach",
  );
  assert(headersSeen[2]["X-OSA-Attempt"] === "3", headersSeen[2]["X-OSA-Attempt"]);
});

await check("4xx bez retry: 404 = jedna próba, FAIL z kodem", async () => {
  let calls = 0;
  setRpcTransport(async () => {
    calls++;
    return { status: 404, body: "not found" };
  });
  const r = await call("testPlugin", { id: realId });
  assert(r.ok === false && r.httpStatus === 404 && calls === 1, `calls=${calls} ${JSON.stringify(r)}`);
});

await check("timeout: polski komunikat, retry 3 próby", async () => {
  let calls = 0;
  setRpcTransport(async () => {
    calls++;
    const e = new Error("The operation timed out");
    e.name = "TimeoutError";
    throw e;
  });
  const r = await call("testPlugin", { id: realId });
  assert(r.ok === false && r.httpStatus === null && calls === 3, `calls=${calls}`);
  assert(r.detail.includes("przekroczono czas"), r.detail);
});

await check("brak połączenia: polski komunikat zamiast Failed to fetch", async () => {
  setRpcTransport(async () => {
    throw new Error("Failed to fetch");
  });
  const r = await call("testPlugin", { id: realId });
  assert(r.ok === false && r.detail.includes("brak połączenia"), r.detail);
});

await check("payload receipt.sealed z hashem receiptu do włączonego pluginu", async () => {
  const payloads: any[] = [];
  setRpcTransport(async (_url, payload) => {
    payloads.push(payload);
    return { status: 200, body: { ok: true } };
  });
  await call("updatePlugin", { id: realId, enabled: true });
  const r = await call("createReceipt", {
    title: "Test webhook v23",
    intent: "payload z receiptem",
    payloadText: JSON.stringify({ test: true }),
    gateApproved: true,
  });
  const sealed = payloads.find((p) => p?.event === "receipt.sealed");
  assert(sealed, `brak receipt.sealed w ${JSON.stringify(payloads.map((p) => p?.event))}`);
  assert(sealed.data.receiptHash === r.receipt.receiptHash, "hash receiptu w payloadzie");
  assert(sealed.source === "osa-proof" && sealed.plugin.id === realId, "source/plugin w payloadzie");
});

await check("wyłączony plugin nie wysyła przy receipt.sealed", async () => {
  const payloads: any[] = [];
  setRpcTransport(async (_url, payload) => {
    payloads.push(payload);
    return { status: 200, body: { ok: true } };
  });
  await call("updatePlugin", { id: realId, enabled: false });
  await call("createReceipt", {
    title: "Test wyłączony plugin",
    intent: "zero wysyłek",
    payloadText: JSON.stringify({ test: 2 }),
    gateApproved: true,
  });
  assert(!payloads.some((p) => p?.event === "receipt.sealed"), "wyłączony plugin wysłał zdarzenie");
});

await check("webhook powiadomień przez transport natywny, nie goły fetch", async () => {
  const seenNotify: { url: string; payload: any }[] = [];
  setRpcTransport(async (url, payload) => {
    seenNotify.push({ url, payload });
    return { status: 200, body: { ok: true } };
  });
  await call("updateNotificationSettings", {
    enabled: true,
    inApp: true,
    external: true,
    webhookUrl: "https://hooks.example.org/notify",
  });
  const r = await call("testNotification", {});
  assert(
    seenNotify.some((s) => s.url.includes("/notify") && s.payload?.event === "notification.test"),
    JSON.stringify(seenNotify),
  );
  assert(JSON.stringify(r).includes("webhook") || r.ok !== false, JSON.stringify(r));
});


// --- v29: naprawa pluginów (manifest/uprawnienia/https/globalny wyłącznik) ---
await check("manifest pluginu: wersja, uprawnienia fail-closed, źródło statusu", async () => {
  const s = await call("getState");
  const real = s.plugins.items.find((p: any) => p.id === realId);
  assert(real.manifestVersion === "1.0.0", JSON.stringify(real));
  assert(real.permissions.forbidden.includes("secret.read"), "forbidden secret.read");
  assert(real.permissions.requested.some((x: string) => x.startsWith("event:")), "requested events");
  assert(real.source.includes("log dostaw") && "statusCheckedAt" in real, "status ze źródłem/czasem");
  const d = s.plugins.deliveries[0];
  assert(d && d.createdAt && typeof d.ok === "boolean", "dostawa ze źródłem/czasem");
});

await check("URL pluginu fail-closed: http poza localhost i credentiale odrzucone", async () => {
  for (const url of ["http://hooks.example.org/osa", "https://user:pass@hooks.example.org/osa", "ftp://x/y"]) {
    let err = "";
    try { await call("addPlugin", { name: "Zły", url, events: ["receipt.sealed"] }); }
    catch (e) { err = e instanceof Error ? e.message : String(e); }
    assert(err.includes("Plugin URL"), `${url}: ${err || "brak błędu"}`);
  }
  const local = await call("addPlugin", { name: "Lokalny", url: "http://127.0.0.1:9999/hook", events: ["receipt.sealed"], enabled: false });
  assert(local.plugin.enabled === false, "localhost http dozwolony, start wyłączony");
});

await check("globalny wyłącznik pluginów: zero wysyłek mimo włączonego pluginu", async () => {
  const payloads: any[] = [];
  setRpcTransport(async (_url, payload) => { payloads.push(payload); return { status: 200, body: { ok: true } }; });
  await call("updatePlugin", { id: realId, enabled: true });
  await call("updateGlobalSettings", { patch: { plugins: { enabled: false } } });
  await call("createReceipt", { title: "Globalny wyłącznik", intent: "zero wysyłek", payloadText: "{}", gateApproved: true });
  assert(!payloads.some((p) => p?.event === "receipt.sealed" && p?.plugin?.id === realId), "globalnie wyłączone pluginy wysłały zdarzenie");
  await call("updateGlobalSettings", { patch: { plugins: { enabled: true } } });
  await call("createReceipt", { title: "Globalny włącznik", intent: "wysyłka wraca", payloadText: "{}", gateApproved: true });
  assert(payloads.some((p) => p?.event === "receipt.sealed" && p?.plugin?.id === realId), "po włączeniu globalnym dostawa wraca");
});

await check("konfiguracja pluginu: zmiana URL resetuje status do NIEZWERYFIKOWANY", async () => {
  const r = await call("updatePlugin", { id: realId, url: "https://hooks.example.org/osa-v2" });
  assert(r.plugin.status === "unverified" && r.plugin.statusCheckedAt === null, JSON.stringify(r.plugin));
  await call("updatePlugin", { id: realId, enabled: false });
});

setRpcTransport(null);
console.log(`\nplugins: ${pass} PASS, ${fail} FAIL`);
if (fail > 0) process.exit(1);
