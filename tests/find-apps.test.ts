import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findApps } from "../src/lib/ai/findApps";
import { AIError, type AIProvider, type CompleteOptions, type CompleteResult } from "../src/lib/ai/providers/types";
import type { SearchProvider } from "../src/lib/search";

function makeSampleAppsJson(extraApps: unknown[] = []): string {
  return JSON.stringify({
    apps: [
      {
        name: "Readest",
        summary: "Modern open-source ebook reader with built-in AI translation and summarization.",
        differentiator: "Supports parallel reading and cross-device sync across desktop and mobile.",
        appType: "cross_platform",
        pricing: "free",
        downloads: [
          {
            label: "GitHub Releases",
            url: "https://github.com/readest/readest/releases?utm_source=test",
            channel: "github_releases",
            requiresSideload: true,
          },
          {
            label: "Official Website",
            url: "https://readest.com",
            channel: "official_site",
            requiresSideload: false,
          },
        ],
        sourceUrls: ["https://readest.com"],
      },
      {
        name: "WebReader AI",
        summary: "Browser-based PDF and EPUB reader with AI Q&A.",
        differentiator: "Runs entirely in the browser with no installation required.",
        appType: "web",
        pricing: "freemium",
        downloads: [
          {
            label: "Open Web App",
            url: "https://webreader.example.com",
            channel: "web_app",
            requiresSideload: false,
          },
        ],
        sourceUrls: ["https://webreader.example.com"],
      },
      ...extraApps,
    ],
  });
}

function createMockProvider(
  id: AIProvider["id"],
  supportsNativeSearch: boolean,
  handler: (opts: CompleteOptions, callIndex: number) => Promise<CompleteResult>
): AIProvider {
  let calls = 0;
  return {
    id,
    supportsNativeSearch,
    async complete(opts: CompleteOptions) {
      return handler(opts, calls++);
    },
    async ping() {},
  };
}

