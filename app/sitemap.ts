import { publicArticle } from "../lib/public-articles";
import type { MetadataRoute } from "next";
import { sql } from "../lib/db";
import { siteOrigin } from "../lib/site";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const paths = ["/", "/articles", "/about"];
  if (process.env.DATABASE_URL) {
    paths.push("/features", "/books", "/concepts");
    const rows = await sql<{ path: string }[]>`
      select '/article/' || id as path from published
        where ${publicArticle}
      union all
      select '/concepts/' || id from concepts where approved
      union all
      select (case when kind = '월간' then '/books/' else '/features/' end) || id
        from editorial_collections where approved and not paid
      order by path
    `;
    for (const row of rows) paths.push(row.path);
  }
  return paths.map((path) => ({ url: siteOrigin + path }));
}
