import { cleanUrl, resolveSearchStrategy, type SearchProvider, type SearchResultItem, type SearchStrategy } from "@/lib/search";
import { verifyAppsLinks } from "@/lib/security/verifyLinks";
import { getActiveProviders } from "./index";
import { AIError, type AIErrorCode, type AIProvider, type AIProviderId } from "./providers/types";

export const APP_TYPES = ["android", "ios", "desktop", "web", "cross_platform"] as const;
export type AppType = (typeof APP_TYPES)[number];

export const PRICING_VALUES = ["free", "freemium", "paid", "unknown"] as const;
export type Pricing = (typeof PRICING_VALUES)[number];

export const DOWNLOAD_CHANNELS = [
  "play_store",
  "app_store",
  "official_site",
  "f_droid",
  "github_releases",
  "microsoft_store",
  "web_app",
  "third_party",
] as const;
export type DownloadChannel = (typeof DOWNLOAD_CHANNELS)[number];

export interface DownloadOption {
  label: string;
  url: string;
  channel: DownloadChannel;
  requiresSideload: boolean;
  verifiedAt?: Date | null;
}

export interface FoundApp {
  name: string;
  summary: string;
  differentiator: string;
  appType: AppType;
  pricing: Pricing;
  downloads: DownloadOption[];
  sourceUrls: string[];
  hasSideloadLinks?: boolean;
}

export interface FindAppsInput {
  query: string;
  includeWebApps: boolean;
  signal?: AbortSignal;
}

export interface FindAppsResult {
  apps: FoundApp[];
  providerUsed: AIProviderId;
  modelUsed: string;
}

export interface FindAppsDeps {
  getActiveProviders: () => Promise<AIProvider[]>;
  resolveSearchStrategy: (provider: Pick<AIProvider, "id" | "supportsNativeSearch">) => Promise<SearchStrategy>;
  verifyLinks?: (apps: FoundApp[], signal?: AbortSignal) => Promise<FoundApp[]>;
}

const defaultDeps: FindAppsDeps = {
  getActiveProviders,
  resolveSearchStrategy,
  verifyLinks: verifyAppsLinks,
};

const FALLBACK_ERROR_CODES = new Set<AIErrorCode>(["auth", "rate_limit", "timeout", "upstream"]);

const APP_TYPE_SET = new Set<string>(APP_TYPES);
const PRICING_SET = new Set<string>(PRICING_VALUES);
const DOWNLOAD_CHANNEL_SET = new Set<string>(DOWNLOAD_CHANNELS);

const OUTPUT_SCHEMA_DESCRIPTION = `{
  "apps": [
    {
      "name": "string",
      "summary": "1-2 sentence description of what the app does",
      "differentiator": "one-line explanation of what makes this app different from the others",
      "appType": "android | ios | desktop | web | cross_platform",
      "pricing": "free | freemium | paid | unknown",
      "downloads": [
        {
          "label": "e.g. Google Play, F-Droid, GitHub Releases, Official Website",
          "url": "https://...",
          "channel": "play_store | app_store | official_site | f_droid | github_releases | microsoft_store | web_app | third_party",
          "requiresSideload": false
        }
      ],
      "sourceUrls": ["https://..."]
    }
  ]
}`;

export function buildFindAppsSystemPrompt(includeWebApps: boolean, externalMode: boolean): string {
  const webAppRule = includeWebApps
    ? "4. Include web apps (appType: \"web\") when relevant alongside native/desktop apps."
    : "4. Exclude web apps entirely. Do NOT include any web-only apps or appType: \"web\".";

  const groundingRule = externalMode
    ? "5. Never invent apps or URLs. Use ONLY the search results provided in the user message; every app and link must come from those search results."
    : "5. Never invent apps or URLs. Every app and link must come from your web search results.";

  return [
    "You are an expert software, app, marketplace, and platform discovery assistant.",
    "Follow these instructions strictly:",
    "1. Interpret the user's plain-language need accurately, including correcting obvious typos, abbreviations, or informal phrasing (e.g. 'fiance' -> 'finance', 'expence' -> 'expense').",
    "2. Search broadly using clean keywords (including Play Store, App Store, F-Droid, GitHub Releases, official sites, and product/platform pages) and return 5–7 real, currently existing apps, services, marketplaces, or platforms that match the need. For live-commerce requests, look specifically for live shopping, livestream selling, real-time bidding, auction marketplace, and Buy It Now platforms. Do not give up or return an empty list when real products exist in the category.",
    "3. Include apps distributed outside official app stores (such as F-Droid, GitHub Releases, and official developer websites) when relevant, and flag requiresSideload accurately (true for APK/direct mobile/external-store sideloads, false for official app stores or standard web/desktop channels).",
    webAppRule,
    groundingRule,
    "6. Prefer official download sources (official site, GitHub releases, F-Droid, Play Store, App Store, Microsoft Store) over third-party aggregators.",
    "7. Write a concise 1–2 sentence summary and a clear one-line differentiator (\"what makes it different\") for each app, service, marketplace, or platform so the user can tell similar options apart.",
    "8. Output JSON ONLY (no markdown code fences, no commentary) matching this exact schema:",
    OUTPUT_SCHEMA_DESCRIPTION,
  ].join("\n");
}

