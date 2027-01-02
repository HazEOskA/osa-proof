// Generator syntetycznego fixture dla test-import-replace.ts: 26 receiptów
// zrobionych prawdziwymi akcjami (hash + podpis Ed25519), zero danych
// prywatnych. Użycie: bun scripts/make-import-fixture.ts
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";

const SQL = await initSqlJs();
const sqlite = new SQL.Database();
for (const f of readdirSync(join(import.meta.dir, "..", "drizzle")).filter((f) => f.endsWith(".sql")).sort())
  for (const stmt of readFileSync(join(import.meta.dir, "..", "drizzle", f), "utf8").split("--> statement-breakpoint"))
    if (stmt.trim()) sqlite.exec(stmt.trim());
const db = drizzle(sqlite, { schema });
const ctx: any = { db: () => db, viewer: { isOwner: true, id: "owner" }, invalidateQueries() {} };
async function call(a: string, args: unknown = {}) {
  const d = (Actions as any)[a];
  return d.response.parse(await d.handler(ctx, d.request.parse(args)));
}

for (let i = 1; i <= 26; i++)
  await call("createReceipt", {
    title: `Syntetyczny krok ${i}`,
    intent: "fixture testowy importu",
    payloadText: JSON.stringify({ synthetic: true, step: i }),
    gateApproved: true,
    agentName: "OSA",
  });
const out = await call("exportState");
const dir = join(import.meta.dir, "fixtures");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "import-26-receipts.synthetic.json"), out.json + "\n");
console.log(`fixture: receipts=${out.receipts} merkleRoot=${out.merkleRoot}`);
