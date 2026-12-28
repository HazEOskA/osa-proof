// Test Network Gate (v22): propose bez bramki nie commituje, commit po
// bramce człowieka pieczętuje receipt Ed25519 w łańcuchu i wpisuje audit,
// odrzucenie nie commituje, kill switch blokuje commit, przekroczony
// budżet (per agent i globalny) blokuje, sygnał != GO blokuje commit,
// STOP blokuje propose, export/import obejmuje tabele ng_*.
// Koncepcja inspirowana Network-AI (MIT, Jovan Marinovic), kod własny OSA.
// Uruchom: bun scripts/test-network-gate.ts
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";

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
  assert(def, `brak akcji ${action}`);
  const parsedArgs = def.request.parse(args);
  const result = await def.handler(ctx, parsedArgs);
  const parsed = def.response.safeParse(result);
  assert(parsed.success, `response schema mismatch ${action}: ${JSON.stringify(parsed.error?.issues)}`);
  return parsed.data;
}
const chainCount = async () => (await call("getState")).chain.count;
const auditEvents = async () => (await call("ngGetState")).audit.map((a: any) => a.event);

console.log(`actions=${Object.keys(Actions).length}`);

await check("seed: 3 agenci GO/WAIT/WAIT, kill off, budżety, atrybucja", async () => {
  const s = await call("ngGetState");
  assert(s.agents.length === 3, `agents=${s.agents.length}`);
  const osman = s.agents.find((a: any) => a.id === "osman");
  assert(osman.signal === "GO", osman.signal);
  assert(s.agents.filter((a: any) => a.signal === "WAIT").length === 2, "2x WAIT");
  assert(s.killSwitch === false, "kill off");
  assert(s.global.tokenBudget > 0 && s.global.costBudgetCents > 0, "budżet globalny");
  assert(osman.tokenBudget > 0 && osman.costBudgetCents > 0, "budżet per agent");
  assert(s.attribution.includes("Network-AI") && s.attribution.includes("Jovan Marinovic"), s.attribution);
  assert((await chainCount()) === 0, "łańcuch pusty na starcie");
});

let p1 = "";
await check("propose bez bramki NIE commituje (brak receiptu, pending, audit propose)", async () => {
  const r = await call("ngPropose", {
    agentId: "osman",
    title: "Wdrożyć moduł X",
    intent: "test propose bez bramki",
    payloadText: JSON.stringify({ change: "x" }),
    estTokens: 1000,
    estCostCents: 10,
  });
  p1 = r.proposal.id;
  assert(r.proposal.status === "pending", r.proposal.status);
  assert(r.proposal.receiptId === null, "brak receiptu po propose");
  assert((await chainCount()) === 0, "propose nie zapieczętowało receiptu");
  const s = await call("ngGetState");
  assert(s.pendingCount === 1, `pending=${s.pendingCount}`);
  assert(s.agents.find((a: any) => a.id === "osman").tokensUsed === 0, "budżet nieobciążony po propose");
  assert((await auditEvents()).includes("propose"), "audit propose");
  // Commit bez gateApproved=true nie istnieje — schemat odrzuca wywołanie.
  let threw = false;
  try {
    await call("ngDecideProposal", { proposalId: p1, decision: "approve" });
  } catch {
    threw = true;
  }
  assert(threw, "approve bez gateApproved musi paść na schemacie");
  assert((await chainCount()) === 0, "dalej brak receiptu");
});

