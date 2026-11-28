import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NextRequest } from "next/server";
import {
  handleSearchPost,
  normalizeSearchQuery,
  parseSearchInput,
  type SearchHandlerDeps,
} from "../src/app/api/search/handler";
import type { FoundApp } from "../src/lib/ai/findApps";
import {
  createMemoryKVStore,
  createRedisKVStore,
  createUpstashKVStore,
  rateLimit,
  type RedisClientLike,
} from "../src/lib/cache";
import { getClientIp } from "../src/lib/security/rate-limit";

function makeRequest(body: unknown, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest("http://localhost:3000/api/search", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function makeSampleApp(name = "KOReader"): FoundApp {
  return {
    name,
    summary: "Open-source document viewer with AI plugin support.",
    differentiator: "Highly customizable reader for e-ink and Android.",
    appType: "android",
    pricing: "free",
    downloads: [
      {
        label: "F-Droid",
        url: "https://f-droid.org/packages/org.koreader.launcher/",
        channel: "f_droid",
        requiresSideload: true,
        verifiedAt: new Date("2026-11-28T10:00:00.000Z"),
      },
    ],
    sourceUrls: ["https://koreader.rocks"],
    hasSideloadLinks: true,
  };
}

function makeSearchDeps(overrides: Partial<SearchHandlerDeps> = {}): SearchHandlerDeps {
  const store = createMemoryKVStore();
  return {
    getIp: getClientIp,
    getKvStore: () => store,
    getSettings: async () => ({
      activeProvider: "openai",
      fallbackOrder: ["openai"],
      modelByProvider: {},
      searchMode: "native",
      cacheTtlDays: 7,
      dailyAiCallCap: 500,
      defaultIncludeWebApps: false,
    }),
    getTodayAiCallCount: async () => 0,
    findCachedSearch: async () => null,
    runFindApps: async () => ({
      apps: [makeSampleApp()],
      providerUsed: "openai",
      modelUsed: "gpt-4.1",
    }),
    saveSearchResults: async ({ apps }) => ({
      searchId: "11111111-1111-4111-8111-111111111111",
      apps: apps.map((app, i) => ({
        ...app,
        resultId: `22222222-2222-4222-8222-22222222222${i}`,
      })),
    }),
    ...overrides,
  };
}

describe("KVStore drivers and rateLimit", () => {
  it("enforces rate limits with memory driver", async () => {
    const store = createMemoryKVStore();
    const r1 = await rateLimit("rl:test", 2, 60, store);
    const r2 = await rateLimit("rl:test", 2, 60, store);
    const r3 = await rateLimit("rl:test", 2, 60, store);

    assert.equal(r1.allowed, true);
    assert.equal(r1.remaining, 1);
    assert.equal(r2.allowed, true);
    assert.equal(r2.remaining, 0);
    assert.equal(r3.allowed, false);
    assert.equal(r3.remaining, 0);
  });

  it("supports get/set/incr and rateLimit with upstash driver", async () => {
    const counts = new Map<string, number>();
    const values = new Map<string, string>();
    const calls: string[] = [];

    const upstash = createUpstashKVStore({
      url: "https://us1-test.upstash.io",
      token: "upstash-secret",
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push(url);
        const body = JSON.parse(String(init?.body)) as unknown;

        if (url.endsWith("/pipeline")) {
          const cmds = body as Array<[string, string, ...unknown[]]>;
          const key = cmds[0]![1];
          const next = (counts.get(key) ?? 0) + 1;
          counts.set(key, next);
          return new Response(JSON.stringify([{ result: next }, { result: 1 }]), {
            status: 200,
          });
        }

        const cmd = body as [string, string, ...unknown[]];
        if (cmd[0] === "SET") {
          values.set(cmd[1], String(cmd[2]));
          return new Response(JSON.stringify({ result: "OK" }), { status: 200 });
        }
        if (cmd[0] === "GET") {
          return new Response(JSON.stringify({ result: values.get(cmd[1]) ?? null }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ result: null }), { status: 200 });
      }) as typeof fetch,
    });

    await upstash.set("k1", "v1", 30);
    assert.equal(await upstash.get("k1"), "v1");

    const r1 = await rateLimit("ip:1", 2, 60, upstash);
    const r2 = await rateLimit("ip:1", 2, 60, upstash);
    const r3 = await rateLimit("ip:1", 2, 60, upstash);

    assert.equal(r1.allowed, true);
    assert.equal(r2.allowed, true);
    assert.equal(r3.allowed, false);
    assert.ok(calls.some((c) => c.endsWith("/pipeline")));
  });

  it("supports get/set/incr and rateLimit with redis driver", async () => {
    const counts = new Map<string, number>();
    const values = new Map<string, string>();
    const expired: Array<[string, number]> = [];

    const mockClient: RedisClientLike = {
      async get(key) {
        return values.get(key) ?? null;
      },
      async set(key, value) {
        values.set(key, value);
        return "OK";
      },
      async incr(key) {
        const next = (counts.get(key) ?? 0) + 1;
        counts.set(key, next);
        return next;
      },
      async expire(key, seconds) {
        expired.push([key, seconds]);
        return 1;
      },
    };

    const redis = createRedisKVStore("redis://localhost:6379", mockClient);
    await redis.set("foo", "bar", 120);
    assert.equal(await redis.get("foo"), "bar");

    const r1 = await rateLimit("ip:2", 1, 60, redis);
    const r2 = await rateLimit("ip:2", 1, 60, redis);

    assert.equal(r1.allowed, true);
    assert.equal(r2.allowed, false);
    assert.deepEqual(expired, [["ip:2", 60]]);
  });
});

