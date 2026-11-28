import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { getAppUrl } from "@/lib/config";

export const ADMIN_COOKIE_NAME = "tiaa_admin_session";
export const SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours

function getSessionSecretBytes(): Uint8Array {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.trim().length < 16) {
    throw new Error(
      "SESSION_SECRET is missing or too short. Generate one with `npm run gen:secrets`."
    );
  }
  return new TextEncoder().encode(secret.trim());
}

export async function verifyAdminCredentials(email: string, password: string): Promise<boolean> {
  const configuredEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const configuredHash = process.env.ADMIN_PASSWORD_HASH?.trim();

  if (!configuredEmail || !configuredHash) {
    throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD_HASH must be configured.");
  }

  if (email.trim().toLowerCase() !== configuredEmail) {
    return false;
  }

  return bcrypt.compare(password, configuredHash);
}

export async function createSessionToken(email: string): Promise<string> {
  const secret = getSessionSecretBytes();
  return new SignJWT({ email, role: "admin" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(secret);
}

export async function verifySessionToken(token: string): Promise<{ email: string } | null> {
  try {
    const secret = getSessionSecretBytes();
    const { payload } = await jwtVerify(token, secret, { algorithms: ["HS256"] });
    if (payload.role !== "admin" || typeof payload.email !== "string") {
      return null;
    }
    return { email: payload.email };
  } catch {
    return null;
  }
}

export async function getAdminSession(): Promise<{ email: string } | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }
  return verifySessionToken(token);
}

export function getSessionCookieOptions() {
  const appUrl = getAppUrl();
  const isHttps = appUrl.startsWith("https://");
  const isLocalhost =
    appUrl.startsWith("http://localhost") || appUrl.startsWith("http://127.0.0.1");

  return {
    httpOnly: true,
    secure: isHttps || (process.env.NODE_ENV === "production" && !isLocalhost),
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}
