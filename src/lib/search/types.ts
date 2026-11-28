export type SearchProviderId = "tavily" | "brave" | "searxng";

export interface SearchResultItem {
  title: string;
  url: string;
  snippet: string;
}

export interface SearchOptions {
  limit?: number;
  signal?: AbortSignal;
}

export interface SearchProvider {
  id: SearchProviderId;
  search(query: string, opts?: SearchOptions): Promise<SearchResultItem[]>;
}

export interface SearchAdapterConfig {
  apiKey?: string | null;
  baseUrl?: string | null;
}

export type SearchStrategy = { mode: "native" } | { mode: "external"; provider: SearchProvider };
