import { timingSafeEqual } from "node:crypto";
import { ChatDelivery } from "./chat-delivery";
import { handleDurableRequest } from "./durable";
import { executeUnified, installUnifiedTools, selectUnifiedTool, verifyUnifiedBundle } from "./unified";
import { handleTrustRequest } from "./trust";
import { handleNvidiaRequest } from "./nvidia";
import { createBuilderIntegration } from "./builder";
import { CapabilityCatalog } from "../../../packages/capabilities/src";
import { McpHttpIntegration } from "../../../packages/capabilities/src/mcp";
import { LiveExecutionRegistry, handleLiveCancel } from "./live-execution";
import { MemoryAccessError, MemoryService } from "./memory";
import { PreviewOperator } from "./preview-operator";
import { LocalOperator } from "./local-operator";
import { handleGithubAuth, readGithubSession } from "./github-auth";
import { handleSocialAuth, readSocialSession, publicProviderStatus } from "./social-auth";
import { demoTeam, demoMission, demoTemplate, demoReport, validateDemoRequest, installDemoExecutors } from "../../../packages/demo-team/src";
import { RemoteWorkspaceProvider } from "../../../packages/workspace-runtime/src";
import { Web3Service } from "../../../packages/web3/src";
import { handleWeb3Request } from "./web3";
import { PlatformControlPlane } from "../../../packages/platform/src";
import { FleetQueue } from "../../../packages/fleet/src";
import { DeploymentPlan } from "../../../packages/deployment/src";
import { createServer, IncomingMessage, Server, ServerResponse } from "node:http";
import { BrainRecallOptions, Mission, MissionRecord, RunResult, SessionRecord, TeamGraph } from "../../../packages/contracts/src";
import { enterLayer, getLayerProfile, listLayerProfiles } from "../../../packages/access-control/src";
import { createLocalDevIdentity, receiptSignerFromEnv } from "../../../packages/identity/src";
import { ExecutorRegistry, OsaRuntime, MissionKernel, MissionStore, MissionConflictError } from "../../../packages/runtime/src";
import { SessionStore } from "../../../packages/session/src";
import { validateTeamGraph } from "../../../packages/team-graph/src";
import { createBuiltinIntelligence, IntelligenceRegistry } from "../../../packages/intelligence/src";
import { CommitChanges, DatasetError, DatasetStore, verifyDatasetVersion } from "../../../packages/datasets/src";
import { EvaluatorError, EvaluatorInput, EvaluatorStore } from "../../../packages/evaluators/src";
import { ControlError, DeploymentStore, JobQueue, OrganizationStore, PERMISSIONS, PolicyInput, PolicyStore, secretStatus } from "../../../packages/control/src";
import { ExperimentError, ExperimentStore } from "../../../packages/experiments/src";
import { KnowledgeError, KnowledgeStore } from "../../../packages/knowledge/src";
import { BuildWorkspace, validateBuildWorkspace } from "./build";
import { BrainControlPlane, verifyBrainPlan } from "../../../packages/brain/src";
import { runTraceProbe, TraceInputError } from "./trace-probe";
import { digest } from "../../../packages/proof-core/src";
import { FileDurableJobStore } from "../../../packages/durable-execution/src";
import { durableMissionVisible, publishedDurableMissionIds } from "./durable-publication";
import { codingHosts } from "./coding-hosts";

// "session" (default): teams, missions, runs and run results need a DEV session.
// "open": no login, for the Vercel preview dashboard; every open-mode request acts as OPEN_MODE_SESSION.
export type AuthMode = "session" | "open";

export class AuthConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthConfigError";
  }
}

// Fails closed: unset means "session"; any value other than session or open refuses to start.
export function loadAuthMode(env: Record<string, string | undefined>): AuthMode {
  const mode = env.OSA_AUTH_MODE?.trim();
  if (!mode || mode === "session") return "session";
  if (mode === "open") return "open";
  throw new AuthConfigError("OSA_AUTH_MODE must be one of: session, open");
}

const OPEN_MODE_SESSION: SessionRecord = Object.freeze({
  session_id: "ses_open_mode",
  token: "",
  identity: Object.freeze({
    identity_id: "idn_open_mode",
    provider: "local-dev",
    subject: "local-dev:open-mode",
    display_name: "OPEN MODE (no login)",
    organization_id: "org_dev_local",
    roles: Object.freeze(["developer"]) as unknown as string[],
    verified: true,
  }),
  created_at: "1970-01-01T00:00:00.000Z",
  expires_at: "9999-12-31T23:59:59.999Z",
}) as SessionRecord;

export class ApiState {
  delivery = new ChatDelivery();
  readonly live = new LiveExecutionRegistry();
  // One saved workspace per organization/project; insertion order tracks the latest save.
  readonly buildWorkspaces = new Map<string, BuildWorkspace>();
  readonly teams = new Map<string, TeamGraph>();
  readonly missions = new Map<string, Mission>();
  readonly runs = new Map<string, RunResult>();
  readonly sessions = new SessionStore();
  readonly intelligence: IntelligenceRegistry;
  readonly datasets: DatasetStore;
  readonly evaluators: EvaluatorStore;
  readonly deployments = new DeploymentStore();
  readonly experiments = new ExperimentStore();
  readonly queue = new FleetQueue();
  readonly platform = new PlatformControlPlane(this.queue);
  readonly knowledge = new KnowledgeStore();
  readonly policies = new PolicyStore();
  readonly organizations = new OrganizationStore();
  readonly missionKernel: MissionKernel;
  readonly memory: MemoryService;
  readonly capabilities = new CapabilityCatalog();

  constructor(
    intelligence: IntelligenceRegistry = createBuiltinIntelligence(),
    datasets: DatasetStore = new DatasetStore(),
    evaluators: EvaluatorStore = new EvaluatorStore(),
    readonly authMode: AuthMode = "session",
    missionStore?: MissionStore,
    brain?: BrainControlPlane,
    readonly web3: Web3Service = new Web3Service(),
    readonly previewOperator?: PreviewOperator,
    readonly durableMissionStore?: MissionStore,
    readonly durableJobStore?: FileDurableJobStore,
    readonly localOperator?: LocalOperator
  ) {
    this.intelligence = intelligence;
    this.datasets = datasets;
    this.evaluators = evaluators;
    // Receipt signing key comes only from host env/secure vault; unset = UNAVAILABLE, invalid = fail closed.
    this.missionKernel = new MissionKernel(missionStore, undefined, brain, undefined, "ENFORCE", receiptSignerFromEnv(process.env));
    this.memory = new MemoryService(this.missionKernel.brain.memory);
    if (localOperator && (authMode !== "session" || previewOperator || !this.memory.adapter))
      throw new Error("LOCAL_MEMORY_PROFILE_REQUIRES_SCOPED_SESSION_AUTH");
    if (localOperator) this.memory.authorize(localOperator.session);
  }

