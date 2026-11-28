import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";

export const metadata = {
  title: "Terms of Use — There Is An App",
  description: "Terms of use and disclaimers for There Is An App.",
};

export default function TermsPage() {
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
      <main className="mx-auto max-w-3xl space-y-5 px-4 py-10 text-sm leading-relaxed text-muted-foreground sm:text-base">
        <h1 className="text-3xl font-bold tracking-tight text-foreground">Terms of Use</h1>
        <p>
          Results on There Is An App are AI-generated for informational purposes only and are
          provided &ldquo;as is&rdquo; without warranties of any kind.
        </p>
        <p>
          Although we perform automated server-side link checks, you are responsible for verifying
          download links, app authenticity, permissions, and licensing before installing any
          software. Sideloading apps from outside official app stores carries inherent security
          risks.
        </p>
      </main>
    </div>
  );
}
