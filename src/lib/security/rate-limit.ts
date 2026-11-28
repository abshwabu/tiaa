import type { NextRequest } from "next/server";

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 5;

const globalForRateLimit = globalThis as unknown as {
  __loginRateLimitStore?: Map<string, RateLimitEntry>;
};

function getStore(): Map<string, RateLimitEntry> {
  if (!globalForRateLimit.__loginRateLimitStore) {
    globalForRateLimit.__loginRateLimitStore = new Map();
  }
  return globalForRateLimit.__loginRateLimitStore;
}

export function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const reqWithSocket = request as unknown as {
    ip?: string;
    socket?: { remoteAddress?: string };
  };
  if (reqWithSocket.ip?.trim()) {
    return reqWithSocket.ip.trim();
  }
  if (reqWithSocket.socket?.remoteAddress?.trim()) {
    return reqWithSocket.socket.remoteAddress.trim();
  }

  return "127.0.0.1";
}

export function checkLoginRateLimit(ip: string): {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
} {
  const store = getStore();
  const now = Date.now();

  // Prune expired entries opportunistically
  for (const [key, entry] of store.entries()) {
    if (entry.resetAt <= now) {
      store.delete(key);
    }
  }

  const existing = store.get(ip);
  if (!existing || existing.resetAt <= now) {
    store.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return {
      allowed: true,
      remaining: LOGIN_MAX_ATTEMPTS - 1,
      retryAfterSeconds: Math.ceil(LOGIN_WINDOW_MS / 1000),
    };
  }

  if (existing.count >= LOGIN_MAX_ATTEMPTS) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, LOGIN_MAX_ATTEMPTS - existing.count),
    retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
  };
}

export function resetLoginRateLimit(ip: string): void {
  getStore().delete(ip);
}
