import { getDb, schema } from "@/lib/db";
import { getAppSettings, getProviderCredential } from "@/lib/settings";
import {
  createAnthropicAdapter,
  createDeepSeekAdapter,
  createGeminiAdapter,
  createOpenAIAdapter,
  type AIProvider,
  type AIProviderId,
  type AdapterConfig,
  type CompleteOptions,
} from "./providers";

export * from "./providers";
export * from "./findApps";

export function createProviderAdapter(id: AIProviderId, config: AdapterConfig): AIProvider {
  switch (id) {
    case "anthropic":
      return createAnthropicAdapter(config);
    case "openai":
      return createOpenAIAdapter(config);
    case "gemini":
      return createGeminiAdapter(config);
    case "deepseek":
      return createDeepSeekAdapter(config);
  }
}

export async function logAiUsage(entry: {
  provider: AIProviderId;
  model: string;
  tokensIn?: number;
  tokensOut?: number;
}): Promise<void> {
  try {
    const db = getDb();
    await db.insert(schema.usageLog).values({
      provider: entry.provider,
      model: entry.model,
      kind: "search",
      tokensIn: entry.tokensIn ?? null,
      tokensOut: entry.tokensOut ?? null,
    });
  } catch (error) {
    console.error(
      "Failed to record AI usage log:",
      error instanceof Error ? error.message : "Unknown error"
    );
  }
}

function withUsageLogging(adapter: AIProvider): AIProvider {
  return {
    id: adapter.id,
    supportsNativeSearch: adapter.supportsNativeSearch,
    async complete(opts: CompleteOptions) {
      const result = await adapter.complete(opts);
      await logAiUsage({
        provider: adapter.id,
        model: result.model,
        tokensIn: result.tokensIn,
        tokensOut: result.tokensOut,
      });
      return result;
    },
    ping: () => adapter.ping(),
  };
}

/**
 * Loads a configured AIProvider by ID using DB credentials (or env fallback) and settings.
 * Returns null if no key is configured or the provider is disabled.
 */
export async function getProvider(id: AIProviderId): Promise<AIProvider | null> {
  const [credential, settings] = await Promise.all([getProviderCredential(id), getAppSettings()]);

  if (!credential || !credential.apiKey) {
    return null;
  }

  const model = credential.model || settings.modelByProvider[id] || null;
  const adapter = createProviderAdapter(id, {
    apiKey: credential.apiKey,
    baseUrl: credential.baseUrl,
    model,
  });

  return withUsageLogging(adapter);
}

/**
 * Returns the active provider followed by fallback providers, skipping any without a configured key.
 */
export async function getActiveProviders(): Promise<AIProvider[]> {
  const settings = await getAppSettings();
  const orderedIds: AIProviderId[] = [];
  const seen = new Set<AIProviderId>();

  for (const id of [settings.activeProvider, ...settings.fallbackOrder]) {
    if (!seen.has(id)) {
      seen.add(id);
      orderedIds.push(id);
    }
  }

  const resolved = await Promise.all(orderedIds.map((id) => getProvider(id)));
  return resolved.filter((provider): provider is AIProvider => provider !== null);
}
