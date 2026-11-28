import { NextRequest, NextResponse } from "next/server";
import { ADMIN_COOKIE_NAME, getSessionCookieOptions } from "@/lib/security/auth";
import { verifyCsrf } from "@/lib/security/csrf";

export async function POST(request: NextRequest) {
  if (!verifyCsrf(request)) {
    return NextResponse.json({ error: "Invalid CSRF origin" }, { status: 403 });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(ADMIN_COOKIE_NAME, "", {
    ...getSessionCookieOptions(),
    maxAge: 0,
  });
  return response;
}
