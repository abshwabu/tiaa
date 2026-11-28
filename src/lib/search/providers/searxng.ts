import type {
  SearchAdapterConfig,
  SearchOptions,
  SearchProvider,
  SearchResultItem,
} from "../types";
import { fetchWithSearchTimeout, normalizeAndDedupeResults, resolveLimit } from "../utils";

interface SearXNGResponse {
  results?: Array<{
    title?: string;
    url?: string;
    content?: string;
  }>;
}

export function createSearXNGAdapter(config: SearchAdapterConfig): SearchProvider {
  const baseUrl = config.baseUrl?.trim().replace(/\/+$/, "") ?? "";
  if (!baseUrl) {
    throw new Error("SearXNG base_url is required.");
  }
  const apiKey = config.apiKey?.trim() || null;

  return {
    id: "searxng",
    async search(query: string, opts?: SearchOptions): Promise<SearchResultItem[]> {
      const limit = resolveLimit(opts);
      const params = new URLSearchParams({
        q: query,
        format: "json",
      });

      const headers: Record<string, string> = {
        Accept: "application/json",
      };
      if (apiKey) {
        headers["Authorization"] = `Bearer ${apiKey}`;
      }

      const response = await fetchWithSearchTimeout(
        `${baseUrl}/search?${params.toString()}`,
        {
          method: "GET",
          headers,
        },
        opts?.signal,
        apiKey
      );

      const data = (await response.json()) as SearXNGResponse;
      const rawItems: SearchResultItem[] = (data.results ?? []).map((item) => ({
        title: typeof item.title === "string" ? item.title : "",
        url: typeof item.url === "string" ? item.url : "",
        snippet: typeof item.content === "string" ? item.content : "",
      }));

      return normalizeAndDedupeResults(rawItems, limit);
    },
  };
}
