import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "There Is An App",
  description:
    "Describe what you need in plain language and discover matching apps with differentiating descriptions and download sources.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
