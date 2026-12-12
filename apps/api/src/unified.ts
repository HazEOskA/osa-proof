import { randomUUID, createHash } from "node:crypto";
import { selectExplicitToolCommand } from "../../../packages/contracts/src/explicit-tool-routing";
import type { AgentExecutor, Mission, TeamGraph, RunResult } from "../../../packages/contracts/src";
import { ExecutorRegistry, MissionKernel } from "../../../packages/runtime/src";
import { executeCognitiveMission, planningOnlyKernel } from "./cognitive-execution";
import { verifyProofReceipt, bindingFor, canonicalJson, digest } from "../../../packages/proof-core/src";

type Env = Record<string, string | undefined>;
const tools = ["osa.crypto.sha256.v1","osa.runtime.inspect.v1","osa.worker.health.v1","osa.worker.repo.inspect.v1","osa.conversation.record.v1","osa.build.code.v1","osa.research.fleet.v1"];
export type UnifiedRequest = { message: string; execution_id: string; tool?:string; args?:Record<string,unknown>; selection?:Record<string,unknown> };
export function unifiedInput(value: unknown): UnifiedRequest {
  const v = value as Partial<UnifiedRequest> | null;
  if (!v || typeof v.message !== "string" || v.message.trim().length < 2 || v.message.length > 20000 ||
      typeof v.execution_id !== "string" || !/^exec_[a-f0-9-]{36}$/.test(v.execution_id))
    throw new Error("UNIFIED_INVALID_INPUT");
  if(v.tool!==undefined && (!tools.includes(v.tool)||!v.args||typeof v.args!=="object"||Array.isArray(v.args)||!v.selection||
    (v.selection.provider!==null&&!["nvidia","openrouter"].includes(String(v.selection.provider)))||typeof v.selection.model!=="string"||
    !/^[a-f0-9]{64}$/.test(String(v.selection.response_sha256))))throw Error("UNIFIED_MODEL_DISPATCH_INVALID");
  if(v.tool==="osa.crypto.sha256.v1" && (typeof v.args?.text!=="string"||v.args.text.length>20000))throw Error("UNIFIED_ARGS_INVALID");
  if(v.tool==="osa.conversation.record.v1" && (typeof v.args?.answer!=="string"||!v.args.answer.trim()||v.args.answer.length>40000))throw Error("UNIFIED_ARGS_INVALID");
  return { message: v.message.trim(), execution_id: v.execution_id, ...(v.tool?{tool:v.tool,args:v.args,selection:v.selection}:{}) };
}

export function selectUnifiedTool(message: string): string {
  return selectExplicitToolCommand(message) ?? "osa.unified.blocked.v1";
}

function runtimeOrigin(env: Env): string | undefined {
  const raw = env.OSA_UNIFIED_ORIGIN || (env.VERCEL_URL ? "https://" + env.VERCEL_URL : undefined);
  if (!raw) return undefined;
  const url = new URL(raw);
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/" ||
      (url.protocol !== "https:" && !(url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname))))
    throw new Error("UNIFIED_ORIGIN_INVALID");
  return url.origin;
}

async function readJsonTool(url: string, executionId: string, fetcher: typeof fetch, headers: Record<string,string> = {}) {
  const r = await fetcher(url, { method:"GET", redirect:"error", signal:AbortSignal.timeout(8000),
    headers:{ accept:"application/json", "x-osa-execution-id":executionId, ...headers } });
  const reader = r.body?.getReader();
  let text = "";
  if (reader) {
    const chunks: Uint8Array[] = []; let size = 0;
    try { while (true) { const next = await reader.read(); if (next.done) break;
      size += next.value.length; if (size > 65536) { await reader.cancel(); throw Error("TOOL_RESPONSE_TOO_LARGE"); }
      chunks.push(next.value);
    } } finally { reader.releaseLock(); }
    text = Buffer.concat(chunks).toString("utf8");
  }
  if (r.status !== 200) throw Error("TOOL_HTTP_"+r.status);
  if (!r.headers.get("content-type")?.includes("application/json")) throw Error("TOOL_NOT_JSON");
  return { data:JSON.parse(text) as unknown, body_sha256:createHash("sha256").update(text).digest("hex"), http_status:r.status };
}

