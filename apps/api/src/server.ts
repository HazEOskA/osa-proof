import { createNativeBuilderExecutor } from "../../../packages/builder-core/src";
import { registerBuiltInWorkspaceProviders } from "../../../packages/workspace-runtime/src";
import { installUnifiedTools } from "./unified";
import { createConfiguredWeb3 } from "../../../packages/web3/src";
import { Server } from "node:http";
import { resolve } from "node:path";
import { FileDurableJobStore } from "../../../packages/durable-execution/src";
import { ApiState, createApiServer, loadAuthMode } from "./index";
import { AgentExecutor } from "../../../packages/contracts/src";
import { ExecutorRegistry, FileMissionStore } from "../../../packages/runtime/src";
import { BrainControlPlane } from "../../../packages/brain/src";
import { PreviewOperator } from "./preview-operator";
import { LocalOperator } from "./local-operator";
import {
  createBuilderBridgeExecutor,
  createCapabilityRouterExecutor,
  createExecutionForceExecutor,
  createFleetChatExecutor,
  createModelMesh,
  createOsaAgentControlExecutor,
  createProviderBuilderExecutor,
  createProviderPlannerExecutor,
  describeIntegrationRegistry,
  loadIntegrationConfig,
  loadMeshConfig,
  ModelProvider,
  createConfiguredBrain,
} from "../../../packages/adapters/src";

type Env = Record<string, string | undefined>;

// Stable DEV executor refs. Team Graph and UI reference only these; the server
// decides (via OSA_EXECUTION_MODE) which implementation is registered under them.
export const DEV_PLANNER_REF = "dev.planner.v1";
export const DEV_BUILDER_REF = "dev.builder.v1";

export type ExecutionMode = "fixture" | "provider";

export class ExecutionConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExecutionConfigError";
  }
}

export function loadExecutionMode(env: Env): ExecutionMode {
  const mode = env.OSA_EXECUTION_MODE?.trim();
  if (mode === "fixture" || mode === "provider") return mode;
  throw new ExecutionConfigError(
    mode ? "OSA_EXECUTION_MODE must be one of: fixture, provider" : "OSA_EXECUTION_MODE is required (fixture | provider)"
  );
}

const fixturePlanner: AgentExecutor = ({ input, mission }) => ({
  output: {
    plan: "fixture-build",
    objective: mission.objective,
    received: input,
  },
  evidence: [
    {
      kind: "plan",
      data: {
        status: "ready",
        objective: mission.objective,
        source: "dev-fixture",
      },
    },
  ],
});

const fixtureBuilder: AgentExecutor = ({ input, mission }) => ({
  output: {
    artifact: "dev-fixture-artifact.txt",
    objective: mission.objective,
    upstream: input,
  },
  evidence: [
    {
      kind: "artifact",
      data: {
        status: "built",
        artifact: "dev-fixture-artifact.txt",
        objective: mission.objective,
        source: "dev-fixture",
      },
    },
  ],
});

export function createDevFixtureRegistry(): ExecutorRegistry {
  const registry = new ExecutorRegistry();
  registry.register(DEV_PLANNER_REF, fixturePlanner);
  registry.register(DEV_BUILDER_REF, fixtureBuilder);
  // Legacy explicit fixture refs, available only in fixture mode.
  registry.register("dev.planner.fixture.v1", fixturePlanner);
  registry.register("dev.builder.fixture.v1", fixtureBuilder);
  return registry;
}

export function createDevProviderRegistry(provider: ModelProvider): ExecutorRegistry {
  const registry = new ExecutorRegistry();
  registry.register(DEV_PLANNER_REF, createProviderPlannerExecutor(provider));
  registry.register(DEV_BUILDER_REF, createProviderBuilderExecutor(provider));
  return registry;
}

function installIntegrationRouter(
  registry: ExecutorRegistry,
  env: Env,
  fallbackBuilder: AgentExecutor
): Record<string, unknown> {
  const integration = loadIntegrationConfig(env);
  const native = createNativeBuilderExecutor({ env });
  // Preserve every existing integration. Native Builder is an explicit registered
  // capability; paid CLI execution stays disabled in this preview.
  const nativeGated: AgentExecutor = async context => {
    if (env.OSA_NATIVE_BUILDER_EXECUTION !== "enabled") throw new Error("BUILD_CODE integration is not configured for execution: NATIVE_BUILDER_BLOCKED");
    return native(context);
  };
  registry.register("osa.native-builder.v1", nativeGated);
  if (!integration.enabled) return {};

  registry.register(
    DEV_BUILDER_REF,
    createCapabilityRouterExecutor({
      fallback: fallbackBuilder,
      builder: integration.builder ? createBuilderBridgeExecutor(integration.builder) : nativeGated,
      builderTarget: integration.builder ? "coding-agent-platform" : "osa-native-builder",
      executionForce: integration.executionForce
        ? createExecutionForceExecutor(integration.executionForce)
        : undefined,
      osaAgent: integration.osaAgent
        ? createOsaAgentControlExecutor(integration.osaAgent)
        : undefined,
      fleet: integration.fleet ? createFleetChatExecutor(integration.fleet) : undefined,
    })
  );

  return {
    native_builder: { registered: true, execution: env.OSA_NATIVE_BUILDER_EXECUTION === "enabled" ? "ENABLED" : "BLOCKED" },
    integration: "v0.1",
    registry: describeIntegrationRegistry(integration),
  };
}

