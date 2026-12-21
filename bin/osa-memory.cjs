#!/usr/bin/env node
"use strict";

// Separate opt-in profile. The existing osa/P0 launcher is not modified.
const path = require("node:path");
const root = path.resolve(__dirname, "..");
async function main() {
try {
  const args = process.argv.slice(2);
  if (args.length < 2 || args[0] !== "--config" || args.slice(2).some(arg => !["--check", "--ui", "--no-browser"].includes(arg)) ||
      new Set(args.slice(2)).size !== args.slice(2).length || (args.includes("--no-browser") && !args.includes("--ui")) ||
      (args.includes("--check") && args.length !== 3))
    throw Error("USAGE: node bin/osa-memory.cjs --config ABSOLUTE_PRIVATE_JSON [--check | --ui [--no-browser]]");
  const { localMemoryEnvironment } = require(path.join(root, "dist/apps/api/src/local-operator.js"));
  const env = localMemoryEnvironment(args[1]);
  if (args.includes("--check")) {
    console.log(JSON.stringify({ status: "CONFIG_VALID", profile: "local-memory", auth_mode: "session", model_execution: "DISABLED" }));
  } else {
    // Clear integration/provider inheritance in this separate process only.
    for (const key of Object.keys(process.env)) if (/^(OSA_|NEUROSA_|VERCEL|OPENAI_|OPENROUTER_|NVIDIA_|ANTHROPIC_|GOOGLE_|GEMINI_)/.test(key)) delete process.env[key];
    Object.assign(process.env, env);
    if (args.includes("--ui")) {
      await require("./osa-memory-ui.cjs").startMemoryDashboard(args[1], env, { noBrowser: args.includes("--no-browser") });
      return;
    }
    const { startApiServer } = require(path.join(root, "dist/apps/api/src/server.js"));
    const server = startApiServer(env);
    const stop = () => { server.close(() => process.exit(0)); server.closeAllConnections(); };
    process.once("SIGINT", stop); process.once("SIGTERM", stop);
  }
} catch (error) {
  console.error(JSON.stringify({ status: "BLOCKED", code: error && /^USAGE:/.test(error.message) ? error.message : "LOCAL_MEMORY_PROFILE_START_FAILED" }));
  process.exitCode = 1;
}
}
if (require.main === module) void main();