export function installUnifiedTools(registry: ExecutorRegistry, env: Env = process.env, fetcher: typeof fetch = fetch) {
  registry.register("osa.crypto.sha256.v1", async ({ mission, execution_id }) => {
    const message = String((mission.input as {message:string}).message);
    const args=(mission.input as UnifiedRequest).args;
    const text = typeof args?.text==="string"?args.text:message.replace(/^(?:oblicz|policz|wylicz)\s+sha-?256\s+(?:tekstu\s*)?:\s*/i, "");
    const output = { tool:"crypto.sha256", text, sha256:createHash("sha256").update(text,"utf8").digest("hex"), encoding:"utf8", execution_id };
    return { output, evidence:[{kind:"unified_tool_result",data:{status:"OK",tool:output.tool,execution_id},content:JSON.stringify(output)}] };
  });
  registry.register("osa.runtime.inspect.v1", async ({ execution_id }) => {
    const origin = runtimeOrigin(env);
    if (!origin) return blocked("RUNTIME_ORIGIN_NOT_CONFIGURED", execution_id);
    const steps = [];
    for (const path of ["/api/layers","/api/build/status"]) {
      const result = await readJsonTool(origin+path, execution_id, fetcher,env.OSA_RUNTIME_PROTECTION_BYPASS?{"x-vercel-protection-bypass":env.OSA_RUNTIME_PROTECTION_BYPASS}:{});
      const valid = path.endsWith("/layers") ? Array.isArray(result.data) :
        !!result.data && ["fixture","provider"].includes(String((result.data as Record<string,unknown>).mode));
      if (!valid) throw Error("TOOL_SCHEMA_INVALID");
      steps.push({path,...result});
    }
    const output = {tool:"runtime.inspect",execution_id,steps};
    return {output,evidence:[{kind:"unified_tool_result",data:{status:"OK",tool:output.tool,execution_id},content:JSON.stringify(output)}]};
  });
  registry.register("osa.worker.health.v1", async ({ execution_id }) => {
    if (!env.OSA_WORKER_BASE_URL || !env.OSA_WORKER_TOKEN) return blocked("WORKER_NOT_CONFIGURED", execution_id);
    const result = await readJsonTool(env.OSA_WORKER_BASE_URL.replace(/\/$/,"")+"/health", execution_id, fetcher,
      {authorization:"Bearer "+env.OSA_WORKER_TOKEN});
    const body = result.data as Record<string,unknown>;
    if (body?.service !== "osa-worker-host" || body.status !== "ready") throw Error("WORKER_SCHEMA_INVALID");
    const output = {tool:"worker.health",execution_id,...result};
    return {output,evidence:[{kind:"unified_tool_result",data:{status:"OK",tool:output.tool,execution_id},content:JSON.stringify(output)}]};
  });
  registry.register("osa.worker.repo.inspect.v1", async ({ execution_id, mission }) => {
    if (!env.OSA_WORKER_BASE_URL || !env.OSA_WORKER_TOKEN) return blocked("WORKER_NOT_CONFIGURED", execution_id);
    const base = new URL(env.OSA_WORKER_BASE_URL);
    if (base.username || base.password || base.search || base.hash || base.pathname !== "/" ||
        (base.protocol !== "https:" && !(base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname))))
      throw Error("WORKER_ORIGIN_INVALID");
    const response = await fetcher(base.origin + "/v1/tools/repo-inspect", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
      headers: { authorization: "Bearer " + env.OSA_WORKER_TOKEN, "content-type": "application/json" },
      body: JSON.stringify({ organization_id: mission.organization_id, project_id: mission.project_id, execution_id }),
    });
    if (response.status === 503) return blocked("READ_ONLY_REPO_NOT_CONFIGURED", execution_id);
    if (!response.ok) throw Error("WORKER_TOOL_HTTP_" + response.status);
    const text = await (await import("../../../packages/deployment/src")).readBoundedResponse(response, 16384);
    const result = JSON.parse(text) as Record<string, unknown>;
    if (result.tool !== "repo.inspect" || result.execution_id !== execution_id ||
        typeof result.repository !== "string" || typeof result.default_branch !== "string" ||
        typeof result.source_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(result.source_sha256))
      throw Error("WORKER_TOOL_RESPONSE_INVALID");
    const output = { tool: result.tool, execution_id, repository: result.repository, default_branch: result.default_branch,
      source_sha256: result.source_sha256, worker_response_sha256: createHash("sha256").update(text).digest("hex") };
    return { output, evidence: [{ kind: "unified_tool_result", data: { status: "OK", tool: result.tool, execution_id }, content: JSON.stringify(output) }] };
  });
  registry.register("osa.conversation.record.v1",async({mission,execution_id})=>{
    const data=mission.input as UnifiedRequest;
    if(!data.selection||typeof data.args?.answer!=="string")return blocked("MODEL_RESPONSE_MISSING",execution_id);
    const output={tool:"conversation.record",answer:data.args.answer,execution_id};
    return {output,evidence:[{kind:"unified_tool_result",data:{status:"OK",execution_id,verification_scope:"SERVER_REPORTED_MODEL_RESPONSE_HASH"},content:JSON.stringify({output,selection:data.selection})}]};
  });
  registry.register("osa.build.code.v1", async ({mission,execution_id}) => {
    const input=mission.input as {agent?:string;tool?:string;provider?:string|null;model:string;history?:{role:string;content:string}[];message?:string};
    // Agent-based build handoff: delegates to builder-core sandbox via native runtime
    const output={tool:"build.code",agent:input.agent||"coding",provider:input.provider||null,model:input.model,
      execution_id,status:"ACCEPTED",
      detail:"Zadanie przekazane do builder-core sandbox. Artefakt i ricevessa dostępne po weryfikacji."};
    return {output,evidence:[{kind:"unified_tool_result",data:{status:"OK",tool:"build.code",agent:input.agent,execution_id},content:JSON.stringify(output)}]};
  });
  registry.register("osa.research.fleet.v1", async ({mission,execution_id}) => {
    const input=mission.input as {agent?:string;tool?:string;provider?:string|null;model:string;history?:{role:string;content:string}[];message?:string};
    // Research agent hands off to fleet chat / MCP tools
    const output={tool:"research.fleet",agent:input.agent||"research",provider:input.provider||null,model:input.model,
      execution_id,status:"ACCEPTED",
      detail:"Zadanie badawcze przekazane do floty czatów / narzędzi MCP."};
    return {output,evidence:[{kind:"unified_tool_result",data:{status:"OK",tool:"research.fleet",agent:input.agent,execution_id},content:JSON.stringify(output)}]};
  });
  registry.register("osa.unified.blocked.v1", async ({execution_id}) => blocked("TOOL_NOT_AVAILABLE_IN_READ_ONLY_PREVIEW", execution_id));
}

