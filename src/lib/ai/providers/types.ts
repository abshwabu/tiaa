export type AIProviderId = "anthropic" | "openai" | "gemini" | "deepseek";

export interface CompleteOptions {
  system: string;
  user: string;
  useNativeSearch?: boolean;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface CompleteResult {
  text: string;
  tokensIn?: number;
  tokensOut?: number;
  model: string;
}

export interface AIProvider {
  id: AIProviderId;
  supportsNativeSearch: boolean;
  complete(opts: CompleteOptions): Promise<CompleteResult>;
  ping(): Promise<void>;
}

export type AIErrorCode = "auth" | "rate_limit" | "timeout" | "upstream" | "invalid_response";

export class AIError extends Error {
  readonly code: AIErrorCode;
  readonly provider: AIProviderId;
  readonly retryable: boolean;

  constructor(opts: {
    code: AIErrorCode;
    provider: AIProviderId;
    retryable: boolean;
    message: string;
  }) {
    super(opts.message);
    this.name = "AIError";
    this.code = opts.code;
    this.provider = opts.provider;
    this.retryable = opts.retryable;
  }
}

export interface AdapterConfig {
  apiKey: string;
  model?: string | null;
  baseUrl?: string | null;
}