  teamKey(teamId: string, version: string): string {
    return `${teamId}@${version}`;
  }
}

const MAX_JSON_BYTES = 4 * 1024 * 1024;
class RequestBodyError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}
async function readJson<T>(request: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > MAX_JSON_BYTES) throw new RequestBodyError(413, "BODY_TOO_LARGE", "Żądanie przekracza limit 4 MiB.");
    chunks.push(bytes);
  }
  let body: unknown;
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new RequestBodyError(400, "INVALID_JSON", "Nieprawidłowy JSON."); }
  if (body === null || typeof body !== "object")
    throw new RequestBodyError(400, "JSON_OBJECT_REQUIRED", "Treść żądania musi być obiektem JSON.");
  return body as T;
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify(body));
}

function bearerToken(request: IncomingMessage): string | undefined {
  const value = request.headers.authorization;
  if (!value) return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(value);
  return match?.[1];
}

function authenticatedSession(request: IncomingMessage, state: ApiState): SessionRecord | undefined {
  // This separately enabled profile accepts only its private local capability.
  // Cookies, developer sessions and request-body identity claims cannot override it.
  if (state.localOperator) return state.localOperator.authenticate(request);
  // Vercel Deployment Protection is the entry gate for this isolated Preview.
  // App-level bearer tokens (including stale ones) must never override its
  // fixed, server-bound operator identity or NeurOSA organization/project scope.
  if (state.previewOperator) return structuredClone(state.previewOperator.session);
  const token = bearerToken(request);
  const session = token ? state.sessions.get(token) : undefined;
  return session ?? readGithubSession(request) ?? readSocialSession(request) ?? (state.authMode === "open" ? structuredClone(OPEN_MODE_SESSION) : undefined);
}

function requireSession(
  request: IncomingMessage,
  response: ServerResponse,
  state: ApiState
): SessionRecord | undefined {
  const session = authenticatedSession(request, state);
  if (!session) {
    send(response, 401, {
      error: "authenticated session required",
      code: "AUTHENTICATED_SESSION_REQUIRED",
    });
    return undefined;
  }
  return session;
}

// Local-dev/open identities are explicitly development-only and have no trusted
// project grants. Real identities must carry a server-issued project membership.
function canAccessProject(session: SessionRecord, organization: string, project: string): boolean {
  const identity = session.identity;
  return identity.organization_id === organization && typeof project === "string" && project.length > 0 &&
    (identity.provider === "local-dev" || (identity.verified === true && Array.isArray(identity.project_ids) && identity.project_ids.includes(project)));
}

// Open mode has one shared identity and no tenants. Dashboard drafts carry the snapshot's own
// organization, so that identity may save and read any draft; real identities stay scoped.
function canAccessWorkspace(session: SessionRecord, team: TeamGraph): boolean {
  return session.identity.identity_id === OPEN_MODE_SESSION.identity.identity_id || canAccessProject(session, team.organization_id, team.project_id);
}

/** Sends 403 and returns false when the resource belongs to a scope the session cannot access. */
function requireScope(response: ServerResponse, session: SessionRecord, scope: { organization_id: string; project_id: string }): boolean {
  if (canAccessProject(session, scope.organization_id, scope.project_id)) return true;
  send(response, 403, { error: "TENANT_SCOPE_DENIED" });
  return false;
}

/** Never expose a nested graph or proof from another tenant through a scoped mission. */
function missionRecordScopeValid(record: MissionRecord): boolean {
  const mission = record.mission, team = record.team;
  if (!mission || !team || team.organization_id !== mission.organization_id || team.project_id !== mission.project_id) return false;
  if (record.run && !record.run.proof) return false;
  for (const receipt of [record.run?.proof, record.verification_receipt]) {
    if (receipt && (!receipt.binding || receipt.binding.organization_id !== mission.organization_id || receipt.binding.project_id !== mission.project_id)) return false;
  }
  return true;
}

