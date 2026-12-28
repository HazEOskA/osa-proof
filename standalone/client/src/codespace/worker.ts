// OSA CodeSpace (Etap C) — klient workera. Telefon = klient, NIE host:
// Docker / build / test / terminal żyją na workerze (PC/VPS, etap B),
// nigdy w APK. Bez skonfigurowanego i osiągalnego workera każda zakładka
// wykonawcza pokazuje BLOCKED z przyczyną — zero fikcyjnych wyników.
//
// Kontrakt workera (HTTP JSON, Bearer opcjonalny): patrz README.md obok.
//   GET  /health                         -> { ok:true, service?, version?, docker? }
//   GET  /tree                           -> { root, entries: TreeEntry[] }
//   GET  /file?path=...                  -> { path, content, language? }
//   PUT  /file                           -> { path, content }  (zapis, gate człowieka w UI)
//   GET  /diff                           -> { diff, branch?, filesChanged? }
//   GET  /problems                       -> { problems: Problem[] }
//   GET  /checkpoints                    -> { checkpoints: Checkpoint[] }
//   POST /exec  { kind, command? }       -> { exitCode, stdout, stderr, durationMs }
//        kind: "terminal" | "build" | "test"  (terminal wymaga command)
//   POST /agent { prompt }               -> { reply }
//   GET  /preview                        -> { url }  (podgląd serwowany przez workera)
// Odpowiedź spoza kontraktu / 404 / timeout = BLOCKED, nie zgadywanie.

import { durableRemove, durableSet } from "../durable-config";
export type WorkerConfig = { url: string };

export type WorkerHealth = {
  ok: true;
  service: string | null;
  version: string | null;
  docker: boolean | null;
  latencyMs: number;
  checkedAt: string;
};

export type WorkerState =
  | { status: "unconfigured"; detail: string }
  | { status: "checking"; detail: string }
  | { status: "online"; detail: string; health: WorkerHealth }
  | { status: "blocked"; detail: string };

export type TreeEntry = { path: string; kind: "file" | "dir"; size: number | null };
export type Problem = {
  path: string;
  line: number | null;
  severity: "error" | "warning" | "info";
  message: string;
  source: string | null;
};
export type Checkpoint = {
  id: string;
  label: string;
  createdAt: string | null;
  receiptHash: string | null;
};
export type ExecResult = {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number | null;
};

const URL_KEY = "osa-codespace-worker-url";
const TOKEN_KEY = "osa-codespace-worker-token"; // v17: trwały (localStorage + Preferences), przeżywa restart i aktualizację

export function loadWorkerConfig(): WorkerConfig {
  try {
    return { url: (window.localStorage.getItem(URL_KEY) ?? "").trim() };
  } catch {
    return { url: "" };
  }
}

export function saveWorkerConfig(url: string, token: string): void {
  try {
    const clean = normalizeWorkerUrl(url);
    if (clean) durableSet(URL_KEY, clean);
    else durableRemove(URL_KEY);
    if (token.trim()) durableSet(TOKEN_KEY, token.trim());
    else durableRemove(TOKEN_KEY);
  } catch {
    /* storage niedostępny (tryb prywatny) — konfiguracja tylko na tę sesję UI */
  }
}

export function hasWorkerToken(): boolean {
  try {
    return Boolean(window.localStorage.getItem(TOKEN_KEY) ?? window.sessionStorage.getItem(TOKEN_KEY));
  } catch {
    return false;
  }
}

/** Normalizacja + walidacja: tylko http(s), bez ścieżki zapytań/fragmentu. */
export function normalizeWorkerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return "";
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString().replace(/\/+$/, "");
}

