import {gaSettings} from "../lib/ga-settings";
import { Measurement } from "./measurement";
import { siteOrigin } from "../lib/site";
import "@fontsource/noto-sans-kr/400.css";
import "@fontsource/noto-sans-kr/600.css";
import "@fontsource/noto-serif-kr/700.css";
import "./style.css";
import { media } from "../lib/model";
export const metadata = {
  title: media+" · MANAZASHI",
  metadataBase:new URL(siteOrigin),
  openGraph:{type:"website",siteName:media,title:"마나자시 · MANAZASHI",description:"만화를 바라보는 새로운 시선.",images:["/manazashi.png"]},
  twitter:{card:"summary_large_image",images:["/manazashi.png"]},
  alternates: { types: { "application/rss+xml": siteOrigin + "/rss.xml" } },
  other: {
    "naver-site-verification": "5fe3e0863087bf69dc226578e2e4add77e7a06fd",
  },
  verification: { google: "151Ki0rwck0U_yXixFReWRCa3CXjI3kJDE24Cz_mJ2k" },
  description: "일본 만화 전문 웹 매거진 마나자시 · 만화를 바라보는 새로운 시선.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>
        {!gaSettings().reason && <Measurement />}
        {children}
      </body>
    </html>
  );
}
