const SECRET_PATTERNS = [
  /sk-[A-Za-z0-9_-]{10,}/g,
  /AIza[A-Za-z0-9_-]{20,}/g,
  /tvly-[A-Za-z0-9_-]{10,}/g,
  /BSA[A-Za-z0-9_-]{10,}/g,
  /Bearer\s+[A-Za-z0-9._-]+/gi,
];

function redactSecrets(text: string): string {
  let safe = text;
  for (const pattern of SECRET_PATTERNS) {
    safe = safe.replace(pattern, "[REDACTED]");
  }
  return safe;
}

/**
 * Optional Sentry error reporting via Sentry's HTTP store endpoint (no @sentry/* or @vercel/* deps).
 * Never forwards API keys or user search queries.
 */
export async function captureException(
  error: unknown,
  context?: { area?: string }
): Promise<void> {
  const dsn = process.env.SENTRY_DSN?.trim();
  if (!dsn) return;

  let parsedDsn: URL;
  try {
    parsedDsn = new URL(dsn);
  } catch {
    return;
  }

  const publicKey = parsedDsn.username;
  const projectId = parsedDsn.pathname.replace(/^\/+/, "");
  if (!publicKey || !projectId) return;

  const storeUrl = `${parsedDsn.protocol}//${parsedDsn.host}/api/${projectId}/store/`;
  const errObj = error instanceof Error ? error : new Error(String(error));

  const payload = {
    event_id: crypto.randomUUID().replace(/-/g, ""),
    timestamp: Math.floor(Date.now() / 1000),
    platform: "node",
    level: "error",
    environment: process.env.SENTRY_ENVIRONMENT?.trim() || process.env.NODE_ENV || "production",
    tags: context?.area ? { area: context.area } : undefined,
    exception: {
      values: [
        {
          type: errObj.name || "Error",
          value: redactSecrets(errObj.message || "Unknown error"),
        },
      ],
    },
  };

  try {
    await fetch(storeUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${publicKey}, sentry_client=tiaa/1.0`,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    // Monitoring must never break application requests
  }
}