describe("Search API handler", () => {
  it("normalizes queries and validates input", () => {
    assert.equal(normalizeSearchQuery("  Read   Books  WITH ai "), "read books with ai");
    assert.equal(parseSearchInput({ query: "ab", includeWebApps: false }).ok, false);
    assert.equal(parseSearchInput({ query: "valid query", includeWebApps: "no" }).ok, false);
    assert.equal(parseSearchInput({ query: "valid query", includeWebApps: true }).ok, true);
  });

  it("extracts first IP from x-forwarded-for", () => {
    const req = makeRequest(
      { query: "book reader", includeWebApps: false },
      { "x-forwarded-for": "203.0.113.9, 10.0.0.1" }
    );
    assert.equal(getClientIp(req), "203.0.113.9");
  });

  it("returns cached results via SSE without calling AI", async () => {
    let aiCalled = false;
    const deps = makeSearchDeps({
      findCachedSearch: async (normalizedQuery, includeWebApps) => {
        assert.equal(normalizedQuery, "read books with ai");
        assert.equal(includeWebApps, false);
        return {
          searchId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          apps: [
            {
              ...makeSampleApp("CachedReader"),
              resultId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            },
          ],
        };
      },
      runFindApps: async () => {
        aiCalled = true;
        throw new Error("Should not be called on cache hit");
      },
    });

    const res = await handleSearchPost(
      makeRequest({ query: "  Read  Books with AI ", includeWebApps: false }),
      deps
    );

    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal(res.headers.get("X-Accel-Buffering"), "no");
    assert.equal(aiCalled, false);

    const text = await res.text();
    assert.ok(text.includes("event: app\n"));
    assert.ok(text.includes("CachedReader"));
    assert.ok(text.includes("event: done\n"));
    assert.ok(text.includes('"cached":true'));
  });

  it("runs findApps on cache miss, saves results, and streams SSE", async () => {
    let savedCalled = false;
    const deps = makeSearchDeps({
      saveSearchResults: async (params) => {
        savedCalled = true;
        assert.equal(params.normalizedQuery, "read books with ai");
        return {
          searchId: "11111111-1111-4111-8111-111111111111",
          apps: params.apps.map((a, i) => ({
            ...a,
            resultId: `22222222-2222-4222-8222-22222222222${i}`,
          })),
        };
      },
    });

    const res = await handleSearchPost(
      makeRequest({ query: "Read books with AI", includeWebApps: false }),
      deps
    );

    assert.equal(res.status, 200);
    const text = await res.text();
    assert.equal(savedCalled, true);
    assert.ok(text.includes("event: app\n"));
    assert.ok(text.includes("KOReader"));
    assert.ok(text.includes("event: done\n"));
    assert.ok(text.includes('"cached":false'));
  });

  it("enforces 5/min per-IP rate limit and global dailyAiCallCap", async () => {
    const deps = makeSearchDeps();
    for (let i = 0; i < 5; i++) {
      const okRes = await handleSearchPost(
        makeRequest({ query: `query number ${i}`, includeWebApps: false }),
        deps
      );
      assert.equal(okRes.status, 200);
    }

    const limitedRes = await handleSearchPost(
      makeRequest({ query: "sixth query", includeWebApps: false }),
      deps
    );
    assert.equal(limitedRes.status, 429);

    const cappedDeps = makeSearchDeps({
      getTodayAiCallCount: async () => 500,
    });
    const cappedRes = await handleSearchPost(
      makeRequest({ query: "uncached query", includeWebApps: false }),
      cappedDeps
    );
    assert.equal(cappedRes.status, 429);
  });

  it("never leaks raw provider errors to the client", async () => {
    const deps = makeSearchDeps({
      runFindApps: async () => {
        throw new Error("OpenAI sk-secret-key upstream failure");
      },
    });

    const res = await handleSearchPost(
      makeRequest({ query: "read books with ai", includeWebApps: false }),
      deps
    );
    const text = await res.text();
    assert.ok(text.includes("event: error\n"));
    assert.equal(text.includes("sk-secret-key"), false);
    assert.equal(text.includes("OpenAI"), false);
  });
});
