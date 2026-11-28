import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { findApps, type FoundApp } from "@/lib/ai/findApps";
import { getKVStore, rateLimit, type KVStore } from "@/lib/cache";
import { getDb, schema } from "@/lib/db";
import { captureException } from "@/lib/monitoring/sentry";
import { getClientIp } from "@/lib/security/rate-limit";
import { getAppSettings, type AppSettingsData } from "@/lib/settings";

export const SEARCH_RATE_LIMIT_PER_MIN = 5;
export const SEARCH_RATE_LIMIT_PER_DAY = 30;

export interface SearchRequestInput {
  query: string;
  includeWebApps: boolean;
}

export interface SearchResultAppPayload extends FoundApp {
  resultId: string;
}

export interface CachedSearchRecord {
  searchId: string;
  apps: SearchResultAppPayload[];
}

export interface SearchHandlerDeps {
  getIp: (req: NextRequest) => string;
  getKvStore: () => KVStore;
  getSettings: () => Promise<AppSettingsData>;
  getTodayAiCallCount: () => Promise<number>;
  findCachedSearch: (
    normalizedQuery: string,
    includeWebApps: boolean,
    cacheTtlDays: number
  ) => Promise<CachedSearchRecord | null>;
  runFindApps: (input: { query: string; includeWebApps: boolean; signal?: AbortSignal }) => Promise<{
    apps: FoundApp[];
    providerUsed: string;
    modelUsed: string;
  }>;
  saveSearchResults: (params: {
    queryText: string;
    normalizedQuery: string;
    includeWebApps: boolean;
    providerUsed: string;
    modelUsed: string;
    apps: FoundApp[];
  }) => Promise<CachedSearchRecord>;
}

export function normalizeSearchQuery(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, " ");
}

export function parseSearchInput(
  body: unknown
): { ok: true; data: SearchRequestInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Request body must be a JSON object." };
  }

  const record = body as Record<string, unknown>;
  if (typeof record.query !== "string") {
    return { ok: false, error: "Query must be a string." };
  }

  const trimmed = record.query.trim();
  if (trimmed.length < 3 || trimmed.length > 500) {
    return { ok: false, error: "Query must be between 3 and 500 characters." };
  }

  if (typeof record.includeWebApps !== "boolean") {
    return { ok: false, error: "includeWebApps must be a boolean." };
  }

  return {
    ok: true,
    data: {
      query: trimmed,
      includeWebApps: record.includeWebApps,
    },
  };
}

export function formatSseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

const defaultDeps: SearchHandlerDeps = {
  getIp: getClientIp,
  getKvStore: getKVStore,
  getSettings: getAppSettings,

  async getTodayAiCallCount(): Promise<number> {
    const db = getDb();
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);

    const rows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.usageLog)
      .where(gte(schema.usageLog.createdAt, startOfDay));

    return rows[0]?.count ?? 0;
  },

  async findCachedSearch(
    normalizedQuery: string,
    includeWebApps: boolean,
    cacheTtlDays: number
  ): Promise<CachedSearchRecord | null> {
    if (cacheTtlDays <= 0) return null;

    const db = getDb();
    const cutoff = new Date(Date.now() - cacheTtlDays * 86_400_000);

    const searchRows = await db
      .select()
      .from(schema.searches)
      .where(
        and(
          eq(schema.searches.normalizedQuery, normalizedQuery),
          eq(schema.searches.includeWebApps, includeWebApps),
          gte(schema.searches.createdAt, cutoff)
        )
      )
      .orderBy(desc(schema.searches.createdAt))
      .limit(1);

    const searchRow = searchRows[0];
    if (!searchRow) return null;

    const resultRows = await db
      .select()
      .from(schema.searchResults)
      .where(eq(schema.searchResults.searchId, searchRow.id))
      .orderBy(asc(schema.searchResults.position));

    if (resultRows.length === 0) return null;

    const resultIds = resultRows.map((r) => r.id);
    const allDownloads = await db
      .select()
      .from(schema.downloadOptions)
      .where(inArray(schema.downloadOptions.resultId, resultIds));

    const downloadsByResultId = new Map<string, typeof allDownloads>();
    for (const d of allDownloads) {
      const list = downloadsByResultId.get(d.resultId) ?? [];
      list.push(d);
      downloadsByResultId.set(d.resultId, list);
    }

    const apps: SearchResultAppPayload[] = resultRows.map((r) => {
      const dlRows = downloadsByResultId.get(r.id) ?? [];
      const downloads = dlRows.map((d) => ({
        label: d.label,
        url: d.url,
        channel: d.channel,
        requiresSideload: d.requiresSideload,
        verifiedAt: d.verifiedAt,
      }));

      return {
        resultId: r.id,
        name: r.appName,
        summary: r.summary,
        differentiator: r.differentiator,
        appType: r.appType,
        pricing: r.pricing,
        downloads,
        sourceUrls: r.sourceUrls,
        hasSideloadLinks: downloads.some((d) => d.requiresSideload),
      };
    });

    return {
      searchId: searchRow.id,
      apps,
    };
  },

  runFindApps: (input) => findApps(input),

  async saveSearchResults(params): Promise<CachedSearchRecord> {
    const db = getDb();

    return db.transaction(async (tx) => {
      const [insertedSearch] = await tx
        .insert(schema.searches)
        .values({
          queryText: params.queryText,
          normalizedQuery: params.normalizedQuery,
          includeWebApps: params.includeWebApps,
          providerUsed: params.providerUsed,
          modelUsed: params.modelUsed,
        })
        .returning({ id: schema.searches.id });

      const searchId = insertedSearch!.id;
      if (params.apps.length === 0) {
        return { searchId, apps: [] };
      }

      const insertedResults = await tx
        .insert(schema.searchResults)
        .values(
          params.apps.map((app, i) => ({
            searchId,
            appName: app.name,
            summary: app.summary,
            differentiator: app.differentiator,
            appType: app.appType,
            pricing: app.pricing,
            sourceUrls: app.sourceUrls,
            position: i,
          }))
        )
        .returning({ id: schema.searchResults.id });

      const allDownloadValues: Array<{
        resultId: string;
        label: string;
        url: string;
        channel: (typeof params.apps)[number]["downloads"][number]["channel"];
        requiresSideload: boolean;
        verifiedAt: Date | null;
      }> = [];

      const savedApps: SearchResultAppPayload[] = params.apps.map((app, i) => {
        const resultId = insertedResults[i]!.id;
        for (const d of app.downloads) {
          allDownloadValues.push({
            resultId,
            label: d.label,
            url: d.url,
            channel: d.channel,
            requiresSideload: d.requiresSideload,
            verifiedAt: d.verifiedAt ?? null,
          });
        }
        return {
          ...app,
          resultId,
        };
      });

      if (allDownloadValues.length > 0) {
        await tx.insert(schema.downloadOptions).values(allDownloadValues);
      }

      return {
        searchId,
        apps: savedApps,
      };
    });
  },
};

