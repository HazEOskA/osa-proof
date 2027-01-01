// v39 — naprawy (STOP nowych funkcji): samo-spięcie Mini IDE +
// coding framework + bramka sieciowa agenta.
//
// 1. Domyślny backend Mini IDE / agenta kodującego = Docker Sandbox
//    (v33/v34). Worker PC (adres+token) NIE jest już głównym
//    przepływem — zostaje opcją zaawansowaną w UI. Bez PAT:
//    fail-closed GATED + jeden klik „Podłącz” (kreator v33/v35),
//    zero pól technicznych, status ze źródłem i czasem.
// 2. Coding framework: zadanie kodowe → Skill Engine S05 →
//    Answer Harness (intencja/trasa/koszt UNKNOWN) → Gate 0
//    (gateApproved=true, ręka człowieka) → exec w Docker Sandbox →
//    receipt (hash zadania+komendy+wyniku, łańcuch). Zadanie ląduje
//    w kolejce Code (code_tasks) ze statusem z prawdziwego wyniku.
// 3. Bramka sieciowa agenta: internet tylko przez allowlistę domen
//    dev (https, dokładny host, bez credentiali w URL), receipt
//    każdego wywołania (też BLOCKED), Komenda 0 zatrzymuje całość
//    (agentNetControl stop), zero sekretów w logach/receiptach
//    (redakcja + zakaz nagłówków Authorization/Cookie od agenta).
//    Redirect poza allowlistę = BLOCKED, nie podążamy za nim.
import { defineAction, z, type Ctx } from "@hatch/space-sdk";
import { eq } from "drizzle-orm";
import * as schema from "./schema";
import { dockerSandboxActions, redactSecrets } from "./dockerSandbox";

export const AGENT_NET_ALLOWLIST = [
  "github.com",
  "api.github.com",
  "raw.githubusercontent.com",
  "registry.npmjs.org",
  "docs.docker.com",
  "hub.docker.com",
  "public-api.docker.com",
] as const;

export function agentNetCheck(rawUrl: string): { ok: boolean; host: string; reason: string } {
  let u: URL;
  try { u = new URL(rawUrl); } catch { return { ok: false, host: "", reason: "niepoprawny URL" }; }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== "https:") return { ok: false, host, reason: `protokół ${u.protocol} — tylko https` };
  if (u.username || u.password) return { ok: false, host, reason: "credentials w URL zabronione" };
  if (!(AGENT_NET_ALLOWLIST as readonly string[]).includes(host))
    return { ok: false, host, reason: `host ${host} poza allowlistą dev` };
  return { ok: true, host, reason: "allowlista dev" };
}

// --- transport (APK/Node: fetch; testy: mock oznaczony wprost) ---
export type AgentNetTransport = (
  method: string, url: string, timeoutMs: number,
) => Promise<{ status: number; body: string; location?: string }>;
let transportOverride: AgentNetTransport | null = null;
export function setAgentNetTransport(t: AgentNetTransport | null): void {
  transportOverride = t;
}
async function fetchTransport(method: string, url: string, timeoutMs: number) {
  const res = await fetch(url, {
    method,
    redirect: "manual",
    headers: { "User-Agent": "OSA-Proof-AgentNet/1.0", Accept: "*/*" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = (await res.text().catch(() => "")).slice(0, 20000);
  return { status: res.status, body, location: res.headers.get("location") ?? undefined };
}
const transport = (): AgentNetTransport => transportOverride ?? fetchTransport;

// --- stan bramki + receipty (settings, poza eksportem sekretów) ---
const STATE_KEY = "agent_net_gate_v1";
type NetReceipt = {
  id: string; action: string; host: string; result: string;
  httpStatus: number | null; at: string; hash: string;
};
type NetState = { stopped: boolean; stoppedAt: string; receipts: NetReceipt[] };
const freshNet = (): NetState => ({ stopped: false, stoppedAt: "", receipts: [] });

async function getSetting(ctx: Ctx, key: string): Promise<string> {
  const rows = await ctx.db<typeof schema>().select().from(schema.settings)
    .where(eq(schema.settings.key, key));
  return rows[0]?.value ?? "";
}
async function setSetting(ctx: Ctx, key: string, value: string): Promise<void> {
  await ctx.db<typeof schema>().insert(schema.settings).values({ key, value })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value } });
}
async function loadNet(ctx: Ctx): Promise<NetState> {
  try {
    const p = JSON.parse((await getSetting(ctx, STATE_KEY)) || "{}");
    return { ...freshNet(), ...p, receipts: p.receipts ?? [] };
  } catch { return freshNet(); }
}
async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function addNetReceipt(
  ctx: Ctx, s: NetState, action: string, host: string,
  result: string, httpStatus: number | null,
): Promise<NetReceipt> {
  const at = new Date().toISOString();
  const prev = s.receipts[s.receipts.length - 1]?.hash ?? "genesis";
  // Receipt bez URL-a z query i bez sekretów: tylko host+wynik+czas.
  const hash = await sha256Hex(`${prev}|agent-net|${action}|${host}|${result}|${httpStatus ?? ""}|${at}`);
  const r: NetReceipt = {
    id: `net-${s.receipts.length + 1}`, action, host, result, httpStatus, at, hash,
  };
  s.receipts.push(r);
  s.receipts = s.receipts.slice(-100);
  await setSetting(ctx, STATE_KEY, JSON.stringify(s));
  return r;
}
function requireOwner(ctx: Ctx): void {
  if (ctx.viewer?.isOwner !== true)
    throw new Error("GATED: agent kodujący/bramka sieciowa — mutacje wymagają właściciela; viewer read-only.");
}

