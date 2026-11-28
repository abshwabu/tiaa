import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";

export const metadata = {
  title: "About — There Is An App",
  description: "How There Is An App discovers software and verifies download links.",
};

export default function AboutPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
          <Link href="/" className="text-sm font-semibold tracking-tight hover:opacity-80">
            There Is An App
          </Link>
          <ThemeToggle />
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-10">
        <h1 className="text-3xl font-bold tracking-tight">About There Is An App</h1>
        <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
          There Is An App helps you discover real software from a plain-language description of what
          you need. Instead of sifting through SEO listicles, you get a concise comparison of
          matching apps, how each one differs, and where to download it.
        </p>
        <section className="space-y-2 rounded-lg border bg-card p-4">
          <h2 className="text-base font-semibold">Important Safety Notes</h2>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>
              <strong>AI-generated results:</strong> App recommendations and summaries are generated
              by AI using live web search results and may occasionally be incomplete or outdated.
            </li>
            <li>
              <strong>Verify before installing:</strong> Always check the destination URL and
              publisher details before downloading or installing any software.
            </li>
            <li>
              <strong>Sideloading carries risk:</strong> Apps distributed outside official app
              stores (such as F-Droid, GitHub Releases, or direct APK downloads) are clearly flagged.
              Only install software from sources you trust.
            </li>
          </ul>
        </section>
      </main>
    </div>
  );
}
