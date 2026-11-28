import { AIError, type AIProviderId } from "./types";

const DEFAULT_TIMEOUT_MS = 40_000;

export function sanitizeSecret(message: string, secret?: string): string {
  if (!secret || secret.length < 4) return message;
  return message.split(secret).join("[REDACTED]");
}

function createTimeoutSignal(externalSignal?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new DOMException("Request timed out", "TimeoutError"));
  }, DEFAULT_TIMEOUT_MS);

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    },
  };
}

export function normalizeHttpError(
  provider: AIProviderId,
  status: number,
  bodyText: string,
  apiKey: string
): AIError {
  const safeBody = sanitizeSecret(bodyText.slice(0, 300), apiKey);

  if (status === 401 || status === 403) {
    return new AIError({
      code: "auth",
      provider,
      retryable: false,
      message: `${provider} authentication failed (HTTP ${status}).`,
    });
  }

  if (status === 429) {
    return new AIError({
      code: "rate_limit",
      provider,
      retryable: true,
      message: `${provider} rate limit exceeded (HTTP 429).`,
    });
  }

  const retryable = status >= 500 || status === 408;
  return new AIError({
    code: "upstream",
    provider,
    retryable,
    message: `${provider} request failed (HTTP ${status})${safeBody ? `: ${safeBody}` : "."}`,
  });
}

export async function fetchWithRetry(
  provider: AIProviderId,
  apiKey: string,
  externalSignal: AbortSignal | undefined,
  execute: (signal: AbortSignal) => Promise<Response>
): Promise<Response> {
  let lastError: AIError | undefined;

  for (let attempt = 0; attempt < 2; attempt++) {
    const { signal, cleanup } = createTimeoutSignal(externalSignal);
    try {
      const response = await execute(signal);
      if (!response.ok) {
        const bodyText = await response.text().catch(() => "");
        const err = normalizeHttpError(provider, response.status, bodyText, apiKey);
        if (err.retryable && attempt === 0) {
          lastError = err;
          continue;
        }
        throw err;
      }
      return response;
    } catch (error) {
      if (error instanceof AIError) {
        if (error.retryable && attempt === 0) {
          lastError = error;
          continue;
        }
        throw error;
      }

      const isTimeout =
        error instanceof Error &&
        (error.name === "TimeoutError" ||
          error.name === "AbortError" ||
          error.message.toLowerCase().includes("timed out"));

      const normalized = new AIError({
        code: isTimeout ? "timeout" : "upstream",
        provider,
        retryable: true,
        message: sanitizeSecret(
          error instanceof Error ? error.message : `${provider} network request failed.`,
          apiKey
        ),
      });

      if (normalized.retryable && attempt === 0 && !externalSignal?.aborted) {
        lastError = normalized;
        continue;
      }
      throw normalized;
    } finally {
      cleanup();
    }
  }

  throw (
    lastError ??
    new AIError({
      code: "upstream",
      provider,
      retryable: false,
      message: `${provider} request failed after retry.`,
    })
  );
}

export async function parseJsonResponse<T>(
  provider: AIProviderId,
  response: Response,
  apiKey: string
): Promise<T> {
  try {
    return (await response.json()) as T;
  } catch (error) {
    throw new AIError({
      code: "invalid_response",
      provider,
      retryable: false,
      message: sanitizeSecret(
        `Invalid JSON response from ${provider}: ${error instanceof Error ? error.message : "parse error"}`,
        apiKey
      ),
    });
  }
}

export function requireModel(provider: AIProviderId, model?: string | null): string {
  const trimmed = model?.trim();
  if (!trimmed) {
    throw new AIError({
      code: "invalid_response",
      provider,
      retryable: false,
      message: `No model configured for ${provider}. Set a model in Admin Settings.`,
    });
  }
  return trimmed;
}
