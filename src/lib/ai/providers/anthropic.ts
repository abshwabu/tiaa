import { fetchWithRetry, parseJsonResponse, requireModel } from "./http";
import {
  AIError,
  type AIProvider,
  type AdapterConfig,
  type CompleteOptions,
  type CompleteResult,
} from "./types";

interface AnthropicMessageResponse {
  model?: string;
  content?: Array<{ type?: string; text?: string }>;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
  };
}

export function createAnthropicAdapter(config: AdapterConfig): AIProvider {
  const baseUrl = (config.baseUrl || "https://api.anthropic.com").replace(/\/+$/, "");

  return {
    id: "anthropic",
    supportsNativeSearch: true,

    async complete(opts: CompleteOptions): Promise<CompleteResult> {
      const model = requireModel("anthropic", config.model);
      const body: Record<string, unknown> = {
        model,
        max_tokens: opts.maxTokens ?? 4096,
        system: opts.system,
        messages: [{ role: "user", content: opts.user }],
      };

      if (opts.useNativeSearch) {
        body.tools = [{ type: "web_search_20250305", name: "web_search" }];
      }

      const response = await fetchWithRetry("anthropic", config.apiKey, opts.signal, (signal) =>
        fetch(`${baseUrl}/v1/messages`, {
          method: "POST",
          headers: {
            "x-api-key": config.apiKey,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
          },
          body: JSON.stringify(body),
          signal,
        })
      );

      const data = await parseJsonResponse<AnthropicMessageResponse>(
        "anthropic",
        response,
        config.apiKey
      );

      const text = (data.content ?? [])
        .filter((block) => block.type === "text" && typeof block.text === "string")
        .map((block) => block.text as string)
        .join("\n")
        .trim();

      if (!text) {
        throw new AIError({
          code: "invalid_response",
          provider: "anthropic",
          retryable: false,
          message: "Anthropic response contained no text blocks.",
        });
      }

      return {
        text,
        tokensIn: data.usage?.input_tokens,
        tokensOut: data.usage?.output_tokens,
        model: data.model || model,
      };
    },

    async ping(): Promise<void> {
      await fetchWithRetry("anthropic", config.apiKey, undefined, (signal) =>
        fetch(`${baseUrl}/v1/models`, {
          method: "GET",
          headers: {
            "x-api-key": config.apiKey,
            "anthropic-version": "2023-06-01",
          },
          signal,
        })
      );
    },
  };
}
