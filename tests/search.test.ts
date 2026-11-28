import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  createBraveAdapter,
  createSearXNGAdapter,
  createTavilyAdapter,
  resolveSearchStrategy,
} from "../src/lib/search";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Tavily adapter", () => {
  it("strips tracking params, dedupes URLs, and caps at 8 results", async () => {
    let capturedUrl = "";
    let capturedBody: Record<string, unknown> = {};

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      const items = [
        {
          title: "App 1",
          url: "https://example.com/app1?utm_source=x&fbclid=123&ref=keep",
          content: "First",
        },
        {
          title: "App 1 Duplicate",
          url: "https://example.com/app1?ref=keep&gclid=456",
          content: "Duplicate",
        },
        ...Array.from({ length: 10 }, (_, i) => ({
          title: `App ${i + 2}`,
          url: `https://example.com/app${i + 2}`,
          content: `Desc ${i + 2}`,
        })),
      ];
      return jsonResponse({ results: items });
    }) as typeof fetch;

    const tavily = createTavilyAdapter({ apiKey: "tvly-secret" });
    const results = await tavily.search("markdown notes", { limit: 20 });

    assert.equal(capturedUrl, "https://api.tavily.com/search");
    assert.equal(capturedBody.max_results, 8);
    assert.equal(results.length, 8);
    assert.equal(results[0]?.url, "https://example.com/app1?ref=keep");
    assert.equal(results[1]?.url, "https://example.com/app2");
  });
});

describe("Brave adapter", () => {
  it("queries Brave Search API with subscription token", async () => {
    let capturedUrl = "";
    let capturedToken = "";

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      const headers = init?.headers as Record<string, string>;
      capturedToken = headers["X-Subscription-Token"] ?? "";
      return jsonResponse({
        web: {
          results: [
            {
              title: "Signal",
              url: "https://signal.org/?utm_medium=cpc",
              description: "Private messenger",
            },
          ],
        },
      });
    }) as typeof fetch;

    const brave = createBraveAdapter({ apiKey: "brave-secret" });
    const results = await brave.search("encrypted chat", { limit: 5 });

    assert.equal(capturedToken, "brave-secret");
    assert.ok(capturedUrl.startsWith("https://api.search.brave.com/res/v1/web/search?"));
    assert.equal(results.length, 1);
    assert.equal(results[0]?.url, "https://signal.org/");
    assert.equal(results[0]?.snippet, "Private messenger");
  });
});

describe("SearXNG adapter", () => {
  it("queries configured base_url with format=json and strips tracking params", async () => {
    let capturedUrl = "";

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return jsonResponse({
        results: [
          {
            title: "Organic Maps",
            url: "https://organicmaps.app/?utm_campaign=test",
            content: "Offline maps",
          },
        ],
      });
    }) as typeof fetch;

    const searxng = createSearXNGAdapter({ baseUrl: "https://search.myvps.org/" });
    const results = await searxng.search("offline maps");

    assert.equal(capturedUrl, "https://search.myvps.org/search?q=offline+maps&format=json");
    assert.equal(results[0]?.url, "https://organicmaps.app/");
  });

  it("throws if baseUrl is missing", () => {
    assert.throws(() => createSearXNGAdapter({}), /base_url is required/i);
  });
});

describe("resolveSearchStrategy", () => {
  it("returns native when searchMode is native and AI provider supports native search", async () => {
    const strategy = await resolveSearchStrategy(
      { id: "openai", supportsNativeSearch: true },
      {
        getSearchMode: async () => "native",
        getExternalProvider: async () => null,
      }
    );
    assert.deepEqual(strategy, { mode: "native" });
  });

  it("falls back to first configured external provider when AI provider lacks native search", async () => {
    const fakeBrave = {
      id: "brave" as const,
      search: async () => [],
    };
    const strategy = await resolveSearchStrategy(
      { id: "deepseek", supportsNativeSearch: false },
      {
        getSearchMode: async () => "native",
        getExternalProvider: async (id) => (id === "brave" ? fakeBrave : null),
      }
    );
    assert.equal(strategy.mode, "external");
    if (strategy.mode === "external") {
      assert.equal(strategy.provider.id, "brave");
    }
  });

  it("throws clear admin-facing error when no external provider is configured", async () => {
    await assert.rejects(
      () =>
        resolveSearchStrategy(
          { id: "deepseek", supportsNativeSearch: false },
          {
            getSearchMode: async () => "native",
            getExternalProvider: async () => null,
          }
        ),
      /Configure Tavily, Brave or SearXNG in Settings\./
    );
  });

  it("uses explicitly selected external searchMode", async () => {
    const fakeTavily = {
      id: "tavily" as const,
      search: async () => [],
    };
    const strategy = await resolveSearchStrategy(
      { id: "anthropic", supportsNativeSearch: true },
      {
        getSearchMode: async () => "tavily",
        getExternalProvider: async (id) => (id === "tavily" ? fakeTavily : null),
      }
    );
    assert.equal(strategy.mode, "external");
    if (strategy.mode === "external") {
      assert.equal(strategy.provider.id, "tavily");
    }
  });
});
