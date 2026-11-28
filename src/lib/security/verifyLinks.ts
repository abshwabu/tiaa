import { lookup } from "node:dns/promises";
import net from "node:net";
import type { AppType, DownloadChannel, DownloadOption, FoundApp } from "@/lib/ai/findApps";

export const LINK_VERIFY_TIMEOUT_MS = 2_500;
export const LINK_VERIFY_CONCURRENCY = 12;
export const LINK_VERIFY_MAX_REDIRECTS = 3;
export const LINK_VERIFY_MAX_GET_BYTES = 64 * 1024; // 64KB cap

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

const SHORTENER_DOMAINS = new Set([
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "goo.gl",
  "ow.ly",
  "is.gd",
  "buff.ly",
  "adf.ly",
  "bl.ink",
  "lnkd.in",
  "rebrand.ly",
  "shorturl.at",
  "cutt.ly",
  "rb.gy",
  "tiny.cc",
  "v.gd",
  "s.id",
  "x.co",
  "clck.ru",
  "short.io",
  "dub.sh",
  "t.ly",
]);

const THIRD_PARTY_DOWNLOAD_DOMAINS = new Set([
  "apkpure.com",
  "apkmirror.com",
  "uptodown.com",
  "softonic.com",
  "sourceforge.net",
  "filehippo.com",
  "malavida.com",
]);

export interface VerifyLinksDeps {
  resolveDns: (hostname: string) => Promise<string[]>;
  fetchImpl: typeof fetch;
  now: () => Date;
}

const defaultDeps: VerifyLinksDeps = {
  async resolveDns(hostname: string): Promise<string[]> {
    const records = await lookup(hostname, { all: true });
    return records.map((r) => r.address);
  },
  fetchImpl: globalThis.fetch,
  now: () => new Date(),
};

export interface VerifiedLinkResult {
  keep: boolean;
  url: string;
  verifiedAt: Date | null;
  channel: DownloadChannel;
  reason?: string;
}

function isShortenerHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (SHORTENER_DOMAINS.has(lower)) return true;
  for (const domain of SHORTENER_DOMAINS) {
    if (lower.endsWith(`.${domain}`)) return true;
  }
  return false;
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    value = (value << 8) | num;
  }
  return value >>> 0;
}

function isBlockedIpv4(ip: string): boolean {
  const num = ipv4ToInt(ip);
  if (num === null) return true;

  const first = (num >>> 24) & 0xff;
  const second = (num >>> 16) & 0xff;

  // 0.0.0.0/8 (this network)
  if (first === 0) return true;
  // 10.0.0.0/8 (private)
  if (first === 10) return true;
  // 100.64.0.0/10 (CGNAT)
  if (first === 100 && second >= 64 && second <= 127) return true;
  // 127.0.0.0/8 (loopback)
  if (first === 127) return true;
  // 169.254.0.0/16 (link-local & cloud metadata)
  if (first === 169 && second === 254) return true;
  // 172.16.0.0/12 (private)
  if (first === 172 && second >= 16 && second <= 31) return true;
  // 192.168.0.0/16 (private)
  if (first === 192 && second === 168) return true;
  // 224.0.0.0/4 (multicast) & 240.0.0.0/4 (reserved/broadcast)
  if (first >= 224) return true;

  return false;
}

