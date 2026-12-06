import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Creative & AI Job Finder",
  description:
    "Discover vetted creative, video editing, social media, and AI-enabled roles directly from studio and company boards.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-stone-50 text-stone-900 antialiased">
        {children}
      </body>
    </html>
  );
}
