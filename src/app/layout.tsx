import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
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
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
