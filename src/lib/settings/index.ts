import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { Provider } from "@/lib/db/schema";
import { CURRENT_KEY_VERSION, decrypt, encrypt, maskKey } from "@/lib/security/crypto";

export type AiProvider = "anthropic" | "openai" | "gemini" | "deepseek";
export type SearchMode = "native" | "tavily" | "brave" | "searxng";

export interface AppSettingsData {
  activeProvider: AiProvider;
  fallbackOrder: AiProvider[];
  modelByProvider: Record<string, string>;
  searchMode: SearchMode;
  cacheTtlDays: number;
  dailyAiCallCap: number;
  defaultIncludeWebApps: boolean;
}

export interface ResolvedProviderCredential {
  provider: Provider;
  apiKey: string;
  baseUrl: string | null;
  model: string | null;
  source: "db" | "env";
}

export interface AdminProviderSummary {
  provider: Provider;
  hasKey: boolean;
  keyHint: string | null;
  keyVersion: number | null;
  baseUrl: string | null;
  model: string | null;
  enabled: boolean;
  source: "db" | "env" | "none";
  updatedAt: string | null;
}

export const AI_PROVIDERS: AiProvider[] = ["anthropic", "openai", "gemini", "deepseek"];
export const SEARCH_PROVIDERS: Provider[] = ["search_tavily", "search_brave", "searxng"];
export const ALL_PROVIDERS: Provider[] = [...AI_PROVIDERS, ...SEARCH_PROVIDERS];

const DEFAULT_APP_SETTINGS: AppSettingsData = {
  activeProvider: "openai",
  fallbackOrder: ["anthropic", "openai", "gemini", "deepseek"],
  modelByProvider: {},
  searchMode: "native",
  cacheTtlDays: 7,
  dailyAiCallCap: 500,
  // Many useful products are web-first marketplaces or SaaS platforms.
  // Include them by default so discovery does not hide relevant results.
  defaultIncludeWebApps: true,
};

const SETTINGS_CACHE_TTL_MS = 30_000;

const globalForSettingsCache = globalThis as unknown as {
  __appSettingsCache?: { data: AppSettingsData; expiresAt: number };
};

function invalidateSettingsCache(): void {
  globalForSettingsCache.__appSettingsCache = undefined;
}

function getEnvFallbackKey(provider: Provider): string | null {
  switch (provider) {
    case "anthropic":
      return process.env.ANTHROPIC_API_KEY?.trim() || null;
    case "openai":
      return process.env.OPENAI_API_KEY?.trim() || null;
    case "gemini":
      return process.env.GEMINI_API_KEY?.trim() || null;
    case "deepseek":
      return process.env.DEEPSEEK_API_KEY?.trim() || null;
    case "search_tavily":
      return process.env.TAVILY_API_KEY?.trim() || null;
    case "search_brave":
      return process.env.BRAVE_SEARCH_API_KEY?.trim() || null;
    case "searxng":
      return process.env.SEARXNG_API_KEY?.trim() || null;
  }
}

/**
 * Resolves a provider credential server-side only: DB first (if enabled), then env fallback, else null.
 */
export async function getProviderCredential(
  provider: Provider
): Promise<ResolvedProviderCredential | null> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.providerCredentials)
    .where(eq(schema.providerCredentials.provider, provider))
    .limit(1);

  const row = rows[0];
  if (row) {
    if (!row.enabled) {
      return null;
    }
    const apiKey = decrypt(row.encryptedKey, row.keyVersion);
    return {
      provider,
      apiKey,
      baseUrl: row.baseUrl,
      model: row.model,
      source: "db",
    };
  }

  const envKey = getEnvFallbackKey(provider);
  if (envKey) {
    return {
      provider,
      apiKey: envKey,
      baseUrl: null,
      model: null,
      source: "env",
    };
  }

  return null;
}

/**
 * Returns masked provider summaries for the admin UI. Never returns raw or decrypted keys.
 */
export async function listProviderCredentialsAdmin(): Promise<AdminProviderSummary[]> {
  const db = getDb();
  const rows = await db.select().from(schema.providerCredentials);
  const byProvider = new Map(rows.map((r) => [r.provider, r]));

  return ALL_PROVIDERS.map((provider) => {
    const row = byProvider.get(provider);
    if (row) {
      return {
        provider,
        hasKey: row.encryptedKey.length > 0,
        keyHint: row.keyHint,
        keyVersion: row.keyVersion,
        baseUrl: row.baseUrl,
        model: row.model,
        enabled: row.enabled,
        source: "db",
        updatedAt: row.updatedAt.toISOString(),
      };
    }

    const envKey = getEnvFallbackKey(provider);
    if (envKey) {
      return {
        provider,
        hasKey: true,
        keyHint: maskKey(envKey),
        keyVersion: null,
        baseUrl: null,
        model: null,
        enabled: true,
        source: "env",
        updatedAt: null,
      };
    }

    return {
      provider,
      hasKey: false,
      keyHint: null,
      keyVersion: null,
      baseUrl: null,
      model: null,
      enabled: false,
      source: "none",
      updatedAt: null,
    };
  });
}

export interface SetProviderCredentialInput {
  provider: Provider;
  apiKey?: string;
  baseUrl?: string | null;
  model?: string | null;
  enabled?: boolean;
}

