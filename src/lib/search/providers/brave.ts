import type {
  SearchAdapterConfig,
  SearchOptions,
  SearchProvider,
  SearchResultItem,
} from "../types";
import { fetchWithSearchTimeout, normalizeAndDedupeResults, resolveLimit } from "../utils";

interface BraveResponse {
  web?: {
    results?: Array<{
      title?: string;
      url?: string;
      description?: string;
    }>;
  };
}

export function createBraveAdapter(config: SearchAdapterConfig): SearchProvider {
  const apiKey = config.apiKey?.trim() ?? "";
  if (!apiKey) {
    throw new Error("Brave Search API key is required.");
  }
  const baseUrl = (config.baseUrl || "https://api.search.brave.com").replace(/\/+$/, "");

  return {
    id: "brave",
    async search(query: string, opts?: SearchOptions): Promise<SearchResultItem[]> {
      const limit = resolveLimit(opts);
      const params = new URLSearchParams({
        q: query,
        count: String(limit),
      });

      const response = await fetchWithSearchTimeout(
        `${baseUrl}/res/v1/web/search?${params.toString()}`,
        {
          method: "GET",
          headers: {
            Accept: "application/json",
            "X-Subscription-Token": apiKey,
          },
        },
        opts?.signal,
        apiKey
      );

      const data = (await response.json()) as BraveResponse;
      const rawItems: SearchResultItem[] = (data.web?.results ?? []).map((item) => ({
        title: typeof item.title === "string" ? item.title : "",
        url: typeof item.url === "string" ? item.url : "",
        snippet: typeof item.description === "string" ? item.description : "",
      }));

      return normalizeAndDedupeResults(rawItems, limit);
    },
  };
}
