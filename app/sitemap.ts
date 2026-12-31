import { publicArticle } from "../lib/public-articles";
import type { MetadataRoute } from "next";
import { sql } from "../lib/db";
import { siteOrigin } from "../lib/site";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const paths = ["/", "/articles", "/about"];
  if (process.env.DATABASE_URL) {
    paths.push("/series","/policy",...["뉴스","1분 만화학","비평 이론","창작","산업","작품 발견"].map(n=>"/articles?category="+encodeURIComponent(n)));
    const rows = await sql<{ path: string }[]>`
      select '/article/' || id as path from published
        where ${publicArticle}
      union all
      select '/series/' || id
        from editorial_collections e where approved and not paid and exists(select from collection_articles l join published p on p.id=l.article where l.collection=e.id and not p.paid and p.published_at<=now())
      order by path
    `;
    for (const row of rows) paths.push(row.path);
  }
  return paths.map((path) => ({ url: siteOrigin + path }));
}
