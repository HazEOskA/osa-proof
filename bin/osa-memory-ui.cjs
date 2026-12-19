"use strict";
const { createServer } = require("node:http");
const { randomBytes } = require("node:crypto");
const { existsSync, realpathSync, writeFileSync, rmSync } = require("node:fs");
const { dirname, isAbsolute, join, relative, resolve, sep } = require("node:path");
const { spawn } = require("node:child_process");
const { createLocalHandler } = require("./osa.cjs");
const ROOT = resolve(__dirname, "..");

/** Reuse the existing P0 static/cookie boundary without its open-mode ApiState. */
async function startMemoryDashboard(profileFile, env, options = {}) {
  const { readLocalMemoryProfile, LocalOperator } = require("../dist/apps/api/src/local-operator.js");
  const { ApiState, handleApiRequest } = require("../dist/apps/api/src/index.js");
  const { createDevExecution } = require("../dist/apps/api/src/server.js");
  const profile = readLocalMemoryProfile(profileFile), operator = LocalOperator.fromEnvironment(env);
  const staticRoot = resolve(options.staticRoot || join(ROOT, "dashboard-dist"));
  if (!existsSync(join(staticRoot, "index.html"))) throw Error("LOCAL_MEMORY_DASHBOARD_BUILD_REQUIRED");
  const inside = relative(realpathSync(staticRoot), realpathSync(profileFile));
  if (inside !== ".." && !inside.startsWith(".." + sep) && !isAbsolute(inside))
    throw Error("LOCAL_MEMORY_PROFILE_IN_WEB_ROOT");
  const execution = createDevExecution(env);
  const state = new ApiState(undefined, undefined, undefined, "session", undefined, execution.brain,
    undefined, undefined, undefined, undefined, operator);
  const description = { ...execution.description, profile: "local-memory", model_execution: "DISABLED", native_tool: "osa.crypto.sha256.v1" };
  const cookie = randomBytes(32).toString("hex"), ticket = randomBytes(32).toString("hex");
  const config = { port: profile.port, cookie, ticket, used: false, staticRoot };
  const api = (req, res) => handleApiRequest(req, res, execution.registry, state, description);
  const handler = createLocalHandler(config, async (req, res) => {
    // This callback runs only after the HttpOnly cookie and origin gate. The
    // upstream capability stays on the server and never enters browser JS.
    req.headers.authorization = "Bearer " + profile.operatorToken;
    await api(req, res);
  });
  const server = createServer((req, res) => {
    const path = new URL(req.url || "/", "http://127.0.0.1").pathname;
    // Existing direct API clients keep their bearer-authenticated route. A
    // browser cookie is accepted only through the protected /api/ bridge.
    const direct = !path.startsWith("/api/") &&
      (!["GET", "HEAD"].includes(req.method || "GET") || req.headers.authorization !== undefined ||
        /^(?:\/memory\/|\/unified\/|\/session$|\/build\/status$|\/nvidia\/|\/auth\/|\/durable\/)/.test(path));
    Promise.resolve(direct ? api(req, res) : handler(req, res)).catch(() => {
      if (res.headersSent) res.destroy(); else { res.writeHead(500); res.end("LOCAL_MEMORY_REQUEST_FAILED"); }
    });
  });
  await new Promise((accept, reject) => { server.once("error", reject); server.listen(profile.port, "127.0.0.1", accept); });
  const launchUrl = `http://127.0.0.1:${profile.port}/__open?ticket=${ticket}`;
  const launchFile = join(dirname(profileFile), "ui-launch-" + randomBytes(8).toString("hex") + ".json");
  try { writeFileSync(launchFile, JSON.stringify({ url: launchUrl }), { mode: 0o600, flag: "wx" }); }
  catch (error) { server.closeAllConnections(); server.close(); throw error; }
  let stopping = false;
  const shutdown = () => {
    if (stopping) return; stopping = true;
    rmSync(launchFile, { force: true }); server.closeAllConnections(); server.close();
    process.off("SIGINT", shutdown); process.off("SIGTERM", shutdown);
  };
  process.once("SIGINT", shutdown); process.once("SIGTERM", shutdown);
  if (!options.noBrowser) {
    const command = process.platform === "win32" ? "powershell.exe" : process.platform === "darwin" ? "open" : "xdg-open";
    // URL is constructed only from the validated numeric port and random hex.
    const args = process.platform === "win32" ? ["-NoProfile", "-NonInteractive", "-Command", `Start-Process '${launchUrl}'`] : [launchUrl];
    const browser = spawn(command, args, { stdio: "ignore", windowsHide: true, detached: true });
    browser.on("error", () => console.error("LOCAL_MEMORY_BROWSER_OPEN_FAILED: use the private launch file.")); browser.unref();
  }
  console.log(JSON.stringify({ service: "osa-proof-memory-dashboard", ...description, auth_mode: "session", host: "127.0.0.1", port: profile.port, launch_file: launchFile }));
  return { server, shutdown, launchFile, state };
}
module.exports = { startMemoryDashboard };
