import { fetchWithRetry, parseJsonResponse, requireModel } from "./http";
import {
  AIError,
  type AIProvider,
  type AdapterConfig,
  type CompleteOptions,
  type CompleteResult,
} from "./types";

interface DeepSeekChatResponse {
  model?: string;
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
  };
}

export function createDeepSeekAdapter(config: AdapterConfig): AIProvider {
  const baseUrl = (config.baseUrl || "https://api.deepseek.com/v1").replace(/\/+$/, "");

  return {
    id: "deepseek",
    supportsNativeSearch: false,

    async complete(opts: CompleteOptions): Promise<CompleteResult> {
      const model = requireModel("deepseek", config.model);
      const body = {
        model,
        messages: [
          { role: "system", content: opts.system },
          { role: "user", content: opts.user },
        ],
        max_tokens: opts.maxTokens ?? 4096,
      };

      const response = await fetchWithRetry("deepseek", config.apiKey, opts.signal, (signal) =>
        fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
          signal,
        })
      );

      const data = await parseJsonResponse<DeepSeekChatResponse>(
        "deepseek",
        response,
        config.apiKey
      );

      const text = data.choices?.[0]?.message?.content?.trim() ?? "";
      if (!text) {
        throw new AIError({
          code: "invalid_response",
          provider: "deepseek",
          retryable: false,
          message: "DeepSeek response contained no message content.",
        });
      }

      return {
        text,
        tokensIn: data.usage?.prompt_tokens,
        tokensOut: data.usage?.completion_tokens,
        model: data.model || model,
      };
    },

    async ping(): Promise<void> {
      await fetchWithRetry("deepseek", config.apiKey, undefined, (signal) =>
        fetch(`${baseUrl}/models`, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
          },
          signal,
        })
      );
    },
  };
}
