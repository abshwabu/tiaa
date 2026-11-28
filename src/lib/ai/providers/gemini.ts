import { fetchWithRetry, parseJsonResponse, requireModel } from "./http";
import {
  AIError,
  type AIProvider,
  type AdapterConfig,
  type CompleteOptions,
  type CompleteResult,
} from "./types";

interface GeminiGenerateResponse {
  modelVersion?: string;
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
  };
}

export function createGeminiAdapter(config: AdapterConfig): AIProvider {
  const baseUrl = (config.baseUrl || "https://generativelanguage.googleapis.com").replace(
    /\/+$/,
    ""
  );

  return {
    id: "gemini",
    supportsNativeSearch: true,

    async complete(opts: CompleteOptions): Promise<CompleteResult> {
      const model = requireModel("gemini", config.model);
      const generationConfig: Record<string, unknown> = {
        maxOutputTokens: opts.maxTokens ?? 4096,
      };
      if (model.toLowerCase().includes("flash")) {
        generationConfig.thinkingConfig = { thinkingBudget: 0 };
      }

      const body: Record<string, unknown> = {
        systemInstruction: {
          parts: [{ text: opts.system }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: opts.user }],
          },
        ],
        generationConfig,
      };

      if (opts.useNativeSearch) {
        body.tools = [{ google_search: {} }];
      }

      const response = await fetchWithRetry("gemini", config.apiKey, opts.signal, (signal) =>
        fetch(`${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
          method: "POST",
          headers: {
            "x-goog-api-key": config.apiKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
          signal,
        })
      );

      const data = await parseJsonResponse<GeminiGenerateResponse>(
        "gemini",
        response,
        config.apiKey
      );

      const parts = data.candidates?.[0]?.content?.parts ?? [];
      const text = parts
        .filter((part) => typeof part.text === "string")
        .map((part) => part.text as string)
        .join("\n")
        .trim();

      if (!text) {
        throw new AIError({
          code: "invalid_response",
          provider: "gemini",
          retryable: false,
          message: "Gemini response contained no candidate text.",
        });
      }

      return {
        text,
        tokensIn: data.usageMetadata?.promptTokenCount,
        tokensOut: data.usageMetadata?.candidatesTokenCount,
        model: data.modelVersion || model,
      };
    },

    async ping(): Promise<void> {
      await fetchWithRetry("gemini", config.apiKey, undefined, (signal) =>
        fetch(`${baseUrl}/v1beta/models`, {
          method: "GET",
          headers: {
            "x-goog-api-key": config.apiKey,
          },
          signal,
        })
      );
    },
  };
}