describe("findApps", () => {
  it("uses single complete() with useNativeSearch=true in native mode and filters web apps when includeWebApps=false", async () => {
    const capturedCalls: CompleteOptions[] = [];
    const provider = createMockProvider("openai", true, async (opts) => {
      capturedCalls.push(opts);
      return {
        model: "gpt-4.1",
        text: makeSampleAppsJson([
          {
            name: "NoLinkApp",
            summary: "App with no valid download links.",
            differentiator: "Should be dropped by safety net.",
            appType: "android",
            pricing: "free",
            downloads: [
              {
                label: "Broken",
                url: "javascript:alert(1)",
                channel: "third_party",
                requiresSideload: true,
              },
            ],
            sourceUrls: [],
          },
        ]),
      };
    });

    const result = await findApps(
      { query: "an app to read books with AI support", includeWebApps: false },
      {
        getActiveProviders: async () => [provider],
        resolveSearchStrategy: async () => ({ mode: "native" }),
        verifyLinks: async (apps) => apps,
      }
    );

    assert.equal(capturedCalls.length, 1);
    assert.equal(capturedCalls[0]?.useNativeSearch, true);
    assert.ok(capturedCalls[0]?.system.includes("F-Droid"));
    assert.ok(capturedCalls[0]?.system.includes("requiresSideload"));
    assert.equal(result.providerUsed, "openai");
    assert.equal(result.modelUsed, "gpt-4.1");
    assert.equal(result.apps.length, 1);
    assert.equal(result.apps[0]?.name, "Readest");
    // Tracking param stripped from download URL
    assert.equal(result.apps[0]?.downloads[0]?.url, "https://github.com/readest/readest/releases");
  });

  it("keeps web apps when includeWebApps=true", async () => {
    const provider = createMockProvider("anthropic", true, async () => ({
      model: "claude-sonnet",
      text: makeSampleAppsJson(),
    }));

    const result = await findApps(
      { query: "AI book reader", includeWebApps: true },
      {
        getActiveProviders: async () => [provider],
        resolveSearchStrategy: async () => ({ mode: "native" }),
        verifyLinks: async (apps) => apps,
      }
    );

    assert.equal(result.apps.length, 2);
    assert.equal(result.apps[1]?.appType, "web");
  });

  it("runs two-step external search flow (query gen -> SearchProvider -> grounded complete)", async () => {
    const aiCalls: CompleteOptions[] = [];
    const searchQueries: string[] = [];

    const provider = createMockProvider("deepseek", false, async (opts, idx) => {
      aiCalls.push(opts);
      if (idx === 0) {
        return {
          model: "deepseek-chat",
          text: '```json\n{"queries": ["AI ebook reader android github", "open source AI book reader app"]}\n```',
        };
      }
      return {
        model: "deepseek-chat",
        text: makeSampleAppsJson(),
      };
    });

    const searchProvider: SearchProvider = {
      id: "tavily",
      async search(query: string) {
        searchQueries.push(query);
        return [
          {
            title: "Readest on GitHub",
            url: "https://github.com/readest/readest/releases",
            snippet: "Open-source AI ebook reader",
          },
        ];
      },
    };

    const result = await findApps(
      { query: "an app to read books with AI support", includeWebApps: false },
      {
        getActiveProviders: async () => [provider],
        resolveSearchStrategy: async () => ({ mode: "external", provider: searchProvider }),
        verifyLinks: async (apps) => apps,
      }
    );

    assert.equal(aiCalls.length, 2);
    assert.equal(aiCalls[0]?.useNativeSearch, false);
    assert.equal(aiCalls[1]?.useNativeSearch, false);
    assert.deepEqual(searchQueries, [
      "AI ebook reader android github",
      "open source AI book reader app",
    ]);
    assert.ok(aiCalls[1]?.user.includes("https://github.com/readest/readest/releases"));
    assert.ok(aiCalls[1]?.system.includes("Use ONLY the search results provided"));
    assert.equal(result.providerUsed, "deepseek");
    assert.equal(result.modelUsed, "deepseek-chat");
    assert.equal(result.apps.length, 1);
  });

  it("strips prose/code fences and retries once with a repair prompt on invalid JSON", async () => {
    const aiCalls: CompleteOptions[] = [];
    const provider = createMockProvider("gemini", true, async (opts, idx) => {
      aiCalls.push(opts);
      if (idx === 0) {
        return {
          model: "gemini-2.5-flash",
          text: "Here are the apps:\n```json\n{ invalid json }\n```",
        };
      }
      return {
        model: "gemini-2.5-flash",
        text: `Sure, here is the fixed JSON:\n\`\`\`json\n${makeSampleAppsJson()}\n\`\`\`\nHope that helps!`,
      };
    });

    const result = await findApps(
      { query: "AI book reader", includeWebApps: false },
      {
        getActiveProviders: async () => [provider],
        resolveSearchStrategy: async () => ({ mode: "native" }),
        verifyLinks: async (apps) => apps,
      }
    );

    assert.equal(aiCalls.length, 2);
    assert.equal(aiCalls[1]?.useNativeSearch, false);
    assert.ok(aiCalls[1]?.user.includes("Fix your JSON"));
    assert.equal(result.apps.length, 1);
    assert.equal(result.apps[0]?.name, "Readest");
  });

  it("falls back to next provider on auth, rate_limit, timeout, and upstream errors", async () => {
    const failingCodes = ["auth", "rate_limit", "timeout", "upstream"] as const;

    for (const code of failingCodes) {
      const firstProvider = createMockProvider("anthropic", true, async () => {
        throw new AIError({
          code,
          provider: "anthropic",
          retryable: code !== "auth",
          message: `Simulated ${code} failure`,
        });
      });

      const secondProvider = createMockProvider("openai", true, async () => ({
        model: "gpt-4.1-mini",
        text: makeSampleAppsJson(),
      }));

      const result = await findApps(
        { query: "AI book reader", includeWebApps: false },
        {
          getActiveProviders: async () => [firstProvider, secondProvider],
          resolveSearchStrategy: async () => ({ mode: "native" }),
          verifyLinks: async (apps) => apps,
        }
      );

      assert.equal(result.providerUsed, "openai");
      assert.equal(result.modelUsed, "gpt-4.1-mini");
      assert.equal(result.apps.length, 1);
    }
  });
});