await check("commit po bramce: receipt Ed25519 w łańcuchu + audit approve/commit + budżet", async () => {
  const r = await call("ngDecideProposal", { proposalId: p1, decision: "approve", gateApproved: true });
  assert(r.ok === true && r.blocked === null, JSON.stringify(r).slice(0, 200));
  assert(r.receiptId > 0 && typeof r.receiptHash === "string" && r.receiptHash.length === 64, "receipt id/hash");
  assert(r.proposal.status === "committed" && r.proposal.receiptId === r.receiptId, "proposal committed");
  const s = await call("getState");
  assert(s.chain.count === 1 && s.chain.integrity === true, `chain=${JSON.stringify(s.chain)}`);
  assert(s.receipts[0].receiptHash === r.receiptHash, "hash receiptu w łańcuchu = hash commita");
  assert(s.receipts[0].agentName === "Osman", s.receipts[0].agentName);
  const v = await call("verifyReceipt", { id: r.receiptId });
  assert(v.result === "pass", `verify=${v.result}`);
  const ng = await call("ngGetState");
  const osman = ng.agents.find((a: any) => a.id === "osman");
  assert(osman.tokensUsed === 1000 && osman.costUsedCents === 10, `zużycie ${osman.tokensUsed}/${osman.costUsedCents}`);
  const events = await auditEvents();
  assert(events.includes("approve") && events.includes("commit"), `audit=${events.join(",")}`);
  // Ponowna bramka na rozstrzygniętej propozycji = błąd.
  let threw = false;
  try {
    await call("ngDecideProposal", { proposalId: p1, decision: "approve", gateApproved: true });
  } catch {
    threw = true;
  }
  assert(threw, "drugi commit tej samej propozycji musi paść");
});

await check("odrzucenie nie commituje (brak receiptu, audit reject, budżet bez zmian)", async () => {
  const before = await chainCount();
  const p = await call("ngPropose", {
    agentId: "osman",
    title: "Ryzykowna zmiana",
    intent: "do odrzucenia",
    payloadText: "{}",
    estTokens: 500,
    estCostCents: 5,
  });
  const r = await call("ngDecideProposal", { proposalId: p.proposal.id, decision: "reject", gateApproved: true });
  assert(r.ok === true && r.receiptId === null && r.proposal.status === "rejected", JSON.stringify(r).slice(0, 200));
  assert((await chainCount()) === before, "reject nie pieczętuje");
  const ng = await call("ngGetState");
  assert(ng.agents.find((a: any) => a.id === "osman").tokensUsed === 1000, "budżet bez zmian po reject");
  assert((await auditEvents()).includes("reject"), "audit reject");
});

await check("kill switch blokuje commit (pending zostaje), po wyłączeniu commit przechodzi", async () => {
  const before = await chainCount();
  const p = await call("ngPropose", {
    agentId: "osman",
    title: "Commit pod kill switchem",
    intent: "test kill",
    payloadText: "{}",
    estTokens: 10,
    estCostCents: 1,
  });
  await call("ngSetKillSwitch", { enabled: true, gateApproved: true });
  const blocked = await call("ngDecideProposal", { proposalId: p.proposal.id, decision: "approve", gateApproved: true });
  assert(blocked.ok === false && blocked.blocked === "kill-switch", JSON.stringify(blocked).slice(0, 200));
  assert(blocked.proposal.status === "pending" && blocked.receiptId === null, "pending po kill-block");
  assert((await chainCount()) === before, "kill switch: brak receiptu");
  assert((await auditEvents()).filter((e: string) => e === "kill").length >= 2, "audit kill (włączenie + blokada)");
  await call("ngSetKillSwitch", { enabled: false, gateApproved: true });
  const ok = await call("ngDecideProposal", { proposalId: p.proposal.id, decision: "approve", gateApproved: true });
  assert(ok.ok === true && ok.receiptId > 0, "commit po wyłączeniu kill switcha");
  assert((await chainCount()) === before + 1, "receipt po odblokowaniu");
});

await check("przekroczony budżet per agent blokuje commit (budget-block), podniesienie odblokowuje", async () => {
  const ng = await call("ngGetState");
  const used = ng.agents.find((a: any) => a.id === "osman").tokensUsed;
  await call("ngSetBudgets", { agentId: "osman", tokenBudget: used + 10, gateApproved: true });
  const p = await call("ngPropose", {
    agentId: "osman",
    title: "Za droga zmiana",
    intent: "test budżetu agenta",
    payloadText: "{}",
    estTokens: 1000,
    estCostCents: 1,
  });
  const before = await chainCount();
  const blocked = await call("ngDecideProposal", { proposalId: p.proposal.id, decision: "approve", gateApproved: true });
  assert(blocked.ok === false && blocked.blocked === "budget", JSON.stringify(blocked).slice(0, 200));
  assert(blocked.proposal.status === "pending", "pending po budget-block");
  assert((await chainCount()) === before, "budget-block: brak receiptu");
  assert((await auditEvents()).includes("budget-block"), "audit budget-block");
  await call("ngSetBudgets", { agentId: "osman", tokenBudget: 100_000, gateApproved: true });
  const ok = await call("ngDecideProposal", { proposalId: p.proposal.id, decision: "approve", gateApproved: true });
  assert(ok.ok === true && ok.receiptId > 0, "commit po podniesieniu budżetu");
});

