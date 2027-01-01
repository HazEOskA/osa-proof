// OSA Proof standalone backend (Node/Termux variant): same 69 actions,
// node:http + node:sqlite instead of Bun.serve + bun:sqlite. Run with Node:
//   OSA_API_TOKEN=... bun run server/index.ts
// Secrets (signing key in DB settings, Termux SSH key, MCP/provider
// tokens) live only here, never in the APK.
import { Database } from "./node-sqlite-shim";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/bun-sqlite";
import type { Ctx } from "../shim/space-sdk/index";
import { Actions } from "./src/actions";
import { privilegedHandlers } from "./src/privileged";
import * as schema from "./src/schema";
import { authenticate, handleAuth, initAuth, MEMBER_READ_ACTIONS, unsafeBindReason, type Principal } from "./auth";
import { handlePairRequest } from "./pairing";

const ROOT = process.env.OSA_ROOT ? resolve(process.env.OSA_ROOT) : resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? "127.0.0.1";
const API_TOKEN = process.env.OSA_API_TOKEN ?? "";
{
  const unsafe = unsafeBindReason(HOST, API_TOKEN);
  if (unsafe) { console.error(`STOP fail-closed: ${unsafe}`); process.exit(1); }
}
const DATA_DIR = resolve(process.env.OSA_DATA_DIR ?? join(ROOT, "data"));
const DB_PATH = resolve(process.env.OSA_DB ?? join(DATA_DIR, "osa-proof.db"));
const BLOB_DIR = join(DATA_DIR, "blobs");
const CLIENT_DIR = resolve(process.env.OSA_CLIENT_DIR ?? join(ROOT, "dist-client"));

mkdirSync(dirname(DB_PATH), { recursive: true });
mkdirSync(BLOB_DIR, { recursive: true });

const sqlite = new Database(DB_PATH);
sqlite.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
const db = drizzle(sqlite, { schema });
initAuth(sqlite as any);

// --- migrations: drizzle/*.sql from the export, applied once, in order
sqlite.exec(
  "CREATE TABLE IF NOT EXISTS __osa_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)",
);
const applied = new Set(
  (sqlite.query("SELECT name FROM __osa_migrations").all() as { name: string }[]).map(
    (r) => r.name,
  ),
);
for (const file of readdirSync(join(ROOT, "drizzle"))
  .filter((f) => f.endsWith(".sql"))
  .sort()) {
  if (applied.has(file)) continue;
  const sql = readFileSync(join(ROOT, "drizzle", file), "utf8");
  sqlite.exec("BEGIN");
  try {
    for (const stmt of sql.split("--> statement-breakpoint")) {
      const trimmed = stmt.trim();
      if (trimmed) sqlite.exec(trimmed);
    }
    sqlite
      .query("INSERT INTO __osa_migrations (name, applied_at) VALUES (?, ?)")
      .run(file, Date.now());
    sqlite.exec("COMMIT");
    console.log(`migration applied: ${file}`);
  } catch (e) {
    sqlite.exec("ROLLBACK");
    throw e;
  }
}

// --- blobs: local files, returned to the client as data URLs
function blobPath(key: string): string {
  const safe = key.replace(/[^A-Za-z0-9._/-]/g, "_").replace(/\.\.+/g, "_");
  return join(BLOB_DIR, safe);
}
const blobs: Ctx["blobs"] = {
  async put(key, bytes, opts) {
    const path = blobPath(key);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
    writeFileSync(`${path}.type`, opts?.contentType ?? "application/octet-stream");
  },
  async getUrl(key) {
    const path = blobPath(key);
    if (!existsSync(path)) throw new Error(`Brak bloba ${key}.`);
    const type = existsSync(`${path}.type`)
      ? readFileSync(`${path}.type`, "utf8")
      : "application/octet-stream";
    return `data:${type};base64,${readFileSync(path).toString("base64")}`;
  },
  async delete(key) {
    rmSync(blobPath(key), { force: true });
    rmSync(`${blobPath(key)}.type`, { force: true });
  },
};

