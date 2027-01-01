// OSA Remote Worker — referencyjny serwer sandboxa (REV2 etap C), lokalny.
// Auth Bearer obowiązkowy (serwer nie wstaje bez tokenu), limity, STOP/cancel,
// cleanup TTL, path-traversal guard. Izolacja = katalog + proces, NIE kontener:
// nie deklarujemy izolacji tenantów. Sekrety: token tylko z env/konfiguracji
// server-side, nigdy w logach ani odpowiedziach.
import { createServer, type IncomingMessage, type Server } from "node:http";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve, sep } from "node:path";

export interface RemoteWorkerOptions {
  token: string;
  baseDir: string;
  maxWorkspaces?: number;
  maxFileBytes?: number;
  maxExecMs?: number;
  ttlSeconds?: number;
}

interface Meta {
  workspace_id: string; agent_id: string; project_id: string;
  base_commit_sha: string; state: "running" | "stopped"; created_at: number;
  checkpoints: string[];
}

const MAX_BODY = 2 * 1024 * 1024;
const MAX_OUTPUT = 64 * 1024;

export class RemoteWorkerServer {
  private server: Server | null = null;
  private procs = new Map<string, ChildProcess>(); // `${ws}:${pid}` -> child
  private ttlTimer: ReturnType<typeof setInterval> | null = null;
  constructor(private opts: RemoteWorkerOptions) {
    if (!opts.token || opts.token.length < 16) throw new Error("Remote Worker: token auth wymagany (min 16 znaków), serwer nie wstaje bez auth");
  }
  private wsDir(id: string) { return join(this.opts.baseDir, "workspaces", id); }
  private filesDir(id: string) { return join(this.wsDir(id), "files"); }
  private async meta(id: string): Promise<Meta | null> {
    try { return JSON.parse(await readFile(join(this.wsDir(id), "meta.json"), "utf8")); } catch { return null; }
  }
  private async saveMeta(m: Meta) { await writeFile(join(this.wsDir(m.workspace_id), "meta.json"), JSON.stringify(m)); }
  private safePath(id: string, p: string): string | null {
    const root = resolve(this.filesDir(id));
    const target = resolve(root, "." + sep + p.replace(/^\/+/, ""));
    return target === root || target.startsWith(root + sep) ? target : null;
  }
  private authed(req: IncomingMessage): boolean {
    const h = req.headers.authorization ?? "";
    const given = Buffer.from(h.startsWith("Bearer ") ? h.slice(7) : "");
    const want = Buffer.from(this.opts.token);
    return given.length === want.length && timingSafeEqual(given, want);
  }
  private async hashTree(dir: string): Promise<string> {
    const hash = createHash("sha256");
    const walk = async (d: string, rel: string) => {
      for (const e of (await readdir(d, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) await walk(join(d, e.name), r);
        else if (e.isFile()) { hash.update(r); hash.update(await readFile(join(d, e.name))); }
      }
    };
    if (existsSync(dir)) await walk(dir, "");
    return hash.digest("hex");
  }
  private killProc(key: string): boolean {
    const child = this.procs.get(key);
    if (!child?.pid) return false;
    try { process.kill(-child.pid, "SIGTERM"); } catch { try { child.kill("SIGTERM"); } catch { /* już martwy */ } }
    return true;
  }
  private async cleanupExpired() {
    const ttl = (this.opts.ttlSeconds ?? 3600) * 1000;
    const root = join(this.opts.baseDir, "workspaces");
    if (!existsSync(root)) return;
    for (const id of await readdir(root)) {
      const m = await this.meta(id);
      if (m && Date.now() - m.created_at > ttl) await this.destroyWs(id);
    }
  }
  private async destroyWs(id: string) {
    for (const key of [...this.procs.keys()]) if (key.startsWith(id + ":")) this.killProc(key);
    await rm(this.wsDir(id), { recursive: true, force: true });
  }

  async listen(port = 0): Promise<number> {
    await mkdir(join(this.opts.baseDir, "workspaces"), { recursive: true });
    this.server = createServer((req, res) => { void this.handle(req, res); });
    await new Promise<void>((r) => this.server!.listen(port, "127.0.0.1", r));
    this.ttlTimer = setInterval(() => { void this.cleanupExpired(); }, 30_000);
    this.ttlTimer.unref?.();
    return (this.server.address() as { port: number }).port;
  }
  async close() {
    if (this.ttlTimer) clearInterval(this.ttlTimer);
    for (const key of [...this.procs.keys()]) this.killProc(key);
    await new Promise<void>((r) => this.server?.close(() => r()) ?? r());
  }

  private async handle(req: IncomingMessage, res: import("node:http").ServerResponse) {
    const send = (code: number, body: unknown) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const parts = url.pathname.split("/").filter(Boolean); // v1 workspaces [id] [op]
    if (url.pathname === "/v1/health") return send(200, { ok: true });
    if (!this.authed(req)) return send(401, { status: "BLOCKED", reason: "unauthorized" });
    let body: Record<string, unknown> = {};
    if (req.method === "POST") {
      const chunks: Buffer[] = []; let size = 0;
      for await (const c of req) { size += (c as Buffer).length; if (size > MAX_BODY) return send(413, { status: "BLOCKED", reason: "body too large" }); chunks.push(c as Buffer); }
      try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}; } catch { return send(400, { status: "BLOCKED", reason: "bad json" }); }
    }
    if (parts[0] !== "v1" || parts[1] !== "workspaces") return send(404, { status: "BLOCKED", reason: "not found" });

