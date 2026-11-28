import { NextRequest, NextResponse } from "next/server";
import { ADMIN_COOKIE_NAME, verifySessionToken } from "@/lib/security/auth";
import { verifyCsrf } from "@/lib/security/csrf";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export async function requireAdminApi(
  request: NextRequest
): Promise<{ session: { email: string } } | { error: NextResponse }> {
  if (MUTATING_METHODS.has(request.method) && !verifyCsrf(request)) {
    return {
      error: NextResponse.json({ error: "Invalid CSRF origin" }, { status: 403 }),
    };
  }

  const token = request.cookies.get(ADMIN_COOKIE_NAME)?.value;
  const session = token ? await verifySessionToken(token) : null;
  if (!session) {
    return {
      error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  return { session };
}