function buildQueryGenSystemPrompt(includeWebApps: boolean): string {
  const platformHint = includeWebApps
    ? "Cover mobile, desktop, open-source (F-Droid, GitHub), and web apps."
    : "Cover mobile, desktop, and open-source (F-Droid, GitHub) apps; avoid web-only apps.";

  return [
    "You generate focused web search queries to find real software, apps, services, marketplaces, and platforms matching a user's request.",
    `Fix any typos in the user's request and return 2 to 4 distinct, specific search queries. Include product/platform terms such as marketplace, live shopping, livestream auction, real-time bidding, or Buy It Now when they match the request. ${platformHint}`,
    'Output JSON ONLY in the format: { "queries": ["query 1", "query 2"] }',
  ].join("\n");
}

function stripCodeFences(text: string): string {
  return text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

/**
 * Extracts the first balanced JSON object `{ ... }` from arbitrary text,
 * ignoring braces inside JSON string literals.
 */
export function extractFirstJsonObject(text: string): string | null {
  const cleaned = stripCodeFences(text);
  const start = cleaned.indexOf("{");
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return cleaned.slice(start, i + 1);
      }
    }
  }

  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Validates and normalizes the parsed JSON payload against the FindApps schema.
 * Drops invalid download URLs, drops apps with zero valid download links,
 * and filters out `appType: "web"` when `includeWebApps` is false.
 */
export function validateAndNormalizeAppsPayload(
  raw: unknown,
  includeWebApps: boolean
): { ok: true; apps: FoundApp[] } | { ok: false; error: string } {
  if (!isRecord(raw) || !Array.isArray(raw.apps)) {
    return { ok: false, error: 'Root JSON must be an object with an "apps" array.' };
  }

  const normalizedApps: FoundApp[] = [];

  for (let i = 0; i < raw.apps.length; i++) {
    const entry = raw.apps[i];
    if (!isRecord(entry)) {
      return { ok: false, error: `apps[${i}] must be an object.` };
    }

    if (!isNonEmptyString(entry.name)) {
      return { ok: false, error: `apps[${i}].name must be a non-empty string.` };
    }
    if (!isNonEmptyString(entry.summary)) {
      return { ok: false, error: `apps[${i}].summary must be a non-empty string.` };
    }
    if (!isNonEmptyString(entry.differentiator)) {
      return { ok: false, error: `apps[${i}].differentiator must be a non-empty string.` };
    }
    if (typeof entry.appType !== "string" || !APP_TYPE_SET.has(entry.appType)) {
      return {
        ok: false,
        error: `apps[${i}].appType must be one of: ${APP_TYPES.join(", ")}.`,
      };
    }
    if (typeof entry.pricing !== "string" || !PRICING_SET.has(entry.pricing)) {
      return {
        ok: false,
        error: `apps[${i}].pricing must be one of: ${PRICING_VALUES.join(", ")}.`,
      };
    }
    if (!Array.isArray(entry.downloads)) {
      return { ok: false, error: `apps[${i}].downloads must be an array.` };
    }

    const validDownloads: DownloadOption[] = [];
    for (let j = 0; j < entry.downloads.length; j++) {
      const dl = entry.downloads[j];
      if (!isRecord(dl)) {
        return { ok: false, error: `apps[${i}].downloads[${j}] must be an object.` };
      }
      if (!isNonEmptyString(dl.label)) {
        return { ok: false, error: `apps[${i}].downloads[${j}].label must be a non-empty string.` };
      }
      if (typeof dl.url !== "string") {
        return { ok: false, error: `apps[${i}].downloads[${j}].url must be a string.` };
      }
      if (typeof dl.channel !== "string" || !DOWNLOAD_CHANNEL_SET.has(dl.channel)) {
        return {
          ok: false,
          error: `apps[${i}].downloads[${j}].channel must be one of: ${DOWNLOAD_CHANNELS.join(", ")}.`,
        };
      }
      if (typeof dl.requiresSideload !== "boolean") {
        return {
          ok: false,
          error: `apps[${i}].downloads[${j}].requiresSideload must be a boolean.`,
        };
      }

      const cleanedDownloadUrl = cleanUrl(dl.url);
      if (cleanedDownloadUrl) {
        validDownloads.push({
          label: dl.label.trim(),
          url: cleanedDownloadUrl,
          channel: dl.channel as DownloadChannel,
          requiresSideload: dl.requiresSideload,
        });
      }
    }

    const rawSourceUrls = Array.isArray(entry.sourceUrls) ? entry.sourceUrls : [];
    const sourceUrls: string[] = [];
    const seenSources = new Set<string>();
    for (const src of rawSourceUrls) {
      if (typeof src !== "string") continue;
      const cleaned = cleanUrl(src);
      if (cleaned && !seenSources.has(cleaned.toLowerCase())) {
        seenSources.add(cleaned.toLowerCase());
        sourceUrls.push(cleaned);
      }
    }

    // Safety net: drop apps with zero valid download links
    if (validDownloads.length === 0) {
      continue;
    }

    // Safety net: exclude web apps when includeWebApps is false
    if (!includeWebApps && entry.appType === "web") {
      continue;
    }

    normalizedApps.push({
      name: entry.name.trim(),
      summary: entry.summary.trim(),
      differentiator: entry.differentiator.trim(),
      appType: entry.appType as AppType,
      pricing: entry.pricing as Pricing,
      downloads: validDownloads,
      sourceUrls,
      hasSideloadLinks: validDownloads.some((d) => d.requiresSideload),
    });
  }

  return { ok: true, apps: normalizedApps };
}