    // POST /v1/workspaces — create
    if (parts.length === 2 && req.method === "POST") {
      const existing = existsSync(join(this.opts.baseDir, "workspaces")) ? await readdir(join(this.opts.baseDir, "workspaces")) : [];
      if (existing.length >= (this.opts.maxWorkspaces ?? 8)) return send(429, { status: "BLOCKED", reason: "workspace limit" });
      const id = "ws_" + randomUUID().slice(0, 12);
      const meta: Meta = {
        workspace_id: id, agent_id: String(body.agent_id ?? "unknown"),
        project_id: String(body.project_id ?? "unknown"),
        base_commit_sha: String(body.base_commit_sha ?? ""), state: "running",
        created_at: Date.now(), checkpoints: [],
      };
      await mkdir(this.filesDir(id), { recursive: true });
      await this.saveMeta(meta);
      return send(201, { status: "OK", value: { workspace_id: id } });
    }
    const id = parts[2] ?? "";
    if (!/^ws_[a-z0-9-]+$/.test(id)) return send(400, { status: "BLOCKED", reason: "bad workspace id" });
    const meta = await this.meta(id);
    if (!meta) return send(404, { status: "BLOCKED", reason: "workspace not found" });
    const op = parts[3] ?? "";
    const ok = (value: unknown) => send(200, { status: "OK", value });
    const blocked = (reason: string, code = 409) => send(code, { status: "BLOCKED", op, reason });

