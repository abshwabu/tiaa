import type {
  SearchAdapterConfig,
  SearchOptions,
  SearchProvider,
  SearchResultItem,
} from "../types";
import { fetchWithSearchTimeout, normalizeAndDedupeResults, resolveLimit } from "../utils";

interface TavilyResponse {
  results?: Array<{
    title?: string;
    url?: string;
    content?: string;
  }>;
}

export function createTavilyAdapter(config: SearchAdapterConfig): SearchProvider {
  const apiKey = config.apiKey?.trim() ?? "";
  if (!apiKey) {
    throw new Error("Tavily API key is required.");
  }
  const baseUrl = (config.baseUrl || "https://api.tavily.com").replace(/\/+$/, "");

  return {
    id: "tavily",
    async search(query: string, opts?: SearchOptions): Promise<SearchResultItem[]> {
      const limit = resolveLimit(opts);
      const response = await fetchWithSearchTimeout(
        `${baseUrl}/search`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            api_key: apiKey,
            query,
            max_results: limit,
            search_depth: "basic",
          }),
        },
        opts?.signal,
        apiKey
      );

      const data = (await response.json()) as TavilyResponse;
      const rawItems: SearchResultItem[] = (data.results ?? []).map((item) => ({
        title: typeof item.title === "string" ? item.title : "",
        url: typeof item.url === "string" ? item.url : "",
        snippet: typeof item.content === "string" ? item.content : "",
      }));

      return normalizeAndDedupeResults(rawItems, limit);
    },
  };
}
