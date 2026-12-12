import test from "node:test";
import assert from "node:assert/strict";
import {
  chooseModels,
  estimateInput,
  canFallback,
  canHandle,
  MODEL_CATALOG,
  findModel,
} from "../packages/adapters/src/model-routing";

const both = {
  nvidia: { configured: true, model: "nvidia/nemotron-3.5-lightning-30b-a3b" },
  openrouter: {
    configured: true,
    model: "anthropic/claude-3.5-sonnet",
    models: ["anthropic/claude-3.5-sonnet", "nousresearch/hermes-3-llama-3.1-405b"],
  },
};

test("estimateInput grows with prompt and history", () => {
  const short = estimateInput({ prompt: "cześć" });
  const long = estimateInput({
    prompt: "x".repeat(4000),
    history: [{ role: "user", content: "y".repeat(1800) }],
  });
  assert.ok(short > 0);
  assert.ok(long > short);
});

test("chooseModels prefers free NVIDIA on auto when configured", () => {
  const decision = chooseModels({ prompt: "Plan architektury OSA", preferredProvider: "auto" }, both);
  assert.equal(decision.provider, "nvidia");
  assert.equal(decision.fallbackAvailable, true);
  assert.equal(decision.fallbackProvider, "openrouter");
  assert.match(decision.reason, /NVIDIA/i);
});

test("chooseModels honors explicit OpenRouter preference", () => {
  const decision = chooseModels({ prompt: "Analiza", preferredProvider: "openrouter" }, both);
  assert.equal(decision.provider, "openrouter");
  assert.equal(decision.model, "anthropic/claude-3.5-sonnet");
  assert.equal(decision.fallbackProvider, "nvidia");
});

test("chooseModels fails closed when preferred provider missing", () => {
  assert.throws(
    () => chooseModels({ prompt: "hi", preferredProvider: "openrouter" }, {
      nvidia: { configured: true, model: "nvidia/nemotron-3.5-lightning-30b-a3b" },
      openrouter: { configured: false, model: null, models: [] },
    }),
    /PROVIDER_NOT_CONFIGURED/
  );
});

test("chooseModels fails closed when no provider configured", () => {
  assert.throws(
    () => chooseModels({ prompt: "hi", preferredProvider: "auto" }, {
      nvidia: { configured: false, model: null },
      openrouter: { configured: false, model: null, models: [] },
    }),
    /NO_PROVIDER_CONFIGURED/
  );
});

test("canFallback reports opposite provider when available", () => {
  assert.deepEqual(canFallback("nvidia", both), {
    available: true,
    provider: "openrouter",
    model: "anthropic/claude-3.5-sonnet",
  });
  assert.equal(canFallback("openrouter", {
    nvidia: { configured: false, model: null },
    openrouter: { configured: true, model: "anthropic/claude-3.5-sonnet", models: [] },
  }).available, false);
});

test("Hermes is catalogued as optional OpenRouter model", () => {
  const hermes = findModel("nousresearch/hermes-3-llama-3.1-405b");
  assert.ok(hermes);
  assert.equal(hermes?.provider, "openrouter");
  assert.ok(hermes?.capabilities.includes("analysis"));
  assert.ok(MODEL_CATALOG.some((m) => m.model.includes("hermes")));
});

test("canHandle respects context window", () => {
  const small = MODEL_CATALOG.find((m) => m.provider === "nvidia")!;
  assert.equal(canHandle(small, 1_000), true);
  assert.equal(canHandle(small, small.contextWindow), false);
});
