import { ProviderConfig } from "./config";
import { asNumber, httpError, postJson, redactedError, sha256 } from "./http";
import { ModelProvider, ModelRequest, ModelResponse, ProviderCallError, redactSecret } from "./provider";

interface ChatCompletion {
  id?: unknown;
  model?: unknown;
  choices?: Array<{ finish_reason?: unknown; message?: { content?: unknown } }>;
  usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
}

/** OpenRouter adapter. Compatible with OpenAI chat completions.
 *  Default base: https://openrouter.ai/api/v1
 *  Supports any model id (including Nous Hermes variants).
 */
export class OpenRouterProvider implements ModelProvider {
  readonly id = "openrouter";
  readonly model: string;

  constructor(private readonly config: ProviderConfig) {
    this.model = config.model;
  }

  async complete(request: ModelRequest): Promise<ModelResponse> {
    try {
      return await this.call(request);
    } catch (error) {
      throw redactedError(error, (message) => redactSecret(message, this.config.api_key));
    }
  }

  private async call(request: ModelRequest): Promise<ModelResponse> {
    const body = JSON.stringify({
      model: this.config.model,
      max_tokens: this.config.max_tokens,
      messages: [
        { role: "system", content: request.system },
        { role: "user", content: request.prompt },
      ],
    });
    const base = this.config.base_url || "https://openrouter.ai/api/v1";
    const response = await postJson({
      provider: this.id,
      url: `${base}/chat/completions`,
      headers: {
        authorization: `Bearer ${this.config.api_key}`,
        "http-referer": "https://osatechgpt.dev",
        "x-title": "OSA Proof",
      },
      body,
      timeoutMs: this.config.timeout_ms,
    });
    if (response.status < 200 || response.status >= 300) throw httpError(this.id, response);
    let completion: ChatCompletion;
    try {
      completion = JSON.parse(response.raw) as ChatCompletion;
    } catch {
      throw new ProviderCallError("openrouter response body is not valid JSON");
    }
    const choice = Array.isArray(completion.choices) ? completion.choices[0] : undefined;
    if (!choice) throw new ProviderCallError("openrouter response contained no choices");
    const text = typeof choice.message?.content === "string" ? choice.message.content : "";
    if (!text) throw new ProviderCallError("openrouter response contained no text content");
    return {
      provider: this.id,
      model: typeof completion.model === "string" ? completion.model : this.config.model,
      response_id: typeof completion.id === "string" ? completion.id : "",
      http_status: response.status,
      stop_reason: String(choice.finish_reason ?? "stop"),
      text,
      usage: {
        input_tokens: asNumber(completion.usage?.prompt_tokens),
        output_tokens: asNumber(completion.usage?.completion_tokens),
      },
      latency_ms: response.latency_ms,
      request_sha256: sha256(body),
      response_sha256: sha256(response.raw),
    };
  }
}