function authHeaders(): Record<string, string> {
  try {
    const token = window.localStorage.getItem(TOKEN_KEY) ?? window.sessionStorage.getItem(TOKEN_KEY);
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export class WorkerBlocked extends Error {}

async function workerFetch(
  config: WorkerConfig,
  path: string,
  init: RequestInit = {},
  timeoutMs = 8000,
): Promise<unknown> {
  const base = normalizeWorkerUrl(config.url);
  if (!base) throw new WorkerBlocked("Worker niepodpięty: brak poprawnego adresu workera.");
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new WorkerBlocked("Telefon offline (navigator.onLine=false). Worker nieosiągalny.");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      ...init,
      signal: controller.signal,
      headers: { "Content-Type": "application/json", ...authHeaders(), ...(init.headers ?? {}) },
    });
  } catch (e) {
    const aborted = e instanceof DOMException && e.name === "AbortError";
    throw new WorkerBlocked(
      aborted
        ? `Worker nie odpowiada w ${Math.round(timeoutMs / 1000)} s (${base}${path}).`
        : `Brak połączenia z workerem ${base} (${e instanceof Error ? e.message : String(e)}). ` +
            "Sprawdź, czy worker działa i czy telefon widzi go w sieci (np. Tailscale).",
    );
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 401 || res.status === 403) {
    throw new WorkerBlocked(`Worker odrzucił autoryzację (HTTP ${res.status}). Ustaw poprawny token sesji.`);
  }
  if (res.status === 404) {
    throw new WorkerBlocked(
      `Worker nie wystawia ${path} (HTTP 404) — kontrakt Etapu C niezaimplementowany po stronie workera.`,
    );
  }
  if (!res.ok) throw new WorkerBlocked(`Worker zwrócił HTTP ${res.status} dla ${path}.`);
  try {
    return (await res.json()) as unknown;
  } catch {
    throw new WorkerBlocked(`Worker zwrócił nie-JSON dla ${path} — odpowiedź spoza kontraktu.`);
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function str(v: unknown): string | null {
  return typeof v === "string" && v ? v : null;
}
function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export async function probeWorker(config: WorkerConfig): Promise<WorkerState> {
  const base = normalizeWorkerUrl(config.url);
  if (!base) {
    return {
      status: "unconfigured",
      detail: "Brak adresu workera. Telefon jest tylko klientem — Docker/build/test biegną na workerze.",
    };
  }
  const started = performance.now();
  try {
    const data = await workerFetch(config, "/health", {}, 6000);
    if (!isRecord(data) || data.ok !== true) {
      return {
        status: "blocked",
        detail: `Adres ${base} odpowiada, ale /health nie zwraca { ok:true } — to nie jest worker CodeSpace (albo kontrakt inny).`,
      };
    }
    const health: WorkerHealth = {
      ok: true,
      service: str(data.service),
      version: str(data.version),
      docker: typeof data.docker === "boolean" ? data.docker : null,
      latencyMs: Math.round(performance.now() - started),
      checkedAt: new Date().toISOString(),
    };
    return {
      status: "online",
      detail: `${health.service ?? "worker"}${health.version ? ` v${health.version}` : ""} · ${health.latencyMs} ms · Docker: ${
        health.docker === null ? "UNKNOWN (worker nie raportuje)" : health.docker ? "dostępny na workerze" : "niedostępny na workerze"
      }`,
      health,
    };
  } catch (e) {
    return { status: "blocked", detail: e instanceof Error ? e.message : String(e) };
  }
}

export async function fetchTree(config: WorkerConfig): Promise<{ root: string; entries: TreeEntry[] }> {
  const data = await workerFetch(config, "/tree");
  if (!isRecord(data) || !Array.isArray(data.entries)) {
    throw new WorkerBlocked("Odpowiedź /tree spoza kontraktu (brak entries[]).");
  }
  const entries: TreeEntry[] = [];
  for (const raw of data.entries) {
    if (!isRecord(raw) || typeof raw.path !== "string") continue;
    entries.push({
      path: raw.path,
      kind: raw.kind === "dir" ? "dir" : "file",
      size: num(raw.size),
    });
  }
  return { root: str(data.root) ?? "(root niezaraportowany)", entries };
}

export async function fetchFile(
  config: WorkerConfig,
  path: string,
): Promise<{ path: string; content: string; language: string | null }> {
  const data = await workerFetch(config, `/file?path=${encodeURIComponent(path)}`);
  if (!isRecord(data) || typeof data.content !== "string") {
    throw new WorkerBlocked("Odpowiedź /file spoza kontraktu (brak content).");
  }
  return { path: str(data.path) ?? path, content: data.content, language: str(data.language) };
}

export async function saveFile(config: WorkerConfig, path: string, content: string): Promise<void> {
  const data = await workerFetch(config, "/file", {
    method: "PUT",
    body: JSON.stringify({ path, content }),
  });
  if (!isRecord(data) || data.ok !== true) {
    throw new WorkerBlocked("Worker nie potwierdził zapisu ({ ok:true } brak) — nie zakładam sukcesu.");
  }
}

export async function fetchDiff(
  config: WorkerConfig,
): Promise<{ diff: string; branch: string | null; filesChanged: number | null }> {
  const data = await workerFetch(config, "/diff");
  if (!isRecord(data) || typeof data.diff !== "string") {
    throw new WorkerBlocked("Odpowiedź /diff spoza kontraktu (brak diff).");
  }
  return { diff: data.diff, branch: str(data.branch), filesChanged: num(data.filesChanged) };
}

export async function fetchProblems(config: WorkerConfig): Promise<Problem[]> {
  const data = await workerFetch(config, "/problems");
  if (!isRecord(data) || !Array.isArray(data.problems)) {
    throw new WorkerBlocked("Odpowiedź /problems spoza kontraktu (brak problems[]).");
  }
  const out: Problem[] = [];
  for (const raw of data.problems) {
    if (!isRecord(raw) || typeof raw.message !== "string") continue;
    out.push({
      path: str(raw.path) ?? "(bez ścieżki)",
      line: num(raw.line),
      severity: raw.severity === "error" || raw.severity === "warning" ? raw.severity : "info",
      message: raw.message,
      source: str(raw.source),
    });
  }
  return out;
}

export async function fetchCheckpoints(config: WorkerConfig): Promise<Checkpoint[]> {
  const data = await workerFetch(config, "/checkpoints");
  if (!isRecord(data) || !Array.isArray(data.checkpoints)) {
    throw new WorkerBlocked("Odpowiedź /checkpoints spoza kontraktu (brak checkpoints[]).");
  }
  const out: Checkpoint[] = [];
  for (const raw of data.checkpoints) {
    if (!isRecord(raw) || typeof raw.id !== "string") continue;
    out.push({
      id: raw.id,
      label: str(raw.label) ?? raw.id,
      createdAt: str(raw.createdAt),
      receiptHash: str(raw.receiptHash),
    });
  }
  return out;
}

export async function execOnWorker(
  config: WorkerConfig,
  kind: "terminal" | "build" | "test",
  command?: string,
): Promise<ExecResult> {
  const data = await workerFetch(
    config,
    "/exec",
    { method: "POST", body: JSON.stringify({ kind, ...(command ? { command } : {}) }) },
    120_000,
  );
  if (!isRecord(data) || (typeof data.stdout !== "string" && typeof data.stderr !== "string")) {
    throw new WorkerBlocked("Odpowiedź /exec spoza kontraktu (brak stdout/stderr).");
  }
  return {
    exitCode: num(data.exitCode),
    stdout: typeof data.stdout === "string" ? data.stdout : "",
    stderr: typeof data.stderr === "string" ? data.stderr : "",
    durationMs: num(data.durationMs),
  };
}

export async function agentOnWorker(config: WorkerConfig, prompt: string): Promise<string> {
  const data = await workerFetch(
    config,
    "/agent",
    { method: "POST", body: JSON.stringify({ prompt }) },
    120_000,
  );
  if (!isRecord(data) || typeof data.reply !== "string" || !data.reply) {
    throw new WorkerBlocked("Odpowiedź /agent spoza kontraktu (brak reply).");
  }
  return data.reply;
}

export async function fetchPreviewUrl(config: WorkerConfig): Promise<string> {
  const data = await workerFetch(config, "/preview");
  const url = isRecord(data) ? str(data.url) : null;
  if (!url || !normalizeWorkerUrl(url)) {
    throw new WorkerBlocked("Worker nie zaraportował poprawnego URL podglądu (/preview).");
  }
  return url;
}
