export {};
// Smoke test against a running standalone backend.
// Usage: OSA_SMOKE_URL=http://127.0.0.1:8787 OSA_API_TOKEN=... bun run scripts/smoke.ts
const BASE = (process.env.OSA_SMOKE_URL ?? "http://127.0.0.1:8787").replace(/\/+$/, "");
const TOKEN = process.env.OSA_API_TOKEN ?? "";

async function call(action: string, args: unknown = {}): Promise<any> {
  const res = await fetch(`${BASE}/actions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(TOKEN ? { authorization: `Bearer ${TOKEN}` } : {}),
    },
    body: JSON.stringify({ action, args }),
  });
  const data: any = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${action}: HTTP ${res.status} ${data?.error ?? ""}`);
  return data;
}

function check(name: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) process.exitCode = 1;
}

const health = await fetch(`${BASE}/health`, {
  headers: TOKEN ? { authorization: `Bearer ${TOKEN}` } : {},
}).then((r) => r.json());
check("health", health.ok === true, `actions=${health.actions}`);

const state = await call("getState");
check("getState (home/ustawienia)", typeof state.keyFingerprint === "string", `receipts=${state.receipts.length} chain=${state.chain.count}`);

const created = await call("createReceipt", {
  title: "Smoke standalone",
  intent: "Dowód działania backendu poza runtime Muse",
  payloadText: JSON.stringify({ smoke: true, at: new Date().toISOString() }),
  gateApproved: true,
});
check("createReceipt", created.receipt?.id > 0, `id=${created.receipt?.id}`);

const verified = await call("verifyReceipt", { id: created.receipt.id });
check("verifyReceipt", verified.result === "pass", verified.checks?.map((c: any) => `${c.name}:${c.ok}`).join(","));

const replay = await call("missionReplay");
check("missionReplay", Array.isArray(replay.steps), `steps=${replay.steps?.length} nodes=${replay.nodes?.length}`);

const registry = await call("getContractRegistry");
check("getContractRegistry", registry != null, JSON.stringify(registry).slice(0, 120));

const chats = await call("listConversations").catch((e: Error) => ({ error: e.message }));
check("listConversations (czat)", !chats.error, chats.error ?? `count=${chats.conversations?.length ?? chats.items?.length ?? "?"}`);

const code = await call("listCodeTasks").catch((e: Error) => ({ error: e.message }));
check("listCodeTasks (Code)", !code.error, code.error ?? "");

const termux = await call("getTermuxStatus").catch((e: Error) => ({ error: e.message }));
check("getTermuxStatus", !termux.error, termux.error ?? `status=${termux.status}`);

console.log(process.exitCode ? "SMOKE FAIL" : "SMOKE PASS");