export async function handleApiRequest(
  request: IncomingMessage,
  response: ServerResponse,
  registry: ExecutorRegistry,
  state = new ApiState(),
  executionDescription: Record<string, unknown> = { mode: "UNKNOWN" }
): Promise<void> {
  if (!state.platform.web3) state.platform.installWeb3(registry,state.web3);
  state.platform.syncExecutors(registry);
  // Host-controlled, default-on attribution: API requests cannot disable
  // factual checks by setting mission flags or by claiming a pure build.
  const runtime = new OsaRuntime(registry, { trustedNoExternalFacts: false });

  // A deployment pins the graph: the mission runs against the deployed version, whatever it names,
  // and only after every enabled policy allows it.
  async function runThroughDeployment(deploymentId: string, requested: Mission | undefined) {
    const deployment = state.deployments.get(deploymentId);
    if (deployment.graph.agents.some(a => a.executor_ref.startsWith("web3.") || a.executor_ref.startsWith("demo."))) throw new ControlError("Web3 requires its scoped MissionKernel path", "forbidden");
    if (deployment.status !== "ACTIVE") throw new ControlError(`deployment ${deployment.deployment_id} is ${deployment.status}, not ACTIVE`, "conflict");
    if (!requested || requested.team_id !== deployment.team_id) throw new ControlError("mission.team_id must match the deployment's team");
    const mission: Mission = { ...structuredClone(requested), team_version: deployment.team_version };
    const policy = state.policies.evaluate(deployment.graph, mission);
    if (!policy.allowed) return { deployment_id: deployment.deployment_id, graph_sha256: deployment.graph_sha256, policy, run: null };
    const run = await runtime.run(deployment.graph, mission);
    state.runs.set(run.run_id, structuredClone(run));
    return { deployment_id: deployment.deployment_id, graph_sha256: deployment.graph_sha256, policy, run };
  }

  try {
      const method = request.method ?? "GET";
      const url = new URL(request.url ?? "/", "http://localhost");
      const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);

      if (state.localOperator) {
        if (!state.localOperator.originAllowed(request)) return send(response, 403, { code: "LOCAL_OPERATOR_ORIGIN_REJECTED" });
        if (!state.localOperator.authenticate(request)) return send(response, 401, { code: "LOCAL_OPERATOR_AUTH_REQUIRED" });
        if (!state.localOperator.allowsRoute(method, url.pathname))
          return send(response, 403, { code: "LOCAL_MEMORY_PROFILE_ROUTE_DISABLED", model_execution: "DISABLED" });
      }

      if (state.previewOperator && !state.previewOperator.sameOriginMutation(request))
        return send(response, 403, { code: "PREVIEW_ORIGIN_REJECTED", error: "Operacja wymaga tego samego chronionego originu Preview." });
      
      // Trust metadata and signature verification do not read tenant state.
      // Never pass client-asserted keys as independently authenticated identities.
      if (!state.previewOperator && await handleTrustRequest(request, response, url)) return;

      // The private historical Preview remains protected by its pinned server identity.
      // Production GitHub sessions are accepted only after HMAC verification and ID allowlisting.
      if ((state.previewOperator || (state.authMode === "open" && process.env.VERCEL !== "1")) &&
          (url.pathname.startsWith("/auth/github/") || url.pathname === "/auth/providers"))
        return send(response,404,{code:"LOGIN_DISABLED"});
      // Public GitHub and owner GitHub share one registered OAuth callback; signed state selects the flow.
      if (!state.previewOperator && await handleSocialAuth(request,response)) return;
      if (!state.previewOperator && await handleGithubAuth(request,response)) return;
      if (state.authMode === "open" && parts[0] === "auth")
        return send(response, 404, { code: "LOGIN_DISABLED" });
      // Public OAuth authenticates a person but does not provision a tenant.
      // Until durable per-user workspaces and route-level tenant enforcement exist,
      // unprovisioned visitors must not execute, mutate or read shared global state.
      const social = readSocialSession(request);
      if (social && !social.identity.roles.includes("operator") &&
        !["/session","/auth/providers","/build/status","/memory/status"].includes(url.pathname))
        return send(response,403,{code:"USER_WORKSPACE_NOT_PROVISIONED"});
      if (method === "GET" && url.pathname === "/memory/status")
        return send(response, 200, await state.memory.status(authenticatedSession(request, state)));
      // Configuring private memory closes all data routes, including mission plans,
      // evidence and run reads. Otherwise open/dev-login could bypass the chat gate.
      if (state.memory.adapter && !["/build/status", "/auth/providers", "/auth/dev-login", "/session", "/session/logout", "/layers"].includes(url.pathname))
        state.memory.authorize(authenticatedSession(request, state));
      if (parts[0] === "memory") {
        const session = requireSession(request, response, state);
        if (!session) return;
        if (method === "POST" && parts[1] === "diagnostic" && parts.length === 2) {
          // Protected Preview or the separate authenticated loopback profile.
          // Production, generic OAuth and anonymous modes do not get this write-test.
          if (!state.previewOperator && !state.localOperator) return send(response, 404, { code: "MEMORY_DIAGNOSTIC_PREVIEW_ONLY" });
          try { return send(response, 200, await state.memory.diagnostic(session)); }
          catch { return send(response, 502, { code: "MEMORY_DIAGNOSTIC_FAILED", error: "Nie udało się udowodnić pełnego cyklu zapisu i recall." }); }
        }
        if (state.localOperator && method === "POST" && ["remember", "recall"].includes(parts[1]) && parts.length === 2) {
          const body = await readJson<{ conversation_id?: unknown; text?: unknown; query?: unknown; options?: BrainRecallOptions }>(request);
          if (!body || typeof body.conversation_id !== "string" || !/^[A-Za-z0-9_.:-]{1,128}$/.test(body.conversation_id))
            return send(response, 400, { code: "MEMORY_INPUT_INVALID" });
          const content = parts[1] === "remember" ? body.text : body.query;
          if (typeof content !== "string" || !content.trim() || content.length > 20000)
            return send(response, 400, { code: "MEMORY_INPUT_INVALID" });
          try {
            return send(response, 200, parts[1] === "remember"
              ? await state.memory.remember(session, body.conversation_id, content)
              : await state.memory.recall(session, body.conversation_id, content, body.options));
          } catch (error) {
            if (error instanceof MemoryAccessError) throw error;
            return send(response, 502, { code: "MEMORY_IO_UNCONFIRMED" });
          }
        }
        if (method === "GET" && parts[1] === "receipts" && parts.length === 3) {
          if (!state.memory.adapter) return send(response, 503, { error: "Pamięć NeurOSA nie jest skonfigurowana." });
          try { return send(response, 200, await state.memory.read(session, parts[2])); }
          catch (error) {
            if (error instanceof MemoryAccessError) throw error;
            return send(response, 502, { error: "Nie udało się odczytać i zweryfikować dowodu pamięci.", code: "MEMORY_RECEIPT_REJECTED" });
          }
        }
        return send(response, 404, { error: "Trasa pamięci nie istnieje." });
      }

      if (parts[0] === "durable") {
        const session=requireSession(request,response,state);
        if(!session)return;
        const project=state.memory.adapter?.binding?.project_id??"project_chat_delivery";
        if(!session.identity.organization_id||!canAccessProject(session,session.identity.organization_id,project))
          return send(response,403,{error:"TENANT_SCOPE_DENIED"});
        return handleDurableRequest(request,response,session,project);
      }

      if (parts[0] === "unified") {
        const session = requireSession(request,response,state);
        if (!session) return;
        if (method === "POST" && ["/unified/execute","/unified/verify"].includes(url.pathname)) {
          const chunks:Buffer[]=[];let size=0;
          for await (const chunk of request) { size+=Buffer.byteLength(chunk); if(size>512000)return send(response,413,{status:"BLOCKED",error:"UNIFIED_BODY_TOO_LARGE"});chunks.push(Buffer.from(chunk)); }
          let body:unknown;try {body=JSON.parse(Buffer.concat(chunks).toString("utf8"));} catch {return send(response,400,{status:"BLOCKED",error:"UNIFIED_INVALID_JSON"});}
          if(url.pathname === "/unified/verify") {
            try {return send(response,200,verifyUnifiedBundle(body as Parameters<typeof verifyUnifiedBundle>[0]));}
            catch {return send(response,400,{ok:false,errors:["UNIFIED_INVALID_BUNDLE"]});}
          }
          if (state.localOperator && ((body as { tool?: unknown })?.tool !== undefined ||
              typeof (body as { message?: unknown })?.message !== "string" ||
              selectUnifiedTool((body as { message: string }).message) !== "osa.crypto.sha256.v1"))
            return send(response, 403, { status: "BLOCKED", error: "LOCAL_MEMORY_PROFILE_NATIVE_SHA256_ONLY" });
          if((body as {tool?:unknown})?.tool!==undefined){
            const configured=process.env.OSA_UNIFIED_RUNTIME_TOKEN;
            const supplied=String(request.headers.authorization||"").replace(/^Bearer /,"");
            if(!configured||configured.length<32||Buffer.byteLength(supplied)!==Buffer.byteLength(configured)||
              !timingSafeEqual(Buffer.from(supplied),Buffer.from(configured)))
              return send(response,403,{status:"BLOCKED",error:"MODEL_DISPATCH_SERVICE_AUTH_REQUIRED"});
          }
          if(!session.identity.organization_id)return send(response,403,{status:"BLOCKED",error:"UNIFIED_ORGANIZATION_REQUIRED"});
          // Recheck the server-bound organization/project before invoking a tool.
          // Browser-supplied scope never selects the execution or memory tenant.
          const memoryScope = state.memory.adapter ? state.memory.scope(session, "unified-execute") : undefined;
          installUnifiedTools(registry);
          let result;
          try {result = await executeUnified(body,session.identity.organization_id,registry,memoryScope?.project_id,state.missionKernel);}
          catch {return send(response,400,{status:"BLOCKED",error:"UNIFIED_INVALID_INPUT"});}
          state.runs.set(result.run.run_id,structuredClone(result.run));
          state.teams.set(state.teamKey(result.team.team_id,result.team.version),result.team);
          state.missions.set(result.mission.mission_id,result.mission);
          if (state.memory.adapter && result.status === "EXECUTED") {
            try { return send(response, 200, { ...result, memory_write: await state.memory.recordExecution(session, result) }); }
            catch { return send(response, 502, { error: "Wykonanie zakończono, ale nie potwierdzono zapisu pamięci. Nie ponawiaj automatycznie narzędzia.", code: "MEMORY_WRITE_UNCONFIRMED", execution_id: result.execution_id, run_id: result.run.run_id }); }
          }
          return send(response,200,result);
        }
        return send(response,404,{status:"BLOCKED",error:"UNIFIED_ROUTE_NOT_FOUND"});
      }

      if (url.pathname === "/trace-probe" && method === "POST") {
        const session = requireSession(request, response, state);
        if (!session) return;
        if (!session.identity.organization_id) return send(response, 403, {task_status:"BLOCKED", code:"ORGANIZATION_REQUIRED"});
        const length = Number(request.headers["content-length"] ?? 0);
        if (!Number.isSafeInteger(length) || length < 0 || length > 7000)
          return send(response,413,{task_status:"BLOCKED",code:"BODY_TOO_LARGE"});
        const buffers: Buffer[] = [];
        let size = 0;
        for await (const chunk of request) {
          size += Buffer.byteLength(chunk);
          if (size > 7000) return send(response,413,{task_status:"BLOCKED",code:"BODY_TOO_LARGE"});
          buffers.push(Buffer.from(chunk));
        }
        let body: unknown;
        try { body = JSON.parse(Buffer.concat(buffers).toString("utf8")); }
        catch { return send(response,400,{task_status:"BLOCKED",code:"BAD_JSON"}); }
        try {
          const result = await runTraceProbe(body, session.identity.organization_id, {
            layers: listLayerProfiles(),
            build_status: {mode: executionDescription.mode,auth_mode:state.authMode,
              executor_count:registry.refs().length,mission_persistence:state.missionKernel.store.persistence},
          });
          state.runs.set(result.run.run_id, structuredClone(result.run));
          return send(response,200,result);
        } catch (error) {
          if (error instanceof TraceInputError) return send(response,422,{task_status:"BLOCKED",code:error.code});
          throw error;
        }
      }

      if(url.pathname==="/chat/live-cancel"){
        const session=requireSession(request,response,state);
        if(!session)return;
        return handleLiveCancel(request,response,session,state.live);
      }
      if (["/chat/delivery/status","/chat/delivery"].includes(url.pathname)) {
        const session = requireSession(request,response,state);
        if (!session) return;
        if ((url.pathname.endsWith("/status") && method !== "GET") || (!url.pathname.endsWith("/status") && method !== "POST"))
          return send(response,405,{code:"METHOD_NOT_ALLOWED"});
        return state.delivery.handle(request,response,session,state.missionKernel,state.memory,state.live);
      }
      if (parts[0] === "nvidia") {
        const session = requireSession(request, response, state);
        if (!session) return;
        return handleNvidiaRequest(request, response, url.pathname, state.memory, session, state.live, undefined, undefined, state.missionKernel);
      }

      if (parts[0] === "builder") {
        const session = requireSession(request, response, state);
        if (!session) return;
        const builder = createBuilderIntegration(state.memory);
        if (url.pathname.endsWith("/status") && request.method === "GET") {
          return send(response, 200, builder.status());
        }
        return builder.handle(request, response, session);
      }

      if (parts[0] === "capabilities") {
        const session = requireSession(request, response, state);
        if (!session) return;
        if (request.method === "GET" && parts.length === 1) {
          return send(response, 200, { capabilities: state.capabilities.list(), count: state.capabilities.list().length });
        }
        if (request.method === "POST" && parts.length === 2 && parts[1] === "mcp/register") {
          // Registration makes the server call a caller-supplied URL, so it is operator-only.
          if (!session.identity.roles.includes("operator")) return send(response, 403, { error: "OPERATOR_REQUIRED", code: "OPERATOR_REQUIRED" });
          const body = await readJson<{ url: string; token?: string; server_id: string; version: string }>(request);
          if (!body.url || !body.server_id || !body.version) {
            return send(response, 400, { error: "MCP_CONFIG_REQUIRED", code: "MCP_CONFIG_REQUIRED" });
          }
          try {
            const mcp = new McpHttpIntegration({ url: body.url, token: body.token, server_id: body.server_id, version: body.version });
            await mcp.register(state.capabilities);
            return send(response, 200, { ok: true, server_id: body.server_id, registered: state.capabilities.list().length });
          } catch (e) {
            return send(response, 502, { error: e instanceof Error ? e.message : String(e), code: "MCP_REGISTER_FAILED" });
          }
        }
        return send(response, 404, { error: "CAPABILITIES_NOT_FOUND", code: "CAPABILITIES_NOT_FOUND" });
      }

      if (parts[0] === "templates" && parts[1] === "delivery-lab") {
        const session = requireSession(request,response,state);
        if (!session) return;
        const organization_id = session.identity.organization_id;
        if (!organization_id) return send(response,403,{error:"DEMO_ORGANIZATION_REQUIRED"});
        const options = {executionMode:String(executionDescription.mode ?? "UNKNOWN"),
          workspace:process.env.OSA_WORKER_BASE_URL && process.env.OSA_WORKER_TOKEN ? new RemoteWorkspaceProvider({baseUrl:process.env.OSA_WORKER_BASE_URL,token:process.env.OSA_WORKER_TOKEN}) : undefined};
        if (method === "GET" && parts.length === 2) return send(response,200,demoTemplate(options));
        if (method === "POST" && parts.length === 3 && parts[2] === "runs") {
          const input = validateDemoRequest(await readJson(request));
          installDemoExecutors(registry,options);
          state.platform.syncExecutors(registry);
          const team = demoTeam({organization_id,project_id:"project_delivery_lab"});
          const mission = demoMission(input,team);
          await state.missionKernel.create(mission,team);
          state.teams.set(state.teamKey(team.team_id,team.version),structuredClone(team));
          state.missions.set(mission.mission_id,structuredClone(mission));
          await state.missionKernel.plan(mission.mission_id,registry);
          const run = await state.missionKernel.execute(mission.mission_id,registry);
          state.runs.set(run.run_id,structuredClone(run));
          const record = (await state.missionKernel.get(mission.mission_id))!;
          return send(response,201,{template:demoTemplate(options),report:demoReport(record),record,run});
        }
        if (method === "GET" && parts.length === 4 && parts[2] === "missions") {
          const record = await state.missionKernel.get(parts[3]);
          if (!record || !record.team.team_id.startsWith("osa.delivery-lab:")) return send(response,404,{error:"DEMO_MISSION_NOT_FOUND"});
          if (record.mission.organization_id !== organization_id) return send(response,403,{error:"DEMO_SCOPE_DENIED"});
          return send(response,200,{report:demoReport(record),record});
        }
        return send(response,404,{error:"DEMO_ROUTE_NOT_FOUND"});
      }

      if (parts[0] === "web3") {
        const session = requireSession(request,response,state);
        if (!session) return;
        return handleWeb3Request(request,response,state,registry,session);
      }

      if (parts[0] === "platform") {
        const session = requireSession(request,response,state);
        if (!session) return;
        if (method === "GET" && url.pathname === "/platform/status") return send(response,200,state.platform.describe(session.identity.organization_id));
        if (method === "POST" && url.pathname === "/platform/deployments/review") {
          const plan = await readJson<DeploymentPlan>(request);
          if (plan.organization_id !== session.identity.organization_id) return send(response,403,{ error: "PLATFORM_SCOPE_DENIED" });
          const record = await state.missionKernel.get(plan.mission_id);
          if (!record || record.mission.organization_id !== plan.organization_id || record.mission.project_id !== plan.project_id) return send(response,404,{ error: "MISSION_NOT_FOUND_IN_SCOPE" });
          return send(response,200,state.platform.reviewDeployment(plan));
        }
        return send(response,404,{ error: "PLATFORM_ROUTE_NOT_FOUND" });
      }

      if (method === "GET" && url.pathname === "/auth/providers") {
        return send(response, 200, [
          { provider: "local-dev", enabled: process.env.VERCEL !== "1", mode: "DEV_ONLY" },
          { provider: "google", enabled: publicProviderStatus().google, mode: publicProviderStatus().google ? "OAUTH_ENABLED" : "OIDC_NOT_CONFIGURED" },
          { provider: "github", enabled: publicProviderStatus().github, mode: publicProviderStatus().github ? "OAUTH_ENABLED" : "OAUTH_NOT_CONFIGURED" },
          { provider: "microsoft", enabled: false, mode: "OIDC_NOT_CONFIGURED" },
        ]);
      }

      if (method === "POST" && url.pathname === "/auth/dev-login") {
        if (process.env.VERCEL === "1" && process.env.VERCEL_ENV === "production" && state.authMode === "session") return send(response,404,{code:"DEV_LOGIN_DISABLED"});
        const body = await readJson<{ display_name?: string; email?: string }>(request);
        const identity = createLocalDevIdentity({
          display_name: body.display_name ?? "",
          email: body.email,
        });
        const session = state.sessions.create(identity);
        return send(response, 201, { identity, session });
      }

      if (method === "GET" && url.pathname === "/session") {
        const session = requireSession(request, response, state);
        if (!session) return;
        return send(response, 200, {
          session_id: session.session_id,
          identity: session.identity,
          created_at: session.created_at,
          expires_at: session.expires_at,
        });
      }

      if (method === "POST" && url.pathname === "/session/logout") {
        const token = bearerToken(request);
        if (!token || !state.sessions.revoke(token)) {
          return send(response, 401, {
            error: "authenticated session required",
            code: "AUTHENTICATED_SESSION_REQUIRED",
          });
        }
        return send(response, 200, { revoked: true });
      }

      if (url.pathname === "/build/status" && method === "GET") {
        return send(response, 200, { ...executionDescription, auth_mode: state.authMode, executors: registry.refs(), persistence: "PROCESS_MEMORY", mission_persistence: state.missionKernel.store.persistence, brain: state.missionKernel.brain.describe(), protocols: { MCP: "UNSUPPORTED", A2A: "UNSUPPORTED" }, coding_hosts: codingHosts() });
      }

      if (url.pathname === "/build/workspace" && method === "GET") {
        const session = requireSession(request, response, state);
        if (!session) return;
        const workspace = [...state.buildWorkspaces.values()].reverse().find(w => canAccessWorkspace(session, w.team));
        return workspace ? send(response, 200, workspace) : send(response, 404, { error: "Build workspace not saved in this process" });
      }
      if (url.pathname === "/build/workspace" && method === "POST") {
        // Saving a workspace registers its Team Graph, so it needs the same session and scope checks as POST /teams.
        const session = requireSession(request, response, state);
        if (!session) return;
        const workspace = await readJson<BuildWorkspace>(request);
        validateBuildWorkspace(workspace);
        const graph = workspace.team;
        if (!canAccessWorkspace(session, graph)) return send(response, 403, { error: "TENANT_SCOPE_DENIED" });
        const existing = state.teams.get(state.teamKey(graph.team_id, graph.version));
        if (existing && (existing.organization_id !== graph.organization_id || existing.project_id !== graph.project_id)) return send(response, 409, { error: "TEAM_SCOPE_CONFLICT" });
        if (graph.agents.some(a => a.executor_ref.startsWith("demo."))) return send(response,403,{error:"DEMO_MANAGED_TEMPLATE_REQUIRED"});
        const scopeKey = JSON.stringify([graph.organization_id, graph.project_id]);
        state.buildWorkspaces.delete(scopeKey);
        state.buildWorkspaces.set(scopeKey, structuredClone(workspace));
        state.teams.set(state.teamKey(graph.team_id, graph.version), structuredClone(graph));
        return send(response, 201, { ...workspace, persistence: "PROCESS_MEMORY" });
      }

      if (method === "GET" && url.pathname === "/layers") {
        return send(response, 200, listLayerProfiles());
      }

      if (parts[0] === "layers" && parts.length === 2 && method === "GET") {
        const layer = getLayerProfile(parts[1]);
        return layer
          ? send(response, 200, layer)
          : send(response, 404, { error: "layer not found" });
      }

      if (parts[0] === "layers" && parts.length === 3 && parts[2] === "enter" && method === "POST") {
        const session = authenticatedSession(request, state);
        const decision = enterLayer(parts[1], session?.identity);
        if (!decision) return send(response, 404, { error: "layer not found" });
        if (decision.decision === "GATED" && decision.gate?.code === "AUTHENTICATED_SESSION_REQUIRED") {
          return send(response, 401, decision);
        }
        return send(response, 200, decision);
      }

      if (method === "GET" && url.pathname === "/intelligence") {
        return send(response, 200, await state.intelligence.reportAll());
      }

      if (method === "GET" && parts[0] === "intelligence" && parts.length === 2) {
        const report = await state.intelligence.report(parts[1]);
        return report ? send(response, 200, report) : send(response, 404, { error: "intelligence module not found" });
      }

      if (parts[0] === "datasets") {
        // Reads are public; every write needs a session.
        if (method !== "GET" && !requireSession(request, response, state)) return;
        const asOf = url.searchParams.get("as_of") ?? undefined;
        if (parts.length === 1 && method === "POST") {
          const body = await readJson<Parameters<DatasetStore["create"]>[0]>(request);
          return send(response, 201, state.datasets.create(body));
        }
        if (parts.length === 1 && method === "GET") return send(response, 200, state.datasets.list());
        if (parts.length === 2 && method === "GET") return send(response, 200, state.datasets.get(parts[1], asOf));
        if (parts.length === 3 && parts[2] === "versions" && method === "GET") return send(response, 200, state.datasets.listVersions(parts[1]));
        if (parts.length === 3 && parts[2] === "versions" && method === "POST") {
          return send(response, 201, state.datasets.commit(parts[1], await readJson<CommitChanges>(request)));
        }
        if (parts.length === 3 && parts[2] === "verify" && method === "GET") {
          return send(response, 200, verifyDatasetVersion(state.datasets.get(parts[1], asOf)));
        }
        if (parts.length === 4 && parts[2] === "tags" && method === "PUT") {
          const body = await readJson<{ version: number }>(request);
          return send(response, 200, state.datasets.tag(parts[1], parts[3], body.version));
        }
      }

      if (parts[0] === "deployments") {
        if (parts.length === 1 && method === "GET") return send(response, 200, state.deployments.list());
        const session = requireSession(request, response, state);
        if (!session) return;
        if (parts.length === 1 && method === "POST") {
          const body = await readJson<{ team_id?: string; version?: string; environment: string; note?: string }>(request);
          const team = state.teams.get(state.teamKey(String(body.team_id), String(body.version)));
          if (!team) return send(response, 404, { error: "team version not found; register it with POST /teams first" });
          if (!requireScope(response, session, team)) return;
          return send(response, 201, state.deployments.deploy({ team, environment: body.environment, note: body.note }));
        }
        // Every other route addresses one deployment; its pinned graph carries the owning scope.
        if (parts.length >= 2 && parts[1] !== "rollback" && !requireScope(response, session, state.deployments.get(parts[1]).graph)) return;
        if (parts.length === 2 && method === "GET") return send(response, 200, state.deployments.get(parts[1]));
        if (parts.length === 3 && parts[2] === "promote" && method === "POST") {
          const body = await readJson<{ note?: string }>(request);
          return send(response, 201, state.deployments.promote(parts[1], body.note));
        }
        if (parts.length === 2 && parts[1] === "rollback" && method === "POST") {
          const body = await readJson<{ team_id: string; environment: string }>(request);
          const owned = state.deployments.list().find(item => item.team_id === body.team_id && item.environment === body.environment && item.status === "ACTIVE");
          if (owned && !requireScope(response, session, owned.graph)) return;
          if (owned?.replaces && !requireScope(response, session, state.deployments.get(owned.replaces).graph)) return;
          return send(response, 200, state.deployments.rollback(body.team_id, body.environment));
        }
        if (parts.length === 3 && parts[2] === "run" && method === "POST") {
          const body = await readJson<{ mission: Mission }>(request);
          if (body.mission && !requireScope(response, session, body.mission)) return;
          const out = await runThroughDeployment(parts[1], body.mission);
          if (!out.policy.allowed) return send(response, 403, { error: "blocked by policy", code: "POLICY_DENIED", policy: out.policy });
          return send(response, 201, out);
        }
      }

      if (parts[0] === "experiments") {
        if (parts.length === 1 && method === "GET") return send(response, 200, state.experiments.list());
        if (parts.length === 2 && parts[1] === "compare" && method === "GET") {
          return send(response, 200, state.experiments.compare(String(url.searchParams.get("a")), String(url.searchParams.get("b"))));
        }
        if (parts.length === 2 && method === "GET") return send(response, 200, state.experiments.get(parts[1]));
        if (parts.length === 1 && method === "POST") {
          const session = requireSession(request, response, state);
          if (!session) return;
          const body = await readJson<{ name?: string; dataset_id: string; as_of?: string; team_id: string; version: string; evaluator_ids: string[]; split?: string }>(request);
          const graph = state.teams.get(state.teamKey(String(body.team_id), String(body.version)));
          if (!graph) return send(response, 404, { error: "team version not found; register it with POST /teams first" });
          if (!requireScope(response, session, graph)) return;
          const dataset = state.datasets.get(body.dataset_id, body.as_of);
          const experiment = await state.experiments.run({
            name: body.name, dataset, graph, evaluators: state.evaluators, evaluator_ids: body.evaluator_ids, split: body.split,
            runMission: (g, m) => runtime.run(g, m), onRun: (run) => state.runs.set(run.run_id, structuredClone(run)),
          });
          return send(response, 201, experiment);
        }
      }

      if (parts[0] === "queue") {
        if (parts.length === 1 && method === "GET") return send(response, 200, state.queue.list());
        const session = requireSession(request, response, state);
        if (!session) return;
        if (parts.length === 1 && method === "POST") {
          const body = await readJson<{ mission_id: string; run_at?: string; deployment_id?: string }>(request);
          const mission = state.missions.get(body.mission_id);
          if (!mission) return send(response, 404, { error: "mission not found; register it with POST /missions first" });
          if (!requireScope(response, session, mission)) return;
          if (body.deployment_id && !requireScope(response, session, state.deployments.get(body.deployment_id).graph)) return;
          return send(response, 201, state.queue.enqueue(body));
        }
        if (parts.length === 2 && parts[1] === "drain" && method === "POST") {
          const body = await readJson<{ max?: number }>(request);
          const done = [];
          for (const job of state.queue.takeDue(body.max ?? 10)) {
            try {
              const mission = state.missions.get(job.mission_id);
              if (!mission) throw new Error(`mission not found: ${job.mission_id}`);
              if (job.deployment_id) {
                const out = await runThroughDeployment(job.deployment_id, mission);
                if (!out.run) throw new Error(`blocked by policy: ${out.policy.decisions.filter((d) => !d.ok).map((d) => d.policy_id).join(", ")}`);
                done.push(state.queue.finish(job.job_id, { run_id: out.run.run_id, verdict: out.run.verdict }));
              } else {
                const graph = state.teams.get(state.teamKey(mission.team_id, mission.team_version));
                if (!graph) throw new Error(`team version not found: ${mission.team_id} v${mission.team_version}`);
                const run = await runtime.run(graph, mission);
                state.runs.set(run.run_id, structuredClone(run));
                done.push(state.queue.finish(job.job_id, { run_id: run.run_id, verdict: run.verdict }));
              }
            } catch (error) {
              done.push(state.queue.finish(job.job_id, { error: error instanceof Error ? error.message : String(error) }));
            }
          }
          return send(response, 200, done);
        }
        const queued = parts.length === 2 && method === "DELETE" ? state.queue.list().find(job => job.job_id === parts[1]) : undefined;
        const queuedMission = queued && state.missions.get(queued.mission_id);
        if (queuedMission && !requireScope(response, session, queuedMission)) return;
        if (parts.length === 2 && method === "DELETE") return send(response, 200, state.queue.cancel(parts[1]));
      }

      if (parts[0] === "knowledge") {
        if (parts.length === 1 && method === "GET") return send(response, 200, state.knowledge.list());
        if (parts.length === 2 && method === "GET") return send(response, 200, state.knowledge.documents(parts[1]));
        if (parts.length === 3 && parts[2] === "search" && method === "POST") {
          const body = await readJson<{ query: string; k?: number }>(request);
          return send(response, 200, state.knowledge.search(parts[1], body.query, body.k));
        }
        if (parts.length === 4 && parts[2] === "documents" && method === "GET") return send(response, 200, state.knowledge.get(parts[1], parts[3]));
        if (parts.length === 3 && parts[2] === "documents" && method === "POST") {
          if (!requireSession(request, response, state)) return;
          return send(response, 201, state.knowledge.add(parts[1], await readJson<{ doc_id: string; title?: string; source?: string; text: string }>(request)));
        }
      }

      if (parts[0] === "policies") {
        if (parts.length === 1 && method === "GET") return send(response, 200, state.policies.list());
        const session = requireSession(request, response, state);
        if (!session) return;
        if (parts.length === 1 && method === "POST") return send(response, 201, state.policies.add(await readJson<PolicyInput>(request)));
        if (parts.length === 2 && parts[1] === "evaluate" && method === "POST") {
          const body = await readJson<{ team_id: string; version: string; mission?: Mission }>(request);
          const team = state.teams.get(state.teamKey(String(body.team_id), String(body.version)));
          if (!team) return send(response, 404, { error: "team version not found" });
          if (!requireScope(response, session, team)) return;
          return send(response, 200, state.policies.evaluate(team, body.mission));
        }
        if (parts.length === 2 && method === "DELETE") { state.policies.remove(parts[1]); return send(response, 200, { removed: parts[1] }); }
      }

      if (parts[0] === "organizations" && parts.length === 1) {
        if (!requireSession(request, response, state)) return;
        if (method === "GET") {
          const observed = [
            ...[...state.teams.values()].map((t) => ({ organization_id: t.organization_id, project_id: t.project_id })),
            ...[...state.missions.values()].map((m) => ({ organization_id: m.organization_id, project_id: m.project_id })),
            ...[...state.runs.values()].map((r) => ({ organization_id: r.proof.organization_id, project_id: r.proof.project_id })),
          ];
          return send(response, 200, state.organizations.list(observed));
        }
        if (method === "POST") {
          return send(response, 201, state.organizations.register(await readJson<{ organization_id: string; name: string; projects?: string[] }>(request)));
        }
      }

      if (url.pathname === "/secrets" && method === "GET") {
        if (!requireSession(request, response, state)) return;
        return send(response, 200, secretStatus(process.env));
      }

      if (url.pathname === "/permissions" && method === "GET") {
        const session = authenticatedSession(request, state);
        return send(response, 200, { auth_mode: state.authMode, identity: session ? { identity_id: session.identity.identity_id, roles: session.identity.roles } : null, permissions: PERMISSIONS });
      }

      if (parts[0] === "evaluators") {
        // Definitions are public to read; registering one needs a session.
        if (method !== "GET" && !requireSession(request, response, state)) return;
        if (parts.length === 1 && method === "POST") return send(response, 201, state.evaluators.register(await readJson<EvaluatorInput>(request)));
        if (parts.length === 1 && method === "GET") return send(response, 200, state.evaluators.list());
        if (parts.length === 2 && method === "GET") return send(response, 200, state.evaluators.get(parts[1]));
      }

      if (parts[0] === "runs" && parts.length === 3 && (parts[2] === "evaluations" || parts[2] === "labels")) {
        const session = requireSession(request, response, state);
        if (!session) return;
        const run = state.runs.get(parts[1]);
        if (!run) return send(response, 404, { error: "run not found" });
        if (!requireScope(response, session, run.proof)) return;
        if (parts[2] === "evaluations" && method === "GET") return send(response, 200, state.evaluators.resultsFor(run.run_id));
        if (parts[2] === "evaluations" && method === "POST") {
          const body = await readJson<{ evaluator_ids: string[]; example?: { dataset_id: string; as_of?: string; example_id: string } }>(request);
          const dataset = body.example ? state.datasets.get(body.example.dataset_id, body.example.as_of) : undefined;
          return send(response, 201, state.evaluators.evaluate(run, body.evaluator_ids, { dataset, example_id: body.example?.example_id }));
        }
        if (parts[2] === "labels" && method === "POST") {
          return send(response, 201, state.evaluators.label(run, await readJson<{ evaluator_id: string; labeler: string; score: number; comment?: string }>(request)));
        }
      }

      if (method === "POST" && url.pathname === "/teams") {
        const session = requireSession(request, response, state);
        if (!session) return;
        const graph = await readJson<TeamGraph>(request);
        validateTeamGraph(graph);
        if (!canAccessProject(session, graph.organization_id, graph.project_id)) return send(response, 403, { error: "TENANT_SCOPE_DENIED" });
        const existing = state.teams.get(state.teamKey(graph.team_id, graph.version));
        if (existing && (existing.organization_id !== graph.organization_id || existing.project_id !== graph.project_id)) return send(response, 409, { error: "TEAM_SCOPE_CONFLICT" });
        if (graph.agents.some(a => a.executor_ref.startsWith("demo."))) return send(response,403,{error:"DEMO_MANAGED_TEMPLATE_REQUIRED"});
        state.teams.set(state.teamKey(graph.team_id, graph.version), structuredClone(graph));
        return send(response, 201, graph);
      }

      if (method === "GET" && parts[0] === "teams" && parts.length === 2) {
        const session = requireSession(request, response, state);
        if (!session) return;
        const version = url.searchParams.get("version");
        if (!version) return send(response, 400, { error: "version query parameter is required" });
        const graph = state.teams.get(state.teamKey(parts[1], version));
        if (graph && !canAccessProject(session, graph.organization_id, graph.project_id)) return send(response, 403, { error: "TENANT_SCOPE_DENIED" });
        return graph ? send(response, 200, graph) : send(response, 404, { error: "team not found" });
      }

      if (method === "GET" && url.pathname === "/missions") {
        const session = requireSession(request, response, state);
        if (!session) return;
        const organization = session.identity.organization_id;
        if (!organization) return send(response, 403, { error: "TENANT_SCOPE_DENIED" });
        const [sources, published] = await Promise.all([
          Promise.all([state.missionKernel.store.list(organization), state.durableMissionStore?.list(organization) ?? Promise.resolve([])]),
          state.durableJobStore ? publishedDurableMissionIds(state.durableJobStore) : Promise.resolve(undefined),
        ]);
        const records = new Map<string, { record: (typeof sources)[number][number]; storage_source: string }>();
        for (const [index, entries] of sources.entries()) for (const record of entries) {
          if (!canAccessProject(session, record.mission.organization_id, record.mission.project_id)) continue;
          if (index === 1 && published && !durableMissionVisible(record, published)) continue;
          if (!missionRecordScopeValid(record)) return send(response, 409, {error:"MISSION_SCOPE_INCONSISTENT"});
          const previous = records.get(record.mission.mission_id);
          if (previous && digest(previous.record) !== digest(record)) return send(response, 409, { error:"MISSION_STORE_ID_CONFLICT" });
          records.set(record.mission.mission_id, { record, storage_source: previous ? "API_AND_DURABLE" : index ? "DURABLE" : "API" });
        }
        return send(response, 200, [...records.values()].map(({record,storage_source})=>({...record,storage_source})));
      }

      if (method === "POST" && url.pathname === "/missions") {
        const session = requireSession(request, response, state);
        if (!session) return;
        const mission = await readJson<Mission>(request);
        if (!canAccessProject(session, mission.organization_id, mission.project_id)) return send(response, 403, { error: "TENANT_SCOPE_DENIED" });
        const graph = state.teams.get(state.teamKey(mission.team_id, mission.team_version));
        if (graph && !canAccessProject(session, graph.organization_id, graph.project_id)) return send(response, 403, { error: "TENANT_SCOPE_DENIED" });
        if (!graph) return send(response, 404, { error: "team version not found" });
        if (graph.agents.some(a => a.executor_ref.startsWith("demo."))) return send(response,403,{error:"DEMO_MANAGED_TEMPLATE_REQUIRED"});
        await state.missionKernel.create(mission, graph);
        state.missions.set(mission.mission_id, structuredClone(mission));
        return send(response, 201, mission);
      }

      if (parts[0] === "missions" && parts.length >= 2 && parts.length <= 3) {
        const session = requireSession(request, response, state);
        if (!session) return;
        const primary = await state.missionKernel.get(parts[1]);
        const secondary = await state.durableMissionStore?.get(parts[1]);
        const published = state.durableJobStore ? await publishedDurableMissionIds(state.durableJobStore) : undefined;
        if (secondary && published && !durableMissionVisible(secondary, published)) return send(response, 404, {error:"DURABLE_RESULT_NOT_PUBLISHED"});
        const available = [primary, secondary].filter((item): item is NonNullable<typeof item> => !!item && canAccessProject(session, item.mission.organization_id, item.mission.project_id));
        if (available.length === 2 && digest(available[0]) !== digest(available[1])) return send(response, 409, {error:"MISSION_STORE_ID_CONFLICT"});
        const record = available[0];
        if (!record && (primary || secondary)) return send(response, 403, { error: "TENANT_SCOPE_DENIED" });
        if (!record) return send(response, 404, { error: "mission not found" });
        if (!available.every(missionRecordScopeValid)) return send(response, 409, {error:"MISSION_SCOPE_INCONSISTENT"});
        if (!canAccessProject(session, record.mission.organization_id, record.mission.project_id)) return send(response, 403, { error: "TENANT_SCOPE_DENIED" });
        if (method === "GET" && parts.length === 2) return send(response, 200, {...record,storage_source:available.length === 2 ? "API_AND_DURABLE" : primary === record ? "API" : "DURABLE"});
        if (method === "GET" && parts[2] === "timeline") return send(response, 200, record.timeline);
        if (method === "GET" && parts[2] === "run") return record.run ? send(response, 200, record.run) : send(response, 404, { error: "mission has no run" });
        if (method === "GET" && parts[2] === "receipt") return record.mission_receipt ? send(response, 200, record.mission_receipt) : send(response, 404, { error: "mission has no receipt" });
        if (method === "POST" && (!primary || !canAccessProject(session, primary.mission.organization_id, primary.mission.project_id))) return send(response, 409, {error:"DURABLE_MISSION_READ_ONLY"});
        if (method === "POST" && parts[2] === "plan") return send(response, 200, await state.missionKernel.plan(parts[1], registry));
        if (method === "GET" && parts[2] === "plan") {
          if (!record.brain) return send(response, 404, { error: "mission has no accepted plan" });
          verifyBrainPlan(record);
          return send(response, 200, record.brain);
        }
        if (method === "POST" && parts[2] === "cancel") return send(response, 200, await state.missionKernel.cancel(parts[1]));
        if (method === "POST" && parts[2] === "run") {
          const run = await state.missionKernel.execute(parts[1], registry);
          state.runs.set(run.run_id, structuredClone(run));
          return send(response, 201, run);
        }
      }

      if (method === "GET" && parts[0] === "runs" && parts.length >= 2) {
        const session = requireSession(request, response, state);
        if (!session) return;
        const run = state.runs.get(parts[1]);
        if (!run) return send(response, 404, { error: "run not found" });
        if (!canAccessProject(session, run.proof.organization_id, run.proof.project_id)) return send(response, 403, { error: "TENANT_SCOPE_DENIED" });
        if (parts.length === 2) return send(response, 200, run);
        if (parts[2] === "events") return send(response, 200, run.events);
        if (parts[2] === "evidence") return send(response, 200, run.evidence);
        if (parts[2] === "proof") return send(response, 200, run.proof);
      }

    return send(response, 404, { error: "not found" });
  } catch (error) {
    if (error instanceof RequestBodyError) return send(response, error.status, { error: error.message, code: error.code });
    if (error instanceof MemoryAccessError) return send(response, error.status, { error: error.message, code: error.code });
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof KnowledgeError || error instanceof ExperimentError) {
      return send(response, error.code === "not_found" ? 404 : error.code === "conflict" ? 409 : 400, { error: message });
    }
    if (error instanceof ControlError) {
      const status = { not_found: 404, conflict: 409, forbidden: 403, invalid: 400 }[error.code];
      return send(response, status, { error: message });
    }
    if (error instanceof MissionConflictError) return send(response, 409, { error: message });
    if (error instanceof DatasetError || error instanceof EvaluatorError) {
      return send(response, error.code === "not_found" ? 404 : error.code === "conflict" ? 409 : 400, { error: message });
    }
    return send(response, 400, { error: message });
  }
}

export function createApiServer(registry: ExecutorRegistry, state = new ApiState(), executionDescription: Record<string, unknown> = { mode: "UNKNOWN" }): Server {
  return createServer((request, response) => {
    void handleApiRequest(request, response, registry, state, executionDescription);
  });
}
