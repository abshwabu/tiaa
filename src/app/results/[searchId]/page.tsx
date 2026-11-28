import { asc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SearchWorkspace } from "@/components/search/search-workspace";
import type { SearchResultApp } from "@/components/search/types";
import { getDb, schema } from "@/lib/db";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function loadSavedSearch(searchId: string): Promise<{
  searchId: string;
  query: string;
  includeWebApps: boolean;
  apps: SearchResultApp[];
} | null> {
  if (!UUID_RE.test(searchId)) return null;

  const db = getDb();
  const searchRows = await db
    .select()
    .from(schema.searches)
    .where(eq(schema.searches.id, searchId))
    .limit(1);

  const searchRow = searchRows[0];
  if (!searchRow) return null;

  const resultRows = await db
    .select()
    .from(schema.searchResults)
    .where(eq(schema.searchResults.searchId, searchId))
    .orderBy(asc(schema.searchResults.position));

  const apps: SearchResultApp[] = [];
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
      verifiedAt: d.verifiedAt ? d.verifiedAt.toISOString() : null,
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

  return {
    searchId: searchRow.id,
    query: searchRow.queryText,
    includeWebApps: searchRow.includeWebApps,
    apps,
  };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ searchId: string }>;
}): Promise<Metadata> {
  const { searchId } = await params;
  const saved = await loadSavedSearch(searchId).catch(() => null);

  if (!saved) {
    return {
      title: "Results Not Found — There Is An App",
      description: "Search results could not be found.",
    };
  }

  const title = `${saved.query} — There Is An App`;
  const description = `Found ${saved.apps.length} matching apps for "${saved.query}" with verified download links and clear differences.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
    },
    twitter: {
      card: "summary",
      title,
      description,
    },
  };
}

export default async function ResultsPage({
  params,
}: {
  params: Promise<{ searchId: string }>;
}) {
  const { searchId } = await params;
  const saved = await loadSavedSearch(searchId);

  if (!saved) {
    notFound();
  }

  return (
    <SearchWorkspace
      initialQuery={saved.query}
      initialIncludeWebApps={saved.includeWebApps}
      initialApps={saved.apps}
      initialSearchId={saved.searchId}
      variant="results"
    />
  );
}
