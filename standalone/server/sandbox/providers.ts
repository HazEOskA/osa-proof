// Referencyjne adaptery sandboxa REV2 etap C: OSA Local Docker + OSA Remote Worker.
// CLAIM ≠ PROOF: brak Docker CLI / serwera workera = BLOCKED, mock != VERIFIED LIVE.
// Żadnego pulla obrazów, żadnej sieci wychodzącej z kontenera, budżet 0 EUR.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  unsupported, type PortabilityManifest, type ProviderAdapter, type ProviderStatus,
  type SandboxOp, type SandboxProvider, type SandboxResult,
} from "../../shared/provider-registry";

export const dockerDeclaration: ProviderAdapter = {
  provider_id: "osa-local-docker", provider_type: "SANDBOX", version: "1.0.0",
  capabilities: ["create", "start", "exec", "readFile", "writeFile", "listFiles", "getMetrics", "getStatus", "stop", "destroy"],
  authentication_ref: null, supported_runtimes: ["node22"],
  resource_limits: { cpu: 1, memory_mb: 512, pids: 128, ttl_seconds: 3600, max_cost_eur: 0 },
  isolation_level: "container", supported_regions: ["local"],
  data_policy: "local-only, network none", pricing_policy: "free",
  health_status: "UNKNOWN", verification_status: "unverified", enabled: true, priority: 1,
};

export const remoteWorkerDeclaration: ProviderAdapter = {
  provider_id: "osa-remote-worker", provider_type: "SANDBOX", version: "1.0.0",
  capabilities: ["create", "start", "exec", "cancel", "readFile", "writeFile", "listFiles", "checkpoint", "restore", "exportArtifacts", "getMetrics", "getStatus", "stop", "destroy"],
  authentication_ref: "env:OSA_REMOTE_WORKER_TOKEN", supported_runtimes: ["host-sh"],
  resource_limits: { ttl_seconds: 3600, max_cost_eur: 0 },
  isolation_level: "process", supported_regions: ["local"],
  data_policy: "autoryzowany worker, auth Bearer server-side", pricing_policy: "free",
  health_status: "UNKNOWN", verification_status: "unverified", enabled: true, priority: 2,
};

