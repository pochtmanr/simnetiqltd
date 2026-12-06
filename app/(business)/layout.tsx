import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "../globals.css";
import { ThemeInitScript } from "@/components/theme-init-script";
import { BosI18nProvider } from "@/components/business-os/i18n-provider";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import { BOS_HTML_LANG } from "@/lib/business-os/i18n";

const inter = Inter({
  subsets: ["latin", "cyrillic", "cyrillic-ext"],
  weight: ["300", "400", "500", "700"],
  variable: "--font-inter",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin", "cyrillic"],
  weight: ["400", "500"],
  variable: "--font-jetbrains",
});

export const metadata: Metadata = {
  title: "Business OS",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  // The SVG follows the browser's light or dark theme, so the mark stays visible on either tab strip.
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function BusinessLayout({ children }: { children: React.ReactNode }) {
  const { locale, dictionary } = await loadBosI18n();

  return (
    // telegram-web-app.js writes data-theme and viewport variables onto <html> before hydration.
    // ThemeInitScript runs first for /admin and /login; /tg themeBoot overrides afterward.
    <html
      lang={BOS_HTML_LANG[locale]}
      className={`${inter.variable} ${jetbrainsMono.variable} h-full`}
      suppressHydrationWarning
    >
      <body className="min-h-full bg-bg font-sans text-text antialiased">
        <ThemeInitScript />
        <BosI18nProvider locale={locale} dictionary={dictionary}>
          {children}
        </BosI18nProvider>
      </body>
    </html>
  );
}
