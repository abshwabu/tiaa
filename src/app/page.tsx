import { Search, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function HomePage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-16">
      <div className="mx-auto flex w-full max-w-2xl flex-col items-center text-center">
        <div className="mb-6 inline-flex items-center gap-2 rounded-full border bg-muted/50 px-3 py-1 text-xs font-medium text-muted-foreground">
          <Sparkles className="h-3.5 w-3.5" />
          <span>Plain-language app discovery</span>
        </div>

        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">There Is An App</h1>

        <p className="mt-4 max-w-lg text-base text-muted-foreground sm:text-lg">
          Describe what you need in plain language. AI searches the web and surfaces matching apps
          with clear differences and direct download sources.
        </p>

        <div className="mt-8 flex w-full max-w-lg items-center gap-2 rounded-lg border bg-card p-2 shadow-sm">
          <Search className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            type="text"
            disabled
            placeholder="e.g. Offline markdown notes app with git sync..."
            aria-label="Describe the app you need"
            className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
          />
          <Button size="sm" disabled>
            Search
          </Button>
        </div>

        <p className="mt-3 text-xs text-muted-foreground">
          Search &amp; web-app toggle coming soon.
        </p>
      </div>
    </main>
  );
}
