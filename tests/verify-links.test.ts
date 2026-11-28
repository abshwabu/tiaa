import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FoundApp } from "../src/lib/ai/findApps";
import {
  classifyDownloadChannel,
  isBlockedIp,
  verifyAppsLinks,
  verifySingleLink,
  type VerifyLinksDeps,
} from "../src/lib/security/verifyLinks";

function makeDeps(overrides: Partial<VerifyLinksDeps> = {}): VerifyLinksDeps {
  return {
    resolveDns: async () => ["93.184.216.34"],
    fetchImpl: (async () => new Response(null, { status: 200 })) as typeof fetch,
    now: () => new Date("2026-11-28T10:00:00.000Z"),
    ...overrides,
  };
}

describe("isBlockedIp", () => {
  it("blocks private, loopback, link-local, metadata, and IPv6 ULA ranges", () => {
    const blocked = [
      "10.0.0.1",
      "172.16.0.1",
      "172.31.255.254",
      "192.168.1.1",
      "127.0.0.1",
      "169.254.169.254",
      "0.0.0.0",
      "::1",
      "fc00::1",
      "fd12:3456:789a::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
    ];

    for (const ip of blocked) {
      assert.equal(isBlockedIp(ip), true, `Expected ${ip} to be blocked`);
    }

    const allowed = ["93.184.216.34", "1.1.1.1", "8.8.8.8", "172.32.0.1", "2606:4700:4700::1111"];
    for (const ip of allowed) {
      assert.equal(isBlockedIp(ip), false, `Expected ${ip} to be allowed`);
    }
  });
});

describe("verifySingleLink SSRF protection", () => {
  it("blocks non-https URLs, credentials in URLs, and URL shorteners", async () => {
    let fetchCalled = false;
    const deps = makeDeps({
      fetchImpl: (async () => {
        fetchCalled = true;
        return new Response(null, { status: 200 });
      }) as typeof fetch,
    });

    const httpRes = await verifySingleLink("http://example.com/app.apk", {}, deps);
    assert.equal(httpRes.keep, false);

    const credRes = await verifySingleLink("https://user:pass@example.com/app", {}, deps);
    assert.equal(credRes.keep, false);

    const shortenerRes = await verifySingleLink("https://bit.ly/3abc123", {}, deps);
    assert.equal(shortenerRes.keep, false);

    assert.equal(fetchCalled, false);
  });

  it("blocks domains that resolve to private/metadata IPs before connecting", async () => {
    let fetchCalled = false;
    const deps = makeDeps({
      resolveDns: async () => ["169.254.169.254"],
      fetchImpl: (async () => {
        fetchCalled = true;
        return new Response(null, { status: 200 });
      }) as typeof fetch,
    });

    const res = await verifySingleLink("https://evil.example.com/latest", {}, deps);
    assert.equal(res.keep, false);
    assert.equal(fetchCalled, false);
  });

  it("blocks redirects to private IPs and enforces max 3 redirects", async () => {
    const deps = makeDeps({
      resolveDns: async (host) => {
        if (host === "internal.local") return ["10.0.0.5"];
        return ["93.184.216.34"];
      },
      fetchImpl: (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "https://public.example.com/start") {
          return new Response(null, {
            status: 302,
            headers: { location: "https://internal.local/admin" },
          });
        }
        throw new Error(`Should not have fetched ${url}`);
      }) as typeof fetch,
    });

    const blockedRedirect = await verifySingleLink("https://public.example.com/start", {}, deps);
    assert.equal(blockedRedirect.keep, false);

    let hops = 0;
    const tooManyDeps = makeDeps({
      fetchImpl: (async () => {
        hops++;
        return new Response(null, {
          status: 302,
          headers: { location: `https://public.example.com/hop/${hops}` },
        });
      }) as typeof fetch,
    });

    const tooManyRes = await verifySingleLink("https://public.example.com/hop/0", {}, tooManyDeps);
    assert.equal(tooManyRes.keep, false);
    assert.equal(hops, 4); // initial + 3 redirects max, 4th redirect is rejected
  });

  it("falls back to GET with 64KB cap on 405, drops 404/410, and keeps 403/429 unverified", async () => {
    const methods: string[] = [];
    const fixedNow = new Date("2026-11-28T10:00:00.000Z");

    const head405Deps = makeDeps({
      now: () => fixedNow,
      fetchImpl: (async (_input: RequestInfo | URL, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        methods.push(method);
        assert.equal(init?.credentials, "omit");
        assert.equal(init?.redirect, "manual");
        if (method === "HEAD") {
          return new Response(null, { status: 405 });
        }
        return new Response("ok", { status: 200 });
      }) as typeof fetch,
    });

    const okRes = await verifySingleLink("https://example.com/download", {}, head405Deps);
    assert.deepEqual(methods, ["HEAD", "GET"]);
    assert.equal(okRes.keep, true);
    assert.deepEqual(okRes.verifiedAt, fixedNow);

    const dead404 = await verifySingleLink(
      "https://example.com/missing",
      {},
      makeDeps({ fetchImpl: (async () => new Response(null, { status: 404 })) as typeof fetch })
    );
    assert.equal(dead404.keep, false);

    const gone410 = await verifySingleLink(
      "https://example.com/gone",
      {},
      makeDeps({ fetchImpl: (async () => new Response(null, { status: 410 })) as typeof fetch })
    );
    assert.equal(gone410.keep, false);

    const blocked403 = await verifySingleLink(
      "https://example.com/protected",
      {},
      makeDeps({ fetchImpl: (async () => new Response(null, { status: 403 })) as typeof fetch })
    );
    assert.equal(blocked403.keep, true);
    assert.equal(blocked403.verifiedAt, null);

    const rate429 = await verifySingleLink(
      "https://example.com/limited",
      {},
      makeDeps({ fetchImpl: (async () => new Response(null, { status: 429 })) as typeof fetch })
    );
    assert.equal(rate429.keep, true);
    assert.equal(rate429.verifiedAt, null);
  });
});

