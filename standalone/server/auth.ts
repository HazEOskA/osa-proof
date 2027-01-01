// Social login (GitHub / Google OAuth authorization code) + server-side
// sessions for OSA Proof standalone. The APK never sees a client secret
// or the admin token: it opens the provider login in the system browser,
// the backend exchanges the code, and the APK collects a session token
// by polling with its PKCE verifier. OSA_API_TOKEN stays as an
// admin/emergency fallback server-side only.
//
// Env (backend only):
//   OSA_GITHUB_CLIENT_ID / OSA_GITHUB_CLIENT_SECRET
//   OSA_GOOGLE_CLIENT_ID / OSA_GOOGLE_CLIENT_SECRET
//   OSA_PUBLIC_BASE_URL=https://<twoj-host>.ts.net:8788
//   OSA_OWNER_GITHUB_LOGINS=<twoj-login-github>        (comma separated)
//   OSA_OWNER_EMAILS=you@example.com        (comma separated)
//   OSA_OWNER_BOOTSTRAP=1                   (first social user = owner
//                                            when no owner exists yet)
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export type Role = "owner" | "member";
export interface AuthUser {
  id: string;
  provider: string;
  login: string;
  email: string | null;
  name: string | null;
  avatarUrl: string | null;
  role: Role;
}
export interface Principal {
  kind: "admin-token" | "session";
  user: AuthUser | null; // null for admin token
  role: Role;
}

// Read-only actions a logged-in member (not owner) may call. Everything
// else is owner-only: writes, secrets, Termux, MCP, export/import, chat.
export const MEMBER_READ_ACTIONS = new Set([
  "getState",
  "verifyReceipt",
  "verifyExternal",
  "repoStatus",
  "codeHub",
  "codeRepos",
  "listCodeTasks",
  "getIntegrations",
  "getCodeGlobals",
  "anchorWalletStatus",
  "getContractRegistry",
  "missionReplay",
  "runtimeStatus",
  "getTermuxStatus",
  "getMascots",
  "listConversations",
  "getConversation",
  // Karczma: member widzi sesje/zdarzenia read-only; mutacje owner-only.
  "tavernGetSession",
  "tavernListSessions",
  "tavernPollEvents",
  // Network Gate: member widzi stan read-only; bramka/commit owner-only.
  "ngGetState",
  // IDE+SDK/parytet v43: odczyty read-only; mutacje/Gate 0 owner-only.
  "idesdkstate", "sdkverifyreceipt", "sdkverifyexport", "sdkexportreceipt",
  "sdkpackage", "parityaudit", "featureflagsstate", "getdurabilitystatus",
  "getagentprofile", "docsframeworkstate", "getwidgetengine", "widgetsync",
  "validateskillmanifest", "routeskill", "listskillversions",
  "searchskilldocuments", "getconnectagentrequests",
  // Aliasy domykające 176/176: tylko odczyty; mutacje/płatne owner-only
  // (getskillreplay reexecute dodatkowo wymaga właściciela w handlerze).
  "getclaudeframework", "exportskill", "exportskillmarketplace",
  "exportskillpassport", "getskillreplay",
]);

const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
const LOGIN_TTL_MS = 10 * 60 * 1000;

type Sqlite = {
  exec(sql: string): void;
  query(sql: string): {
    all(...p: unknown[]): any[];
    get(...p: unknown[]): any;
    run(...p: unknown[]): unknown;
  };
};

let db: Sqlite | null = null;