function expandIpv6(ip: string): number[] | null {
  const clean = ip.split("%")[0]?.toLowerCase() ?? "";
  if (!clean) return null;

  // Handle embedded IPv4 suffix (e.g. ::ffff:127.0.0.1)
  const lastColon = clean.lastIndexOf(":");
  let working = clean;
  if (lastColon !== -1 && clean.slice(lastColon + 1).includes(".")) {
    const ipv4 = clean.slice(lastColon + 1);
    const ipv4Int = ipv4ToInt(ipv4);
    if (ipv4Int === null) return null;
    const hi = ((ipv4Int >>> 16) & 0xffff).toString(16);
    const lo = (ipv4Int & 0xffff).toString(16);
    working = `${clean.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = working.split("::");
  if (halves.length > 2) return null;

  const parseGroups = (part: string): number[] | null => {
    if (!part) return [];
    const groups = part.split(":");
    const nums: number[] = [];
    for (const g of groups) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      nums.push(Number.parseInt(g, 16));
    }
    return nums;
  };

  const left = parseGroups(halves[0] ?? "");
  if (!left) return null;

  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }

  const right = parseGroups(halves[1] ?? "");
  if (!right) return null;

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;

  return [...left, ...Array<number>(missing).fill(0), ...right];
}

export function isBlockedIp(ip: string): boolean {
  const trimmed = ip.trim().replace(/^\[|\]$/g, "");
  const version = net.isIP(trimmed);
  if (version === 4) {
    return isBlockedIpv4(trimmed);
  }
  if (version === 6) {
    const groups = expandIpv6(trimmed);
    if (!groups) return true;

    const allZero = groups.every((g) => g === 0);
    // :: (unspecified)
    if (allZero) return true;
    // ::1 (loopback)
    if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return true;

    // IPv4-mapped IPv6 ::ffff:0:0/96
    const isIpv4Mapped =
      groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
    if (isIpv4Mapped) {
      const hi = groups[6]!;
      const lo = groups[7]!;
      const ipv4 = `${(hi >>> 8) & 0xff}.${hi & 0xff}.${(lo >>> 8) & 0xff}.${lo & 0xff}`;
      return isBlockedIpv4(ipv4);
    }

    const firstGroup = groups[0]!;
    // fc00::/7 (unique local address: fc00:: through fdff::)
    if ((firstGroup & 0xfe00) === 0xfc00) return true;
    // fe80::/10 (link-local)
    if ((firstGroup & 0xffc0) === 0xfe80) return true;
    // ff00::/8 (multicast)
    if ((firstGroup & 0xff00) === 0xff00) return true;

    return false;
  }

  return true;
}

/**
 * Classifies the download channel from the URL's domain and path.
 */
export function classifyDownloadChannel(
  rawUrl: string,
  fallbackChannel: DownloadChannel = "official_site",
  appType?: AppType
): DownloadChannel {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return fallbackChannel;
  }

  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.toLowerCase();

  if (host === "play.google.com") {
    return "play_store";
  }
  if (host === "apps.apple.com" || host === "itunes.apple.com") {
    return "app_store";
  }
  if (host === "f-droid.org" || host.endsWith(".f-droid.org")) {
    return "f_droid";
  }
  if (host === "github.com" && /\/[^/]+\/[^/]+\/releases\b/.test(path)) {
    return "github_releases";
  }
  if (
    host === "apps.microsoft.com" ||
    (host === "www.microsoft.com" && path.includes("/store"))
  ) {
    return "microsoft_store";
  }
  if (
    THIRD_PARTY_DOWNLOAD_DOMAINS.has(host) ||
    Array.from(THIRD_PARTY_DOWNLOAD_DOMAINS).some((d) => host.endsWith(`.${d}`))
  ) {
    return "third_party";
  }
  if (appType === "web" || fallbackChannel === "web_app") {
    return "web_app";
  }
  if (fallbackChannel === "third_party") {
    return "third_party";
  }
  if (fallbackChannel === "github_releases" && host === "github.com") {
    return "github_releases";
  }

  return "official_site";
}

function validateUrlSyntax(rawUrl: string): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") {
    return null;
  }
  if (parsed.username !== "" || parsed.password !== "") {
    return null;
  }
  if (!parsed.hostname || isShortenerHostname(parsed.hostname)) {
    return null;
  }

  return parsed;
}

async function assertSafeHostname(hostname: string, deps: VerifyLinksDeps): Promise<boolean> {
  const bare = hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(bare) !== 0) {
    return !isBlockedIp(bare);
  }

  let addresses: string[];
  try {
    addresses = await deps.resolveDns(bare);
  } catch {
    return false;
  }

  if (addresses.length === 0) {
    return false;
  }

  return addresses.every((addr) => !isBlockedIp(addr));
}

async function consumeLimitedBody(response: Response): Promise<void> {
  if (!response.body) return;
  const reader = response.body.getReader();
  let bytesRead = 0;
  try {
    while (bytesRead < LINK_VERIFY_MAX_GET_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      bytesRead += value?.byteLength ?? 0;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function fetchWithSafeRedirects(
  initialUrl: string,
  method: "HEAD" | "GET",
  signal: AbortSignal,
  deps: VerifyLinksDeps
): Promise<{ response: Response; finalUrl: string } | null> {
  let currentUrl = initialUrl;

  for (let redirects = 0; redirects <= LINK_VERIFY_MAX_REDIRECTS; redirects++) {
    const parsed = validateUrlSyntax(currentUrl);
    if (!parsed) {
      return null;
    }

    const safeDns = await assertSafeHostname(parsed.hostname, deps);
    if (!safeDns) {
      return null;
    }

    const response = await deps.fetchImpl(parsed.toString(), {
      method,
      redirect: "manual",
      credentials: "omit",
      headers: {},
      signal,
    });

    if (REDIRECT_STATUSES.has(response.status)) {
      if (redirects >= LINK_VERIFY_MAX_REDIRECTS) {
        await response.body?.cancel().catch(() => {});
        return null;
      }

      const location = response.headers.get("location");
      await response.body?.cancel().catch(() => {});
      if (!location) {
        return null;
      }

      try {
        currentUrl = new URL(location, parsed.toString()).toString();
      } catch {
        return null;
      }
      continue;
    }

    if (method === "GET") {
      await consumeLimitedBody(response);
    } else {
      await response.body?.cancel().catch(() => {});
    }

    return { response, finalUrl: parsed.toString() };
  }

  return null;
}

/**
 * Verifies a single download link with SSRF protection, 5s timeout,
 * HEAD-then-GET (64KB cap) fallback, and domain-based channel classification.
 */
export async function verifySingleLink(
  rawUrl: string,
  opts: {
    fallbackChannel?: DownloadChannel;
    appType?: AppType;
    signal?: AbortSignal;
  } = {},
  deps: VerifyLinksDeps = defaultDeps
): Promise<VerifiedLinkResult> {
  const fallbackChannel = opts.fallbackChannel ?? "official_site";
  const initialChannel = classifyDownloadChannel(rawUrl, fallbackChannel, opts.appType);

  const parsed = validateUrlSyntax(rawUrl);
  if (!parsed) {
    return {
      keep: false,
      url: rawUrl,
      verifiedAt: null,
      channel: initialChannel,
      reason: "invalid_or_blocked_url",
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new DOMException("Link verification timed out", "TimeoutError"));
  }, LINK_VERIFY_TIMEOUT_MS);

  const onExternalAbort = () => {
    controller.abort(opts.signal?.reason);
  };

  if (opts.signal) {
    if (opts.signal.aborted) {
      controller.abort(opts.signal.reason);
    } else {
      opts.signal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  try {
    let outcome = await fetchWithSafeRedirects(parsed.toString(), "HEAD", controller.signal, deps);
    if (!outcome) {
      return {
        keep: false,
        url: parsed.toString(),
        verifiedAt: null,
        channel: initialChannel,
        reason: "ssrf_or_dns_blocked",
      };
    }

    if (
      outcome.response.status === 405 ||
      outcome.response.status === 501 ||
      outcome.response.status === 400
    ) {
      outcome = await fetchWithSafeRedirects(parsed.toString(), "GET", controller.signal, deps);
      if (!outcome) {
        return {
          keep: false,
          url: parsed.toString(),
          verifiedAt: null,
          channel: initialChannel,
          reason: "ssrf_or_dns_blocked",
        };
      }
    }

    const { status } = outcome.response;
    const finalChannel = classifyDownloadChannel(outcome.finalUrl, fallbackChannel, opts.appType);

    if (status >= 200 && status < 300) {
      return {
        keep: true,
        url: outcome.finalUrl,
        verifiedAt: deps.now(),
        channel: finalChannel,
      };
    }

    if (status === 403 || status === 429) {
      return {
        keep: true,
        url: outcome.finalUrl,
        verifiedAt: null,
        channel: finalChannel,
        reason: `http_${status}_unverified`,
      };
    }

    return {
      keep: false,
      url: outcome.finalUrl,
      verifiedAt: null,
      channel: finalChannel,
      reason: `http_${status}`,
    };
  } catch {
    return {
      keep: false,
      url: parsed.toString(),
      verifiedAt: null,
      channel: initialChannel,
      reason: "network_or_timeout_error",
    };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onExternalAbort);
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await worker(items[idx]!);
    }
  }

  const workerCount = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

/**
 * Verifies all download links across found apps in parallel (concurrency limit 6),
 * drops dead/unsafe links, classifies channels, sets `verifiedAt`, drops apps with
 * zero surviving links, and marks `hasSideloadLinks` when any link requires sideloading.
 */
export async function verifyAppsLinks(
  apps: FoundApp[],
  signal?: AbortSignal,
  deps: VerifyLinksDeps = defaultDeps
): Promise<FoundApp[]> {
  interface LinkTask {
    appIndex: number;
    downloadIndex: number;
    download: DownloadOption;
    appType: AppType;
  }

  const tasks: LinkTask[] = [];
  apps.forEach((app, appIndex) => {
    app.downloads.forEach((download, downloadIndex) => {
      tasks.push({ appIndex, downloadIndex, download, appType: app.appType });
    });
  });

  if (tasks.length === 0) {
    return [];
  }

  const verifiedResults = await mapWithConcurrency(tasks, LINK_VERIFY_CONCURRENCY, (task) =>
    verifySingleLink(
      task.download.url,
      {
        fallbackChannel: task.download.channel,
        appType: task.appType,
        signal,
      },
      deps
    )
  );

  const downloadsByApp = new Map<number, DownloadOption[]>();
  tasks.forEach((task, idx) => {
    const res = verifiedResults[idx]!;
    if (!res.keep) return;

    const list = downloadsByApp.get(task.appIndex) ?? [];
    const requiresSideload =
      res.channel === "play_store" ||
      res.channel === "app_store" ||
      res.channel === "microsoft_store" ||
      res.channel === "web_app"
        ? false
        : task.download.requiresSideload ||
          res.channel === "f_droid" ||
          res.channel === "github_releases" ||
          res.channel === "third_party";

    list.push({
      label: task.download.label,
      url: res.url,
      channel: res.channel,
      requiresSideload,
      verifiedAt: res.verifiedAt,
    });
    downloadsByApp.set(task.appIndex, list);
  });

  const verifiedApps: FoundApp[] = [];
  apps.forEach((app, appIndex) => {
    const downloads = downloadsByApp.get(appIndex) ?? [];
    if (downloads.length === 0) {
      return;
    }

    verifiedApps.push({
      ...app,
      downloads,
      hasSideloadLinks: downloads.some((d) => d.requiresSideload),
    });
  });

  return verifiedApps;
}
