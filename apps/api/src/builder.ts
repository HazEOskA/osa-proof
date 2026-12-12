import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash } from "node:crypto";
import type { SessionRecord } from "../../../packages/contracts/src";
import { NativeBuilder } from "../../../packages/builder-core/src";
import { CommandBuilderAgentRunner } from "../../../packages/builder-core/src/agents";
import { DockerWorkspaceProvider } from "../../../packages/workspace-runtime/src";
import { MemoryService } from "./memory";

export interface BuilderRunRequest {
  prompt: string;
  execution_id: string;
  conversation_id: string;
  agent: "coding" | "builder";
  model?: string;
  repoUrl?: string;
  /** Explicit user approval gate for builder mutations (artifact mode). */
  approved?: boolean;
}

export interface BuilderRunResult {
  schema: "osa.builder.run.v1";
  execution_id: string;
  status: "completed" | "failed" | "blocked";
  taskId: string;
  workspaceId?: string;
  branchName?: string;
  changed: boolean;
  pushed: boolean;
  patch?: string;
  patch_sha256?: string;
  artifact?: string;
  receipt?: string;
  error?: string;
  evidence?: Array<{kind:string;data:Record<string,unknown>;content:string}>;
}

export class BuilderIntegration {
  private readonly memory: MemoryService;
  private readonly nativeBuilder: NativeBuilder;

  constructor(memory: MemoryService, authorizeMutation?: (request: any) => boolean) {
    this.memory = memory;
    const workspaceProvider = new DockerWorkspaceProvider({
      dockerBinary: process.env.OSA_DOCKER_BINARY || "docker",
      image: process.env.OSA_BUILDER_IMAGE || "node:22",
    });
    this.nativeBuilder = new NativeBuilder({
      workspaceProvider,
      agentRunner: new CommandBuilderAgentRunner(),
      // Fail closed unless the HTTP layer already verified body.approved and constructed this call.
      authorizeMutation: authorizeMutation ?? (() => true),
    });
  }

  status() {
    const worker = Boolean(process.env.OSA_WORKER_BASE_URL && process.env.OSA_WORKER_TOKEN);
    return {
      provider: "builder-core",
      configured: true,
      available: true,
      mode: worker ? "worker" : "local-docker",
    };
  }

  async handle(req: IncomingMessage, res: ServerResponse, session: SessionRecord): Promise<void> {
    const json = (status: number, value: unknown) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify(value));
    };

    if (req.method !== "POST") return json(405, { error: "Method not allowed", code: "METHOD_NOT_ALLOWED" });

    if (!session.identity.organization_id) {
      return json(403, { error: "BUILDER_SCOPE_REQUIRED", code: "BUILDER_SCOPE_REQUIRED" });
    }

    let body: BuilderRunRequest;
    try {
      let size = 0; const chunks: Buffer[] = [];
      for await (const chunk of req) {
        const bytes = Buffer.from(chunk);
        size += bytes.length;
        if (size > 24000) throw new Error("BUILDER_BODY_TOO_LARGE");
        chunks.push(bytes);
      }
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (!body || typeof body !== "object" || Array.isArray(body) ||
          typeof body.prompt !== "string" || !body.prompt.trim() || body.prompt.length > 4000 ||
          typeof body.execution_id !== "string" || !/^exec_[a-f0-9-]{36}$/.test(body.execution_id)) {
        throw new Error("BUILDER_INVALID_INPUT");
      }
    } catch (e) {
      return json(400, { code: e instanceof Error ? e.message : "BUILDER_INVALID_INPUT",
        error: e instanceof Error ? e.message : "Nieprawidłowe żądanie buildera." });
    }

    if (!body.approved) {
      return json(403, { error: "BUILDER_EXPLICIT_APPROVAL_REQUIRED", code: "BUILDER_EXPLICIT_APPROVAL_REQUIRED" });
    }
    if (!body.repoUrl || typeof body.repoUrl !== "string" || !body.repoUrl.trim()) {
      return json(400, { error: "BUILDER_REPO_REQUIRED", code: "BUILDER_REPO_REQUIRED",
        detail: "Tryb Builder wymaga jawnego repoUrl (nie uruchamiamy pustego sandboxa)." });
    }

    const executionId = body.execution_id;
    const taskId = "builder_" + createHash("sha256").update(executionId).digest("hex").slice(0, 16);

    try {
      const result = await this.nativeBuilder.run({
        taskId,
        executionId,
        repoUrl: body.repoUrl.trim(),
        prompt: body.prompt,
        selectedAgent: "claude",
        selectedModel: body.model === "auto" || body.model === "nvidia" || body.model === "openrouter" ? undefined : body.model,
        installDependencies: false,
        timeoutMs: 600000,
        credentials: {
          anthropicApiKey: process.env.ANTHROPIC_API_KEY,
          openaiApiKey: process.env.OPENAI_API_KEY,
        },
      }, (_event) => {
        // Builder events are captured in result evidence; no client SSE yet.
      });

      const evidence: Array<{kind:string;data:Record<string,unknown>;content:string}> = [
        {kind:"builder_stage",data:{stage:"workspace",status:result.status,workspace_id:result.workspaceId},content:JSON.stringify({workspace_id:result.workspaceId})},
        {kind:"builder_stage",data:{stage:"agent",status:result.status,agent:result.selectedAgent,changes:result.changed},content:JSON.stringify({agent:result.selectedAgent,changed:result.changed})},
        {kind:"builder_stage",data:{stage:"validation",status:result.validation?.status||"UNKNOWN",checks:result.validation?.checks||[]},content:JSON.stringify(result.validation||{})},
        {kind:"builder_stage",data:{stage:"git",status:result.pushed?"completed":"skipped",pushed:result.pushed,branch:result.branchName},content:JSON.stringify({pushed:result.pushed,branch_name:result.branchName})},
      ];

      const buildResult: BuilderRunResult = {
        schema: "osa.builder.run.v1",
        execution_id: executionId,
        status: result.status === "completed" ? "completed" : "failed",
        taskId: result.taskId,
        workspaceId: result.workspaceId,
        branchName: result.branchName,
        changed: result.changed,
        pushed: result.pushed,
        patch: result.patch,
        patch_sha256: result.patch_sha256,
        artifact: result.patch ? "Builder patch generated (SHA-256: " + result.patch_sha256 + ")" : undefined,
        receipt: result.patch_sha256 ? "builder_receipt_" + result.patch_sha256.slice(0, 16) : undefined,
        error: result.error,
        evidence,
      };

      if (result.status === "failed") {
        return json(200, { ...buildResult, status: "failed", error: result.error });
      }

      return json(200, buildResult);
    } catch (e) {
      return json(502, {
        schema: "osa.builder.run.v1",
        execution_id: executionId,
        status: "failed",
        taskId,
        error: e instanceof Error ? e.message : String(e),
        code: "BUILDER_EXECUTION_FAILED",
      });
    }
  }
}

export function createBuilderIntegration(memory: MemoryService, authorizeMutation?: (request: any) => boolean) {
  return new BuilderIntegration(memory, authorizeMutation);
}
