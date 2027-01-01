// Test v42: pulpit główny + łatwiejsza wpinka.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";
const SQL = await initSqlJs(); const sqlite = new SQL.Database();
for (const f of readdirSync(join(import.meta.dir,"..","drizzle")).filter(f=>f.endsWith(".sql")).sort())
  for (const st of readFileSync(join(import.meta.dir,"..","drizzle",f),"utf8").split("--> statement-breakpoint"))
    if (st.trim()) sqlite.exec(st.trim());
const db = drizzle(sqlite,{schema});
const ctx:any={db:()=>db,viewer:{isOwner:true,id:"owner"},invalidateQueries(){},
  async executePrivileged(){throw new Error("GATED")},
  inference:{async complete(){throw new Error("GATED")}},
  tool:{async generate_media(){throw new Error("GATED")}},
  blobs:{async put(){},async getUrl(){return ""},async delete(){}}};
let pass=0,fail=0;
async function check(n:string,fn:()=>Promise<void>){try{await fn();pass++;console.log(`PASS ${n}`)}catch(e){fail++;console.log(`FAIL ${n}: ${e instanceof Error?e.message:String(e)}`)}}
function assert(c:unknown,m:string){if(!c)throw new Error(m)}
async function call(a:string,args:unknown={}){const d=(Actions as Record<string,any>)[a];assert(d,`brak ${a}`);
  const r=await d.handler(ctx,d.request.parse(args));const p=d.response.safeParse(r);
  if(!p.success)throw new Error(`schema ${a}`);return p.data}
console.log(`actions=${Object.keys(Actions).length}`);
await check("pulpit: pusty stan uczciwy, SOUL/MEMORY puste, View dev",async()=>{
  const r=await call("getMainDesktop");
  assert(r.viewMode==="dev"&&r.soul===""&&r.memory==="","domyślne");
  assert(r.conversations.length===0&&r.confirmations.length===0,"pusto bez fikcji");
});
await check("SOUL/MEMORY zapis Gate 0 + odczyt",async()=>{
  const r=await call("updateSoulMemory",{soul:"Partner, nie chatbot.",memory:"Freeze zniesiony 26.12.",gateApproved:true});
  assert(r.soul.includes("Partner")&&r.memory.includes("Freeze"),"zapisane");
  const g=await call("getGlobalSettings");
  assert(g.settings.agent.soul.includes("Partner"),"w ustawieniach globalnych");
});
await check("View samouczek/dev zapis server-side",async()=>{
  assert((await call("setViewMode",{mode:"tutorial"})).viewMode==="tutorial","tutorial");
  assert((await call("setViewMode",{mode:"dev"})).viewMode==="dev","dev");
});
await check("czat główny: pin wątku + poboczne",async()=>{
  await db.insert(schema.conversations).values([{title:"Główny"},{title:"Poboczny"}]);
  const convs=await db.select().from(schema.conversations);
  const r=await call("pinMainConversation",{conversationId:convs[0].id,gateApproved:true});
  assert(r.pinnedConversationId===convs[0].id&&r.conversations[0].pinned,"przypięty na górze");
  assert(r.conversations.length===2,"poboczny widoczny");
});
await check("potwierdzenia: pomysł pending + podpinka Gate 0",async()=>{
  await db.insert(schema.ideas).values({title:"Testowy pomysł",status:"new"});
  const cmd=await call("connectGateAgentCommand",{id:"github"});
  assert(!cmd.command.includes("{"),"polecenie ludzkie, zero JSON");
  const r=await call("getMainDesktop");
  assert(r.confirmations.some((c:any)=>c.kind==="pomysł"),"pomysł w potwierdzeniach");
  assert(r.confirmations.some((c:any)=>c.kind==="podpinka"),"podpinka w potwierdzeniach");
});
await check("wpinka: odrzucenie Gate 0 = twardy stop + receipt",async()=>{
  const cmd=await call("connectGateAgentCommand",{id:"google"});
  const r=await call("connectGateAgentReject",{gateId:cmd.gateId,gateApproved:true});
  assert(r.status==="REJECTED"||r.detail,"odrzucone");
});
console.log(`${pass} PASS / ${fail} FAIL`);
if(fail)process.exit(1);