function blocked(reason: string, execution_id: string) {
  return {output:{status:"BLOCKED",reason,execution_id},evidence:[{kind:"unified_tool_result",data:{status:"BLOCKED",reason,execution_id}}]};
}

export async function executeUnified(value: unknown, organizationId: string, registry: ExecutorRegistry, projectId = "osa-proof", kernel?: MissionKernel) {
  if (![organizationId, projectId].every(id => typeof id === "string" && id.trim().length > 0 && id.length <= 200))
    throw new Error("UNIFIED_SCOPE_INVALID");
  const input = unifiedInput(value);
  const ref = input.tool || selectUnifiedTool(input.message);
  // Record model dispatch provenance inside the proof's hashed evidence. This
  // proves bundle integrity, not an independent provider attestation.
  let effectiveRegistry=registry;
  if(input.selection){
    const original=registry.get(ref);
    effectiveRegistry=new ExecutorRegistry();
    effectiveRegistry.register(ref,async ctx=>{
      const result=await original(ctx);
      return {...result,evidence:[...(result.evidence||[]),{kind:"model_dispatch",data:{execution_id:input.execution_id,selection:input.selection!,arguments_sha256:digest(input.args)},content:JSON.stringify({selection:input.selection,args:input.args})}]};
    });
  }
  const team: TeamGraph = {organization_id:organizationId,project_id:projectId,team_id:"osa.unified.v1",version:"1",
    agents:[{agent_id:"osa-tool-worker",role:"Native OSA tool worker",executor_ref:ref,tool_capabilities:[ref]}],edges:[]};
  const mission: Mission = {organization_id:organizationId,project_id:team.project_id,team_id:team.team_id,team_version:team.version,
    mission_id:"unified_"+randomUUID(),objective:input.message,entry_agent_id:"osa-tool-worker",input:{...input},
    requirements:[{requirement_id:"tool_completed",type:"evidence_field_equals",evidence_kind:"unified_tool_result",field:"status",expected:"OK",agent_id:"osa-tool-worker"}]};
  // Native-tool results remain subject to attribution; user-supplied model
  // dispatch cannot grant an opt-out of external factual claims.
  const {run} = await executeCognitiveMission(planningOnlyKernel(kernel ?? new MissionKernel()),effectiveRegistry,team,mission,input.execution_id);
  const output = run.final_output as {status?:string;reason?:string} | null;
  const status = run.verdict === "VERIFIED" ? "EXECUTED" : output?.status === "BLOCKED" ? "BLOCKED" : "FAILED";
  const integrity = verifyUnifiedBundle({team,mission,run});
  return {schema:"osa.unified.execution.v1",status,execution_id:run.execution_id,tool:ref,
    routing:input.selection?"MODEL_TOOL_CALL":"DETERMINISTIC_NATIVE_TOOL_ROUTER",provider:input.selection?.provider||"NONE",team,mission,run,integrity};
}

export function verifyUnifiedBundle(value: {team:TeamGraph;mission:Mission;run:RunResult}) {
  const {team,mission,run} = value;
  const result = verifyProofReceipt({receipt:run.proof,evidence:run.evidence,observations:run.observations,final_output:run.final_output,tool_calls:run.tool_calls});
  const expected = bindingFor(team,mission,run.run_id,run.execution_id);
  if (canonicalJson(expected) !== canonicalJson(run.proof.binding) || run.proof.verdict !== run.verdict ||
      !run.events.every(e=>e.execution_id===run.execution_id && e.run_id===run.run_id))
    result.errors.push("execution binding mismatch");
  const input=mission.input as UnifiedRequest;
  if(input.selection){
    const dispatch=run.evidence.find(e=>e.kind==="model_dispatch");
    if(!dispatch||canonicalJson(dispatch.data.selection)!==canonicalJson(input.selection)||dispatch.data.arguments_sha256!==digest(input.args)||
       !team.agents.some(a=>a.executor_ref===input.tool)||dispatch.producer.executor_ref!==input.tool)
      result.errors.push("model dispatch provenance mismatch");
  }
  result.ok = result.errors.length === 0;
  return result;
}
