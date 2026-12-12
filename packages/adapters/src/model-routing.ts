/**
 * Model Routing - chooseModels, estimateInput, canFallback
 * 
 * Implements intelligent model selection based on:
 * - Token estimation for input
 * - Provider availability
 * - Fallback capability
 * - Cost optimization
 */

export interface ModelCatalogEntry {
  provider: "nvidia" | "openrouter";
  model: string;
  contextWindow: number;
  maxOutputTokens: number;
  costPer1kInput: number;
  costPer1kOutput: number;
  capabilities: ("chat" | "code" | "reasoning" | "analysis")[];
  available: boolean;
}

export interface ProviderStatus {
  nvidia: { configured: boolean; model: string | null };
  openrouter: { configured: boolean; model: string | null; models: string[] };
}

export interface RoutingContext {
  prompt: string;
  history?: { role: string; content: string }[];
  agent?: string;
  preferredProvider?: "nvidia" | "openrouter" | "auto";
  capability?: "chat" | "code" | "reasoning" | "analysis";
}

export interface RoutingDecision {
  provider: "nvidia" | "openrouter";
  model: string;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  fallbackAvailable: boolean;
  fallbackProvider?: "nvidia" | "openrouter";
  fallbackModel?: string;
  reason: string;
}

/** Model catalog with known models and their properties */
export const MODEL_CATALOG: ModelCatalogEntry[] = [
  // NVIDIA models
  {
    provider: "nvidia",
    model: "nvidia/nemotron-3.5-lightning-30b-a3b",
    contextWindow: 32768,
    maxOutputTokens: 8192,
    costPer1kInput: 0,
    costPer1kOutput: 0,
    capabilities: ["chat", "code", "reasoning"],
    available: true,
  },
  // OpenRouter models
  {
    provider: "openrouter",
    model: "anthropic/claude-3.5-sonnet",
    contextWindow: 200000,
    maxOutputTokens: 8192,
    costPer1kInput: 0.003,
    costPer1kOutput: 0.015,
    capabilities: ["chat", "code", "reasoning", "analysis"],
    available: true,
  },
  {
    provider: "openrouter",
    model: "openai/gpt-4o",
    contextWindow: 128000,
    maxOutputTokens: 4096,
    costPer1kInput: 0.005,
    costPer1kOutput: 0.015,
    capabilities: ["chat", "code", "reasoning", "analysis"],
    available: true,
  },
  {
    provider: "openrouter",
    model: "google/gemini-pro-1.5",
    contextWindow: 2000000,
    maxOutputTokens: 8192,
    costPer1kInput: 0.00125,
    costPer1kOutput: 0.005,
    capabilities: ["chat", "code", "reasoning", "analysis"],
    available: true,
  },
  {
    provider: "openrouter",
    model: "meta-llama/llama-3.1-70b-instruct",
    contextWindow: 131072,
    maxOutputTokens: 4096,
    costPer1kInput: 0.0008,
    costPer1kOutput: 0.0008,
    capabilities: ["chat", "code"],
    available: true,
  },
  {
    provider: "openrouter",
    model: "nousresearch/hermes-3-llama-3.1-405b",
    contextWindow: 131072,
    maxOutputTokens: 4096,
    costPer1kInput: 0.002,
    costPer1kOutput: 0.002,
    capabilities: ["chat", "reasoning", "analysis"],
    available: true,
  },
];

/**
 * Estimate input tokens using a simple character-based heuristic.
 * Roughly 4 characters per token for English/Polish mixed text.
 */
export function estimateInput(context: RoutingContext): number {
  let totalChars = context.prompt.length;
  
  // Add system prompt overhead (roughly 500 tokens for OSA context)
  totalChars += 2000;
  
  // Add history
  if (context.history) {
    for (const msg of context.history) {
      totalChars += msg.content.length;
    }
  }
  
  // Convert to tokens (4 chars per token heuristic)
  return Math.ceil(totalChars / 4);
}

/**
 * Check if a model can handle the estimated token count
 */
export function canHandle(model: ModelCatalogEntry, estimatedTokens: number): boolean {
  // Leave room for output tokens
  const maxInput = model.contextWindow - model.maxOutputTokens;
  return estimatedTokens < maxInput;
}

/**
 * Check if fallback is available for a provider
 */
export function canFallback(
  primaryProvider: "nvidia" | "openrouter",
  status: ProviderStatus
): { available: boolean; provider?: "nvidia" | "openrouter"; model?: string } {
  if (primaryProvider === "nvidia" && status.openrouter.configured) {
    return {
      available: true,
      provider: "openrouter",
      model: status.openrouter.model || "anthropic/claude-3.5-sonnet",
    };
  }
  
  if (primaryProvider === "openrouter" && status.nvidia.configured) {
    return {
      available: true,
      provider: "nvidia",
      model: status.nvidia.model || "nvidia/nemotron-3.5-lightning-30b-a3b",
    };
  }
  
  return { available: false };
}