const traceStep = z.object({
  id: z.string(), label: z.string(), detail: z.string(),
  status: z.string(), source: z.string(), at: z.string(),
});

export function codingAgentActions() {
  const docker = dockerSandboxActions();
  return {
    codingBackendState: defineAction({
      description: "v39: domyślny backend Mini IDE/agenta kodującego = Docker Sandbox (samo-spięcie, zero pól technicznych w głównym przepływie). Status ze źródłem+czasem z prawdziwego stanu Docker; bez PAT fail-closed GATED + jeden klik Podłącz. Worker PC tylko opcja zaawansowana. Allowlista bramki sieciowej + stan Komendy 0.",
      request: z.object({}),
      response: z.object({
        defaultBackend: z.string(), label: z.string(),
        status: z.string(), statusPl: z.string(), detail: z.string(),
        source: z.string(), updatedAt: z.string(), generatedAt: z.string(),
        tokenSet: z.boolean(), sessionId: z.string(),
        connectLabel: z.string(), technicalFieldsInMainFlow: z.boolean(),
        framework: z.array(z.string()),
        allowlist: z.array(z.string()), netStopped: z.boolean(),
      }),
      async handler(ctx: Ctx) {
        const d = await docker.dockerSandboxState.handler(ctx, {});
        const net = await loadNet(ctx);
        const gated = !d.tokenSet;
        return {
          defaultBackend: "docker-sandbox",
          label: "Docker Sandbox (domyślny worker CodeSpace)",
          status: gated ? "GATED" : d.status,
          statusPl: gated ? "GATED" : d.statusPl,
          detail: gated
            ? "Mini IDE spięte domyślnie z Docker Sandbox. Brak PAT — fail-closed GATED, nic nie wykonano. Jeden klik: Podłącz (PAT wkleja tylko Osa w apce)."
            : d.detail,
          source: gated ? "docker_sandbox_v1 (brak PAT, zero wywołań API)" : d.source,
          updatedAt: d.updatedAt,
          generatedAt: new Date().toISOString(),
          tokenSet: d.tokenSet,
          sessionId: d.session?.id ?? "",
          connectLabel: "Podłącz",
          technicalFieldsInMainFlow: false,
          framework: [
            "Skill Engine S05 CodeSpace",
            "Answer Harness (intencja/trasa/koszt UNKNOWN)",
            "Gate 0 człowieka",
            "exec w Docker Sandbox",
            "receipt (hash zadania+komendy+wyniku)",
          ],
          allowlist: [...AGENT_NET_ALLOWLIST],
          netStopped: net.stopped,
        };
      },
    }),

    codingTaskRun: defineAction({
      description: "v39 coding framework: zadanie kodowe → Skill Engine S05 → Answer Harness → Gate 0 (gateApproved=true) → exec w Docker Sandbox (domyślny backend) → receipt. Bez PAT/sesji fail-closed GATED z jednym klikiem Podłącz, zero mocka w produkcji. Zadanie zapisane w kolejce Code ze statusem z prawdziwego wyniku.",
      request: z.object({
        task: z.string().trim().min(1).max(280),
        command: z.string().trim().min(1).max(2000),
        repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/).optional(),
        gateApproved: z.literal(true),
      }),
      response: z.object({
        status: z.string(), detail: z.string(), source: z.string(),
        at: z.string(), taskId: z.number(), exitCode: z.number().nullable(),
        stdout: z.string(), stderr: z.string(), durationMs: z.number(),
        receiptHash: z.string(), execReceiptHash: z.string(),
        trace: z.array(traceStep),
      }),
      async handler(ctx: Ctx, args: { task: string; command: string; repo?: string }) {
        requireOwner(ctx);
        const at = new Date().toISOString();
        const intent = /napraw|fix|bug/i.test(args.task)
          ? "naprawa (mutacja za Gate 0)"
          : /test|sprawdź|audyt/i.test(args.task)
            ? "weryfikacja/test"
            : "zadanie kodowe (mutacja za Gate 0)";
        const trace = [
          { id: "skill", label: "Skill Engine S05", detail: "S05 CodeSpace, backend domyślny: Docker Sandbox", status: "done", source: "skillEngine katalog S01–S25", at },
          { id: "harness", label: "Answer Harness", detail: `intencja: ${intent}; trasa: zadanie → Gate 0 → sandbox exec → receipt; koszt UNKNOWN (kredyt Docker, zużycie bez dowodu API)`, status: "done", source: "harness (prompt, zero fabrykowanego CoT)", at },
          { id: "gate0", label: "Gate 0", detail: "Zatwierdzone ręką człowieka (gateApproved=true)", status: "done", source: "bramka człowieka", at },
        ];
        const exec = await docker.dockerSandboxExec.handler(ctx, {
          command: args.command, gateApproved: true as const,
        });
        const status = exec.status; // PASS / FAIL / GATED / UNKNOWN z sandboxa
        trace.push({
          id: "exec", label: "Exec Docker Sandbox",
          detail: status === "GATED"
            ? "Fail-closed GATED: brak PAT/sesji — komenda nie wykonana. Jeden klik: Podłącz."
            : `exit=${exec.exitCode ?? "UNKNOWN"} w ${exec.durationMs} ms`,
          status: status === "PASS" ? "done" : status === "GATED" ? "gated" : "failed",
          source: "POST public-api.docker.com/v0/sandboxes/{id}/exec albo fail-closed lokalnie",
          at: exec.at,
        });
        const now = new Date();
        const [row] = await ctx.db<typeof schema>().insert(schema.codeTasks).values({
          title: args.task.slice(0, 280),
          repo: args.repo ?? "HazEOskA/osa-proof",
          model: "Docker Sandbox",
          harness: "S05+AnswerHarness+Gate0",
          status: status === "PASS" ? "done" : "blocked",
          createdAt: now, updatedAt: now,
        }).returning();
        const receiptHash = await sha256Hex(
          `coding-task|${await sha256Hex(args.task)}|${await sha256Hex(args.command)}|${status}|${exec.exitCode ?? ""}|${exec.receiptHash}|${exec.at}`,
        );
        trace.push({
          id: "receipt", label: "Receipt",
          detail: `hash zadania+komendy+wyniku ${receiptHash.slice(0, 16)}… (exec receipt ${exec.receiptHash.slice(0, 16)}…)`,
          status: "done", source: "codingAgent (sha256, bez sekretów)", at: exec.at,
        });
        ctx.invalidateQueries();
        return {
          status,
          detail: status === "GATED"
            ? "GATED: Docker Sandbox niepodpięty (brak PAT/sesji). Zadanie zapisane jako blocked — kliknij Podłącz, potem Start sesji. Nic nie wykonano, zero mocka."
            : exec.detail,
          source: "coding framework v39 (S05 → Harness → Gate 0 → Docker Sandbox → receipt)",
          at: exec.at,
          taskId: row?.id ?? 0,
          exitCode: exec.exitCode,
          stdout: redactSecrets(exec.stdout),
          stderr: redactSecrets(exec.stderr),
          durationMs: exec.durationMs,
          receiptHash,
          execReceiptHash: exec.receiptHash,
          trace,
        };
      },
    }),

    agentNetState: defineAction({
      description: "v39 bramka sieciowa agenta: allowlista domen dev, stan Komendy 0 (STOP), ostatnie receipty wywołań (host+wynik+czas, bez sekretów i bez query). Read-only.",
      request: z.object({}),
      response: z.object({
        allowlist: z.array(z.string()), stopped: z.boolean(),
        stoppedAt: z.string(), generatedAt: z.string(),
        receipts: z.array(z.object({
          id: z.string(), action: z.string(), host: z.string(),
          result: z.string(), httpStatus: z.number().nullable(),
          at: z.string(), hash: z.string(),
        })),
      }),
      async handler(ctx: Ctx) {
        const s = await loadNet(ctx);
        return {
          allowlist: [...AGENT_NET_ALLOWLIST],
          stopped: s.stopped, stoppedAt: s.stoppedAt,
          generatedAt: new Date().toISOString(),
          receipts: s.receipts.slice(-20).reverse(),
        };
      },
    }),

    agentNetFetch: defineAction({
      description: "v39 internet agenta przez bramkę sieciową: tylko https + dokładny host z allowlisty dev, Gate 0 (gateApproved=true), Komenda 0 blokuje wszystko, receipt każdego wywołania (też BLOCKED), redirect poza allowlistę BLOCKED, zero sekretów w logach (brak nagłówków auth od agenta, redakcja body).",
      request: z.object({
        url: z.string().min(1).max(2000),
        method: z.enum(["GET", "HEAD"]).optional(),
        gateApproved: z.literal(true),
      }),
      response: z.object({
        status: z.string(), host: z.string(), httpStatus: z.number().nullable(),
        body: z.string(), detail: z.string(), source: z.string(),
        at: z.string(), receiptHash: z.string(),
      }),
      async handler(ctx: Ctx, args: { url: string; method?: "GET" | "HEAD" }) {
        requireOwner(ctx);
        const s = await loadNet(ctx);
        const check = agentNetCheck(args.url);
        const finish = async (
          status: string, httpStatus: number | null, body: string, detail: string,
        ) => {
          const r = await addNetReceipt(ctx, s, "fetch", check.host || "invalid", status, httpStatus);
          return {
            status, host: check.host, httpStatus,
            body: redactSecrets(body).slice(0, 8000),
            detail, source: "bramka sieciowa agenta v39 (allowlista dev)",
            at: r.at, receiptHash: r.hash,
          };
        };
        if (s.stopped)
          return finish("BLOCKED", null, "",
            `Komenda 0 aktywna od ${s.stoppedAt} — bramka sieciowa zatrzymana, zero wywołań. Wznowienie tylko ręką człowieka (agentNetControl resume za Gate 0).`);
        if (!check.ok)
          return finish("BLOCKED", null, "",
            `BLOCKED: ${check.reason}. Allowlista: ${AGENT_NET_ALLOWLIST.join(", ")}. Zero wywołań sieciowych.`);
        try {
          const res = await transport()(args.method ?? "GET", args.url, 20_000);
          if (res.status >= 300 && res.status < 400 && res.location) {
            const target = agentNetCheck(new URL(res.location, args.url).toString());
            if (!target.ok)
              return finish("BLOCKED", res.status, "",
                `BLOCKED: redirect ${res.status} poza allowlistę (${target.reason}) — nie podążam.`);
            return finish("UNKNOWN", res.status, "",
              `Redirect ${res.status} w obrębie allowlisty (${target.host}) — wywołaj docelowy URL wprost, bramka nie podąża automatycznie.`);
          }
          const ok = res.status >= 200 && res.status < 300;
          return finish(ok ? "PASS" : "FAIL", res.status, res.body,
            ok
              ? `HTTP ${res.status} z ${check.host} przez bramkę (allowlista dev).`
              : `HTTP ${res.status} z ${check.host} — odpowiedź prawdziwa, nie PASS.`);
        } catch (e) {
          return finish("UNKNOWN", null, "",
            `Błąd sieci: ${redactSecrets(e instanceof Error ? e.message : String(e)).slice(0, 300)} — wynik UNKNOWN.`);
        }
      },
    }),

    agentNetControl: defineAction({
      description: "Komenda 0 bramki sieciowej: stop zatrzymuje cały internet agenta (receipt), resume wznawia tylko za Gate 0 człowieka (receipt).",
      request: z.object({
        command: z.enum(["stop", "resume"]),
        gateApproved: z.literal(true),
      }),
      response: z.object({
        status: z.string(), stopped: z.boolean(), detail: z.string(),
        at: z.string(), receiptHash: z.string(),
      }),
      async handler(ctx: Ctx, args: { command: "stop" | "resume" }) {
        requireOwner(ctx);
        const s = await loadNet(ctx);
        s.stopped = args.command === "stop";
        s.stoppedAt = s.stopped ? new Date().toISOString() : "";
        const r = await addNetReceipt(
          ctx, s, args.command === "stop" ? "komenda-0-stop" : "resume",
          "bramka-sieciowa", s.stopped ? "STOPPED" : "RESUMED", null,
        );
        return {
          status: s.stopped ? "STOPPED" : "RESUMED",
          stopped: s.stopped,
          detail: s.stopped
            ? "Komenda 0: internet agenta zatrzymany. Każde wywołanie = BLOCKED z receiptem."
            : "Bramka sieciowa wznowiona ręką człowieka (Gate 0). Allowlista dev dalej obowiązuje.",
          at: r.at, receiptHash: r.hash,
        };
      },
    }),
  };
}
