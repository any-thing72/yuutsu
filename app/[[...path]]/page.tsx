import Reader from "../reader";
import Desk from "../desk";
export const dynamic = "force-dynamic";
import type { Metadata } from "next";
import { media } from "../../lib/model";
import { siteOrigin } from "../../lib/site";
import { articleForSearch } from "../../lib/public-articles";

function publication(path: string[]) {
  if (path.length === 2 && path[0] === "article")
    return articleForSearch(path[1]);
}

export async function generateMetadata({
  params,searchParams,
}: {
  params: Promise<{ path?: string[] }>;
 searchParams:Promise<Record<string,string>>
}): Promise<Metadata> {
  const { path = [] } = await params;
  if (path[0] === "privacy") return { title: "개인정보처리방침 | " + media };
  if (path[0] !== "article"){
    const titles:Record<string,string>={articles:"전체 기사",series:"1분 만화학 · 시리즈",policy:"댓글 및 이용정책",search:"검색",about:"소개",account:"내 서재",admin:"편집국"}
    const {category,market}=await searchParams
    const region=path[0]==="articles"&&category==="뉴스"&&(market==="jp"||market==="kr")?market:null
    const url=siteOrigin+"/"+path.map(encodeURIComponent).join("/")+(path[0]==="articles"&&category?"?category="+encodeURIComponent(category):"")+(region?"&market="+region:"")
    return {title:region?(region==="jp"?"일본":"한국")+" 발매 예정 | "+media:(path[0]==="articles"&&category||titles[path[0]]||"MANAZASHI")+" | "+media,alternates:{canonical:url,types:{"application/rss+xml":siteOrigin+"/rss.xml"}},robots:["admin","search","account"].includes(path[0])?{index:false}:undefined}
  }
  const article = await publication(path);
  if (!article) return { robots: { index: false } };
  const { title, description, url, date, image, category } = article;
  return {
    title: title + " | " + media,
    description,
    alternates: {
      canonical: url,
      types: { "application/rss+xml": siteOrigin + "/rss.xml" },
    },
    openGraph: {
      type: "article",
      title,
      description,
      url,
      siteName: media,
      locale: "ko_KR",
      publishedTime: date,
      section: category,
      images: [image||"/manazashi.png"],
    },
  };
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ path?: string[] }>;
  searchParams: Promise<Record<string, string | string[]>>;
}) {
  const { path = [] } = await params;
  const article = await publication(path);
  const schema = article && {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: article.title,
    description: article.description,
    mainEntityOfPage: article.url,
    url: article.url,
    datePublished: article.date,
    articleSection: article.category,
    inLanguage: "ko-KR",
    image: article.image,
    publisher: { "@type": "Organization", name: media, url: siteOrigin },
  };
  const q = Object.fromEntries(
    Object.entries(await searchParams).map(([k, v]) => [
      k,
      Array.isArray(v) ? v[0] : v,
    ]),
  );
  return path[0] === "admin" ? (
    <Desk path={path} q={q} />
  ) : (
    <>
      {schema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(schema).replace(/</g, "\\u003c"),
          }}
        />
      )}
      <Reader path={path} q={q} />
    </>
  );
}
