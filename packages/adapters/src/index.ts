import { AnthropicProvider } from "./anthropic";
import { ProviderConfig } from "./config";
import { OpenAIProvider } from "./openai";
import { OpenRouterProvider } from "./openrouter";
import { ModelProvider } from "./provider";
import { ModelMesh } from "./mesh";
import { RetryingProvider, RetryOptions } from "./retry";

export * from "./provider";
export * from "./config";
export * from "./executors";
export * from "./integrations";
export * from "./brain";
export { AnthropicProvider } from "./anthropic";
export { OpenAIProvider } from "./openai";
export { OpenRouterProvider } from "./openrouter";
export { ModelMesh } from "./mesh";
export { RetryingProvider, retryDelayMs } from "./retry";
export type { RetryOptions } from "./retry";
export { isRetryableStatus, retryAfterMs } from "./http";

// LLM gateway entry point: routes to the configured provider and wraps it in bounded retries.
export function createModelProvider(
  config: ProviderConfig,
  retry: Pick<RetryOptions, "sleep" | "random"> = {}
): ModelProvider {
  let inner: ModelProvider;
  switch (config.provider) {
    case "anthropic":
      inner = new AnthropicProvider(config);
      break;
    case "openai":
    case "openrouter":
      inner = new OpenRouterProvider(config);
      break;
      inner = new OpenAIProvider(config);
      break;
    case "openrouter":
      inner = new OpenRouterProvider(config);
      break;
  }
  return new RetryingProvider(inner, { maxRetries: config.max_retries, baseDelayMs: config.retry_base_ms, ...retry });
}

// Model Mesh entry point: one gateway provider per target; a single target is returned unwrapped.
export function createModelMesh(
  configs: ProviderConfig[],
  retry: Pick<RetryOptions, "sleep" | "random"> = {}
): ModelProvider {
  const targets = configs.map((config) => createModelProvider(config, retry));
  return targets.length === 1 ? targets[0] : new ModelMesh(targets);
}
