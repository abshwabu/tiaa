import { sql } from "drizzle-orm";
import Redis from "ioredis";
import { NextResponse } from "next/server";
import { getCacheDriver } from "@/lib/config";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

async function checkRedis(): Promise<"connected" | "skipped"> {
  if (getCacheDriver() !== "redis") {
    return "skipped";
  }

  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) {
    throw new Error("REDIS_URL is required when CACHE_DRIVER=redis.");
  }

  const client = new Redis(redisUrl, {
    connectTimeout: 3000,
    maxRetriesPerRequest: 1,
    lazyConnect: true,
  });

  try {
    await client.connect();
    const pong = await client.ping();
    if (pong !== "PONG") {
      throw new Error(`Unexpected Redis PING response: ${pong}`);
    }
    return "connected";
  } finally {
    await client.quit().catch(() => {
      client.disconnect();
    });
  }
}

export async function GET() {
  try {
    const db = getDb();
    await db.execute(sql`SELECT 1`);
    const redisStatus = await checkRedis();
    return NextResponse.json(
      { status: "ok", db: "connected", redis: redisStatus },
      { status: 200 }
    );
  } catch (error) {
    console.error(
      "Health check failed:",
      error instanceof Error ? error.message : "Unknown error"
    );
    return NextResponse.json(
      { status: "error", db: "unavailable" },
      { status: 503 }
    );
  }
}
