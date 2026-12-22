// Test: lokalny seed 1 receipt + import pakietu przestrzeni 26 receiptów.
// Bez replace gate: konflikt, nic nie zapisano. Z gate: zastąpienie, 26 PASS.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";
const SQL = await initSqlJs(); const sqlite = new SQL.Database();
for (const f of readdirSync(join(import.meta.dir,"..","drizzle")).filter(f=>f.endsWith(".sql")).sort())
  for (const stmt of readFileSync(join(import.meta.dir,"..","drizzle",f),"utf8").split("--> statement-breakpoint"))
    if (stmt.trim()) sqlite.exec(stmt.trim());
const db = drizzle(sqlite,{schema});
const ctx:any={db:()=>db,viewer:{isOwner:true,id:"owner"},invalidateQueries(){},
 executePrivileged:async()=>{throw new Error("GATED")},
 inference:{complete:async()=>{throw new Error("GATED")}},
 tool:{generate_media:async()=>{throw new Error("GATED")}},
 blobs:{put:async()=>{},getUrl:async()=>"",delete:async()=>{}}};
async function call(a:string,args:any={}){const d=(Actions as any)[a];const r=await d.handler(ctx,d.request.parse(args));const p=d.response.safeParse(r);if(!p.success)throw new Error(a+" schema "+JSON.stringify(p.error));return p.data;}
function assert(c:any,m:string){if(!c)throw new Error(m);}
await call("createReceipt",{title:"seed startowy",intent:"lokalny start APK",payloadText:JSON.stringify({seed:true}),gateApproved:true,agentName:"OSA"});
let s=await call("getState"); assert(s.receipts.length===1,"seed=1 got "+s.receipts.length);
const json=readFileSync(join(import.meta.dir,"..","..","osa-proof-import-apk-2026-12-22.json"),"utf8");
const noGate=await call("importState",{json,gateApproved:true});
console.log("bez replace gate:",noGate.ok,noGate.conflict,noGate.localReceipts,noGate.importedReceipts);
assert(!noGate.ok&&noGate.conflict===true,"konflikt bez gate");
s=await call("getState"); assert(s.receipts.length===1,"nic nie zapisano");
const yes=await call("importState",{json,gateApproved:true,replaceLocalChain:true});
console.log("z replace gate:",yes.ok,yes.receiptsImported,"replaced",yes.replacedLocalReceipts,yes.merkleRoot);
assert(yes.ok&&yes.receiptsImported===26&&yes.replacedLocalReceipts===1,"import 26 po zastąpieniu");
s=await call("getState"); assert(s.receipts.length===26,"26 receiptów got "+s.receipts.length);
console.log("PASS import replace: seed 1 -> konflikt bez gate -> 26 receiptów z gate");