    switch (op) {
      case "start": meta.state = "running"; await this.saveMeta(meta); return ok(null);
      case "stop": {
        for (const key of [...this.procs.keys()]) if (key.startsWith(id + ":")) this.killProc(key);
        meta.state = "stopped"; await this.saveMeta(meta); return ok(null);
      }
      case "destroy": await this.destroyWs(id); return ok(null);
      case "status": return ok(meta.state === "running" ? "CONNECTED" : "DISABLED");
      case "metrics": {
        let bytes = 0, files = 0;
        const walk = async (d: string) => { for (const e of await readdir(d, { withFileTypes: true })) { if (e.isDirectory()) await walk(join(d, e.name)); else { files++; bytes += (await stat(join(d, e.name))).size; } } };
        await walk(this.filesDir(id));
        const running = [...this.procs.keys()].filter((k) => k.startsWith(id + ":")).length;
        return ok({ files, bytes, running_processes: running, uptime_ms: Date.now() - meta.created_at });
      }
      case "exec": {
        if (meta.state !== "running") return blocked("workspace stopped");
        const command = String(body.command ?? "");
        if (!command) return blocked("empty command", 400);
        const processId = String(body.process_id ?? randomUUID().slice(0, 8));
        const timeoutMs = Math.min(Number(body.timeout_ms ?? 10_000), this.opts.maxExecMs ?? 60_000);
        const child = spawn("sh", ["-c", command], {
          cwd: this.filesDir(id), detached: true,
          env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: this.filesDir(id), LANG: "C.UTF-8" },
        });
        const key = `${id}:${processId}`;
        this.procs.set(key, child);
        let out = "";
        const timer = setTimeout(() => this.killProc(key), timeoutMs);
        child.stdout?.on("data", (d) => { if (out.length < MAX_OUTPUT) out += d.toString().slice(0, MAX_OUTPUT - out.length); });
        child.stderr?.on("data", (d) => { if (out.length < MAX_OUTPUT) out += d.toString().slice(0, MAX_OUTPUT - out.length); });
        const exit = await new Promise<number>((r) => { child.on("close", (c) => r(c ?? -1)); child.on("error", () => r(-1)); });
        clearTimeout(timer); this.procs.delete(key);
        return ok({ exit_code: exit, output: out, process_id: processId });
      }
      case "cancel": {
        const killed = this.killProc(`${id}:${String(body.process_id ?? "")}`);
        return killed ? ok(null) : blocked("process not running");
      }
      case "readFile": case "writeFile": case "listFiles": {
        const target = this.safePath(id, String(body.path ?? "."));
        if (!target) return blocked("path traversal", 403);
        if (op === "readFile") {
          try { return ok(await readFile(target, "utf8")); } catch { return blocked("file not found", 404); }
        }
        if (op === "listFiles") {
          try { return ok((await readdir(target)).sort()); } catch { return blocked("dir not found", 404); }
        }
        const content = String(body.content ?? "");
        if (Buffer.byteLength(content) > (this.opts.maxFileBytes ?? 1024 * 1024)) return blocked("file too large", 413);
        await mkdir(join(target, ".."), { recursive: true });
        await writeFile(target, content);
        return ok(null);
      }
      case "exposePort": return send(501, { status: "UNSUPPORTED", op, provider_id: "osa-remote-worker" });
      case "checkpoint": {
        const cpId = "cp_" + randomUUID().slice(0, 12);
        await cp(this.filesDir(id), join(this.wsDir(id), "checkpoints", cpId), { recursive: true });
        meta.checkpoints.push(cpId); await this.saveMeta(meta);
        return ok({ checkpoint_id: cpId, sha256: await this.hashTree(this.filesDir(id)) });
      }
      case "restore": {
        const cpId = String(body.checkpoint_id ?? "");
        const src = join(this.wsDir(id), "checkpoints", cpId);
        if (!/^cp_[a-z0-9-]+$/.test(cpId) || !existsSync(src)) return blocked("checkpoint not found", 404);
        await rm(this.filesDir(id), { recursive: true, force: true });
        await cp(src, this.filesDir(id), { recursive: true });
        return ok(null);
      }
      case "exportArtifacts": {
        return ok({ manifest: {
          format: "osa-workspace-portability", format_version: 1,
          workspace_id: id, agent_id: meta.agent_id, project_id: meta.project_id,
          base_commit_sha: meta.base_commit_sha,
          changes_patch_sha256: await this.hashTree(this.filesDir(id)),
          dependency_manifest: [], allowed_context_refs: [],
          checkpoint_ids: meta.checkpoints, execution_history_refs: [], evidence_refs: [],
          process_snapshot_portable: false, requires_reverification: true,
        } });
      }
      default: return send(404, { status: "BLOCKED", reason: "unknown op" });
    }
  }
}
