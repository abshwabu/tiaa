import type { NextRequest } from "next/server";
import { getAppUrl } from "@/lib/config";

/**
 * Verifies same-origin CSRF protection on mutating admin API requests.
 * Requires either a matching Origin header or Referer origin.
 */
export function verifyCsrf(request: NextRequest): boolean {
  const allowedOrigins = new Set<string>([request.nextUrl.origin]);
  try {
    allowedOrigins.add(new URL(getAppUrl()).origin);
  } catch {
    // Ignore malformed APP_URL fallback
  }

  const host = request.headers.get("host");
  if (host) {
    const proto = request.headers.get("x-forwarded-proto") || "http";
    allowedOrigins.add(`${proto}://${host}`);
    allowedOrigins.add(`https://${host}`);
    allowedOrigins.add(`http://${host}`);
  }

  const origin = request.headers.get("origin");
  if (origin) {
    return allowedOrigins.has(origin);
  }

  const referer = request.headers.get("referer");
  if (referer) {
    try {
      return allowedOrigins.has(new URL(referer).origin);
    } catch {
      return false;
    }
  }

  return false;
}
