import {gaSettings} from "../lib/ga-settings";
import { Measurement } from "./measurement";
import { siteOrigin } from "../lib/site";
import "@fontsource/noto-sans-kr/400.css";
import "@fontsource/noto-sans-kr/600.css";
import "@fontsource/noto-serif-kr/700.css";
import "./style.css";
import { media } from "../lib/model";
export const metadata = {
  title: media,
  alternates: { types: { "application/rss+xml": siteOrigin + "/rss.xml" } },
  other: {
    "naver-site-verification": "5fe3e0863087bf69dc226578e2e4add77e7a06fd",
  },
  verification: { google: "151Ki0rwck0U_yXixFReWRCa3CXjI3kJDE24Cz_mJ2k" },
  description: "우울과 정신건강을 연구로 읽는 교양 매거진",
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
