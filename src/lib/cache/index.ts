import { createRequire } from "node:module";
import net from "node:net";
import tls from "node:tls";
import { getCacheDriver } from "@/lib/config";

export interface KVStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec?: number): Promise<void>;
  incr(key: string, ttlSec: number): Promise<number>;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  resetInSec: number;
}

// =============================================================================
// Memory Driver (dev/test only)
// =============================================================================

interface MemoryEntry {
  value: string;
  expiresAt: number | null;
}

const globalForMemoryCache = globalThis as unknown as {
  __kvMemoryStore?: Map<string, MemoryEntry>;
  __kvMemoryProdWarned?: boolean;
};

export function createMemoryKVStore(
  backingMap: Map<string, MemoryEntry> = new Map()
): KVStore {
  return {
    async get(key: string): Promise<string | null> {
      const entry = backingMap.get(key);
      if (!entry) return null;
      if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
        backingMap.delete(key);
        return null;
      }
      return entry.value;
    },

    async set(key: string, value: string, ttlSec?: number): Promise<void> {
      const expiresAt =
        ttlSec !== undefined && ttlSec > 0 ? Date.now() + ttlSec * 1000 : null;
      backingMap.set(key, { value, expiresAt });
    },

    async incr(key: string, ttlSec: number): Promise<number> {
      const now = Date.now();
      const existing = backingMap.get(key);

      if (!existing || (existing.expiresAt !== null && existing.expiresAt <= now)) {
        const expiresAt = ttlSec > 0 ? now + ttlSec * 1000 : null;
        backingMap.set(key, { value: "1", expiresAt });
        return 1;
      }

      const current = Number.parseInt(existing.value, 10);
      const next = (Number.isNaN(current) ? 0 : current) + 1;
      backingMap.set(key, { value: String(next), expiresAt: existing.expiresAt });
      return next;
    },
  };
}

// =============================================================================
// Upstash REST Driver (serverless / Vercel)
// =============================================================================

export interface UpstashConfig {
  url: string;
  token: string;
  fetchImpl?: typeof fetch;
}

