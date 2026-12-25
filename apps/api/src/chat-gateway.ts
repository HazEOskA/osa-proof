import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import {
  createModelProvider,
  ModelMesh,
  ProviderCallError,
  type ModelProvider,
  type ProviderConfig,
} from "../../../packages/adapters/src";
import type { RoutingDecision } from "../../../packages/adapters/src/model-routing";
import { DEFAULT_OPENROUTER_MODEL, OpenRouterError, openrouterStatus } from "./openrouter";

type NvidiaModule = typeof import("./nvidia");
async function nvidiaApi(): Promise<NvidiaModule> {
  return import("./nvidia");
}

export type ChatGatewayContext = {
  agent?: unknown;
  history?: unknown;
  view?: unknown;
  memory?: unknown;
  repair?: { feedback: string; prior_response_sha256: string };
};

export type ChatGatewayAnswer = {
  provider: "NVIDIA" | "OPENROUTER" | "Ollama";
  model: string;
  provider_model?: string;
  text: string;
  request_id: string;
  request_sha256: string;
  provider_response_id: string | null;
  latency_ms: number;
  http_status: number;
  finish_reason: string | null;
  status: "PROVIDER_RESPONSE";
};

const OPENROUTER_AGENTS: Record<string, string> = {
  jarvis: "Jesteś Jarvisem, konwersacyjnym agentem OSA. Pracujesz z informacjami dostępnymi w rozmowie, wyraźnie rozróżniasz dowody od planów.",
  jeverson: "Jesteś Jeversonem, konwersacyjnym agentem OSA. Pracujesz z informacjami dostępnymi w rozmowie, wyraźnie rozróżniasz dowody od planów.",
  leader: "Jesteś Liderem floty OSA. Pomagasz planować, delegować w planie i analizować architekturę.",
  coding: "Jesteś Agentem programistycznym OSA. Doradzasz w projektowaniu kodu, testach i przeglądach.",
  commerce: "Jesteś Agentem handlu internetowego OSA. Pomagasz planować e-commerce, integracje i analitykę.",
  hermes: "Jesteś Hermesem OSA. Analizujesz możliwości ulepszeń, proponujesz zmiany. Nie wykonujesz ich samodzielnie.",
  security: "Jesteś Agentem bezpieczeństwa OSA. Analizujesz ryzyka, uprawnienia i kontrole dostępu.",
  research: "Jesteś Agentem badawczym OSA. Odróżniaj dowody od hipotez.",
  runtime: "Jesteś asystentem Runtime OSA. Wyjaśniasz tracing, proof i evidence bez wymyślania wykonania.",
  builder: "Jesteś Agentem Builder OSA. Pomagasz opisać i zaplanować artefakt; wykonanie buildera wymaga trybu artefaktu i jawnej zgody.",
  guide: "Jesteś OSĄ — kontekstowym przewodnikiem po frameworku OSA Proof.",
};

function openrouterConfig(env: NodeJS.ProcessEnv, model: string): ProviderConfig {
  const apiKey = env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) throw new OpenRouterError(503, "OPENROUTER_NOT_CONFIGURED", "OPENROUTER_API_KEY nie jest skonfigurowany na serwerze.");
  return {
    provider: "openrouter",
    model,
    api_key: apiKey,
    base_url: (env.OPENROUTER_BASE_URL?.trim() || "https://openrouter.ai/api/v1").replace(/\/+$/, ""),
    timeout_ms: 180_000,
    max_tokens: 3072,
    max_retries: 0,
    retry_base_ms: 500,
  };
}

function packPrompt(prompt: string, context?: ChatGatewayContext): { system: string; prompt: string } {
  const agent = context?.agent;
  if (agent !== undefined && (typeof agent !== "string" || !Object.hasOwn(OPENROUTER_AGENTS, agent))) {
    throw new OpenRouterError(400, "INVALID_AGENT", "Nieprawidłowy agent.");
  }
  const history = context?.history;
  if (history !== undefined && (!Array.isArray(history) || history.length > 8 ||
    history.some((m: unknown) => !m || typeof m !== "object" || !("role" in m) || !("content" in m) ||
      !["user", "assistant"].includes(String((m as { role: unknown }).role)) ||
      typeof (m as { content: unknown }).content !== "string" ||
      (m as { content: string }).content.length > 1800))) {
    throw new OpenRouterError(400, "INVALID_HISTORY", "Historia rozmowy ma nieprawidłowy format lub przekracza limit.");
  }
  const previous = Array.isArray(history) ? history as { role: string; content: string }[] : [];
  const transcript = previous.map((m) => `${m.role}: ${m.content}`).join("\n");
  const repair = context?.repair
    ? `\nWeryfikator Supervisor wykrył błąd w poprzedniej wersji (SHA-256: ${context.repair.prior_response_sha256}). Dokonaj korekty i odpowiedz ponownie. Szczegóły: ${context.repair.feedback}`
    : "";
  return {
    system: "Jesteś asystentem ekosystemu OSA. Odpowiadaj po polsku, naturalnie i konkretnie. Nie wymyślaj informacji o osobach. Nie twierdź, że wykonałeś operacje poza tą rozmową." +
      (typeof agent === "string" ? " " + OPENROUTER_AGENTS[agent] : ""),
    prompt: (transcript ? transcript + "\n" : "") + "user: " + prompt.trim() + repair,
  };
}

