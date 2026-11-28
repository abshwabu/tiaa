import { gte, sql } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ThemeToggle } from "@/components/theme-toggle";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getKVStore } from "@/lib/cache";
import { getDb, schema } from "@/lib/db";
import { getAdminSession } from "@/lib/security/auth";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  const session = await getAdminSession();
  if (!session) {
    redirect("/admin/login");
  }

  const db = getDb();
  const fourteenDaysAgo = new Date(Date.now() - 14 * 86_400_000);

  const [searchesPerDay, providerUsage, totalSavedSearchesRow] = await Promise.all([
    db
      .select({
        day: sql<string>`to_char(date_trunc('day', ${schema.searches.createdAt}), 'YYYY-MM-DD')`,
        count: sql<number>`count(*)::int`,
      })
      .from(schema.searches)
      .where(gte(schema.searches.createdAt, fourteenDaysAgo))
      .groupBy(sql`date_trunc('day', ${schema.searches.createdAt})`)
      .orderBy(sql`date_trunc('day', ${schema.searches.createdAt}) DESC`),

    db
      .select({
        provider: schema.usageLog.provider,
        model: schema.usageLog.model,
        calls: sql<number>`count(*)::int`,
        tokensIn: sql<number>`coalesce(sum(${schema.usageLog.tokensIn}), 0)::int`,
        tokensOut: sql<number>`coalesce(sum(${schema.usageLog.tokensOut}), 0)::int`,
      })
      .from(schema.usageLog)
      .groupBy(schema.usageLog.provider, schema.usageLog.model)
      .orderBy(sql`count(*) DESC`),

    db.select({ count: sql<number>`count(*)::int` }).from(schema.searches),
  ]);

  let totalSearchesMetric = 0;
  let cacheHitsMetric = 0;
  let errorCountMetric = 0;
  try {
    const store = getKVStore();
    const [t, h, e] = await Promise.all([
      store.get("metrics:search:total"),
      store.get("metrics:search:hits"),
      store.get("metrics:search:errors"),
    ]);
    totalSearchesMetric = Number.parseInt(t ?? "0", 10) || 0;
    cacheHitsMetric = Number.parseInt(h ?? "0", 10) || 0;
    errorCountMetric = Number.parseInt(e ?? "0", 10) || 0;
  } catch {
    // Fallback gracefully if KVStore is unavailable
  }

  const savedSearchesCount = totalSavedSearchesRow[0]?.count ?? 0;
  const totalAiCalls = providerUsage.reduce((sum, p) => sum + p.calls, 0);
  const cacheHitRate =
    totalSearchesMetric > 0
      ? `${Math.round((cacheHitsMetric / totalSearchesMetric) * 100)}%`
      : "—";

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
          <div className="flex items-center gap-4">
            <Link href="/" className="text-sm font-semibold tracking-tight hover:opacity-80">
              There Is An App
            </Link>
            <span className="text-xs text-muted-foreground">Admin Dashboard</span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/admin/settings"
              className="inline-flex h-8 items-center rounded-md border bg-background px-3 text-xs font-medium shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              Settings
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Overview</h1>
          <p className="text-sm text-muted-foreground">Signed in as {session.email}</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium text-muted-foreground">
                Saved Searches
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{savedSearchesCount}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium text-muted-foreground">
                Cache Hit Rate
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{cacheHitRate}</p>
              <p className="text-xs text-muted-foreground">
                {cacheHitsMetric} hits / {totalSearchesMetric} requests
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium text-muted-foreground">
                Total AI Calls
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{totalAiCalls}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium text-muted-foreground">
                Search Errors
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{errorCountMetric}</p>
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Searches Per Day (Last 14 Days)</CardTitle>
            </CardHeader>
            <CardContent>
              {searchesPerDay.length === 0 ? (
                <p className="text-sm text-muted-foreground">No searches recorded yet.</p>
              ) : (
                <div className="space-y-2 text-sm">
                  {searchesPerDay.map((row) => (
                    <div key={row.day} className="flex items-center justify-between border-b pb-1.5">
                      <span className="font-mono text-xs text-muted-foreground">{row.day}</span>
                      <span className="font-medium">{row.count}</span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Provider Usage</CardTitle>
            </CardHeader>
            <CardContent>
              {providerUsage.length === 0 ? (
                <p className="text-sm text-muted-foreground">No AI calls recorded yet.</p>
              ) : (
                <div className="space-y-2 text-sm">
                  {providerUsage.map((row) => (
                    <div
                      key={`${row.provider}-${row.model}`}
                      className="flex items-center justify-between border-b pb-1.5"
                    >
                      <div>
                        <span className="font-medium">{row.provider}</span>
                        <span className="ml-2 text-xs text-muted-foreground">{row.model}</span>
                      </div>
                      <div className="text-right text-xs">
                        <span className="font-semibold">{row.calls} calls</span>
                        <span className="ml-2 text-muted-foreground">
                          ({row.tokensIn + row.tokensOut} tok)
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
