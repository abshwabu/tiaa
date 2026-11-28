import { fetchWithRetry, parseJsonResponse, requireModel } from "./http";
import {
  AIError,
  type AIProvider,
  type AdapterConfig,
  type CompleteOptions,
  type CompleteResult,
} from "./types";

interface OpenAIResponsesOutputItem {
  type?: string;
  content?: Array<{ type?: string; text?: string }>;
}

interface OpenAIResponsesPayload {
  model?: string;
  output_text?: string;
  output?: OpenAIResponsesOutputItem[];
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
  };
}

export function createOpenAIAdapter(config: AdapterConfig): AIProvider {
  const baseUrl = (config.baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");

  return {
    id: "openai",
    supportsNativeSearch: true,

    async complete(opts: CompleteOptions): Promise<CompleteResult> {
      const model = requireModel("openai", config.model);
      const body: Record<string, unknown> = {
        model,
        instructions: opts.system,
        input: opts.user,
        max_output_tokens: opts.maxTokens ?? 4096,
      };

      if (opts.useNativeSearch) {
        body.tools = [{ type: "web_search" }];
      }

      const response = await fetchWithRetry("openai", config.apiKey, opts.signal, (signal) =>
        fetch(`${baseUrl}/responses`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
          signal,
        })
      );

      const data = await parseJsonResponse<OpenAIResponsesPayload>(
        "openai",
        response,
        config.apiKey
      );

      let text = typeof data.output_text === "string" ? data.output_text.trim() : "";
      if (!text && Array.isArray(data.output)) {
        text = data.output
          .filter((item) => item.type === "message" && Array.isArray(item.content))
          .flatMap((item) => item.content ?? [])
          .filter(
            (part) =>
              (part.type === "output_text" || part.type === "text") && typeof part.text === "string"
          )
          .map((part) => part.text as string)
          .join("\n")
          .trim();
      }

      if (!text) {
        throw new AIError({
          code: "invalid_response",
          provider: "openai",
          retryable: false,
          message: "OpenAI response contained no output text.",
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
      await fetchWithRetry("openai", config.apiKey, undefined, (signal) =>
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
