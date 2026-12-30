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
  params,
}: {
  params: Promise<{ path?: string[] }>;
}): Promise<Metadata> {
  const { path = [] } = await params;
  if (path[0] === "privacy") return { title: "개인정보처리방침 | " + media };
  if (path[0] !== "article") return {};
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
      images: image ? [image] : [],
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