await check("przekroczony budżet globalny blokuje commit", async () => {
  const ng = await call("ngGetState");
  await call("ngSetBudgets", { globalTokenBudget: ng.global.tokensUsed + 5, gateApproved: true });
  const p = await call("ngPropose", {
    agentId: "osman",
    title: "Globalnie za droga",
    intent: "test budżetu globalnego",
    payloadText: "{}",
    estTokens: 100,
    estCostCents: 0,
  });
  const blocked = await call("ngDecideProposal", { proposalId: p.proposal.id, decision: "approve", gateApproved: true });
  assert(blocked.ok === false && blocked.blocked === "budget", JSON.stringify(blocked).slice(0, 200));
  await call("ngSetBudgets", { globalTokenBudget: 250_000, gateApproved: true });
  const ok = await call("ngDecideProposal", { proposalId: p.proposal.id, decision: "approve", gateApproved: true });
  assert(ok.ok === true, "commit po przywróceniu budżetu globalnego");
});

await check("sygnał WAIT blokuje commit, GO odblokowuje; STOP blokuje propose", async () => {
  const p = await call("ngPropose", {
    agentId: "osa-researcher",
    title: "Research: raport",
    intent: "test sygnału",
    payloadText: "{}",
    estTokens: 10,
    estCostCents: 0,
  });
  const blocked = await call("ngDecideProposal", { proposalId: p.proposal.id, decision: "approve", gateApproved: true });
  assert(blocked.ok === false && blocked.blocked === "signal", JSON.stringify(blocked).slice(0, 200));
  assert((await auditEvents()).includes("signal-block"), "audit signal-block");
  await call("ngSetSignal", { agentId: "osa-researcher", signal: "GO", gateApproved: true });
  const ok = await call("ngDecideProposal", { proposalId: p.proposal.id, decision: "approve", gateApproved: true });
  assert(ok.ok === true && ok.receiptId > 0, "commit po GO");
  await call("ngSetSignal", { agentId: "osa-reviewer", signal: "STOP", gateApproved: true });
  let threw = false;
  try {
    await call("ngPropose", {
      agentId: "osa-reviewer",
      title: "Nie wolno",
      intent: "STOP",
      payloadText: "{}",
      estTokens: 0,
      estCostCents: 0,
    });
  } catch {
    threw = true;
  }
  assert(threw, "propose przy STOP musi paść");
});

await check("export/import obejmuje ng_*; stary eksport bez networkGate też importuje", async () => {
  const exp = await call("exportState");
  const parsed = JSON.parse(exp.json);
  assert(parsed.networkGate, "sekcja networkGate w eksporcie");
  assert(parsed.networkGate.agents.length === 3, `agents=${parsed.networkGate.agents.length}`);
  assert(parsed.networkGate.proposals.length >= 5, `proposals=${parsed.networkGate.proposals.length}`);
  assert(parsed.networkGate.audit.length >= 10, `audit=${parsed.networkGate.audit.length}`);
  assert(typeof parsed.networkGate.killSwitch === "boolean", "killSwitch w eksporcie");
  const imp = await call("importState", { json: exp.json, gateApproved: true });
  assert(imp.ok === true, imp.detail);
  assert(imp.detail.includes("Network Gate ng_*"), imp.detail.slice(0, 300));
  const legacy = { ...parsed };
  delete legacy.networkGate;
  const imp2 = await call("importState", { json: JSON.stringify(legacy), gateApproved: true });
  assert(imp2.ok === true, imp2.detail);
  const s = await call("getState");
  assert(s.chain.integrity === true, "łańcuch integralny po importach");
});

console.log(`\nnetwork-gate: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
