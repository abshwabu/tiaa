"use client";

import { AlertCircle, Check, Loader2, Search, Share2, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { trackEvent } from "@/lib/analytics";
import { AppCard, AppCardSkeleton } from "./app-card";
import type { SearchResultApp } from "./types";

const EXAMPLE_PROMPTS = [
  "an app to read books with AI support",
  "offline markdown notes with git sync",
  "open-source podcast player without ads",
  "minimalist habit tracker with home screen widgets",
];

interface SearchWorkspaceProps {
  initialQuery?: string;
  initialIncludeWebApps: boolean;
  initialApps?: SearchResultApp[];
  initialSearchId?: string | null;
  variant?: "home" | "results";
}

export function SearchWorkspace({
  initialQuery = "",
  initialIncludeWebApps,
  initialApps = [],
  initialSearchId = null,
  variant = "home",
}: SearchWorkspaceProps) {
  const [query, setQuery] = useState(initialQuery);
  const [includeWebApps, setIncludeWebApps] = useState(initialIncludeWebApps);
  const [apps, setApps] = useState<SearchResultApp[]>(initialApps);
  const [searchId, setSearchId] = useState<string | null>(initialSearchId);
  const [isLoading, setIsLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(
    variant === "results" || initialApps.length > 0
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isRateLimited, setIsRateLimited] = useState(false);
  const [copied, setCopied] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  async function executeSearch(searchQuery: string, webAppsFlag: boolean) {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 3) {
      setErrorMessage("Please describe what you're looking for in at least 3 characters.");
      setIsRateLimited(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsLoading(true);
    setHasSearched(true);
    setErrorMessage(null);
    setIsRateLimited(false);
    setApps([]);
    setSearchId(null);
    trackEvent("search", { includeWebApps: webAppsFlag });

    try {
      const response = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: trimmed, includeWebApps: webAppsFlag }),
        signal: controller.signal,
      });

      if (!response.ok) {
        let friendly = "We couldn't complete your search right now. Please try again.";
        try {
          const errJson = (await response.json()) as { error?: string };
          if (errJson.error) friendly = errJson.error;
        } catch {
          // Ignore JSON parse failure
        }
        setIsRateLimited(response.status === 429);
        setErrorMessage(friendly);
        return;
      }

      if (!response.body) {
        setErrorMessage("Search stream ended unexpectedly. Please try again.");
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";

        for (const rawEvent of events) {
          if (!rawEvent.trim()) continue;
          let eventName = "message";
          const dataLines: string[] = [];

          for (const line of rawEvent.split("\n")) {
            if (line.startsWith("event:")) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith("data:")) {
              dataLines.push(line.slice(5).trim());
            }
          }

          if (dataLines.length === 0) continue;
          const payloadStr = dataLines.join("\n");

          if (eventName === "app") {
            const appItem = JSON.parse(payloadStr) as SearchResultApp;
            setApps((prev) => [...prev, appItem]);
          } else if (eventName === "done") {
            const doneData = JSON.parse(payloadStr) as { searchId?: string };
            if (doneData.searchId) {
              setSearchId(doneData.searchId);
              if (typeof window !== "undefined") {
                window.history.replaceState(null, "", `/results/${doneData.searchId}`);
              }
            }
          } else if (eventName === "error") {
            const errData = JSON.parse(payloadStr) as { message?: string };
            setErrorMessage(
              errData.message || "We couldn't complete your search right now. Please try again."
            );
          }
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setErrorMessage("Network error while searching. Please check your connection and try again.");
    } finally {
      setIsLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void executeSearch(query, includeWebApps);
  }

  function handleChipClick(example: string) {
    setQuery(example);
    void executeSearch(example, includeWebApps);
  }

  function handleToggleWebApps(checked: boolean) {
    setIncludeWebApps(checked);
    trackEvent("toggle_web_apps", { enabled: checked });
    if (hasSearched && query.trim().length >= 3) {
      void executeSearch(query, checked);
    }
  }

  async function handleCopyLink() {
    if (!searchId || typeof window === "undefined") return;
    const shareUrl = `${window.location.origin}/results/${searchId}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  }

  return (
    <div className="min-h-screen overflow-x-hidden bg-background text-foreground">
      <header className="border-b bg-background/80 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-4">
          <Link
            href="/"
            className="flex items-center gap-2 text-sm font-semibold tracking-tight hover:opacity-80"
          >
            <Sparkles className="h-4 w-4 text-primary" />
            <span>There Is An App</span>
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:py-12">
        <section className="mx-auto max-w-2xl">
          {variant === "home" && !hasSearched && (
            <div className="mb-6 text-center">
              <h1 className="text-3xl font-bold tracking-tight sm:text-5xl">
                There is an app for that.
              </h1>
              <p className="mt-3 text-sm text-muted-foreground sm:text-base">
                Describe what you need in plain language. We search the web, verify download links,
                and explain how each app differs.
              </p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="rounded-xl border bg-card p-3 shadow-sm focus-within:ring-2 focus-within:ring-ring">
              <Label htmlFor="app-search-query" className="sr-only">
                Describe what you&apos;re looking for
              </Label>
              <textarea
                id="app-search-query"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void executeSearch(query, includeWebApps);
                  }
                }}
                rows={variant === "home" && !hasSearched ? 3 : 2}
                maxLength={500}
                placeholder="Describe what you're looking for…"
                className="w-full resize-none bg-transparent text-sm leading-relaxed outline-none placeholder:text-muted-foreground sm:text-base"
              />

              <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t pt-2.5">
                <div className="flex items-center gap-2.5">
                  <Switch
                    id="include-web-apps"
                    checked={includeWebApps}
                    onCheckedChange={handleToggleWebApps}
                    aria-describedby="include-web-apps-desc"
                  />
                  <div>
                    <Label
                      htmlFor="include-web-apps"
                      className="cursor-pointer text-xs font-medium sm:text-sm"
                    >
                      Include web apps and platforms
                    </Label>
                    <p
                      id="include-web-apps-desc"
                      className="text-[11px] text-muted-foreground"
                    >
                      Include browser-based tools, marketplaces, and services alongside installable apps.
                    </p>
                  </div>
                </div>

                <Button type="submit" disabled={isLoading} className="min-w-[110px]">
                  {isLoading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Searching…
                    </>
                  ) : (
                    <>
                      <Search className="mr-2 h-4 w-4" />
                      Find apps
                    </>
                  )}
                </Button>
              </div>
            </div>
          </form>

          {!hasSearched && (
            <div className="mt-5">
              <p className="mb-2 text-center text-xs font-medium text-muted-foreground">
                Try an example:
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {EXAMPLE_PROMPTS.map((example) => (
                  <button
                    key={example}
                    type="button"
                    onClick={() => handleChipClick(example)}
                    className="rounded-full border bg-secondary/60 px-3 py-1.5 text-xs text-secondary-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {example}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {errorMessage && (
          <div
            role="alert"
            className="mx-auto mt-6 flex max-w-2xl items-start justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive dark:text-red-300"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-medium">
                  {isRateLimited ? "Slow down for a moment" : "Something went wrong"}
                </p>
                <p className="mt-0.5 text-xs opacity-90">{errorMessage}</p>
              </div>
            </div>
            {!isRateLimited && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void executeSearch(query, includeWebApps)}
              >
                Try again
              </Button>
            )}
          </div>
        )}

        {hasSearched && (
          <section className="mt-8 space-y-4" aria-live="polite">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold sm:text-lg">
                {isLoading
                  ? "Finding matching apps…"
                  : apps.length > 0
                    ? `Found ${apps.length} ${apps.length === 1 ? "app" : "apps"}`
                    : "No matching apps found"}
              </h2>

              {searchId && !isLoading && apps.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleCopyLink()}
                >
                  {copied ? (
                    <>
                      <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
                      Copied link
                    </>
                  ) : (
                    <>
                      <Share2 className="mr-1.5 h-3.5 w-3.5" />
                      Share results
                    </>
                  )}
                </Button>
              )}
            </div>

            {apps.length > 0 && (
              <div className="grid gap-4">
                {apps.map((app) => (
                  <AppCard key={app.resultId} app={app} />
                ))}
              </div>
            )}

            {isLoading && (
              <div className="grid gap-4">
                <AppCardSkeleton />
                {apps.length === 0 && <AppCardSkeleton />}
              </div>
            )}

            {!isLoading && !errorMessage && apps.length === 0 && (
              <div className="rounded-lg border bg-card p-8 text-center">
                <p className="text-sm font-medium">No verified apps matched that description.</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Try rephrasing your request{!includeWebApps ? " or enabling Include web apps" : ""}.
                </p>
              </div>
            )}
          </section>
        )}
      </main>

      <footer className="border-t py-6 text-center text-xs text-muted-foreground">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4">
          <p>Results are AI-generated. Always verify download links before installing.</p>
          <nav className="flex items-center gap-4" aria-label="Footer navigation">
            <Link href="/about" className="hover:text-foreground">
              About
            </Link>
            <Link href="/privacy" className="hover:text-foreground">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-foreground">
              Terms
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
