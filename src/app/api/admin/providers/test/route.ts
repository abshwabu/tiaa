import { NextRequest, NextResponse } from "next/server";
import type { Provider } from "@/lib/db/schema";
import { requireAdminApi } from "@/lib/security/admin-guard";
import { ALL_PROVIDERS, getProviderCredential } from "@/lib/settings";

export const dynamic = "force-dynamic";
// Must be a numeric literal for Next.js static segment config analysis (matches MAX_DURATION_SECONDS in src/lib/config.ts)
export const maxDuration = 60;

function isProvider(value: unknown): value is Provider {
  return typeof value === "string" && (ALL_PROVIDERS as string[]).includes(value);
}

function sanitizeErrorMessage(message: string, secret?: string): string {
  if (!secret || secret.length < 4) return message;
  return message.split(secret).join("[REDACTED]");
}

async function testProviderConnection(
  provider: Provider,
  apiKey: string,
  baseUrl: string | null
): Promise<{ ok: boolean; status: number; detail: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    switch (provider) {
      case "anthropic": {
        const base = (baseUrl || "https://api.anthropic.com").replace(/\/+$/, "");
        const res = await fetch(`${base}/v1/models`, {
          method: "GET",
          headers: {
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
          },
          signal: controller.signal,
        });
        return {
          ok: res.ok,
          status: res.status,
          detail: res.ok ? "Connected to Anthropic API." : `Anthropic returned HTTP ${res.status}.`,
        };
      }

      case "openai": {
        const base = (baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");
        const res = await fetch(`${base}/models`, {
          method: "GET",
          headers: { Authorization: `Bearer ${apiKey}` },
          signal: controller.signal,
        });
        return {
          ok: res.ok,
          status: res.status,
          detail: res.ok ? "Connected to OpenAI API." : `OpenAI returned HTTP ${res.status}.`,
        };
      }

      case "gemini": {
        const base = (baseUrl || "https://generativelanguage.googleapis.com").replace(/\/+$/, "");
        const res = await fetch(`${base}/v1beta/models`, {
          method: "GET",
          headers: { "x-goog-api-key": apiKey },
          signal: controller.signal,
        });
        return {
          ok: res.ok,
          status: res.status,
          detail: res.ok ? "Connected to Gemini API." : `Gemini returned HTTP ${res.status}.`,
        };
      }

      case "deepseek": {
        const base = (baseUrl || "https://api.deepseek.com/v1").replace(/\/+$/, "");
        const res = await fetch(`${base}/models`, {
          method: "GET",
          headers: { Authorization: `Bearer ${apiKey}` },
          signal: controller.signal,
        });
        return {
          ok: res.ok,
          status: res.status,
          detail: res.ok ? "Connected to DeepSeek API." : `DeepSeek returned HTTP ${res.status}.`,
        };
      }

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
          status: res.status,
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
          status: res.status,
          detail: res.ok
            ? "Connected to Brave Search."
            : `Brave Search returned HTTP ${res.status}.`,
        };
      }

      case "searxng": {
        if (!baseUrl) {
          return { ok: false, status: 400, detail: "Base URL is required for SearXNG." };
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
          status: res.status,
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