export function initAuth(sqlite: Sqlite): void {
  db = sqlite;
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS osa_users (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      login TEXT NOT NULL,
      email TEXT,
      name TEXT,
      avatar_url TEXT,
      role TEXT NOT NULL DEFAULT 'member',
      created_at INTEGER NOT NULL,
      last_login_at INTEGER NOT NULL,
      UNIQUE(provider, provider_id)
    );
    CREATE TABLE IF NOT EXISTS osa_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS osa_login_flows (
      state_hash TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      code_challenge TEXT NOT NULL,
      poll_id TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'pending',
      user_id TEXT,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
  `);
}

function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}
function b64url(buf: Buffer): string {
  return buf.toString("base64url");
}
function randomToken(bytes = 32): string {
  return b64url(randomBytes(bytes));
}
function safeEq(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

interface ProviderCfg {
  id: "github" | "google";
  label: string;
  clientId: string;
  clientSecret: string;
  authorizeUrl: string;
  tokenUrl: string;
  scope: string;
}

function providers(): ProviderCfg[] {
  const out: ProviderCfg[] = [];
  if (process.env.OSA_GITHUB_CLIENT_ID && process.env.OSA_GITHUB_CLIENT_SECRET) {
    out.push({
      id: "github",
      label: "GitHub",
      clientId: process.env.OSA_GITHUB_CLIENT_ID,
      clientSecret: process.env.OSA_GITHUB_CLIENT_SECRET,
      authorizeUrl: "https://github.com/login/oauth/authorize",
      tokenUrl: "https://github.com/login/oauth/access_token",
      scope: "read:user user:email",
    });
  }
  if (process.env.OSA_GOOGLE_CLIENT_ID && process.env.OSA_GOOGLE_CLIENT_SECRET) {
    out.push({
      id: "google",
      label: "Google",
      clientId: process.env.OSA_GOOGLE_CLIENT_ID,
      clientSecret: process.env.OSA_GOOGLE_CLIENT_SECRET,
      authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
      tokenUrl: "https://oauth2.googleapis.com/token",
      scope: "openid email profile",
    });
  }
  return out;
}

export function publicBaseUrl(req: Request): string {
  const env = process.env.OSA_PUBLIC_BASE_URL?.replace(/\/+$/, "");
  if (env) return env;
  const url = new URL(req.url);
  const proto = req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host;
  return `${proto}://${host}`;
}

function ownerByEnv(provider: string, login: string, email: string | null): boolean {
  const logins = (process.env.OSA_OWNER_GITHUB_LOGINS ?? "")
    .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const emails = (process.env.OSA_OWNER_EMAILS ?? "")
    .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (provider === "github" && logins.includes(login.toLowerCase())) return true;
  if (email && emails.includes(email.toLowerCase())) return true;
  return false;
}

function upsertUser(p: {
  provider: string;
  providerId: string;
  login: string;
  email: string | null;
  name: string | null;
  avatarUrl: string | null;
}): AuthUser {
  const now = Date.now();
  const existing = db!.query(
    "SELECT * FROM osa_users WHERE provider=? AND provider_id=?",
  ).get(p.provider, p.providerId);
  let role: Role = existing?.role === "owner" ? "owner" : "member";
  if (ownerByEnv(p.provider, p.login, p.email)) role = "owner";
  if (role !== "owner" && process.env.OSA_OWNER_BOOTSTRAP !== "0") {
    const owners = db!.query("SELECT COUNT(*) AS n FROM osa_users WHERE role='owner'").get();
    if (!owners || Number(owners.n) === 0) role = "owner"; // first login bootstraps owner
  }
  if (existing) {
    db!.query(
      "UPDATE osa_users SET login=?, email=?, name=?, avatar_url=?, role=?, last_login_at=? WHERE id=?",
    ).run(p.login, p.email, p.name, p.avatarUrl, role, now, existing.id);
    return { id: existing.id, provider: p.provider, login: p.login, email: p.email, name: p.name, avatarUrl: p.avatarUrl, role };
  }
  const id = `usr_${randomToken(9)}`;
  db!.query(
    "INSERT INTO osa_users (id,provider,provider_id,login,email,name,avatar_url,role,created_at,last_login_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
  ).run(id, p.provider, p.providerId, p.login, p.email, p.name, p.avatarUrl, role, now, now);
  return { id, provider: p.provider, login: p.login, email: p.email, name: p.name, avatarUrl: p.avatarUrl, role };
}

function createSession(userId: string): string {
  const token = randomToken(32);
  const now = Date.now();
  db!.query(
    "INSERT INTO osa_sessions (token_hash,user_id,created_at,expires_at,last_seen_at) VALUES (?,?,?,?,?)",
  ).run(sha256(token), userId, now, now + SESSION_TTL_MS, now);
  return token;
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost"]);

/** v50: backend wystawiony poza loopback bez tokenu i bez OAuth to
 *  pełny owner dla każdego — nie wstajemy. Zwraca powód albo null. */
export function unsafeBindReason(host: string, adminToken: string): string | null {
  if (LOOPBACK_HOSTS.has(host)) return null;
  if (adminToken || providers().length > 0) return null;
  return (
    `HOST=${host} poza loopback, a brak OSA_API_TOKEN i providerów OAuth — ` +
    "backend byłby otwarty jako owner. Ustaw OSA_API_TOKEN albo OAuth, " +
    "albo binduj 127.0.0.1 za proxy z auth."
  );
}

export function authenticate(req: Request, adminToken: string): Principal | null {
  const header = req.headers.get("authorization") ?? "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!bearer) {
    // v50 fail-closed: brak auth NIE daje ownera sam z siebie (proxy
    // Tailscale Serve/Funnel też ląduje na loopbacku). Loopback-dev
    // bez logowania tylko przy jawnym opt-in właściciela.
    if (
      !adminToken && providers().length === 0 &&
      process.env.OSA_ALLOW_NO_AUTH_LOOPBACK === "1"
    ) return { kind: "admin-token", user: null, role: "owner" };
    return null;
  }
  if (adminToken && safeEq(bearer, adminToken)) {
    return { kind: "admin-token", user: null, role: "owner" };
  }
  if (!db) return null;
  const row = db.query(
    `SELECT s.expires_at AS exp, u.* FROM osa_sessions s
     JOIN osa_users u ON u.id = s.user_id WHERE s.token_hash = ?`,
  ).get(sha256(bearer));
  if (!row || Number(row.exp) < Date.now()) return null;
  db.query("UPDATE osa_sessions SET last_seen_at=? WHERE token_hash=?").run(Date.now(), sha256(bearer));
  const user: AuthUser = {
    id: row.id, provider: row.provider, login: row.login, email: row.email,
    name: row.name, avatarUrl: row.avatar_url, role: row.role === "owner" ? "owner" : "member",
  };
  return { kind: "session", user, role: user.role };
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type,authorization",
};
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...CORS },
  });
}
function htmlPage(title: string, body: string): Response {
  return new Response(
    `<!doctype html><html lang="pl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>${title}</title><body style="font-family:system-ui;background:#05051f;color:#f4f4ff;padding:32px 20px;text-align:center">` +
    `<h1 style="font-size:22px">${title}</h1><p style="color:#9a9ac0;line-height:1.6">${body}</p>` +
    `<script>setTimeout(()=>{location.href='osaproof://auth/done'},400)</script></body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

async function exchangeCode(cfg: ProviderCfg, code: string, redirectUri: string): Promise<any> {
  const res = await fetch(cfg.tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      code,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const data: any = await res.json().catch(() => null);
  if (!res.ok || !data?.access_token) {
    throw new Error(`Wymiana kodu ${cfg.label} nieudana (HTTP ${res.status}).`);
  }
  return data;
}

async function fetchProfile(cfg: ProviderCfg, accessToken: string) {
  if (cfg.id === "github") {
    const h = { authorization: `Bearer ${accessToken}`, accept: "application/vnd.github+json", "user-agent": "osa-proof" };
    const u: any = await (await fetch("https://api.github.com/user", { headers: h, signal: AbortSignal.timeout(20_000) })).json();
    let email: string | null = u?.email ?? null;
    if (!email) {
      const emails: any = await (await fetch("https://api.github.com/user/emails", { headers: h, signal: AbortSignal.timeout(20_000) })).json().catch(() => []);
      if (Array.isArray(emails)) email = emails.find((e) => e.primary && e.verified)?.email ?? emails[0]?.email ?? null;
    }
    return { providerId: String(u.id), login: String(u.login), email, name: u.name ?? null, avatarUrl: u.avatar_url ?? null };
  }
  const u: any = await (await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(20_000),
  })).json();
  return {
    providerId: String(u.sub),
    login: String(u.email ?? u.sub),
    email: u.email ?? null,
    name: u.name ?? null,
    avatarUrl: u.picture ?? null,
  };
}

/** Handles /auth/* routes. Returns null when the path is not auth. */
export async function handleAuth(req: Request, adminToken: string): Promise<Response | null> {
  const url = new URL(req.url);
  if (!url.pathname.startsWith("/auth/")) return null;
  if (!db) return json({ error: "Auth niezainicjalizowane." }, 500);
  const now = Date.now();
  db.query("DELETE FROM osa_login_flows WHERE expires_at < ?").run(now);
  db.query("DELETE FROM osa_sessions WHERE expires_at < ?").run(now);

  if (url.pathname === "/auth/providers" && req.method === "GET") {
    return json({
      providers: providers().map((p) => ({ id: p.id, label: p.label })),
      adminFallback: Boolean(adminToken),
    });
  }

  // APK starts a login: sends PKCE challenge, gets a browser URL + poll id.
  if (url.pathname === "/auth/start" && req.method === "POST") {
    const body: any = await req.json().catch(() => null);
    const cfg = providers().find((p) => p.id === body?.provider);
    if (!cfg) return json({ error: "Provider logowania nieskonfigurowany na backendzie." }, 400);
    const challenge = String(body?.code_challenge ?? "");
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(challenge)) return json({ error: "Brak PKCE code_challenge." }, 400);
    const state = randomToken(24);
    const pollId = randomToken(18);
    db.query(
      "INSERT INTO osa_login_flows (state_hash,provider,code_challenge,poll_id,status,created_at,expires_at) VALUES (?,?,?,?,?,?,?)",
    ).run(sha256(state), cfg.id, challenge, pollId, "pending", now, now + LOGIN_TTL_MS);
    const redirectUri = `${publicBaseUrl(req)}/auth/${cfg.id}/callback`;
    const authUrl = new URL(cfg.authorizeUrl);
    authUrl.searchParams.set("client_id", cfg.clientId);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("scope", cfg.scope);
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("response_type", "code");
    return json({ login_url: authUrl.toString(), poll_id: pollId, expires_in: LOGIN_TTL_MS / 1000 });
  }

  // Provider redirects the browser here after consent.
  const cb = url.pathname.match(/^\/auth\/(github|google)\/callback$/);
  if (cb && req.method === "GET") {
    const cfg = providers().find((p) => p.id === cb[1]);
    const code = url.searchParams.get("code") ?? "";
    const state = url.searchParams.get("state") ?? "";
    if (!cfg || !code || !state) return htmlPage("Logowanie nieudane", "Brak kodu autoryzacji. Wróć do aplikacji i spróbuj ponownie.");
    const flow = db.query("SELECT * FROM osa_login_flows WHERE state_hash=? AND provider=?").get(sha256(state), cfg.id);
    if (!flow || Number(flow.expires_at) < now || flow.status !== "pending") {
      return htmlPage("Logowanie wygasło", "Sesja logowania wygasła albo została użyta. Wróć do aplikacji i spróbuj ponownie.");
    }
    try {
      const redirectUri = `${publicBaseUrl(req)}/auth/${cfg.id}/callback`;
      const tokenData = await exchangeCode(cfg, code, redirectUri);
      const profile = await fetchProfile(cfg, tokenData.access_token);
      const user = upsertUser({ provider: cfg.id, ...profile });
      db.query("UPDATE osa_login_flows SET status='done', user_id=? WHERE state_hash=?").run(user.id, sha256(state));
      return htmlPage("Zalogowano ✓", `Witaj, ${user.login}. Wróć do aplikacji OSA Proof — sama dokończy logowanie.`);
    } catch (e) {
      console.error(`auth callback ${cfg.id} failed: ${e instanceof Error ? e.message : String(e)}`);
      return htmlPage("Logowanie nieudane", "Backend nie mógł dokończyć logowania. Wróć do aplikacji i spróbuj ponownie.");
    }
  }

  // APK polls with its PKCE verifier; session issued once, flow consumed.
  if (url.pathname === "/auth/poll" && req.method === "POST") {
    const body: any = await req.json().catch(() => null);
    const flow = db.query("SELECT * FROM osa_login_flows WHERE poll_id=?").get(String(body?.poll_id ?? ""));
    if (!flow || Number(flow.expires_at) < now) return json({ status: "expired" }, 410);
    const verifier = String(body?.code_verifier ?? "");
    const challenge = b64url(createHash("sha256").update(verifier).digest());
    if (!safeEq(challenge, String(flow.code_challenge))) return json({ error: "PKCE verifier niezgodny." }, 403);
    if (flow.status !== "done" || !flow.user_id) return json({ status: "pending" });
    const userRow = db.query("SELECT * FROM osa_users WHERE id=?").get(flow.user_id);
    if (!userRow) return json({ status: "expired" }, 410);
    db.query("DELETE FROM osa_login_flows WHERE poll_id=?").run(flow.poll_id);
    const session = createSession(userRow.id);
    return json({
      status: "done",
      session_token: session,
      user: {
        id: userRow.id, provider: userRow.provider, login: userRow.login,
        email: userRow.email, name: userRow.name, avatarUrl: userRow.avatar_url,
        role: userRow.role,
      },
    });
  }

  if (url.pathname === "/auth/me" && req.method === "GET") {
    const principal = authenticate(req, adminToken);
    if (!principal) return json({ error: "Brak sesji." }, 401);
    return json({ kind: principal.kind, role: principal.role, user: principal.user });
  }

  if (url.pathname === "/auth/logout" && req.method === "POST") {
    const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
    if (bearer) db.query("DELETE FROM osa_sessions WHERE token_hash=?").run(sha256(bearer));
    return json({ ok: true });
  }

  // Session rotation: old token dies, new one issued.
  if (url.pathname === "/auth/refresh" && req.method === "POST") {
    const principal = authenticate(req, adminToken);
    if (!principal || principal.kind !== "session" || !principal.user) {
      return json({ error: "Brak sesji do odświeżenia." }, 401);
    }
    const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
    db.query("DELETE FROM osa_sessions WHERE token_hash=?").run(sha256(bearer));
    return json({ session_token: createSession(principal.user.id), user: principal.user });
  }

  return json({ error: "not found" }, 404);
}
