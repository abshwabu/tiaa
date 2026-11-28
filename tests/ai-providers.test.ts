import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { createAnthropicAdapter } from "../src/lib/ai/providers/anthropic";
import { createDeepSeekAdapter } from "../src/lib/ai/providers/deepseek";
import { createGeminiAdapter } from "../src/lib/ai/providers/gemini";
import { createOpenAIAdapter } from "../src/lib/ai/providers/openai";
import { AIError } from "../src/lib/ai/providers/types";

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

describe("Anthropic adapter", () => {
  it("sends web_search_20250305 when useNativeSearch is true and joins text blocks", async () => {
    let capturedUrl = "";
    let capturedBody: Record<string, unknown> = {};

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return jsonResponse({
        model: "claude-test",
        content: [
          { type: "tool_use", text: "ignored" },
          { type: "text", text: '{"apps":' },
          { type: "text", text: "[]}" },
        ],
        usage: { input_tokens: 120, output_tokens: 45 },
      });
    }) as typeof fetch;

    const provider = createAnthropicAdapter({ apiKey: "sk-ant-test", model: "claude-test" });
    assert.equal(provider.supportsNativeSearch, true);

    const res = await provider.complete({
      system: "Return JSON",
      user: "Find notes apps",
      useNativeSearch: true,
    });

    assert.equal(capturedUrl, "https://api.anthropic.com/v1/messages");
    assert.deepEqual(capturedBody.tools, [{ type: "web_search_20250305", name: "web_search" }]);
    assert.equal(res.text, '{"apps":\n[]}');
    assert.equal(res.tokensIn, 120);
    assert.equal(res.tokensOut, 45);
    assert.equal(res.model, "claude-test");
  });

  it("pings /v1/models", async () => {
    let capturedUrl = "";
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return jsonResponse({ data: [] });
    }) as typeof fetch;

    const provider = createAnthropicAdapter({ apiKey: "sk-ant-test" });
    await provider.ping();
    assert.equal(capturedUrl, "https://api.anthropic.com/v1/models");
  });
});

describe("OpenAI adapter", () => {
  it("uses Responses API with web_search tool when useNativeSearch is true", async () => {
    let capturedUrl = "";
    let capturedBody: Record<string, unknown> = {};

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return jsonResponse({
        model: "gpt-test",
        output: [
          {
            type: "message",
            content: [{ type: "output_text", text: '{"apps":["Obsidian"]}' }],
          },
        ],
        usage: { input_tokens: 80, output_tokens: 20 },
      });
    }) as typeof fetch;

    const provider = createOpenAIAdapter({ apiKey: "sk-openai-test", model: "gpt-test" });
    assert.equal(provider.supportsNativeSearch, true);

    const res = await provider.complete({
      system: "Return JSON",
      user: "Find markdown apps",
      useNativeSearch: true,
    });

    assert.equal(capturedUrl, "https://api.openai.com/v1/responses");
    assert.deepEqual(capturedBody.tools, [{ type: "web_search" }]);
    assert.equal(res.text, '{"apps":["Obsidian"]}');
    assert.equal(res.tokensIn, 80);
    assert.equal(res.tokensOut, 20);
  });
});

describe("Gemini adapter", () => {
  it("uses generateContent with google_search grounding", async () => {
    let capturedUrl = "";
    let capturedBody: Record<string, unknown> = {};

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return jsonResponse({
        modelVersion: "gemini-test",
        candidates: [
          {
            content: {
              parts: [{ text: '{"apps":["Joplin"]}' }],
            },
          },
        ],
        usageMetadata: { promptTokenCount: 55, candidatesTokenCount: 15 },
      });
    }) as typeof fetch;

    const provider = createGeminiAdapter({ apiKey: "gem-key-test", model: "gemini-test" });
    assert.equal(provider.supportsNativeSearch, true);

    const res = await provider.complete({
      system: "Return JSON",
      user: "Find encrypted notes",
      useNativeSearch: true,
    });

    assert.equal(
      capturedUrl,
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent"
    );
    assert.deepEqual(capturedBody.tools, [{ google_search: {} }]);
    assert.equal(res.text, '{"apps":["Joplin"]}');
    assert.equal(res.tokensIn, 55);
    assert.equal(res.tokensOut, 15);
  });
});

describe("DeepSeek adapter", () => {
  it("uses configurable baseUrl and has supportsNativeSearch = false", async () => {
    let capturedUrl = "";

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return jsonResponse({
        model: "deepseek-chat",
        choices: [{ message: { content: '{"apps":["Logseq"]}' } }],
        usage: { prompt_tokens: 40, completion_tokens: 12 },
      });
    }) as typeof fetch;

    const provider = createDeepSeekAdapter({
      apiKey: "ds-key-test",
      model: "deepseek-chat",
      baseUrl: "https://custom-deepseek.example/v1/",
    });
    assert.equal(provider.supportsNativeSearch, false);

    const res = await provider.complete({
      system: "Return JSON",
      user: "Find outliner apps",
      useNativeSearch: true,
    });

    assert.equal(capturedUrl, "https://custom-deepseek.example/v1/chat/completions");
    assert.equal(res.text, '{"apps":["Logseq"]}');
    assert.equal(res.tokensIn, 40);
    assert.equal(res.tokensOut, 12);
  });
});

describe("Error normalization & retry", () => {
  it("retries once on 429 rate_limit and succeeds on second attempt", async () => {
    let attempts = 0;
    globalThis.fetch = (async () => {
      attempts += 1;
      if (attempts === 1) {
        return new Response("Rate limit", { status: 429 });
      }
      return jsonResponse({
        model: "gpt-test",
        output_text: '{"ok":true}',
      });
    }) as typeof fetch;

    const provider = createOpenAIAdapter({ apiKey: "sk-test-key", model: "gpt-test" });
    const res = await provider.complete({ system: "sys", user: "usr" });
    assert.equal(attempts, 2);
    assert.equal(res.text, '{"ok":true}');
  });

  it("does not retry on 401 auth error and redacts API key", async () => {
    let attempts = 0;
    const secret = "sk-very-secret-12345";
    globalThis.fetch = (async () => {
      attempts += 1;
      return new Response(`Invalid key ${secret}`, { status: 401 });
    }) as typeof fetch;

    const provider = createOpenAIAdapter({ apiKey: secret, model: "gpt-test" });
    await assert.rejects(
      () => provider.complete({ system: "sys", user: "usr" }),
      (err: unknown) => {
        assert.ok(err instanceof AIError);
        assert.equal(err.code, "auth");
        assert.equal(err.provider, "openai");
        assert.equal(err.retryable, false);
        assert.equal(err.message.includes(secret), false);
        return true;
      }
    );
    assert.equal(attempts, 1);
  });

  it("normalizes invalid JSON as invalid_response", async () => {
    globalThis.fetch = (async () => new Response("not-json", { status: 200 })) as typeof fetch;

    const provider = createDeepSeekAdapter({ apiKey: "ds-secret", model: "deepseek-chat" });
    await assert.rejects(
      () => provider.complete({ system: "sys", user: "usr" }),
      (err: unknown) => {
        assert.ok(err instanceof AIError);
        assert.equal(err.code, "invalid_response");
        assert.equal(err.retryable, false);
        return true;
      }
    );
  });
});
