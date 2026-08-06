import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/theme-provider";
import { LanguageProvider } from "@/lib/i18n";
import { Toaster } from "@/components/ui/sonner";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Mind Vault · Local AI-assisted note vault",
  description:
    "A local AI-assisted vault for notes, commands, instructions, links, and encrypted sensitive entries.",
  keywords: [
    "Mind Vault",
    "notes",
    "AI",
    "password vault",
    "local-first",
    "second brain",
  ],
  authors: [{ name: "Sergiy Shevchenko" }],
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
    apple: "/favicon.svg",
  },
  openGraph: {
    title: "Mind Vault · Local AI-assisted note vault",
    description:
      "A local AI-assisted vault with encrypted sensitive entries and natural-language search.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        // Browser extensions (Grammarly, password managers, etc.) inject
        // `data-*` attributes into <body> after SSR but before hydration —
        // e.g. `data-gr-ext-installed`, `data-new-gr-c-s-check-loaded`.
        // That causes a hydration mismatch warning. suppressHydrationWarning
        // on <body> silences these extension-driven attribute diffs without
        // hiding real mismatches in our own markup.
        suppressHydrationWarning
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        <LanguageProvider>
          <ThemeProvider>
            {children}
            <Toaster position="bottom-right" richColors closeButton />
          </ThemeProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