export interface DevExecution {
  brain: BrainControlPlane;
  mode: ExecutionMode;
  registry: ExecutorRegistry;
  // Safe to log: never contains credentials.
  description: Record<string, unknown>;
}

// Fails closed on missing/unknown mode and on incomplete provider configuration.
export function createDevExecution(env: Env): DevExecution {
  registerBuiltInWorkspaceProviders(env);
  const mode = loadExecutionMode(env);
  if (mode === "fixture") {
    const registry = createDevFixtureRegistry();
    installUnifiedTools(registry,env);
    const integration = installIntegrationRouter(registry, env, fixtureBuilder);
    return { mode, registry, brain: createConfiguredBrain(env), description: { mode, ...integration } };
  }
  const targets = loadMeshConfig(env);
  const [primary, ...fallbacks] = targets;
  const provider = createModelMesh(targets);
  const registry = createDevProviderRegistry(provider);
  installUnifiedTools(registry,env);
  const integration = installIntegrationRouter(registry, env, createProviderBuilderExecutor(provider));
  return {
    mode,
    registry,
    brain: createConfiguredBrain(env, provider, targets.map((target) => `${target.provider}:${target.model}`)),
    description: {
      mode,
      provider: primary.provider,
      model: primary.model,
      ...(fallbacks.length ? { fallbacks: fallbacks.map((t) => `${t.provider}:${t.model}`) } : {}),
      ...integration,
    },
  };
}

export function startApiServer(env: Env = process.env): Server {
  const port = Number(env.PORT ?? "3000");
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`invalid PORT: ${env.PORT ?? "3000"}`);
  }

  const host = env.HOST ?? "0.0.0.0";
  // Validate local authentication and binding before constructing integrations.
  const localOperator = LocalOperator.fromEnvironment(env);
  const execution = createDevExecution(env);
  const authMode = loadAuthMode(env);
  const missionStore = env.OSA_MISSION_STORE_DIR ? new FileMissionStore(env.OSA_MISSION_STORE_DIR) : undefined;
  const durableMissionsDir = env.OSA_DURABLE_DIR?.trim() ? resolve(env.OSA_DURABLE_DIR, "missions") : undefined;
  const samePath = durableMissionsDir && env.OSA_MISSION_STORE_DIR &&
    (process.platform === "win32" ? durableMissionsDir.toLowerCase() === resolve(env.OSA_MISSION_STORE_DIR).toLowerCase() : durableMissionsDir === resolve(env.OSA_MISSION_STORE_DIR));
  // Sharing the primary and durable mission directory would bypass the
  // authoritative publication fence through the primary MissionStore.
  if (samePath) throw Error("DURABLE_MISSION_STORE_PATH_COLLISION");
  const durableMissionStore = durableMissionsDir ? new FileMissionStore(durableMissionsDir) : undefined;
  const durableJobStore = durableMissionsDir ? new FileDurableJobStore(resolve(env.OSA_DURABLE_DIR!)) : undefined;
  const description = { ...execution.description, ...(localOperator ? { profile: "local-memory", model_execution: "DISABLED", native_tool: "osa.crypto.sha256.v1" } : {}) };
  const server = createApiServer(execution.registry, new ApiState(undefined, undefined, undefined, authMode, missionStore, execution.brain, createConfiguredWeb3(env), PreviewOperator.fromEnvironment(env), durableMissionStore, durableJobStore, localOperator), description);
  server.listen(port, host, () => {
    console.log(JSON.stringify({
      service: "osa-proof-api",
      ...description,
      auth_mode: authMode,
      host,
      port,
    }));
  });
  return server;
}

if (require.main === module) {
  try {
    startApiServer();
  } catch (error) {
    console.error(JSON.stringify({
      service: "osa-proof-api",
      error: error instanceof Error ? error.name : "Error",
      message: error instanceof Error ? error.message : String(error),
    }));
    process.exit(1);
  }
}
