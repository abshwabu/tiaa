import type { AIProvider } from "@/lib/ai";
import type { Provider } from "@/lib/db/schema";
import { getAppSettings, getProviderCredential, type SearchMode } from "@/lib/settings";
import { createBraveAdapter } from "./providers/brave";
import { createSearXNGAdapter } from "./providers/searxng";
import { createTavilyAdapter } from "./providers/tavily";
import type { SearchProvider, SearchProviderId, SearchStrategy } from "./types";

export * from "./types";
export { createBraveAdapter } from "./providers/brave";
export { createSearXNGAdapter } from "./providers/searxng";
export { createTavilyAdapter } from "./providers/tavily";
export { cleanUrl } from "./utils";

const EXTERNAL_SEARCH_ORDER: SearchProviderId[] = ["tavily", "brave", "searxng"];

function toDbProvider(id: SearchProviderId): Provider {
  switch (id) {
    case "tavily":
      return "search_tavily";
    case "brave":
      return "search_brave";
    case "searxng":
      return "searxng";
  }
}

export async function getSearchProvider(id: SearchProviderId): Promise<SearchProvider | null> {
  const credential = await getProviderCredential(toDbProvider(id));
  if (!credential) {
    return null;
  }

  switch (id) {
    case "tavily":
      return credential.apiKey
        ? createTavilyAdapter({ apiKey: credential.apiKey, baseUrl: credential.baseUrl })
        : null;
    case "brave":
      return credential.apiKey
        ? createBraveAdapter({ apiKey: credential.apiKey, baseUrl: credential.baseUrl })
        : null;
    case "searxng":
      return credential.baseUrl
        ? createSearXNGAdapter({ apiKey: credential.apiKey, baseUrl: credential.baseUrl })
        : null;
  }
}

export interface SearchStrategyDeps {
  getSearchMode: () => Promise<SearchMode>;
  getExternalProvider: (id: SearchProviderId) => Promise<SearchProvider | null>;
}

const defaultDeps: SearchStrategyDeps = {
  async getSearchMode() {
    const settings = await getAppSettings();
    return settings.searchMode;
  },
  getExternalProvider: getSearchProvider,
};

/**
 * Resolves whether to use the AI provider's native search or an external search provider.
 * Automatically falls back to the first configured external provider when the active AI
 * provider does not support native search (e.g. DeepSeek).
 */
export async function resolveSearchStrategy(
  activeAIProvider: Pick<AIProvider, "id" | "supportsNativeSearch">,
  deps: SearchStrategyDeps = defaultDeps
): Promise<SearchStrategy> {
  const searchMode = await deps.getSearchMode();

  if (searchMode === "native" && activeAIProvider.supportsNativeSearch) {
    return { mode: "native" };
  }

  if (searchMode !== "native") {
    const configured = await deps.getExternalProvider(searchMode);
    if (!configured) {
      throw new Error("Configure Tavily, Brave or SearXNG in Settings.");
    }
    return { mode: "external", provider: configured };
  }

  // searchMode is "native", but active AI provider cannot do native search
  for (const candidateId of EXTERNAL_SEARCH_ORDER) {
    const candidate = await deps.getExternalProvider(candidateId);
    if (candidate) {
      return { mode: "external", provider: candidate };
    }
  }

  throw new Error("Configure Tavily, Brave or SearXNG in Settings.");
}
