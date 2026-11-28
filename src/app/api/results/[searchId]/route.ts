import { asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, schema } from "@/lib/db";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(
  _request: Request,
  context: { params: Promise<{ searchId: string }> }
): Promise<Response> {
  const { searchId } = await context.params;
  if (!UUID_RE.test(searchId)) {
    return NextResponse.json({ error: "Invalid search ID." }, { status: 400 });
  }

  try {
    const db = getDb();
    const searchRows = await db
      .select()
      .from(schema.searches)
      .where(eq(schema.searches.id, searchId))
      .limit(1);

    const searchRow = searchRows[0];
    if (!searchRow) {
      return NextResponse.json({ error: "Search results not found." }, { status: 404 });
    }

    const resultRows = await db
      .select()
      .from(schema.searchResults)
      .where(eq(schema.searchResults.searchId, searchId))
      .orderBy(asc(schema.searchResults.position));

    const apps = [];
    for (const r of resultRows) {
      const dlRows = await db
        .select()
        .from(schema.downloadOptions)
        .where(eq(schema.downloadOptions.resultId, r.id));

      const downloads = dlRows.map((d) => ({
        label: d.label,
        url: d.url,
        channel: d.channel,
        requiresSideload: d.requiresSideload,
        verifiedAt: d.verifiedAt,
      }));

      apps.push({
        resultId: r.id,
        name: r.appName,
        summary: r.summary,
        differentiator: r.differentiator,
        appType: r.appType,
        pricing: r.pricing,
        downloads,
        sourceUrls: r.sourceUrls,
        hasSideloadLinks: downloads.some((d) => d.requiresSideload),
      });
    }

    return NextResponse.json(
      {
        searchId: searchRow.id,
        query: searchRow.queryText,
        includeWebApps: searchRow.includeWebApps,
        createdAt: searchRow.createdAt.toISOString(),
        apps,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error(
      "Failed to load saved search:",
      error instanceof Error ? error.message : "Unknown error"
    );
    return NextResponse.json(
      { error: "Unable to load search results right now." },
      { status: 500 }
    );
  }
}
