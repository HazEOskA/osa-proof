export interface WorkspaceCommandOptions {
  cwd?: string;
  env?: Record<string, string>;
  timeoutMs?: number;
}

export interface WorkspaceCommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface WorkspaceCreateRequest {
  workspaceId: string;
  scope?: { organization_id: string; project_id: string; mission_id: string; task_id: string };
  timeoutMs: number;
  runtime?: string;
  cpu?: number;
  memoryMb?: number;
  ports?: number[];
}

export interface WorkspaceHandle {
  readonly id: string;
  readonly rootDir: string;
  readonly metadata?: Record<string, unknown>;

  exec(
    command: string,
    args?: readonly string[],
    options?: WorkspaceCommandOptions
  ): Promise<WorkspaceCommandResult>;

  writeFile(path: string, content: string | Uint8Array): Promise<void>;

  exposePort?(port: number): Promise<string | undefined>;

  stop(): Promise<void>;
}

export interface WorkspaceProvider {
  readonly id: string;

  create(request: WorkspaceCreateRequest): Promise<WorkspaceHandle>;
}

export class WorkspaceProviderRegistry {
  private readonly providers = new Map<string, WorkspaceProvider>();

  register(provider: WorkspaceProvider): void {
    if (!provider.id.trim()) throw new Error("workspace provider id is required");
    if (this.providers.has(provider.id)) {
      throw new Error(`workspace provider already registered: ${provider.id}`);
    }
    this.providers.set(provider.id, provider);
  }

  get(providerId: string): WorkspaceProvider | undefined {
    return this.providers.get(providerId);
  }

  has(providerId: string): boolean {
    return this.providers.has(providerId);
  }

  list(): string[] {
    return [...this.providers.keys()].sort();
  }
}

export const workspaceProviders = new WorkspaceProviderRegistry();

export class WorkspaceProviderNotConfiguredError extends Error {
  constructor(providerId: string) {
    super(`WORKSPACE_PROVIDER_NOT_CONFIGURED: ${providerId}`);
    this.name = "WorkspaceProviderNotConfiguredError";
  }
}


export { DockerWorkspaceProvider, createDockerWorkspaceProvider } from "./docker";
export { RemoteWorkspaceProvider, createRemoteWorkspaceProvider } from "./remote";

/**
 * Sandbox for Delivery Lab, or undefined when none is configured. OSA_WORKSPACE_PROVIDER=docker
 * selects the local Docker sandbox; otherwise a configured remote worker is used. Docker runs without a
 * network and is never offered on Vercel, which has no Docker host.
 */
export function deliveryWorkspaceProvider(env: Record<string, string | undefined> = process.env): WorkspaceProvider | undefined {
  const selected = env.OSA_WORKSPACE_PROVIDER?.trim();
  const baseUrl = env.OSA_WORKER_BASE_URL?.trim();
  const token = env.OSA_WORKER_TOKEN?.trim();
  if (baseUrl && token && selected !== "docker") {
    const { RemoteWorkspaceProvider } = require("./remote") as typeof import("./remote");
    return new RemoteWorkspaceProvider({ baseUrl, token });
  }
  if (selected !== "docker" || env.VERCEL === "1") return undefined;
  const { DockerWorkspaceProvider } = require("./docker") as typeof import("./docker");
  return new DockerWorkspaceProvider({ image: env.OSA_WORKSPACE_DOCKER_IMAGE, dockerBinary: env.DOCKER_BIN, network: "none" });
}

export function registerBuiltInWorkspaceProviders(env: Record<string, string | undefined> = process.env): void {
  if (!workspaceProviders.has("docker")) {
    const { DockerWorkspaceProvider } = require("./docker") as typeof import("./docker");
    workspaceProviders.register(
      new DockerWorkspaceProvider({
        image: env.OSA_WORKSPACE_DOCKER_IMAGE,
        network: env.OSA_WORKSPACE_DOCKER_NETWORK,
        dockerBinary: env.DOCKER_BIN,
      })
    );
  }

  const workerBaseUrl = env.OSA_WORKER_BASE_URL?.trim();
  const workerToken = env.OSA_WORKER_TOKEN?.trim();
  if ((workerBaseUrl || workerToken) && (!workerBaseUrl || !workerToken)) {
    throw new Error("OSA_WORKER_BASE_URL and OSA_WORKER_TOKEN must be configured together");
  }

  if (workerBaseUrl && workerToken && !workspaceProviders.has("remote")) {
    const { RemoteWorkspaceProvider } = require("./remote") as typeof import("./remote");
    workspaceProviders.register(
      new RemoteWorkspaceProvider({
        baseUrl: workerBaseUrl,
        token: workerToken,
        requestTimeoutMs: env.OSA_WORKER_REQUEST_TIMEOUT_MS
          ? Number(env.OSA_WORKER_REQUEST_TIMEOUT_MS)
          : undefined,
      })
    );
  }
}