// ---------- OSA Remote Worker: klient HTTP kontraktu sandboxa ----------
export class RemoteWorkerProvider implements SandboxProvider {
  provider_id = "osa-remote-worker";
  supported_ops: SandboxOp[] = ["create", "start", "exec", "cancel", "readFile", "writeFile", "listFiles", "checkpoint", "restore", "exportArtifacts", "getMetrics", "getStatus", "stop", "destroy"];
  constructor(private baseUrl: string, private token: string) {}
  private async call<T>(op: SandboxOp, path: string, body?: unknown): Promise<SandboxResult<T>> {
    try {
      const res = await fetch(this.baseUrl.replace(/\/$/, "") + path, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.token}` },
        body: JSON.stringify(body ?? {}),
      });
      const data = (await res.json()) as SandboxResult<T>;
      if (data.status === "OK" || data.status === "UNSUPPORTED") return data;
      return { status: "BLOCKED", op, reason: (data as { reason?: string }).reason ?? `HTTP ${res.status}` };
    } catch (e) {
      return { status: "BLOCKED", op, reason: `worker niedostępny: ${e instanceof Error ? e.message : e}` };
    }
  }
  create(spec: Record<string, unknown>) { return this.call<{ workspace_id: string }>("create", "/v1/workspaces", spec); }
  start(id: string) { return this.call<void>("start", `/v1/workspaces/${id}/start`); }
  exec(id: string, command: string) { return this.call<{ exit_code: number; output: string }>("exec", `/v1/workspaces/${id}/exec`, { command, process_id: "p_" + randomUUID().slice(0, 8) }); }
  /** exec z jawnym process_id — potrzebny, by cancel/STOP trafił w trwający proces. */
  execWithId(id: string, command: string, processId: string) { return this.call<{ exit_code: number; output: string }>("exec", `/v1/workspaces/${id}/exec`, { command, process_id: processId }); }
  cancel(id: string, processId: string) { return this.call<void>("cancel", `/v1/workspaces/${id}/cancel`, { process_id: processId }); }
  readFile(id: string, path: string) { return this.call<string>("readFile", `/v1/workspaces/${id}/readFile`, { path }); }
  writeFile(id: string, path: string, content: string) { return this.call<void>("writeFile", `/v1/workspaces/${id}/writeFile`, { path, content }); }
  listFiles(id: string, path: string) { return this.call<string[]>("listFiles", `/v1/workspaces/${id}/listFiles`, { path }); }
  exposePort(): Promise<SandboxResult<{ url: string }>> { return Promise.resolve(unsupported("exposePort", this.provider_id)); }
  checkpoint(id: string) { return this.call<{ checkpoint_id: string; sha256: string }>("checkpoint", `/v1/workspaces/${id}/checkpoint`); }
  restore(id: string, checkpointId: string) { return this.call<void>("restore", `/v1/workspaces/${id}/restore`, { checkpoint_id: checkpointId }); }
  exportArtifacts(id: string) { return this.call<{ manifest: PortabilityManifest }>("exportArtifacts", `/v1/workspaces/${id}/exportArtifacts`); }
  getMetrics(id: string) { return this.call<Record<string, number>>("getMetrics", `/v1/workspaces/${id}/metrics`); }
  getStatus(id: string) { return this.call<ProviderStatus>("getStatus", `/v1/workspaces/${id}/status`); }
  stop(id: string) { return this.call<void>("stop", `/v1/workspaces/${id}/stop`); }
  destroy(id: string) { return this.call<void>("destroy", `/v1/workspaces/${id}/destroy`); }
}

// ---------- OSA Local Docker: referencja na istniejącym obrazie, bez pulla ----------
function run(cmd: string, args: string[], input?: string, timeoutMs = 30_000): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const child = execFile(cmd, args, { timeout: timeoutMs }, (err, stdout, stderr) => {
      const code = err && typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : err ? -1 : 0;
      resolve({ code, out: (stdout ?? "") + (stderr ?? "") });
    });
    if (input != null) child.stdin?.end(input);
  });
}

export class LocalDockerProvider implements SandboxProvider {
  provider_id = "osa-local-docker";
  supported_ops: SandboxOp[] = ["create", "start", "exec", "readFile", "writeFile", "listFiles", "getMetrics", "getStatus", "stop", "destroy"];
  private availability: Promise<string | null> | null = null;
  constructor(private image = "node:22-alpine") {}
  /** null = Docker dostępny; string = powód BLOCKED. Sprawdzane raz, bez symulacji. */
  private available(): Promise<string | null> {
    this.availability ??= (async () => {
      const v = await run("docker", ["version", "--format", "{{.Server.Version}}"], undefined, 10_000);
      if (v.code !== 0) return "Docker CLI/daemon niedostępny w tym środowisku";
      const img = await run("docker", ["image", "inspect", this.image], undefined, 10_000);
      if (img.code !== 0) return `obraz ${this.image} nieobecny lokalnie; pull wyłączony (budżet/sieć)`;
      return null;
    })();
    return this.availability;
  }
  private name(id: string) { return "osa-ws-" + id.replace(/^ws_/, ""); }
  private safeRel(p: string): string | null {
    const clean = p.replace(/^\/+/, "");
    if (!/^[A-Za-z0-9._\-/]+$/.test(clean)) return null;
    return clean.split("/").includes("..") ? null : clean;
  }
  private async guard<T>(op: SandboxOp, fn: () => Promise<SandboxResult<T>>): Promise<SandboxResult<T>> {
    const reason = await this.available();
    return reason ? { status: "BLOCKED", op, reason } : fn();
  }
  create(spec: Record<string, unknown>) {
    return this.guard("create", async () => {
      const id = "ws_" + randomUUID().slice(0, 12);
      const r = await run("docker", ["create", "--name", this.name(id), "--network", "none",
        "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--pids-limit", "128",
        "--memory", "512m", "--cpus", "1", "-w", "/workspace",
        "--label", `osa.agent=${String(spec.agent_id ?? "unknown")}`,
        this.image, "sleep", "infinity"]);
      return r.code === 0 ? { status: "OK", value: { workspace_id: id } } : { status: "BLOCKED", op: "create", reason: r.out.trim().slice(0, 200) };
    });
  }
  start(id: string) { return this.guard("start", async () => { const r = await run("docker", ["start", this.name(id)]); return r.code === 0 ? { status: "OK", value: undefined } : { status: "BLOCKED", op: "start", reason: r.out.trim().slice(0, 200) }; }); }
  exec(id: string, command: string) {
    return this.guard("exec", async () => {
      const r = await run("docker", ["exec", this.name(id), "sh", "-c", command], undefined, 60_000);
      return { status: "OK", value: { exit_code: r.code, output: r.out } };
    });
  }
  cancel(): Promise<SandboxResult<void>> { return Promise.resolve(unsupported("cancel", this.provider_id)); }
  readFile(id: string, path: string) {
    const rel = this.safeRel(path);
    if (!rel) return Promise.resolve({ status: "BLOCKED", op: "readFile", reason: "path traversal" } as SandboxResult<string>);
    return this.guard("readFile", async () => { const r = await run("docker", ["exec", this.name(id), "cat", "/workspace/" + rel]); return r.code === 0 ? { status: "OK", value: r.out } : { status: "BLOCKED", op: "readFile", reason: "file not found" }; });
  }
  writeFile(id: string, path: string, content: string) {
    const rel = this.safeRel(path);
    if (!rel) return Promise.resolve({ status: "BLOCKED", op: "writeFile", reason: "path traversal" } as SandboxResult<void>);
    return this.guard("writeFile", async () => {
      const r = await run("docker", ["exec", "-i", this.name(id), "sh", "-c", `mkdir -p "/workspace/$(dirname '${rel}')" && cat > "/workspace/${rel}"`], content);
      return r.code === 0 ? { status: "OK", value: undefined } : { status: "BLOCKED", op: "writeFile", reason: r.out.trim().slice(0, 200) };
    });
  }
  listFiles(id: string, path: string) {
    const rel = this.safeRel(path || ".");
    if (rel == null) return Promise.resolve({ status: "BLOCKED", op: "listFiles", reason: "path traversal" } as SandboxResult<string[]>);
    return this.guard("listFiles", async () => { const r = await run("docker", ["exec", this.name(id), "ls", "-1", "/workspace/" + rel]); return r.code === 0 ? { status: "OK", value: r.out.split("\n").filter(Boolean) } : { status: "BLOCKED", op: "listFiles", reason: "dir not found" }; });
  }
  exposePort(): Promise<SandboxResult<{ url: string }>> { return Promise.resolve(unsupported("exposePort", this.provider_id)); }
  checkpoint(): Promise<SandboxResult<{ checkpoint_id: string; sha256: string }>> { return Promise.resolve(unsupported("checkpoint", this.provider_id)); }
  restore(): Promise<SandboxResult<void>> { return Promise.resolve(unsupported("restore", this.provider_id)); }
  exportArtifacts(): Promise<SandboxResult<{ manifest: PortabilityManifest }>> { return Promise.resolve(unsupported("exportArtifacts", this.provider_id)); }
  getMetrics(id: string) {
    return this.guard("getMetrics", async () => {
      const r = await run("docker", ["stats", "--no-stream", "--format", "{{json .}}", this.name(id)]);
      if (r.code !== 0) return { status: "BLOCKED", op: "getMetrics", reason: "stats niedostępne" };
      const s = JSON.parse(r.out) as Record<string, string>;
      return { status: "OK", value: { cpu_percent: parseFloat(s.CPUPerc ?? "0"), mem_percent: parseFloat(s.MemPerc ?? "0") } };
    });
  }
  getStatus(id: string) {
    return this.guard("getStatus", async () => {
      const r = await run("docker", ["inspect", "-f", "{{.State.Running}}", this.name(id)]);
      if (r.code !== 0) return { status: "BLOCKED", op: "getStatus", reason: "kontener nie istnieje" };
      return { status: "OK", value: (r.out.trim() === "true" ? "CONNECTED" : "DISABLED") as ProviderStatus };
    });
  }
  stop(id: string) { return this.guard("stop", async () => { const r = await run("docker", ["stop", "-t", "2", this.name(id)]); return r.code === 0 ? { status: "OK", value: undefined } : { status: "BLOCKED", op: "stop", reason: r.out.trim().slice(0, 200) }; }); }
  destroy(id: string) { return this.guard("destroy", async () => { const r = await run("docker", ["rm", "-f", this.name(id)]); return r.code === 0 ? { status: "OK", value: undefined } : { status: "BLOCKED", op: "destroy", reason: r.out.trim().slice(0, 200) }; }); }
}