export async function handleSearchPost(
  request: NextRequest,
  deps: SearchHandlerDeps = defaultDeps
): Promise<Response> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const parsed = parseSearchInput(rawBody);
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  const { query, includeWebApps } = parsed.data;
  const ip = deps.getIp(request);

  try {
    const store = deps.getKvStore();
    const minLimit = await rateLimit(`rl:search:min:${ip}`, SEARCH_RATE_LIMIT_PER_MIN, 60, store);
    if (!minLimit.allowed) {
      return Response.json(
        { error: "You're searching too fast. Please wait a minute and try again." },
        { status: 429, headers: { "Retry-After": String(minLimit.resetInSec) } }
      );
    }

    const dayLimit = await rateLimit(
      `rl:search:day:${ip}`,
      SEARCH_RATE_LIMIT_PER_DAY,
      86_400,
      store
    );
    if (!dayLimit.allowed) {
      return Response.json(
        { error: "Daily search limit reached. Please try again tomorrow." },
        { status: 429, headers: { "Retry-After": String(dayLimit.resetInSec) } }
      );
    }
  } catch (err) {
    console.error("Rate limiter error:", err instanceof Error ? err.message : "Unknown error");
  }

  const normalizedQuery = normalizeSearchQuery(query);
  const settings = await deps.getSettings();

  try {
    await deps.getKvStore().incr("metrics:search:total", 30 * 86_400);
  } catch {
    // Non-blocking metrics
  }

  // Check DB cache before enforcing daily AI call cap
  const cached = await deps.findCachedSearch(
    normalizedQuery,
    includeWebApps,
    settings.cacheTtlDays
  );

  if (cached) {
    try {
      await deps.getKvStore().incr("metrics:search:hits", 30 * 86_400);
    } catch {
      // Non-blocking metrics
    }
    return createSseResponse(async (send) => {
      for (const app of cached.apps) {
        send("app", app);
      }
      send("done", { searchId: cached.searchId, cached: true });
    });
  }

  // Enforce global daily AI call cap on cache miss
  if (settings.dailyAiCallCap > 0) {
    const todayCount = await deps.getTodayAiCallCount();
    if (todayCount >= settings.dailyAiCallCap) {
      return Response.json(
        { error: "Search capacity is temporarily full. Please try again later." },
        { status: 429 }
      );
    }
  }

  return createSseResponse(async (send) => {
    try {
      const result = await deps.runFindApps({
        query,
        includeWebApps,
        signal: request.signal,
      });

      const saved = await deps.saveSearchResults({
        queryText: query,
        normalizedQuery,
        includeWebApps,
        providerUsed: result.providerUsed,
        modelUsed: result.modelUsed,
        apps: result.apps,
      });

      for (const app of saved.apps) {
        send("app", app);
      }
      send("done", { searchId: saved.searchId, cached: false });
    } catch (error) {
      console.error(
        "Search execution failed:",
        error instanceof Error ? error.message : "Unknown error"
      );
      try {
        await deps.getKvStore().incr("metrics:search:errors", 30 * 86_400);
      } catch {
        // Non-blocking metrics
      }
      void captureException(error, { area: "search" });
      send("error", {
        message: "We couldn't complete your search right now. Please try again later.",
      });
    }
  });
}

function createSseResponse(
  producer: (send: (event: string, data: unknown) => void) => Promise<void>
): Response {
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(formatSseEvent(event, data)));
      };
      // Flush an immediate comment so proxies/Vercel keep the SSE stream active
      controller.enqueue(encoder.encode(": connected\n\n"));
      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          // Ignore if stream already closed
        }
      }, 10_000);
      try {
        await producer(send);
      } finally {
        clearInterval(heartbeat);
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
