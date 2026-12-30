import { cache } from "react";
import { z } from "zod";
import { sql } from "./db";
import type { Article } from "./model";
import { siteOrigin } from "./site";

export const publicArticle = sql`published_at <= now() and not paid`;
type Publication = { id: string; data: Article; published_at: Date };

export function articleUrl(id: string) {
  return siteOrigin + "/article/" + id;
}

export const articleForSearch = cache(async (id: string) => {
  if (!process.env.DATABASE_URL || !z.uuid().safeParse(id).success) return;
  const [row] = await sql<Publication[]>`
    select id, data, published_at from published
    where id = ${id} and ${publicArticle}`;
  if (!row) return;
  const { title, category, cover, blocks, summary } = row.data;
  const text =
    summary?.trim() ||
    blocks
      .filter((b) => b.type === "문단" || b.type === "정의")
      .map((b) => b.text)
      .join(" ") ||
    title;
  const chars = Array.from(text.replace(/\s+/g, " ").trim());
  return {
    title,
    category,
    description:
      chars.length > 155
        ? chars.slice(0, 154).join("").trimEnd() + "…"
        : chars.join(""),
    url: articleUrl(row.id),
    image: cover ? new URL(cover, siteOrigin).href : undefined,
    date: row.published_at.toISOString(),
  };
});

export async function recentArticles(): Promise<Publication[]> {
  if (!process.env.DATABASE_URL) return [];
  return sql<Publication[]>`
    select id, data, published_at from published where ${publicArticle}
    order by published_at desc, id desc limit 50`;
}