/**
 * Encrypts and stores a provider credential in PostgreSQL.
 * If `apiKey` is omitted when updating an existing row, preserves the existing ciphertext.
 */
export async function setProviderCredential(input: SetProviderCredentialInput): Promise<void> {
  const db = getDb();
  const existingRows = await db
    .select()
    .from(schema.providerCredentials)
    .where(eq(schema.providerCredentials.provider, input.provider))
    .limit(1);

  const existing = existingRows[0];
  const trimmedKey = input.apiKey?.trim();
  const hasNewKey = Boolean(trimmedKey && trimmedKey.length > 0);

  if (!existing && !hasNewKey && input.provider !== "searxng") {
    throw new Error("API key is required when creating a new provider credential.");
  }

  const encryptedKey = hasNewKey ? encrypt(trimmedKey!) : (existing?.encryptedKey ?? encrypt(""));
  const keyHint = hasNewKey ? maskKey(trimmedKey!) : (existing?.keyHint ?? "••••");
  const keyVersion = hasNewKey
    ? CURRENT_KEY_VERSION
    : (existing?.keyVersion ?? CURRENT_KEY_VERSION);

  const baseUrl =
    input.baseUrl !== undefined ? input.baseUrl?.trim() || null : (existing?.baseUrl ?? null);
  const model = input.model !== undefined ? input.model?.trim() || null : (existing?.model ?? null);
  const enabled = input.enabled !== undefined ? input.enabled : (existing?.enabled ?? true);

  await db
    .insert(schema.providerCredentials)
    .values({
      provider: input.provider,
      encryptedKey,
      keyVersion,
      keyHint,
      baseUrl,
      model,
      enabled,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: schema.providerCredentials.provider,
      set: {
        encryptedKey,
        keyVersion,
        keyHint,
        baseUrl,
        model,
        enabled,
        updatedAt: new Date(),
      },
    });

  invalidateSettingsCache();
}

export async function deleteProviderCredential(provider: Provider): Promise<void> {
  const db = getDb();
  await db
    .delete(schema.providerCredentials)
    .where(eq(schema.providerCredentials.provider, provider));
  invalidateSettingsCache();
}

/**
 * Reads app_settings from DB with a 30-second in-memory cache.
 */
export async function getAppSettings(): Promise<AppSettingsData> {
  const cached = globalForSettingsCache.__appSettingsCache;
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const db = getDb();
  const rows = await db.select().from(schema.appSettings);
  const map = new Map<string, unknown>(rows.map((r) => [r.key, r.value]));

  const data: AppSettingsData = {
    activeProvider: isAiProvider(map.get("activeProvider"))
      ? (map.get("activeProvider") as AiProvider)
      : DEFAULT_APP_SETTINGS.activeProvider,
    fallbackOrder: isAiProviderArray(map.get("fallbackOrder"))
      ? (map.get("fallbackOrder") as AiProvider[])
      : DEFAULT_APP_SETTINGS.fallbackOrder,
    modelByProvider: isStringRecord(map.get("modelByProvider"))
      ? (map.get("modelByProvider") as Record<string, string>)
      : DEFAULT_APP_SETTINGS.modelByProvider,
    searchMode: isSearchMode(map.get("searchMode"))
      ? (map.get("searchMode") as SearchMode)
      : DEFAULT_APP_SETTINGS.searchMode,
    cacheTtlDays:
      typeof map.get("cacheTtlDays") === "number" && (map.get("cacheTtlDays") as number) >= 0
        ? (map.get("cacheTtlDays") as number)
        : DEFAULT_APP_SETTINGS.cacheTtlDays,
    dailyAiCallCap:
      typeof map.get("dailyAiCallCap") === "number" && (map.get("dailyAiCallCap") as number) >= 0
        ? (map.get("dailyAiCallCap") as number)
        : DEFAULT_APP_SETTINGS.dailyAiCallCap,
    defaultIncludeWebApps:
      typeof map.get("defaultIncludeWebApps") === "boolean"
        ? (map.get("defaultIncludeWebApps") as boolean)
        : DEFAULT_APP_SETTINGS.defaultIncludeWebApps,
  };

  globalForSettingsCache.__appSettingsCache = {
    data,
    expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS,
  };

  return data;
}

export async function updateAppSettings(patch: Partial<AppSettingsData>): Promise<AppSettingsData> {
  const db = getDb();
  const entries = Object.entries(patch).filter(([, v]) => v !== undefined);

  for (const [key, value] of entries) {
    await db
      .insert(schema.appSettings)
      .values({
        key,
        value,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: schema.appSettings.key,
        set: {
          value,
          updatedAt: new Date(),
        },
      });
  }

  invalidateSettingsCache();
  return getAppSettings();
}

function isAiProvider(value: unknown): value is AiProvider {
  return typeof value === "string" && (AI_PROVIDERS as string[]).includes(value);
}

function isAiProviderArray(value: unknown): value is AiProvider[] {
  return Array.isArray(value) && value.length > 0 && value.every(isAiProvider);
}

function isSearchMode(value: unknown): value is SearchMode {
  return typeof value === "string" && ["native", "tavily", "brave", "searxng"].includes(value);
}

function isStringRecord(value: unknown): value is Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.values(value).every((v) => typeof v === "string");
}
