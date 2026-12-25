import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SessionRecord } from "../packages/contracts/src";
import { LiveExecutionRegistry } from "../apps/api/src/live-execution";
import { handleNvidiaRequest } from "../apps/api/src/nvidia";
import { MemoryService } from "../apps/api/src/memory";
import { runCognitiveChat } from "../apps/api/src/chat-cognitive";
import { MissionKernel } from "../packages/runtime/src";
import { SAMPLE_MISSIONS } from "../packages/demo-team/src/templates/sample-missions";
import { AGENT_TEMPLATES } from "../packages/demo-team/src/templates/agent-templates";
import { OpenRouterError } from "../apps/api/src/openrouter";
import {
  LIVE_CONVERSATION_ID,
  mergeSeededHistory,
  repairLiveConversationId,
  repairLiveConversationIds,
  seedFleetChatSessions,
  SEEDED_MISSION_COUNT,
} from "../dashboard-src/src/lib/chat-session-loader";

const session = (subject: string): SessionRecord => ({
  identity: { identity_id: subject, organization_id: "org_test", verified: true } as SessionRecord["identity"],
  session_id: "ses_" + subject, token: "", created_at: new Date().toISOString(),
  expires_at: new Date(Date.now() + 600000).toISOString(),
} as SessionRecord);

test("session loader seeds at least 3 SAMPLE_MISSIONS into chat history", () => {
  assert.ok(SAMPLE_MISSIONS.length >= 3);
  assert.ok(AGENT_TEMPLATES.length >= 9);
  const seeds = seedFleetChatSessions("2026-12-22T00:00:00.000Z");
  assert.equal(seeds.length, SEEDED_MISSION_COUNT);
  assert.deepEqual(seeds.map((s) => s.title), SAMPLE_MISSIONS.slice(0, 3).map((m) => m.title));
  assert.equal(new Set(seeds.map((s) => s.id)).size, seeds.length);
  for (const seed of seeds) assert.match(seed.id, LIVE_CONVERSATION_ID);
  const legacy = repairLiveConversationIds([{ id: "seed-m01-traversal-real", title: "legacy" }]);
  assert.match(legacy[0].id, LIVE_CONVERSATION_ID);
  assert.equal(repairLiveConversationId("seed-m01-traversal-real"), legacy[0].id);
  const existing = { ...seeds[0], id: "11111111-1111-4111-8111-111111111111", title: "Istniejąca" };
  const merged = mergeSeededHistory([existing], seeds);
  assert.equal(merged[0].id, existing.id);
  assert.deepEqual(merged.slice(1).map((session) => session.id), seeds.map((seed) => seed.id));
  const full = Array.from({ length: 49 }, (_, index) => ({
    ...existing,
    id: "11111111-1111-4111-8111-" + String(index).padStart(12, "0"),
  }));
  const capped = mergeSeededHistory(full, seeds);
  assert.equal(capped.length, 50);
  assert.deepEqual(capped.slice(0, 49).map((session) => session.id), full.map((session) => session.id));
  assert.equal(capped[49]?.id, seeds[0].id);
});

test("JeversonChat wires templates, seeded missions and OpenRouter ready label", () => {
  const source = readFileSync(join(process.cwd(), "dashboard-src/src/views/JeversonChat.tsx"), "utf8");
  const loader = readFileSync(join(process.cwd(), "dashboard-src/src/lib/chat-session-loader.ts"), "utf8");
  assert.match(loader, /AGENT_TEMPLATES/);
  assert.match(loader, /SAMPLE_MISSIONS/);
  assert.match(source, /osa-template-picker/);
  assert.match(source, /OpenRouter · gotowy/);
  assert.match(source, /repairLiveConversationIds/);
  assert.match(source, /try\{seedStorage=localStorage;\}catch\{\}/);
  assert.doesNotMatch(source, /current\.model==="openrouter"&&!modelsStatus\?\.openrouter\?\.configured/);
  const progress = readFileSync(join(process.cwd(), "dashboard-src/src/views/UnifiedLiveProgress.tsx"), "utf8");
  assert.match(progress, /event\.source\|\|"Model"/);
});