describe("classifyDownloadChannel", () => {
  it("classifies store, F-Droid, GitHub releases, and official sites", () => {
    assert.equal(
      classifyDownloadChannel("https://play.google.com/store/apps/details?id=org.readest"),
      "play_store"
    );
    assert.equal(
      classifyDownloadChannel("https://apps.apple.com/us/app/readest/id123456"),
      "app_store"
    );
    assert.equal(
      classifyDownloadChannel("https://f-droid.org/packages/org.koreader.launcher/"),
      "f_droid"
    );
    assert.equal(
      classifyDownloadChannel("https://github.com/readest/readest/releases/latest"),
      "github_releases"
    );
    assert.equal(classifyDownloadChannel("https://readest.com/download"), "official_site");
  });
});

describe("verifyAppsLinks", () => {
  it("drops dead links/apps, sets verifiedAt, classifies channels, and marks hasSideloadLinks", async () => {
    const fixedNow = new Date("2026-11-28T10:00:00.000Z");
    const apps: FoundApp[] = [
      {
        name: "KOReader",
        summary: "Document viewer for e-ink and Android.",
        differentiator: "Extensive plugin and custom format support.",
        appType: "android",
        pricing: "free",
        downloads: [
          {
            label: "F-Droid",
            url: "https://f-droid.org/packages/org.koreader.launcher/",
            channel: "official_site",
            requiresSideload: false,
          },
          {
            label: "Dead Mirror",
            url: "https://dead.example.com/app.apk",
            channel: "third_party",
            requiresSideload: true,
          },
        ],
        sourceUrls: ["https://koreader.rocks"],
      },
      {
        name: "DeadApp",
        summary: "Only dead links.",
        differentiator: "Should be dropped.",
        appType: "desktop",
        pricing: "free",
        downloads: [
          {
            label: "Gone",
            url: "https://dead.example.com/gone",
            channel: "official_site",
            requiresSideload: false,
          },
        ],
        sourceUrls: [],
      },
    ];

    const deps = makeDeps({
      now: () => fixedNow,
      resolveDns: async (host) => {
        if (host === "dead.example.com") throw new Error("ENOTFOUND");
        return ["93.184.216.34"];
      },
      fetchImpl: (async () => new Response(null, { status: 200 })) as typeof fetch,
    });

    const verified = await verifyAppsLinks(apps, undefined, deps);
    assert.equal(verified.length, 1);
    assert.equal(verified[0]?.name, "KOReader");
    assert.equal(verified[0]?.downloads.length, 1);
    assert.equal(verified[0]?.downloads[0]?.channel, "f_droid");
    assert.equal(verified[0]?.downloads[0]?.requiresSideload, true);
    assert.deepEqual(verified[0]?.downloads[0]?.verifiedAt, fixedNow);
    assert.equal(verified[0]?.hasSideloadLinks, true);
  });
});
