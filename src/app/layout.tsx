import type { Metadata } from "next";
import { getAppUrl } from "@/lib/config";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(getAppUrl()),
  title: "There Is An App",
  description:
    "Describe what you need in plain language and discover matching apps with differentiating descriptions and download sources.",
  openGraph: {
    title: "There Is An App",
    description:
      "Describe what you need in plain language and discover matching apps with differentiating descriptions and download sources.",
    type: "website",
  },
};

const THEME_INIT_SCRIPT = `
(function () {
  try {
    var saved = localStorage.getItem('tiaa-theme');
    var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (saved === 'dark' || (!saved && prefersDark)) {
      document.documentElement.classList.add('dark');
    }
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const plausibleDomain = process.env.PLAUSIBLE_DOMAIN?.trim();
  const plausibleSrc =
    process.env.PLAUSIBLE_SCRIPT_URL?.trim() || "https://plausible.io/js/script.js";

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        {plausibleDomain && (
          <script defer data-domain={plausibleDomain} src={plausibleSrc} />
        )}
      </head>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
