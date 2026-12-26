import "@fontsource/noto-sans-kr/400.css";
import "@fontsource/noto-sans-kr/600.css";
import "@fontsource/noto-serif-kr/700.css";
import "./style.css";
import { media } from "../lib/model";
export const metadata = {
  title: media,
  description: "우울과 정신건강을 연구로 읽는 교양 매거진",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
