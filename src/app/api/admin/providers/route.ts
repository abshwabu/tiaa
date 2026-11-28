import { NextRequest, NextResponse } from "next/server";
import type { Provider } from "@/lib/db/schema";
import { requireAdminApi } from "@/lib/security/admin-guard";
import {
  ALL_PROVIDERS,
  deleteProviderCredential,
  listProviderCredentialsAdmin,
  setProviderCredential,
} from "@/lib/settings";

export const dynamic = "force-dynamic";

function isProvider(value: unknown): value is Provider {
  return typeof value === "string" && (ALL_PROVIDERS as string[]).includes(value);
}

export async function PUT(request: NextRequest) {
  const auth = await requireAdminApi(request);
  if ("error" in auth) return auth.error;

  let body: {
    provider?: unknown;
    apiKey?: unknown;
    baseUrl?: unknown;
    model?: unknown;
    enabled?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!isProvider(body.provider)) {
    return NextResponse.json({ error: "Invalid provider" }, { status: 400 });
  }

  try {
    await setProviderCredential({
      provider: body.provider,
      apiKey: typeof body.apiKey === "string" ? body.apiKey : undefined,
      baseUrl:
        body.baseUrl === null ? null : typeof body.baseUrl === "string" ? body.baseUrl : undefined,
      model: body.model === null ? null : typeof body.model === "string" ? body.model : undefined,
      enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
    });

    const providers = await listProviderCredentialsAdmin();
    return NextResponse.json({ ok: true, providers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save provider.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAdminApi(request);
  if ("error" in auth) return auth.error;

  let body: { provider?: unknown };
  try {
    body = (await request.json()) as { provider?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!isProvider(body.provider)) {
    return NextResponse.json({ error: "Invalid provider" }, { status: 400 });
  }

  await deleteProviderCredential(body.provider);
  const providers = await listProviderCredentialsAdmin();
  return NextResponse.json({ ok: true, providers });
}
