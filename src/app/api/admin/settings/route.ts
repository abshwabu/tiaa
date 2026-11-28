import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/security/admin-guard";
import {
  AI_PROVIDERS,
  type AppSettingsData,
  getAppSettings,
  listProviderCredentialsAdmin,
  updateAppSettings,
} from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireAdminApi(request);
  if ("error" in auth) return auth.error;

  const [settings, providers] = await Promise.all([
    getAppSettings(),
    listProviderCredentialsAdmin(),
  ]);

  return NextResponse.json({ settings, providers });
}

export async function PUT(request: NextRequest) {
  const auth = await requireAdminApi(request);
  if ("error" in auth) return auth.error;

  let body: Partial<AppSettingsData>;
  try {
    body = (await request.json()) as Partial<AppSettingsData>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const patch: Partial<AppSettingsData> = {};

  if (body.activeProvider !== undefined) {
    if (!AI_PROVIDERS.includes(body.activeProvider)) {
      return NextResponse.json({ error: "Invalid activeProvider" }, { status: 400 });
    }
    patch.activeProvider = body.activeProvider;
  }

  if (body.fallbackOrder !== undefined) {
    if (
      !Array.isArray(body.fallbackOrder) ||
      body.fallbackOrder.length === 0 ||
      !body.fallbackOrder.every((p) => AI_PROVIDERS.includes(p))
    ) {
      return NextResponse.json({ error: "Invalid fallbackOrder" }, { status: 400 });
    }
    patch.fallbackOrder = body.fallbackOrder;
  }

  if (body.modelByProvider !== undefined) {
    if (
      !body.modelByProvider ||
      typeof body.modelByProvider !== "object" ||
      Array.isArray(body.modelByProvider)
    ) {
      return NextResponse.json({ error: "Invalid modelByProvider" }, { status: 400 });
    }
    const cleanModels: Record<string, string> = {};
    for (const [k, v] of Object.entries(body.modelByProvider)) {
      if (typeof v === "string") {
        cleanModels[k] = v.trim();
      }
    }
    patch.modelByProvider = cleanModels;
  }

  if (body.searchMode !== undefined) {
    if (!["native", "tavily", "brave", "searxng"].includes(body.searchMode)) {
      return NextResponse.json({ error: "Invalid searchMode" }, { status: 400 });
    }
    patch.searchMode = body.searchMode;
  }

  if (body.cacheTtlDays !== undefined) {
    if (typeof body.cacheTtlDays !== "number" || body.cacheTtlDays < 0 || body.cacheTtlDays > 365) {
      return NextResponse.json({ error: "Invalid cacheTtlDays" }, { status: 400 });
    }
    patch.cacheTtlDays = Math.floor(body.cacheTtlDays);
  }

  if (body.dailyAiCallCap !== undefined) {
    if (
      typeof body.dailyAiCallCap !== "number" ||
      body.dailyAiCallCap < 0 ||
      body.dailyAiCallCap > 1000000
    ) {
      return NextResponse.json({ error: "Invalid dailyAiCallCap" }, { status: 400 });
    }
    patch.dailyAiCallCap = Math.floor(body.dailyAiCallCap);
  }

  if (body.defaultIncludeWebApps !== undefined) {
    if (typeof body.defaultIncludeWebApps !== "boolean") {
      return NextResponse.json({ error: "Invalid defaultIncludeWebApps" }, { status: 400 });
    }
    patch.defaultIncludeWebApps = body.defaultIncludeWebApps;
  }

  const updated = await updateAppSettings(patch);
  return NextResponse.json({ settings: updated });
}
