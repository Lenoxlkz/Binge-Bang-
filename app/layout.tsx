import type { Metadata } from "next";
import { Plus_Jakarta_Sans, DM_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-display",
  display: "swap",
});

const dmSans = DM_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "BingeBang Kino",
  description:
    "Plugin de Kino para películas y series de BingeBang en Móvil y Android TV, con filtros por plataforma, calendario de estrenos, subtítulos en español y respaldo BingeAPI.",
  openGraph: {
    title: "BingeBang Kino",
    description:
      "Plugin de Kino para películas y series de BingeBang en Móvil y Android TV, con filtros por plataforma, calendario de estrenos, subtítulos en español y respaldo BingeAPI.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "BingeBang Kino",
    description:
      "Plugin de Kino para películas y series de BingeBang en Móvil y Android TV, con filtros por plataforma, calendario de estrenos, subtítulos en español y respaldo BingeAPI.",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="es"
      className={`${plusJakarta.variable} ${dmSans.variable} ${jetbrainsMono.variable} scroll-smooth`}
    >
      <body
        className="min-h-screen bg-[#0A0612] text-[#F4EEFF] font-sans antialiased selection:bg-[#B784F7]/30 selection:text-[#F4EEFF]"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
