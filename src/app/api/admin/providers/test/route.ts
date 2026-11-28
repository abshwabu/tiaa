import { NextRequest, NextResponse } from "next/server";
import { createProviderAdapter, type AIProviderId } from "@/lib/ai";
import type { Provider } from "@/lib/db/schema";
import { requireAdminApi } from "@/lib/security/admin-guard";
import { AI_PROVIDERS, ALL_PROVIDERS, getProviderCredential } from "@/lib/settings";

export const dynamic = "force-dynamic";
// Must be a numeric literal for Next.js static segment config analysis (matches MAX_DURATION_SECONDS in src/lib/config.ts)
export const maxDuration = 60;

function isProvider(value: unknown): value is Provider {
  return typeof value === "string" && (ALL_PROVIDERS as string[]).includes(value);
}

function isAiProviderId(provider: Provider): provider is AIProviderId {
  return (AI_PROVIDERS as string[]).includes(provider);
}

function sanitizeErrorMessage(message: string, secret?: string): string {
  if (!secret || secret.length < 4) return message;
  return message.split(secret).join("[REDACTED]");
}

async function testProviderConnection(
  provider: Provider,
  apiKey: string,
  baseUrl: string | null
): Promise<{ ok: boolean; detail: string }> {
  if (isAiProviderId(provider)) {
    const adapter = createProviderAdapter(provider, { apiKey, baseUrl });
    await adapter.ping();
    return { ok: true, detail: `Connected to ${provider} API.` };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    switch (provider) {
      case "search_tavily": {
        const base = (baseUrl || "https://api.tavily.com").replace(/\/+$/, "");
        const res = await fetch(`${base}/search`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ api_key: apiKey, query: "health check", max_results: 1 }),
          signal: controller.signal,
        });
        return {
          ok: res.ok,
          detail: res.ok ? "Connected to Tavily Search." : `Tavily returned HTTP ${res.status}.`,
        };
      }

      case "search_brave": {
        const base = (baseUrl || "https://api.search.brave.com").replace(/\/+$/, "");
        const res = await fetch(`${base}/res/v1/web/search?q=test&count=1`, {
          method: "GET",
          headers: {
            Accept: "application/json",
            "X-Subscription-Token": apiKey,
          },
          signal: controller.signal,
        });
        return {
          ok: res.ok,
          detail: res.ok
            ? "Connected to Brave Search."
            : `Brave Search returned HTTP ${res.status}.`,
        };
      }

      case "searxng": {
        if (!baseUrl) {
          return { ok: false, detail: "Base URL is required for SearXNG." };
        }
        const base = baseUrl.replace(/\/+$/, "");
        const headers: Record<string, string> = {};
        if (apiKey) {
          headers["Authorization"] = `Bearer ${apiKey}`;
        }
        const res = await fetch(`${base}/search?q=test&format=json`, {
          method: "GET",
          headers,
          signal: controller.signal,
        });
        return {
          ok: res.ok,
          detail: res.ok ? "Connected to SearXNG." : `SearXNG returned HTTP ${res.status}.`,
        };
      }
    }
  } finally {
    clearTimeout(timeout);
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi(request);
  if ("error" in auth) return auth.error;

  let body: { provider?: unknown; apiKey?: unknown; baseUrl?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!isProvider(body.provider)) {
    return NextResponse.json({ error: "Invalid provider" }, { status: 400 });
  }

  let resolvedKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
  let resolvedBaseUrl = typeof body.baseUrl === "string" ? body.baseUrl.trim() || null : null;

  if (!resolvedKey || !resolvedBaseUrl) {
    try {
      const stored = await getProviderCredential(body.provider);
      if (stored) {
        if (!resolvedKey) resolvedKey = stored.apiKey;
        if (!resolvedBaseUrl) resolvedBaseUrl = stored.baseUrl;
      }
    } catch {
      return NextResponse.json(
        { ok: false, error: "Could not decrypt stored credential." },
        { status: 500 }
      );
    }
  }

  if (!resolvedKey && body.provider !== "searxng") {
    return NextResponse.json(
      { ok: false, error: "No API key provided or saved for this provider." },
      { status: 400 }
    );
  }

  try {
    const result = await testProviderConnection(body.provider, resolvedKey, resolvedBaseUrl);
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.detail }, { status: 200 });
    }
    return NextResponse.json({ ok: true, message: result.detail });
  } catch (error) {
    const raw = error instanceof Error ? error.message : "Connection test failed.";
    return NextResponse.json(
      { ok: false, error: sanitizeErrorMessage(raw, resolvedKey) },
      { status: 200 }
    );
  }
}
