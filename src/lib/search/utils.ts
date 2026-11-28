import type { SearchOptions, SearchResultItem } from "./types";

export const DEFAULT_SEARCH_TIMEOUT_MS = 8_000;
export const MAX_SEARCH_RESULTS = 8;

const TRACKING_PARAM_PREFIXES = ["utm_"];
const TRACKING_PARAMS = new Set([
  "fbclid",
  "gclid",
  "gbraid",
  "wbraid",
  "mc_cid",
  "mc_eid",
  "igshid",
  "ref_src",
  "ref_url",
  "_hsenc",
  "_hsmi",
  "mkt_tok",
  "yclid",
  "msclkid",
  "srsltid",
]);

export function sanitizeSecret(message: string, secret?: string | null): string {
  if (!secret || secret.length < 4) return message;
  return message.split(secret).join("[REDACTED]");
}

export function resolveLimit(opts?: SearchOptions): number {
  const requested = opts?.limit ?? MAX_SEARCH_RESULTS;
  if (!Number.isFinite(requested) || requested < 1) {
    return 1;
  }
  return Math.min(Math.floor(requested), MAX_SEARCH_RESULTS);
}

/**
 * Strips known tracking query parameters and validates http/https URLs.
 */
export function cleanUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }

    const keysToDelete: string[] = [];
    for (const key of parsed.searchParams.keys()) {
      const lower = key.toLowerCase();
      if (
        TRACKING_PARAMS.has(lower) ||
        TRACKING_PARAM_PREFIXES.some((prefix) => lower.startsWith(prefix))
      ) {
        keysToDelete.push(key);
      }
    }

    for (const key of keysToDelete) {
      parsed.searchParams.delete(key);
    }

    return parsed.toString();
  } catch {
    return null;
  }
}

export function normalizeAndDedupeResults(
  items: SearchResultItem[],
  limit: number
): SearchResultItem[] {
  const seen = new Set<string>();
  const results: SearchResultItem[] = [];

  for (const item of items) {
    const cleaned = cleanUrl(item.url);
    if (!cleaned) continue;

    const dedupeKey = cleaned.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    results.push({
      title: item.title.trim(),
      url: cleaned,
      snippet: item.snippet.trim(),
    });

    if (results.length >= limit) {
      break;
    }
  }

  return results;
}

export async function fetchWithSearchTimeout(
  url: string,
  init: RequestInit,
  externalSignal?: AbortSignal,
  apiKey?: string | null
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new DOMException("Search request timed out", "TimeoutError"));
  }, DEFAULT_SEARCH_TIMEOUT_MS);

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

  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    if (!response.ok) {
      throw new Error(`Search provider returned HTTP ${response.status}.`);
    }
    return response;
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Search request failed.";
    throw new Error(sanitizeSecret(msg, apiKey));
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}
