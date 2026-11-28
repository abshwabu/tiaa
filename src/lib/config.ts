/**
 * Central application configuration derived exclusively from environment variables.
 * Never hard-code secrets or environment-specific URLs here.
 */

export const MAX_DURATION_SECONDS = 60;

export function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL environment variable is not set.");
  }
  return url;
}

export function getDbPoolMax(): number {
  const raw = process.env.DB_POOL_MAX;
  if (!raw) return 5;
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed) || parsed < 1) {
    return 5;
  }
  return parsed;
}

export type CacheDriver = "upstash" | "redis" | "memory";

export function getCacheDriver(): CacheDriver {
  const driver = process.env.CACHE_DRIVER?.toLowerCase();
  if (driver === "upstash" || driver === "redis" || driver === "memory") {
    return driver;
  }
  return "memory";
}

export function getAppUrl(): string {
  return process.env.APP_URL || "http://localhost:3000";
}
