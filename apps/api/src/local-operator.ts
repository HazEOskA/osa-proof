import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { isAbsolute, resolve } from "node:path";
import type { SessionRecord } from "../../../packages/contracts/src";

/** Local capability authentication, not an OAuth assertion about a person. */
export interface LocalMemoryProfile {
  schema: "osa.local-memory-profile.v1";
  host: "127.0.0.1";
  port: number;
  organizationId: string;
  projectId: string;
  operatorToken: string;
  neurosa: { baseUrl: string; token: string; brainId: string };
}

function fail(): never { throw new Error("LOCAL_MEMORY_PROFILE_INVALID_OR_NOT_PRIVATE"); }

export function readLocalMemoryProfile(file: string): LocalMemoryProfile {
  if (!isAbsolute(file)) fail();
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16384) fail();
  if (process.platform !== "win32") {
    if ((stat.mode & 0o077) !== 0 || (process.getuid && stat.uid !== process.getuid())) fail();
  } else {
    // Node's mode bits do not describe Windows ACLs. Verify actual inherited and
    // explicit allow rules; only the current account, SYSTEM and Administrators
    // may read this capability file. No shell interpolation of the filename.
    const script = "$ErrorActionPreference='Stop';" +
      "$acl=Get-Acl -LiteralPath $env:OSA_PROFILE_ACL_PATH;" +
      "$me=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value;" +
      "$allowed=@($me,'S-1-5-18','S-1-5-32-544');" +
      "$bad=@($acl.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier])|" +
      "Where-Object {$_.AccessControlType -eq 'Allow' -and $_.IdentityReference.Value -notin $allowed});" +
      "if($bad.Count -gt 0){exit 9};Write-Output 'PRIVATE'";
    try {
      const checked = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script],
        { env: { ...process.env, OSA_PROFILE_ACL_PATH: file }, encoding: "utf8", timeout: 10000,
          windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
      if (checked.trim() !== "PRIVATE") fail();
    } catch { fail(); }
  }
  let value: LocalMemoryProfile;
  try { value = JSON.parse(readFileSync(file, "utf8")); } catch { fail(); }
  const id = /^[A-Za-z0-9_.:-]{1,200}$/;
  if (!value || value.schema !== "osa.local-memory-profile.v1" || value.host !== "127.0.0.1" ||
      !Number.isInteger(value.port) || value.port < 1024 || value.port > 65535 ||
      !id.test(value.organizationId ?? "") || !id.test(value.projectId ?? "") ||
      typeof value.operatorToken !== "string" || !/^[a-f0-9]{64}$/.test(value.operatorToken) ||
      !value.neurosa || !id.test(value.neurosa.brainId ?? "") ||
      typeof value.neurosa.token !== "string" || value.neurosa.token.length < 24 ||
      /[\s\x00-\x1f\x7f]/.test(value.neurosa.token)) fail();
  try {
    const upstream = new URL(value.neurosa.baseUrl);
    if (upstream.username || upstream.password || upstream.search || upstream.hash || upstream.pathname !== "/" ||
        upstream.protocol !== "http:" || upstream.hostname !== "127.0.0.1") fail();
  } catch { fail(); }
  if (value.operatorToken === value.neurosa.token) fail();
  return value;
}

/** Exact isolated startup environment: no inherited provider or integration keys. */
export function localMemoryEnvironment(file: string): Record<string, string> {
  const profile = readLocalMemoryProfile(file);
  return { OSA_LOCAL_MEMORY_PROFILE: resolve(file), HOST: profile.host, PORT: String(profile.port),
    OSA_AUTH_MODE: "session", OSA_EXECUTION_MODE: "fixture", OSA_INTEGRATION_ENABLED: "0",
    OSA_NEUROSA_BASE_URL: profile.neurosa.baseUrl, OSA_NEUROSA_TOKEN: profile.neurosa.token,
    OSA_NEUROSA_BRAIN_ID: profile.neurosa.brainId, OSA_NEUROSA_ORGANIZATION_ID: profile.organizationId,
    OSA_NEUROSA_PROJECT_ID: profile.projectId };
}

export class LocalOperator {
  private readonly tokenHash: Buffer;
  private readonly origin: string;
  readonly session: SessionRecord;
  private constructor(profile: LocalMemoryProfile) {
    this.tokenHash = createHash("sha256").update(profile.operatorToken).digest();
    this.origin = `http://${profile.host}:${profile.port}`;
    const now = Date.now(), instance = randomUUID();
    this.session = { session_id: `ses_local_operator_${instance}`, token: "",
      identity: { identity_id: `idn_local_operator_${instance}`, provider: "local-operator",
        subject: "local-operator:capability", display_name: "Local operator capability",
        organization_id: profile.organizationId, project_ids: [profile.projectId], roles: ["operator"], verified: true },
      created_at: new Date(now).toISOString(), expires_at: new Date(now + 24 * 60 * 60 * 1000).toISOString() };
  }
  static fromEnvironment(env: Record<string, string | undefined>): LocalOperator | undefined {
    if (env.OSA_LOCAL_MEMORY_PROFILE === undefined) return undefined;
    const profile = readLocalMemoryProfile(env.OSA_LOCAL_MEMORY_PROFILE);
    const exact = localMemoryEnvironment(env.OSA_LOCAL_MEMORY_PROFILE);
    if (Object.entries(exact).some(([key, value]) => env[key] !== value) || env.VERCEL === "1" ||
        env.OSA_PREVIEW_SINGLE_OPERATOR !== undefined) fail();
    return new LocalOperator(profile);
  }
  originAllowed(request: IncomingMessage): boolean {
    const peer = request.socket.remoteAddress;
    if (peer !== "127.0.0.1" && peer !== "::ffff:127.0.0.1") return false;
    if (request.headers.host !== new URL(this.origin).host || request.headers["sec-fetch-site"] === "cross-site") return false;
    return request.headers.origin === undefined || request.headers.origin === this.origin;
  }
  authenticate(request: IncomingMessage): SessionRecord | undefined {
    if (!this.originAllowed(request) || Date.parse(this.session.expires_at) <= Date.now()) return undefined;
    const match = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.authorization ?? "");
    if (!match || !timingSafeEqual(createHash("sha256").update(match[1]).digest(), this.tokenHash)) return undefined;
    return structuredClone(this.session);
  }
  allowsRoute(method: string, path: string): boolean {
    if (method === "GET") return ["/build/status", "/session", "/memory/status", "/layers", "/missions", "/auth/providers"].includes(path) || /^\/memory\/receipts\/[^/]+$/.test(path);
    return method === "POST" && ["/memory/diagnostic", "/memory/remember", "/memory/recall", "/unified/execute", "/unified/verify"].includes(path);
  }
}