test("models status reports OpenRouter when OPENROUTER_API_KEY is set", async () => {
  const identity = session("status");
  const env = { OPENROUTER_API_KEY: "sk-or-test-key", OPENROUTER_MODEL: "anthropic/claude-3.5-sonnet" };
  const server = createServer((req, res) => handleNvidiaRequest(req, res, "/nvidia/models/status", new MemoryService(), identity, undefined, fetch, env));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw Error("NO_PORT");
    const response = await fetch("http://127.0.0.1:" + address.port + "/nvidia/models/status");
    assert.equal(response.status, 200);
    const body = await response.json() as { openrouter: { configured: boolean; provider: string | null; model: string | null }; available: boolean; default: string | null };
    assert.equal(body.openrouter.configured, true);
    assert.equal(body.openrouter.provider, "OPENROUTER");
    assert.equal(body.openrouter.model, "anthropic/claude-3.5-sonnet");
    assert.equal(body.available, true);
    assert.equal(body.default, "openrouter");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("cognitive chat rethrows the original OpenRouter provider error", async () => {
  await assert.rejects(runCognitiveChat({
    kernel: new MissionKernel(),
    session: session("provider-error"),
    projectId: "project_chat_delivery",
    prompt: "Kim jesteś?",
    executionId: "exec_" + randomUUID(),
    complete: async () => {
      throw new OpenRouterError(502, "OPENROUTER_REJECTED", "openrouter request failed: fetch failed");
    },
  }), (error: unknown) => error instanceof OpenRouterError && error.code === "OPENROUTER_REJECTED");
});

test("cognitive evidence records the actual provider and model", async () => {
  const { run } = await runCognitiveChat({
    kernel: new MissionKernel(),
    session: session("evidence"),
    projectId: "project_chat_delivery",
    prompt: "Kim jesteś?",
    executionId: "exec_" + randomUUID(),
    complete: async () => ({
      text: "Jestem asystentem OSA.",
      model: "anthropic/claude-3.5-sonnet",
      provider: "OPENROUTER",
      provider_model: "anthropic/claude-3.5-sonnet",
      provider_response_id: "or-1",
      request_sha256: "a".repeat(64),
    }),
  });
  const evidence = run.evidence.find((item) => item.kind === "chat_provider_response");
  assert.ok(evidence);
  assert.equal(evidence.data.provider, "OPENROUTER");
  assert.equal(evidence.data.model, "anthropic/claude-3.5-sonnet");
});

test("fleet-live OpenRouter goes through the gateway and cognitive APR", async () => {
  const identity = session("or-live");
  const registry = new LiveExecutionRegistry();
  const conversation = randomUUID();
  const execution = "exec_" + randomUUID();
  const env = { OPENROUTER_API_KEY: "sk-or-live-key", OPENROUTER_MODEL: "anthropic/claude-3.5-sonnet" };
  let calls = 0;
  const provider = (async (url: unknown, init?: RequestInit) => {
    calls++;
    assert.equal(String(url), "https://openrouter.ai/api/v1/chat/completions");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, "anthropic/claude-3.5-sonnet");
    assert.match(String(body.messages[0].content), /Jarvisem/);
    assert.match(String(body.messages[0].content), /po polsku/);
    return Response.json({
      id: "or-live-response",
      model: "anthropic/claude-3.5-sonnet",
      choices: [{ message: { content: "OpenRouter odpowiedział przez bramkę." }, finish_reason: "stop" }],
    });
  }) as typeof fetch;
  const server = createServer((req, res) => handleNvidiaRequest(req, res, "/nvidia/fleet-live", new MemoryService(), identity, registry, provider, env));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw Error("NO_PORT");
    const response = await fetch("http://127.0.0.1:" + address.port + "/nvidia/fleet-live", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        prompt: "Przedstaw się krótko.",
        agent: "jarvis",
        history: [],
        conversation_id: conversation,
        execution_id: execution,
        remember: false,
        provider: "openrouter",
      }),
    });
    assert.equal(response.status, 200);
    const stream = await response.text();
    assert.equal(calls, 1);
    assert.match(stream, /OpenRouter odpowiedział przez bramkę/);
    assert.match(stream, /"source":"OPENROUTER"/);
    const rawAudit = stream.split("\n\n").find((block) => block.startsWith("event: audit\n"));
    assert.ok(rawAudit, "APR audit SSE frame must be present for OpenRouter");
    const payload = rawAudit.split("\n").find((line) => line.startsWith("data: "));
    assert.ok(payload);
    const audit = JSON.parse(payload.slice(6));
    assert.equal(audit.execution_verdict, "VERIFIED");
    const evidence = (audit.evidence as Array<{ kind: string; data: { provider?: string; model?: string } }>).find((item) => item.kind === "chat_provider_response");
    assert.equal(evidence?.data.provider, "OPENROUTER");
    assert.equal(evidence?.data.model, "anthropic/claude-3.5-sonnet");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("nvidia chat keeps request apiKey and model overrides", async () => {
  const identity = session("nvidia-override");
  const env = { NVIDIA_API_KEY: "server-nvidia-key", NVIDIA_MODEL: "nvidia/server-model" };
  let seenAuth = "";
  let seenModel = "";
  const provider = (async (_url: unknown, init?: RequestInit) => {
    seenAuth = new Headers(init?.headers).get("authorization") || "";
    seenModel = JSON.parse(String(init?.body)).model;
    return Response.json({
      id: "nvidia-override-response",
      model: "nvidia/client-model",
      choices: [{ message: { content: "Odpowiedź z klucza żądania." }, finish_reason: "stop" }],
    });
  }) as typeof fetch;
  const server = createServer((req, res) => handleNvidiaRequest(req, res, "/nvidia/chat", new MemoryService(), identity, undefined, provider, env));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw Error("NO_PORT");
    const response = await fetch("http://127.0.0.1:" + address.port + "/nvidia/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        prompt: "Przedstaw się krótko.",
        apiKey: "personal-test-secret",
        model: "nvidia/client-model",
        provider: "nvidia",
      }),
    });
    const body = await response.text();
    assert.equal(response.status, 200, body);
    assert.equal(seenAuth, "Bearer personal-test-secret");
    assert.equal(seenModel, "nvidia/client-model");
    assert.match(body, /Odpowiedź z klucza żądania/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("fleet-live OpenRouter cancel aborts the in-flight provider request", { timeout: 12000 }, async () => {
  const identity = session("or-cancel");
  const registry = new LiveExecutionRegistry();
  const conversation = randomUUID();
  const execution = "exec_" + randomUUID();
  const env = { OPENROUTER_API_KEY: "sk-or-live-key", OPENROUTER_MODEL: "anthropic/claude-3.5-sonnet" };
  let started = () => {};
  const waitForStart = new Promise<void>((resolve) => { started = resolve; });
  let aborted = false;
  const provider = (async (_url: unknown, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    started();
    init?.signal?.addEventListener("abort", () => {
      aborted = true;
      reject(new DOMException("aborted", "AbortError"));
    }, { once: true });
  })) as typeof fetch;
  const { handleLiveCancel } = await import("../apps/api/src/live-execution");
  // The gateway temporarily replaces global fetch with the provider mock.
  // Keep the test client on the original fetch so cancel still reaches the server.
  const clientFetch = globalThis.fetch.bind(globalThis);
  const server = createServer((req, res) => {
    if (req.url === "/chat/live-cancel") return handleLiveCancel(req, res, identity, registry);
    return handleNvidiaRequest(req, res, "/nvidia/fleet-live", new MemoryService(), identity, registry, provider, env);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw Error("NO_PORT");
    const base = "http://127.0.0.1:" + address.port;
    const live = clientFetch(base + "/nvidia/fleet-live", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        prompt: "Długi prompt OpenRouter",
        agent: "jeverson",
        history: [],
        conversation_id: conversation,
        execution_id: execution,
        remember: false,
        provider: "openrouter",
      }),
    });
    await Promise.race([waitForStart, new Promise<void>((_, reject) => setTimeout(() => reject(Error("OPENROUTER_PROVIDER_NOT_STARTED")), 4000))]);
    const cancel = await clientFetch(base + "/chat/live-cancel", {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ execution_id: execution, conversation_id: conversation }),
    });
    assert.equal(cancel.status, 202);
    const stream = await (await live).text();
    assert.equal(aborted, true);
    assert.match(stream, /"phase":"cancel_unconfirmed"/);
    assert.doesNotMatch(stream, /event: complete/);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("overlapping OpenRouter gateway calls keep cancel signals separate", { timeout: 8000 }, async () => {
  const { completeSelectedChat } = await import("../apps/api/src/chat-gateway");
  const env = { OPENROUTER_API_KEY: "sk-or-live-key", OPENROUTER_MODEL: "anthropic/claude-3.5-sonnet" };
  const routing = {
    provider: "openrouter" as const,
    model: "anthropic/claude-3.5-sonnet",
    fallbackAvailable: false,
    reason: "test",
    estimatedInputTokens: 8,
    estimatedOutputTokens: 8,
  };
  const first = new AbortController();
  const second = new AbortController();
  let started = 0;
  let bothStarted = () => {};
  const ready = new Promise<void>((resolve) => { bothStarted = resolve; });
  let finishSecond = (_response: Response) => {};
  const hanging = (slot: AbortController, onStart: () => void) => (async (_url: unknown, init?: RequestInit) => {
    onStart();
    return await new Promise<Response>((resolve, reject) => {
      if (slot === second) finishSecond = resolve;
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
    });
  }) as typeof fetch;
  const mark = () => { started += 1; if (started === 2) bothStarted(); };
  const firstCall = completeSelectedChat({
    routing, prompt: "pierwsza rozmowa", env, fetcher: hanging(first, mark), signal: first.signal,
  });
  const secondCall = completeSelectedChat({
    routing, prompt: "druga rozmowa", env, fetcher: hanging(second, mark), signal: second.signal,
  });
  await Promise.race([ready, new Promise<void>((_, reject) => setTimeout(() => reject(Error("OPENROUTER_PROVIDER_NOT_STARTED")), 4000))]);
  first.abort();
  await assert.rejects(firstCall, (error: unknown) => error instanceof OpenRouterError && error.code === "OPENROUTER_CANCEL_UNCONFIRMED");
  assert.equal(second.signal.aborted, false);
  finishSecond(Response.json({
    id: "or-second-response",
    model: "anthropic/claude-3.5-sonnet",
    choices: [{ message: { content: "Druga rozmowa dokończona." }, finish_reason: "stop" }],
  }));
  const answer = await secondCall;
  assert.equal(answer.provider, "OPENROUTER");
  assert.equal(answer.text, "Druga rozmowa dokończona.");
});