export function createUpstashKVStore(config: UpstashConfig): KVStore {
  const baseUrl = config.url.replace(/\/+$/, "");
  const token = config.token;
  const fetchImpl = config.fetchImpl ?? globalThis.fetch;

  async function execCommand(command: (string | number)[]): Promise<unknown> {
    const response = await fetchImpl(baseUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
    });

    if (!response.ok) {
      throw new Error(`Upstash REST request failed with HTTP ${response.status}.`);
    }

    const data = (await response.json()) as { result?: unknown; error?: string };
    if (data.error) {
      throw new Error(`Upstash error: ${data.error}`);
    }
    return data.result;
  }

  return {
    async get(key: string): Promise<string | null> {
      const result = await execCommand(["GET", key]);
      return typeof result === "string" ? result : null;
    },

    async set(key: string, value: string, ttlSec?: number): Promise<void> {
      const cmd: (string | number)[] = ["SET", key, value];
      if (ttlSec !== undefined && ttlSec > 0) {
        cmd.push("EX", Math.ceil(ttlSec));
      }
      await execCommand(cmd);
    },

    async incr(key: string, ttlSec: number): Promise<number> {
      const response = await fetchImpl(`${baseUrl}/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([
          ["INCR", key],
          ["EXPIRE", key, Math.ceil(ttlSec), "NX"],
        ]),
      });

      if (!response.ok) {
        throw new Error(`Upstash pipeline request failed with HTTP ${response.status}.`);
      }

      const results = (await response.json()) as Array<{ result?: unknown; error?: string }>;
      const incrResult = results[0];
      if (!incrResult || incrResult.error) {
        throw new Error(incrResult?.error ?? "Upstash INCR failed.");
      }

      const count = Number(incrResult.result);
      if (Number.isNaN(count)) {
        throw new Error("Upstash INCR returned non-numeric result.");
      }
      return count;
    },
  };
}

// =============================================================================
// Redis Driver (VPS: uses ioredis if installed, else built-in RESP2 client)
// =============================================================================

export interface RedisClientLike {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ...args: (string | number)[]): Promise<unknown>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
}

function createBuiltinRespClient(redisUrl: string): RedisClientLike {
  const parsed = new URL(redisUrl);
  const host = parsed.hostname || "127.0.0.1";
  const port = parsed.port ? Number.parseInt(parsed.port, 10) : 6379;
  const useTls = parsed.protocol === "rediss:";
  const password = parsed.password ? decodeURIComponent(parsed.password) : null;
  const username = parsed.username ? decodeURIComponent(parsed.username) : null;
  const dbIndex =
    parsed.pathname && parsed.pathname.length > 1
      ? Number.parseInt(parsed.pathname.slice(1), 10)
      : 0;

  function encodeCommand(args: (string | number)[]): Buffer {
    const chunks: Buffer[] = [Buffer.from(`*${args.length}\r\n`, "utf8")];
    for (const arg of args) {
      const str = String(arg);
      const byteLen = Buffer.byteLength(str, "utf8");
      chunks.push(Buffer.from(`$${byteLen}\r\n${str}\r\n`, "utf8"));
    }
    return Buffer.concat(chunks);
  }

  function parseRespValue(buf: Buffer, offset = 0): { value: unknown; nextOffset: number } | null {
    if (offset >= buf.length) return null;
    const prefix = String.fromCharCode(buf[offset]!);
    const crlf = buf.indexOf("\r\n", offset);
    if (crlf === -1) return null;

    const line = buf.slice(offset + 1, crlf).toString("utf8");

    if (prefix === "+" || prefix === "-") {
      if (prefix === "-") {
        throw new Error(`Redis error: ${line}`);
      }
      return { value: line, nextOffset: crlf + 2 };
    }

    if (prefix === ":") {
      return { value: Number.parseInt(line, 10), nextOffset: crlf + 2 };
    }

    if (prefix === "$") {
      const len = Number.parseInt(line, 10);
      if (len === -1) {
        return { value: null, nextOffset: crlf + 2 };
      }
      const start = crlf + 2;
      const end = start + len;
      if (buf.length < end + 2) return null;
      return { value: buf.slice(start, end).toString("utf8"), nextOffset: end + 2 };
    }

    throw new Error(`Unsupported RESP prefix: ${prefix}`);
  }

  async function sendCommands(commands: (string | number)[][]): Promise<unknown[]> {
    return new Promise((resolve, reject) => {
      const socket: net.Socket = useTls
        ? tls.connect({ host, port, servername: host })
        : net.createConnection({ host, port });

      const timeout = setTimeout(() => {
        socket.destroy(new Error("Redis command timed out."));
      }, 5000);

      const queue: (string | number)[][] = [];
      if (password) {
        queue.push(username ? ["AUTH", username, password] : ["AUTH", password]);
      }
      if (dbIndex > 0 && !Number.isNaN(dbIndex)) {
        queue.push(["SELECT", dbIndex]);
      }
      const authOffset = queue.length;
      queue.push(...commands);

      let buffer = Buffer.alloc(0);
      const results: unknown[] = [];

      socket.on("connect", () => {
        for (const cmd of queue) {
          socket.write(encodeCommand(cmd));
        }
      });

      socket.on("data", (chunk: Buffer) => {
        buffer = Buffer.concat([buffer, chunk]);
        try {
          while (results.length < queue.length) {
            const parsedVal = parseRespValue(buffer, 0);
            if (!parsedVal) break;
            results.push(parsedVal.value);
            buffer = buffer.slice(parsedVal.nextOffset);
          }
          if (results.length === queue.length) {
            clearTimeout(timeout);
            socket.end();
            resolve(results.slice(authOffset));
          }
        } catch (err) {
          clearTimeout(timeout);
          socket.destroy();
          reject(err);
        }
      });

      socket.on("error", (err) => {
        clearTimeout(timeout);
        reject(err);
      });
    });
  }

  return {
    async get(key: string): Promise<string | null> {
      const [res] = await sendCommands([["GET", key]]);
      return typeof res === "string" ? res : null;
    },
    async set(key: string, value: string, ...args: (string | number)[]): Promise<unknown> {
      const [res] = await sendCommands([["SET", key, value, ...args]]);
      return res;
    },
    async incr(key: string): Promise<number> {
      const [res] = await sendCommands([["INCR", key]]);
      return Number(res);
    },
    async expire(key: string, seconds: number): Promise<number> {
      const [res] = await sendCommands([["EXPIRE", key, seconds]]);
      return Number(res);
    },
  };
}

function tryCreateIoRedisClient(redisUrl: string): RedisClientLike | null {
  try {
    const req = createRequire(import.meta.url);
    const IoRedis = req("ioredis") as new (url: string, opts?: Record<string, unknown>) => RedisClientLike;
    return new IoRedis(redisUrl, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
    });
  } catch {
    return null;
  }
}

export function createRedisKVStore(
  redisUrl: string,
  clientOverride?: RedisClientLike
): KVStore {
  const client = clientOverride ?? tryCreateIoRedisClient(redisUrl) ?? createBuiltinRespClient(redisUrl);

  return {
    async get(key: string): Promise<string | null> {
      return client.get(key);
    },

    async set(key: string, value: string, ttlSec?: number): Promise<void> {
      if (ttlSec !== undefined && ttlSec > 0) {
        await client.set(key, value, "EX", Math.ceil(ttlSec));
      } else {
        await client.set(key, value);
      }
    },

    async incr(key: string, ttlSec: number): Promise<number> {
      const count = await client.incr(key);
      if (count === 1 && ttlSec > 0) {
        await client.expire(key, Math.ceil(ttlSec));
      }
      return count;
    },
  };
}

// =============================================================================
// Store Resolver & Rate Limiter
// =============================================================================

const globalForStore = globalThis as unknown as {
  __kvStoreInstance?: KVStore;
  __kvStoreDriver?: string;
};

export function getKVStore(): KVStore {
  const driver = getCacheDriver();

  if (globalForStore.__kvStoreInstance && globalForStore.__kvStoreDriver === driver) {
    return globalForStore.__kvStoreInstance;
  }

  let store: KVStore;

  if (driver === "upstash") {
    const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
    const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
    if (!url || !token) {
      throw new Error("UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are required when CACHE_DRIVER=upstash.");
    }
    store = createUpstashKVStore({ url, token });
  } else if (driver === "redis") {
    const redisUrl = process.env.REDIS_URL?.trim();
    if (!redisUrl) {
      throw new Error("REDIS_URL is required when CACHE_DRIVER=redis.");
    }
    store = createRedisKVStore(redisUrl);
  } else {
    if (process.env.NODE_ENV === "production" && !globalForMemoryCache.__kvMemoryProdWarned) {
      globalForMemoryCache.__kvMemoryProdWarned = true;
      console.warn(
        "[cache] CACHE_DRIVER=memory is active in production. Use 'upstash' or 'redis' for multi-instance deployments."
      );
    }
    if (!globalForMemoryCache.__kvMemoryStore) {
      globalForMemoryCache.__kvMemoryStore = new Map();
    }
    store = createMemoryKVStore(globalForMemoryCache.__kvMemoryStore);
  }

  globalForStore.__kvStoreInstance = store;
  globalForStore.__kvStoreDriver = driver;
  return store;
}

/**
 * Fixed-window rate limiter built on top of KVStore.
 */
export async function rateLimit(
  key: string,
  limit: number,
  windowSec: number,
  store: KVStore = getKVStore()
): Promise<RateLimitResult> {
  const count = await store.incr(key, windowSec);
  return {
    allowed: count <= limit,
    remaining: Math.max(0, limit - count),
    limit,
    resetInSec: windowSec,
  };
}