function abortingFetcher(fetcher: typeof fetch, signal?: AbortSignal): typeof fetch {
  if (!signal) return fetcher;
  return (async (input, init) => {
    const upstream = init?.signal ?? undefined;
    const combined = upstream ? AbortSignal.any([upstream, signal]) : signal;
    return fetcher(input, { ...init, signal: combined });
  }) as typeof fetch;
}

const requestFetch = new AsyncLocalStorage<typeof fetch>();
let fallbackFetch: typeof fetch | undefined;
let dispatchedCalls = 0;
const dispatchFetch: typeof fetch = ((input, init) => {
  const current = requestFetch.getStore() ?? fallbackFetch ?? globalThis.fetch;
  return current(input, init);
}) as typeof fetch;

function ambientFetch(): typeof fetch {
  if (globalThis.fetch === dispatchFetch) return fallbackFetch ?? globalThis.fetch;
  return globalThis.fetch;
}

function underlyingFetch(fetcher: typeof fetch): typeof fetch {
  return fetcher === dispatchFetch ? ambientFetch() : fetcher;
}

function installFetchDispatch(): void {
  if (globalThis.fetch === dispatchFetch) return;
  fallbackFetch = globalThis.fetch;
  globalThis.fetch = dispatchFetch;
}

async function withFetcher<T>(fetcher: typeof fetch, run: () => Promise<T>): Promise<T> {
  // Adapter HTTP calls use global fetch. Keep each chat's fetcher and cancel
  // signal in async context so overlapping requests cannot abort each other.
  installFetchDispatch();
  dispatchedCalls += 1;
  try {
    return await requestFetch.run(fetcher, run);
  } finally {
    dispatchedCalls -= 1;
    if (dispatchedCalls === 0 && globalThis.fetch === dispatchFetch && fallbackFetch) {
      globalThis.fetch = fallbackFetch;
    }
  }
}

async function nvidiaTarget(
  prompt: string,
  env: NodeJS.ProcessEnv,
  fetcher: typeof fetch,
  context: ChatGatewayContext | undefined,
  signal: AbortSignal | undefined,
): Promise<ModelProvider> {
  const { nvidiaComplete, nvidiaRequestConfig, nvidiaStatus } = await nvidiaApi();
  const config = nvidiaRequestConfig({}, env);
  return {
    id: "nvidia",
    model: nvidiaStatus(config).model,
    complete: async () => {
      const answer = await nvidiaComplete(prompt, config, fetcher, context as Parameters<typeof nvidiaComplete>[3], signal);
      return {
        provider: answer.provider,
        model: answer.provider_model ?? answer.model,
        response_id: answer.provider_response_id ?? "",
        http_status: answer.http_status,
        stop_reason: answer.finish_reason ?? "stop",
        text: answer.text,
        usage: {},
        latency_ms: answer.latency_ms,
        request_sha256: answer.request_sha256,
        response_sha256: answer.request_sha256,
      };
    },
  };
}

async function mapGatewayError(error: unknown): Promise<never> {
  const { NvidiaError } = await nvidiaApi();
  if (error instanceof NvidiaError || error instanceof OpenRouterError) throw error;
  if (error instanceof ProviderCallError) {
    const status = error.status === 429 ? 429 : error.status === 401 || error.status === 403 ? 502 : 502;
    throw new OpenRouterError(status, "OPENROUTER_REJECTED", error.message);
  }
  throw error;
}