function parseAndValidateApps(
  rawText: string,
  includeWebApps: boolean
): { ok: true; apps: FoundApp[] } | { ok: false; error: string } {
  const jsonText = extractFirstJsonObject(rawText);
  if (!jsonText) {
    return { ok: false, error: "No JSON object found in model output." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid JSON: ${err instanceof Error ? err.message : "parse error"}`,
    };
  }

  return validateAndNormalizeAppsPayload(parsed, includeWebApps);
}

async function completeAndParseApps(params: {
  provider: AIProvider;
  system: string;
  user: string;
  useNativeSearch: boolean;
  includeWebApps: boolean;
  signal?: AbortSignal;
}): Promise<{ apps: FoundApp[]; modelUsed: string }> {
  const first = await params.provider.complete({
    system: params.system,
    user: params.user,
    useNativeSearch: params.useNativeSearch,
    maxTokens: 4096,
    signal: params.signal,
  });

  const firstAttempt = parseAndValidateApps(first.text, params.includeWebApps);
  if (firstAttempt.ok) {
    return { apps: firstAttempt.apps, modelUsed: first.model };
  }

  // Retry once with a "fix your JSON" repair prompt
  const repairUser = [
    "Your previous response failed JSON validation.",
    `Error: ${firstAttempt.error}`,
    "Fix your JSON so it strictly matches this schema and return ONLY the JSON object:",
    OUTPUT_SCHEMA_DESCRIPTION,
    "",
    "Previous response:",
    first.text.slice(0, 8000),
  ].join("\n");

  const repaired = await params.provider.complete({
    system:
      "You fix malformed JSON. Output ONLY a single valid JSON object matching the requested schema, with no markdown fences or extra prose.",
    user: repairUser,
    useNativeSearch: false,
    signal: params.signal,
  });

  const secondAttempt = parseAndValidateApps(repaired.text, params.includeWebApps);
  if (secondAttempt.ok) {
    return { apps: secondAttempt.apps, modelUsed: repaired.model };
  }

  throw new AIError({
    code: "invalid_response",
    provider: params.provider.id,
    retryable: false,
    message: `Model returned invalid JSON after repair attempt: ${secondAttempt.error}`,
  });
}

function parseSearchQueries(rawText: string, fallbackQuery: string): string[] {
  const jsonText = extractFirstJsonObject(rawText);
  if (jsonText) {
    try {
      const parsed = JSON.parse(jsonText) as { queries?: unknown };
      if (Array.isArray(parsed.queries)) {
        const valid = parsed.queries
          .filter((q): q is string => typeof q === "string" && q.trim().length > 0)
          .map((q) => q.trim())
          .slice(0, 4);
        if (valid.length > 0) {
          return valid;
        }
      }
    } catch {
      // Fall back to the raw user query below
    }
  }
  return [fallbackQuery];
}

async function runExternalSearches(
  searchProvider: SearchProvider,
  queries: string[],
  signal?: AbortSignal
): Promise<SearchResultItem[]> {
  const settled = await Promise.allSettled(
    queries.map((q) => searchProvider.search(q, { signal }))
  );

  const deduped: SearchResultItem[] = [];
  const seenUrls = new Set<string>();
  let firstError: unknown = null;

  for (const outcome of settled) {
    if (outcome.status === "rejected") {
      if (!firstError) firstError = outcome.reason;
      continue;
    }
    for (const item of outcome.value) {
      const cleaned = cleanUrl(item.url);
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seenUrls.has(key)) continue;
      seenUrls.add(key);
      deduped.push({
        title: item.title,
        url: cleaned,
        snippet: item.snippet,
      });
    }
  }

  if (deduped.length === 0 && firstError && settled.every((s) => s.status === "rejected")) {
    throw firstError;
  }

  return deduped;
}

function formatSearchContext(results: SearchResultItem[]): string {
  if (results.length === 0) {
    return "No search results were returned.";
  }
  return results
    .map(
      (item, index) =>
        `[${index + 1}] ${item.title}\nURL: ${item.url}\nSnippet: ${item.snippet}`
    )
    .join("\n\n");
}

async function runWithProvider(params: {
  provider: AIProvider;
  strategy: SearchStrategy;
  query: string;
  includeWebApps: boolean;
  signal?: AbortSignal;
}): Promise<{ apps: FoundApp[]; modelUsed: string }> {
  const { provider, strategy, query, includeWebApps, signal } = params;

  if (strategy.mode === "native") {
    return completeAndParseApps({
      provider,
      system: buildFindAppsSystemPrompt(includeWebApps, false),
      user: `Find real apps for this user need:\n"${query}"`,
      useNativeSearch: true,
      includeWebApps,
      signal,
    });
  }

  // External search flow:
  // (1) Ask the model for 2-4 focused search queries as JSON
  const queryGen = await provider.complete({
    system: buildQueryGenSystemPrompt(includeWebApps),
    user: `User need: "${query}"`,
    useNativeSearch: false,
    signal,
  });

  const queries = parseSearchQueries(queryGen.text, query);

  // (2) Run them via the SearchProvider
  const searchResults = await runExternalSearches(strategy.provider, queries, signal);

  // (3) Second complete() call with search results passed as context
  const userWithContext = [
    `User need: "${query}"`,
    "",
    "Search results (use ONLY these results for apps and URLs):",
    formatSearchContext(searchResults),
  ].join("\n");

  return completeAndParseApps({
    provider,
    system: buildFindAppsSystemPrompt(includeWebApps, true),
    user: userWithContext,
    useNativeSearch: false,
    includeWebApps,
    signal,
  });
}

/**
 * Finds real apps matching a user's plain-language description using the active AI
 * providers (with automatic fallback on auth, rate_limit, timeout, or upstream errors)
 * and the configured search strategy (native or external).
 */
export async function findApps(
  input: FindAppsInput,
  deps: FindAppsDeps = defaultDeps
): Promise<FindAppsResult> {
  const query = input.query.trim();
  if (!query) {
    throw new Error("Search query must not be empty.");
  }

  const providers = await deps.getActiveProviders();
  if (providers.length === 0) {
    throw new Error("No active AI providers configured. Configure an AI provider in Settings.");
  }

  let lastFallbackError: AIError | null = null;

  for (const provider of providers) {
    try {
      const strategy = await deps.resolveSearchStrategy(provider);
      const { apps, modelUsed } = await runWithProvider({
        provider,
        strategy,
        query,
        includeWebApps: input.includeWebApps,
        signal: input.signal,
      });

      const verifyLinks = deps.verifyLinks ?? defaultDeps.verifyLinks!;
      const verifiedApps = await verifyLinks(apps, input.signal);

      return {
        apps: verifiedApps,
        providerUsed: provider.id,
        modelUsed,
      };
    } catch (error) {
      if (error instanceof AIError && FALLBACK_ERROR_CODES.has(error.code)) {
        lastFallbackError = error;
        continue;
      }
      throw error;
    }
  }

  throw lastFallbackError ?? new Error("All configured AI providers failed.");
}
