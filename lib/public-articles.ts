import {readerEdition} from "./editions"
import { cache } from "react";
import { z } from "zod";
import { sql } from "./db";
import type { Article } from "./model";
import { siteOrigin } from "./site";

// The only entity fields included in a release note are explicitly public.
export const publicNote = sql`(select jsonb_build_object('name',e.name,'url',e.official,'text',e.facts->>'공개용 작품 소개')
  from manga_entities e where p.data->>'category'='뉴스' and e.kind='작품'
  and e.checked<=current_date and e.official like 'https://%' and length(e.facts->>'공개용 작품 소개') between 1 and 200
  and (position(('『'||e.name||'』') in (p.data->>'title'))>0 or
  (nullif(e.original,'') is not null and position(('『'||e.original||'』') in (p.data->>'title'))>0))
  order by e.checked desc,e.id limit 1)`;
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
  const { title, category, cover, blocks, summary } = readerEdition(row.data);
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
  const rows=await sql<Publication[]>`
    select id, data||jsonb_build_object('workNote',${publicNote}) as data, published_at from published p where ${publicArticle}
    order by published_at desc, id desc limit 50`;
  return rows.map(r=>({...r,data:readerEdition(r.data)}))
}