/** Route the selected chat model through createModelProvider / ModelMesh. */
export async function completeSelectedChat(options: {
  routing: RoutingDecision;
  prompt: string;
  model?: unknown;
  env?: NodeJS.ProcessEnv;
  fetcher?: typeof fetch;
  context?: ChatGatewayContext;
  signal?: AbortSignal;
}): Promise<ChatGatewayAnswer> {
  const env = options.env ?? process.env;
  const fetcher = abortingFetcher(underlyingFetch(options.fetcher ?? ambientFetch()), options.signal);
  const nvidia = await nvidiaApi();
  if (options.signal?.aborted) {
    throw options.routing.provider === "openrouter"
      ? new OpenRouterError(409, "OPENROUTER_CANCEL_UNCONFIRMED", "Żądanie do OpenRouter przerwano lokalnie.")
      : new nvidia.NvidiaError(409, "NVIDIA_CANCEL_UNCONFIRMED", "Żądanie do NVIDIA przerwano lokalnie; dostawca nie potwierdził anulowania pracy.");
  }
  if (typeof options.prompt !== "string" || !options.prompt.trim() || options.prompt.length > 8000) {
    throw new nvidia.NvidiaError(400, "INVALID_PROMPT", "Wpisz prompt od 1 do 8000 znaków.");
  }

  const started = Date.now();
  try {
    if (options.routing.provider === "openrouter") {
      const requested = typeof options.model === "string" ? options.model : options.routing.model;
      if (typeof requested !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_.\/-]*$/.test(requested) || requested.length > 200) {
        throw new OpenRouterError(400, "INVALID_MODEL", "Nieprawidłowy identyfikator modelu OpenRouter.");
      }
      const status = openrouterStatus(env);
      const model = requested || status.model || DEFAULT_OPENROUTER_MODEL;
      const packed = packPrompt(options.prompt, options.context);
      const openrouter = createModelProvider(openrouterConfig(env, model));
      const targets: ModelProvider[] = [openrouter];
      if (options.routing.fallbackAvailable && options.routing.fallbackProvider === "nvidia" && nvidia.nvidiaStatus(env).configured) {
        targets.push(await nvidiaTarget(options.prompt, env, fetcher, options.context, options.signal));
      }
      const gateway = targets.length === 1 ? openrouter : new ModelMesh(targets);
      const response = await withFetcher(fetcher, () => gateway.complete({
        system: packed.system,
        prompt: packed.prompt,
        output_schema: {},
      }));
      if (options.signal?.aborted) {
        throw new OpenRouterError(409, "OPENROUTER_CANCEL_UNCONFIRMED", "Wynik dotarł po żądaniu anulowania.");
      }
      if (response.stop_reason && response.stop_reason !== "stop" && response.stop_reason !== "end_turn") {
        throw new OpenRouterError(502, "OPENROUTER_INCOMPLETE_RESPONSE", "OpenRouter nie zakończył odpowiedzi poprawnie.");
      }
      if (!response.text.trim()) throw new OpenRouterError(502, "OPENROUTER_EMPTY_RESPONSE", "OpenRouter zwrócił pustą lub zbyt dużą odpowiedź.");
      const served = response.provider === "nvidia" || response.provider === "NVIDIA" ? "NVIDIA" : "OPENROUTER";
      return {
        provider: served,
        model: served === "OPENROUTER" ? model : nvidia.nvidiaStatus(env).model,
        ...(response.model ? { provider_model: response.model } : {}),
        text: response.text,
        request_id: randomUUID(),
        request_sha256: response.request_sha256,
        provider_response_id: response.response_id || null,
        latency_ms: response.latency_ms || Date.now() - started,
        http_status: response.http_status,
        finish_reason: response.stop_reason ?? null,
        status: "PROVIDER_RESPONSE",
      };
    }

    let observed: Awaited<ReturnType<NvidiaModule["nvidiaComplete"]>> | undefined;
    const nvidiaProvider: ModelProvider = {
      id: "nvidia",
      model: nvidia.nvidiaStatus(env).model,
      complete: async () => {
        observed = await nvidia.nvidiaComplete(options.prompt, nvidia.nvidiaRequestConfig({}, env), fetcher, options.context as Parameters<NvidiaModule["nvidiaComplete"]>[3], options.signal);
        return {
          provider: observed.provider,
          model: observed.provider_model ?? observed.model,
          response_id: observed.provider_response_id ?? "",
          http_status: observed.http_status,
          stop_reason: observed.finish_reason ?? "stop",
          text: observed.text,
          usage: {},
          latency_ms: observed.latency_ms,
          request_sha256: observed.request_sha256,
          response_sha256: observed.request_sha256,
        };
      },
    };
    await new ModelMesh([nvidiaProvider]).complete({ system: "", prompt: options.prompt, output_schema: {} });
    if (!observed) throw new nvidia.NvidiaError(502, "NVIDIA_EMPTY_RESPONSE", "NVIDIA zwróciła pustą lub zbyt dużą odpowiedź.");
    return { ...observed, status: "PROVIDER_RESPONSE", provider: observed.provider === "Ollama" ? "Ollama" : "NVIDIA" };
  } catch (error) {
    if (options.signal?.aborted) {
      throw options.routing.provider === "openrouter"
        ? new OpenRouterError(409, "OPENROUTER_CANCEL_UNCONFIRMED", "Żądanie do OpenRouter przerwano lokalnie.")
        : new nvidia.NvidiaError(409, "NVIDIA_CANCEL_UNCONFIRMED", "Żądanie do NVIDIA przerwano lokalnie; dostawca nie potwierdził anulowania pracy.");
    }
    return await mapGatewayError(error);
  }
}