// --- inference: OpenAI-compatible endpoint from env; honest FAIL if unset
const inference: Ctx["inference"] = {
  async complete(prompt, opts) {
    const base = process.env.OSA_INFERENCE_BASE_URL;
    const model = process.env.OSA_INFERENCE_MODEL;
    if (!base || !model) {
      throw new Error(
        "Wbudowany model niedostępny w standalone: ustaw OSA_INFERENCE_BASE_URL i OSA_INFERENCE_MODEL na serwerze albo podepnij agenta openai/webhook w ustawieniach fleet.",
      );
    }
    const schemaHint = opts?.schema
      ? "\n\nOdpowiedz wyłącznie poprawnym JSON-em zgodnym z wymaganym schematem, bez markdown."
      : "";
    const res = await fetch(`${base.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(process.env.OSA_INFERENCE_API_KEY
          ? { authorization: `Bearer ${process.env.OSA_INFERENCE_API_KEY}` }
          : {}),
      },
      body: JSON.stringify({
        model,
        messages: [
          ...(opts?.system ? [{ role: "system", content: opts.system }] : []),
          { role: "user", content: prompt + schemaHint },
        ],
      }),
      signal: AbortSignal.timeout((opts?.timeout_secs ?? 120) * 1000),
    });
    if (!res.ok) throw new Error(`Inference HTTP ${res.status}.`);
    const data: any = await res.json();
    const text: string = data?.choices?.[0]?.message?.content ?? "";
    if (!opts?.schema) return text;
    const jsonText = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    return opts.schema.parse(JSON.parse(jsonText));
  },
};

// --- media generation: OpenAI-compatible images endpoint from env
const tool: Ctx["tool"] = {
  async generate_media(prompt) {
    const base = process.env.OSA_IMAGE_BASE_URL;
    const model = process.env.OSA_IMAGE_MODEL;
    if (!base || !model) {
      throw new Error(
        "Generowanie grafik niedostępne w standalone: ustaw OSA_IMAGE_BASE_URL i OSA_IMAGE_MODEL na serwerze albo wgraj własne zdjęcie maskotki.",
      );
    }
    const res = await fetch(`${base.replace(/\/+$/, "")}/images/generations`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(process.env.OSA_IMAGE_API_KEY
          ? { authorization: `Bearer ${process.env.OSA_IMAGE_API_KEY}` }
          : {}),
      },
      body: JSON.stringify({ model, prompt, response_format: "b64_json" }),
      signal: AbortSignal.timeout(180_000),
    });
    if (!res.ok) throw new Error(`Generowanie grafiki HTTP ${res.status}.`);
    const data: any = await res.json();
    const b64: string | undefined = data?.data?.[0]?.b64_json;
    if (!b64) throw new Error("Endpoint grafik nie zwrócił obrazu.");
    const blobKey = `mascot/${crypto.randomUUID()}.png`;
    await blobs.put(blobKey, new Uint8Array(Buffer.from(b64, "base64")), {
      contentType: "image/png",
    });
    return { blobKey };
  },
};

function makeCtx(state: { invalidated: boolean }, principal: Principal): Ctx {
  return {
    db: () => db,
    // Social session or admin token: owner gets full access, members
    // are read-only (allowlist enforced at dispatch). Termux config/
    // commands stay gated by the same isOwner checks as in the space.
    viewer: { isOwner: principal.role === "owner", id: principal.user?.id ?? "owner" },
    invalidateQueries() {
      state.invalidated = true;
    },
    async executePrivileged(contract, args) {
      const name = contract.__osaPrivilegedName;
      const handler = name
        ? (privilegedHandlers as Record<string, (a: any) => Promise<any>>)[name]
        : undefined;
      if (!handler) throw new Error(`Brak handlera privileged: ${name ?? "?"}`);
      const parsedArgs = contract.request.parse(args);
      const result = await handler(parsedArgs);
      return contract.response.parse(result);
    },
    inference,
    tool,
    blobs,
  };
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type,authorization",
  "access-control-expose-headers": "x-osa-invalidate",
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...CORS, ...extra },
  });
}

function authorized(req: Request): Principal | null {
  return authenticate(req, API_TOKEN);
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

async function handleFetch(req: Request, isLocal = false): Promise<Response> {
    const url = new URL(req.url);
    // Parowanie QR: strona na komputerze + zgłoszenie telefonu.
    // Przed auth: claim chroni jednorazowy kod, strona jest localhost-only.
    if (url.pathname.startsWith("/pair")) {
      const pairResponse = await handlePairRequest(req, { isLocal });
      if (pairResponse) return pairResponse;
    }
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

    const authResponse = await handleAuth(req, API_TOKEN);
    if (authResponse) return authResponse;

    if (url.pathname === "/health") {
      return json({
        ok: true,
        service: "osa-proof-standalone",
        actions: Object.keys(Actions).length,
        authenticated: Boolean(authorized(req)),
      });
    }

    if (url.pathname === "/actions" && req.method === "POST") {
      const principal = authorized(req);
      if (!principal) return json({ error: "Zaloguj się, aby kontynuować." }, 401);
      let body: any;
      try {
        body = await req.json();
      } catch {
        return json({ error: "Niepoprawny JSON." }, 400);
      }
      const action = (Actions as Record<string, any>)[body?.action];
      if (!action) return json({ error: `Nieznana akcja: ${body?.action}` }, 404);
      if (principal.role !== "owner" && !MEMBER_READ_ACTIONS.has(String(body?.action))) {
        return json({ error: "Konto członka jest read-only: ta akcja wymaga właściciela." }, 403);
      }
      const state = { invalidated: false };
      try {
        const args = action.request.parse(body.args ?? {});
        const result = await action.handler(makeCtx(state, principal), args);
        const parsed = action.response.safeParse(result);
        if (!parsed.success) {
          console.error(`response schema mismatch: ${body.action}`, parsed.error.issues);
          return json(
            { error: `Odpowiedź akcji ${body.action} niezgodna ze schematem.` },
            500,
          );
        }
        return json(parsed.data, 200, state.invalidated ? { "x-osa-invalidate": "1" } : {});
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        console.error(`action ${body?.action} failed: ${message}`);
        return json({ error: message }, 400);
      }
    }

    // Static client (same-origin web use); APK bundles its own copy.
    if (req.method === "GET" && existsSync(CLIENT_DIR)) {
      const rel = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      const path = resolve(CLIENT_DIR, rel);
      if (path.startsWith(CLIENT_DIR) && existsSync(path)) {
        const ext = path.slice(path.lastIndexOf("."));
        return new Response(readFileSync(path), {
          headers: { "content-type": MIME[ext] ?? "application/octet-stream", ...CORS },
        });
      }
      const index = join(CLIENT_DIR, "index.html");
      if (existsSync(index)) {
        return new Response(readFileSync(index), {
          headers: { "content-type": MIME[".html"], ...CORS },
        });
      }
    }

    return json({ error: "not found" }, 404);
}

const server = createServer(async (nodeReq, nodeRes) => {
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of nodeReq) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks);
    const req = new Request(`http://${nodeReq.headers.host ?? "127.0.0.1"}${nodeReq.url ?? "/"}`, {
      method: nodeReq.method ?? "GET",
      headers: nodeReq.headers as Record<string, string>,
      body: body.length && nodeReq.method !== "GET" && nodeReq.method !== "HEAD" ? body : undefined,
    });
    const remote = nodeReq.socket.remoteAddress ?? "";
    const isLocal = remote === "127.0.0.1" || remote === "::1" || remote === "::ffff:127.0.0.1";
    const res = await handleFetch(req, isLocal);
    const buf = Buffer.from(await res.arrayBuffer());
    nodeRes.writeHead(res.status, Object.fromEntries(res.headers.entries()));
    nodeRes.end(buf);
  } catch (e) {
    nodeRes.writeHead(500, { "content-type": "application/json" });
    nodeRes.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
  }
});
server.requestTimeout = 300_000;
server.listen(PORT, HOST, () => {
  console.log(
    `OSA Proof standalone backend (node): http://${HOST}:${PORT} actions=${Object.keys(Actions).length} db=${DB_PATH} auth=${API_TOKEN ? "bearer" : "OFF (loopback dev)"}`,
  );
});
