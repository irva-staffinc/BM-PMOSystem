import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { IBM_Plex_Mono, Inter } from "next/font/google";
import "./globals.css";

// Inter variabel dipakai pada bobot ringan (400–480); hierarki dari ukuran & warna, bukan tebal.
const sans = Inter({ subsets: ["latin"], variable: "--font-sans" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "Irva Stream — KPI Tracker",
  description: "Pelacakan KPI berbasis progres untuk Business Manager dan tim PMO",
};

// viewport-fit=cover: konten memakai seluruh layar iPhone; area notch/home bar diatur lewat env(safe-area-inset-*).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0B1B3D",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id" className={`${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
