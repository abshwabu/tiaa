import type { NextRequest } from "next/server";
import { handleSearchPost } from "./handler";

// Matches MAX_DURATION_SECONDS in src/lib/config.ts (Next.js requires a literal here)
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest): Promise<Response> {
  return handleSearchPost(request);
}