/**
 * Choose optimal model(s) based on context and provider availability
 */
export function chooseModels(
  context: RoutingContext,
  status: ProviderStatus
): RoutingDecision {
  const estimatedInputTokens = estimateInput(context);
  const estimatedOutputTokens = Math.min(3072, Math.ceil(estimatedInputTokens * 0.5));
  
  // If user specified a preferred provider
  if (context.preferredProvider && context.preferredProvider !== "auto") {
    const preferred = context.preferredProvider;
    const isConfigured = preferred === "nvidia" ? status.nvidia.configured : status.openrouter.configured;
    
    if (!isConfigured) {
      throw new Error(`PROVIDER_NOT_CONFIGURED: ${preferred.toUpperCase()} nie jest skonfigurowany.`);
    }
    
    const model = preferred === "nvidia"
      ? (status.nvidia.model || "nvidia/nemotron-3.5-lightning-30b-a3b")
      : (status.openrouter.model || "anthropic/claude-3.5-sonnet");
    
    const catalogEntry = MODEL_CATALOG.find(m => m.model === model);
    if (catalogEntry && !canHandle(catalogEntry, estimatedInputTokens)) {
      throw new Error(`TOKEN_OVERFLOW: Wiadomość przekracza limit kontekstu modelu (${estimatedInputTokens} tokenów).`);
    }
    
    const fallback = canFallback(preferred, status);
    
    return {
      provider: preferred,
      model,
      estimatedInputTokens,
      estimatedOutputTokens,
      fallbackAvailable: fallback.available,
      fallbackProvider: fallback.provider,
      fallbackModel: fallback.model,
      reason: `Wybrany przez użytkownika: ${preferred.toUpperCase()}`,
    };
  }
  
  // Auto-selection logic
  // Priority: NVIDIA (free) > OpenRouter (paid)
  
  // Check NVIDIA first (zero cost)
  if (status.nvidia.configured) {
    const nvidiaModel = status.nvidia.model || "nvidia/nemotron-3.5-lightning-30b-a3b";
    const catalogEntry = MODEL_CATALOG.find(m => m.model === nvidiaModel);
    
    if (!catalogEntry || canHandle(catalogEntry, estimatedInputTokens)) {
      const fallback = canFallback("nvidia", status);
      return {
        provider: "nvidia",
        model: nvidiaModel,
        estimatedInputTokens,
        estimatedOutputTokens,
        fallbackAvailable: fallback.available,
        fallbackProvider: fallback.provider,
        fallbackModel: fallback.model,
        reason: "Automatyczny wybór: NVIDIA (bezpłatny)",
      };
    }
    
    // NVIDIA context too small, try OpenRouter
    if (status.openrouter.configured) {
      const orModel = status.openrouter.model || "anthropic/claude-3.5-sonnet";
      const orEntry = MODEL_CATALOG.find(m => m.model === orModel);
      
      if (!orEntry || canHandle(orEntry, estimatedInputTokens)) {
        return {
          provider: "openrouter",
          model: orModel,
          estimatedInputTokens,
          estimatedOutputTokens,
          fallbackAvailable: true,
          fallbackProvider: "nvidia",
          fallbackModel: nvidiaModel,
          reason: "Automatyczny wybór: OpenRouter (większy kontekst)",
        };
      }
    }
    
    throw new Error(`TOKEN_OVERFLOW: Wiadomość przekracza limit kontekstu wszystkich dostępnych modeli.`);
  }
  
  // Only OpenRouter available
  if (status.openrouter.configured) {
    const orModel = status.openrouter.model || "anthropic/claude-3.5-sonnet";
    const catalogEntry = MODEL_CATALOG.find(m => m.model === orModel);
    
    if (catalogEntry && !canHandle(catalogEntry, estimatedInputTokens)) {
      throw new Error(`TOKEN_OVERFLOW: Wiadomość przekracza limit kontekstu modelu.`);
    }
    
    return {
      provider: "openrouter",
      model: orModel,
      estimatedInputTokens,
      estimatedOutputTokens,
      fallbackAvailable: false,
      reason: "Automatyczny wybór: OpenRouter (jedyny dostępny)",
    };
  }
  
  throw new Error("NO_PROVIDER_CONFIGURED: Brak skonfigurowanego dostawcy modeli. Ustaw NVIDIA_API_KEY lub OPENROUTER_API_KEY.");
}

/**
 * Get available models for a provider
 */
export function getAvailableModels(provider: "nvidia" | "openrouter"): ModelCatalogEntry[] {
  return MODEL_CATALOG.filter(m => m.provider === provider && m.available);
}

/**
 * Find model by ID
 */
export function findModel(modelId: string): ModelCatalogEntry | undefined {
  return MODEL_CATALOG.find(m => m.model === modelId);
}
