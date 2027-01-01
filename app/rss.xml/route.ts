import {workNotes} from "../../lib/releases"
import { media, type Article } from "../../lib/model";
import { articleUrl, recentArticles } from "../../lib/public-articles";
import { siteOrigin } from "../../lib/site";

export const dynamic = "force-dynamic";

function escape(text: string) {
  return text
    .replace(
      /[^\x09\x0a\x0d\x20-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu,
      "",
    )
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

// RSS description contains HTML. Escape user text before encoding the XML layer.
function body(article: Article) {
  const blocks = article.blocks.map(({ type, text, source }) => {
    if (type === "이미지") {
      return (
        '<img alt="' + escape(source || "편집 삽화") + '" src="' +
        escape(new URL(text, siteOrigin).href) +
        '" />'
      );
    }
    const tag = type === "소제목" ? "h2" : "p";
    return (
      "<" +
      tag +
      ">" +
      escape(text).replaceAll("\n", "<br />") +
      "</" +
      tag +
      ">" +
      (source ? "<small>" + escape(source) + "</small>" : "")
    );
  });
  for(const note of workNotes(article)) blocks.push("<p>"+escape(note.name+" · "+note.text)+" <a href=\""+escape(note.url)+"\">공식 작품 소개</a></p>")
  for (const ref of article.refs) {
    blocks.push(
      "<p>" + escape(ref.title + (ref.url ? " " + ref.url : "")) + "</p>",
    );
  }
  return blocks.join("\n");
}

export async function GET() {
  const rows = await recentArticles();
  const items = rows.map(({ id, data, published_at }) => {
    const link = escape(articleUrl(id));
    return `<item>
<title>${escape(data.title)}</title>
<link>${link}</link>
<guid isPermaLink="true">${link}</guid>
<pubDate>${published_at.toUTCString()}</pubDate>
<description>${escape(body(data))}</description>
</item>`;
  });
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${escape(media)}</title>
<link>${escape(siteOrigin)}/</link>
<atom:link href="${escape(siteOrigin)}/rss.xml" rel="self" type="application/rss+xml" />
<description>일본 만화 전문 웹 매거진 마나자시 · 만화를 바라보는 새로운 시선.</description>
<language>ko</language>
${items.join("\n")}
</channel>
</rss>`,
    {
      headers: {
        "Content-Type": "application/rss+xml; charset=utf-8",
        "Cache-Control": "no-store",
      },
    },
  );
}