test("OpenRouter gateway still calls the provider after global fetch is dispatched", { timeout: 8000 }, async () => {
  const { completeSelectedChat } = await import("../apps/api/src/chat-gateway");
  const env = { OPENROUTER_API_KEY: "sk-or-live-key", OPENROUTER_MODEL: "anthropic/claude-3.5-sonnet" };
  const routing = {
    provider: "openrouter" as const,
    model: "anthropic/claude-3.5-sonnet",
    fallbackAvailable: false,
    reason: "test",
    estimatedInputTokens: 8,
    estimatedOutputTokens: 8,
  };
  const previous = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return Response.json({
      id: "or-dispatch-response",
      model: "anthropic/claude-3.5-sonnet",
      choices: [{ message: { content: "Odpowiedź po instalacji fetch." }, finish_reason: "stop" }],
    });
  }) as typeof fetch;
  try {
    const answer = await completeSelectedChat({
      routing,
      prompt: "Sprawdź domyślny fetch.",
      env,
      fetcher: globalThis.fetch,
      signal: new AbortController().signal,
    });
    assert.equal(calls, 1);
    assert.equal(answer.text, "Odpowiedź po instalacji fetch.");
  } finally {
    globalThis.fetch = previous;
  }
});

test("fleet-live accepts a seeded mission conversation id and reports OpenRouter errors", async () => {
  const identity = session("or-seed");
  const registry = new LiveExecutionRegistry();
  const conversation = seedFleetChatSessions("2026-12-22T00:00:00.000Z")[0].id;
  const execution = "exec_" + randomUUID();
  const env = { OPENROUTER_API_KEY: "sk-or-live-key", OPENROUTER_MODEL: "anthropic/claude-3.5-sonnet" };
  const provider = (async () => {
    throw new Error("openrouter unreachable");
  }) as typeof fetch;
  const server = createServer((req, res) => handleNvidiaRequest(req, res, "/nvidia/fleet-live", new MemoryService(), identity, registry, provider, env));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw Error("NO_PORT");
    const response = await fetch("http://127.0.0.1:" + address.port + "/nvidia/fleet-live", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        prompt: "Przedstaw się krótko.",
        agent: "research",
        history: [],
        conversation_id: conversation,
        execution_id: execution,
        remember: false,
        provider: "openrouter",
      }),
    });
    const stream = await response.text();
    assert.doesNotMatch(stream, /LIVE_CONVERSATION_ID_INVALID/);
    assert.match(stream, /"source":"OPENROUTER"/);
    assert.match(stream, /OPENROUTER_REJECTED/);
    assert.doesNotMatch(stream, /NVIDIA_INTERNAL_ERROR/);
    assert.doesNotMatch(stream, /Błąd mostu NVIDIA/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
