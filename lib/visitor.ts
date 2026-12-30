export const visitorCookie = "yuutsu_analytics";
export function optedOut(cookie: string) {
  return cookie
    .split(";")
    .some((item) => item.trim() === visitorCookie + "=off");
}
export const googleCookie = "yuutsu_google";
export const memberCookie = "yuutsu_member";
export const enabled = (cookies: string, key: string) =>
  cookies.split(";").some((v) => v.trim() === key + "=on");
export const googleAllowed = (cookies: string) =>
  enabled(cookies, googleCookie);
// General pages use stable reserved targets so old article and collection keys remain unchanged.
export const pages = [
  "홈",
  "기사 목록",
  "기획 특집 목록",
  "월간 교양서 목록",
  "개념 사전",
  "소개",
  "개인정보",
  "검색",
];
export const sections = [
  "",
  "articles",
  "features",
  "books",
  "concepts",
  "about",
  "privacy",
  "search",
];
export const pageId = (i: number) =>
  "ffffffff-ffff-4fff-8fff-" + String(i + 1).padStart(12, "0");
export const sources = {
  google: "Google 검색",
  naver: "네이버 검색",
  search: "기타 검색엔진",
  x: "X",
  blog: "네이버 블로그",
  social: "기타 SNS",
  outside: "기타 외부 사이트",
  unknown: "직접 또는 출처 불명",
  internal: "사이트 내부 이동",
};
export type Source = keyof typeof sources;
export function classify(
  ref: string,
  origin: string,
  campaign: string | null,
): Source {
  try {
    const u = ref ? new URL(ref) : null;
    if (u?.origin === origin) return "internal";
    if (
      campaign &&
      ["google", "naver", "x", "blog", "social", "search"].includes(campaign)
    )
      return campaign as Source;
    if (!u) return "unknown";
    const matches = (...domains: string[]) =>
      domains.some((d) => u.hostname === d || u.hostname.endsWith("." + d));
    if (matches("blog.naver.com", "naverblog.com")) return "blog";
    if (matches("search.naver.com", "naver.com", "naver.me")) return "naver";
    if (matches("google.com", "google.co.kr")) return "google";
    if (matches("bing.com", "daum.net", "duckduckgo.com", "yahoo.com"))
      return "search";
    if (matches("x.com", "twitter.com", "t.co")) return "x";
    if (
      matches(
        "instagram.com",
        "threads.net",
        "threads.com",
        "facebook.com",
        "kakao.com",
        "youtube.com",
        "reddit.com",
        "linkedin.com",
      )
    )
      return "social";
    return "outside";
  } catch {
    return "unknown";
  }
}
