import type {Metadata, Viewport} from "next";
import "./globals.css";

const siteUrl = process.env.SITE_URL ?? "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "AURA 사진 기반 얼굴 분석 체험",
  description:
    "앱 설치 없이 사진 한 장으로 얼굴 균형과 톤 방향, 맞춤 메이크업 가이드를 확인해 보세요.",
  applicationName: "AURA",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
  openGraph: {
    title: "AURA 사진 기반 얼굴 분석 체험",
    description: "QR로 접속해 사진 한 장으로 나만의 뷰티 리포트를 확인하세요.",
    images: ["/og.png"],
    locale: "ko_KR",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "AURA 사진 기반 얼굴 분석 체험",
    description: "사진 한 장으로 확인하는 나만의 뷰티 리포트",
    images: ["/og.png"],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#f7f8f5",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
