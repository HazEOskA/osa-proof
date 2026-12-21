import test from "node:test";
import assert from "node:assert/strict";
import { loadProviderConfig, createModelProvider, SUPPORTED_PROVIDERS } from "../packages/adapters/src";

test("openrouter is a supported provider", () => {
  assert.ok(SUPPORTED_PROVIDERS.includes("openrouter"));
});

test("loadProviderConfig accepts openrouter", () => {
  const cfg = loadProviderConfig({
    OSA_PROVIDER: "openrouter",
    OSA_MODEL: "nousresearch/hermes-3-llama-3.1-70b",
    OPENROUTER_API_KEY: "sk-or-test",
  });
  assert.equal(cfg.provider, "openrouter");
  assert.equal(cfg.model, "nousresearch/hermes-3-llama-3.1-70b");
  assert.ok(cfg.base_url.includes("openrouter.ai"));
});

test("createModelProvider returns openrouter instance", () => {
  const cfg = loadProviderConfig({
    OSA_PROVIDER: "openrouter",
    OSA_MODEL: "nousresearch/hermes-3-llama-3.1-70b",
    OPENROUTER_API_KEY: "sk-or-test",
  });
  const p = createModelProvider(cfg);
  assert.equal(p.id, "openrouter");
  assert.equal(p.model, "nousresearch/hermes-3-llama-3.1-70b");
});
