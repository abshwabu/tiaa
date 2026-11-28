import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";

export const metadata = {
  title: "Privacy Policy — There Is An App",
  description: "Privacy practices for There Is An App.",
};

export default function PrivacyPage() {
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
        <h1 className="text-3xl font-bold tracking-tight text-foreground">Privacy Policy</h1>
        <p>
          There Is An App does not require user accounts to search for apps. Search queries and
          returned results are stored in our database so shareable result links work and repeated
          searches can be served from cache.
        </p>
        <p>
          IP addresses are used strictly for short-lived rate limiting in memory/Redis and are not
          sold or shared with third parties. If optional privacy-friendly analytics (Plausible) is
          enabled by the site operator, it runs without cookies or cross-site tracking.
        </p>
        <p>
          Please avoid entering personal, confidential, or sensitive information into search
          queries or feedback notes.
        </p>
      </main>
    </div>
  );
}
