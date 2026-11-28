"use client";

import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Flag,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { trackEvent } from "@/lib/analytics";
import type { AppType, DownloadChannel, Pricing, SearchResultApp } from "./types";

const APP_TYPE_LABELS: Record<AppType, string> = {
  android: "Android",
  ios: "iOS",
  desktop: "Desktop",
  web: "Web App",
  cross_platform: "Cross-platform",
};

const PRICING_LABELS: Record<Pricing, string> = {
  free: "Free",
  freemium: "Freemium",
  paid: "Paid",
  unknown: "Pricing varies",
};

const CHANNEL_LABELS: Record<DownloadChannel, string> = {
  play_store: "Play Store",
  app_store: "App Store",
  official_site: "Official Site",
  f_droid: "F-Droid",
  github_releases: "GitHub Releases",
  microsoft_store: "Microsoft Store",
  web_app: "Web App",
  third_party: "Third-Party",
};

export function AppCardSkeleton() {
  return (
    <Card className="animate-pulse">
      <CardHeader className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="h-6 w-40 rounded bg-muted" />
          <div className="flex gap-2">
            <div className="h-5 w-16 rounded-full bg-muted" />
            <div className="h-5 w-14 rounded-full bg-muted" />
          </div>
        </div>
        <div className="space-y-2">
          <div className="h-4 w-full rounded bg-muted" />
          <div className="h-4 w-4/5 rounded bg-muted" />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="h-12 w-full rounded-md bg-muted/70" />
        <div className="flex flex-wrap gap-2">
          <div className="h-9 w-28 rounded-md bg-muted" />
          <div className="h-9 w-32 rounded-md bg-muted" />
        </div>
      </CardContent>
    </Card>
  );
}

export function AppCard({ app }: { app: SearchResultApp }) {
  const [vote, setVote] = useState<"up" | "down" | null>(null);
  const [voteBusy, setVoteBusy] = useState(false);
  const [reportedBadLink, setReportedBadLink] = useState(false);

  const hasSideload =
    Boolean(app.hasSideloadLinks) || app.downloads.some((d) => d.requiresSideload);

  async function submitFeedback(helpful: boolean, note?: string) {
    if (voteBusy) return;
    if (!note) {
      setVote(helpful ? "up" : "down");
    }
    setVoteBusy(true);
    try {
      await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resultId: app.resultId, helpful, note }),
      });
    } catch {
      // Keep optimistic UI state; feedback is non-blocking
    } finally {
      setVoteBusy(false);
    }
  }

  async function handleReportBadLink() {
    if (reportedBadLink || voteBusy) return;
    setReportedBadLink(true);
    await submitFeedback(false, `Reported bad link for ${app.name}`);
  }

  return (
    <Card className="overflow-hidden transition-shadow hover:shadow-md">
      <CardHeader className="space-y-2.5 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle className="text-lg font-semibold leading-snug break-words">
            {app.name}
          </CardTitle>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="secondary">{APP_TYPE_LABELS[app.appType]}</Badge>
            <Badge variant="outline">{PRICING_LABELS[app.pricing]}</Badge>
          </div>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">{app.summary}</p>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="rounded-md border bg-muted/40 px-3 py-2.5">
          <p className="mb-0.5 flex items-center gap-1.5 text-xs font-medium text-foreground">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span>What makes it different</span>
          </p>
          <p className="text-sm text-foreground/90">{app.differentiator}</p>
        </div>

        {hasSideload && (
          <div
            role="note"
            className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              Installed outside the Play Store. Only download from the source shown.
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap gap-2">
            {app.downloads.map((dl, idx) => {
              const channelLabel = CHANNEL_LABELS[dl.channel] ?? dl.label;
              const isVerified = Boolean(dl.verifiedAt);
              return (
                <a
                  key={`${dl.url}-${idx}`}
                  href={dl.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackEvent("download_click", { channel: dl.channel })}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-xs font-medium text-foreground shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>{dl.label || channelLabel}</span>
                  {dl.label && dl.label.toLowerCase() !== channelLabel.toLowerCase() && (
                    <span className="text-muted-foreground">({channelLabel})</span>
                  )}
                  {isVerified && (
                    <CheckCircle2
                      className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                      aria-label="Verified link"
                    />
                  )}
                  <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground" />
                </a>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={reportedBadLink}
              onClick={() => void handleReportBadLink()}
              className="mr-1 h-8 px-2 text-xs text-muted-foreground hover:text-foreground"
            >
              <Flag className="mr-1 h-3 w-3" />
              {reportedBadLink ? "Reported" : "Report a bad link"}
            </Button>
            <span className="mr-1 text-xs text-muted-foreground">
              {vote ? "Thanks!" : "Helpful?"}
            </span>
            <Button
              type="button"
              variant={vote === "up" ? "default" : "ghost"}
              size="icon"
              className="h-8 w-8"
              aria-label={`Mark ${app.name} as helpful`}
              aria-pressed={vote === "up"}
              onClick={() => submitFeedback(true)}
            >
              <ThumbsUp className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant={vote === "down" ? "destructive" : "ghost"}
              size="icon"
              className="h-8 w-8"
              aria-label={`Mark ${app.name} as not helpful`}
              aria-pressed={vote === "down"}
              onClick={() => submitFeedback(false)}
            >
              <ThumbsDown className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
