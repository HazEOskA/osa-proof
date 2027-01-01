// Lokalny executor testowy etap B: izolowany katalog per workspace,
// kontrola ścieżek, timeout, brak dostępu do hosta poza katalogiem.
// NIE jest granicą bezpieczeństwa tenantów — produkcyjnie Docker/remote worker.
import { execFile } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { assertSafePath } from "./identity";

export class LocalWorkspaceExecutor {
  constructor(private root: string) {}
  async init(): Promise<void> { await mkdir(this.root, { recursive: true }); }
  async writeFile(path: string, content: string): Promise<void> {
    assertSafePath(path);
    const full = join(this.root, path);
    await mkdir(join(full, ".."), { recursive: true });
    await writeFile(full, content);
  }
  async readFile(path: string): Promise<string> {
    assertSafePath(path);
    return readFile(join(this.root, path), "utf8");
  }
  exec(command: string, timeoutMs = 10000): Promise<{ exitCode: number; stdout: string; stderr: string }> {
    return new Promise((resolve) => {
      execFile("/bin/sh", ["-c", command], { cwd: this.root, timeout: timeoutMs, env: { PATH: process.env.PATH ?? "" } },
        (err, stdout, stderr) => resolve({ exitCode: err && typeof (err as any).code === "number" ? (err as any).code : err ? 1 : 0, stdout, stderr }));
    });
  }
  async cleanup(): Promise<void> { await rm(this.root, { recursive: true, force: true }); }
}
