import { adapters } from "../lib/sources.ts";
const results = await adapters.Crossref("Japanese manga", 3);
if (!results.length) throw Error("Crossref 응답 확인 필요");
console.log("Crossref metadata", results.length);

// Only request public URLs on the production domain. Do not follow feed links off-site.
import { load } from "cheerio";
import assert from "node:assert/strict";
const origin = "https://yuutsu.vercel.app";
async function read(path) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const start = Date.now();
      const response = await fetch(origin + path, {
        redirect: "error",
        signal: AbortSignal.timeout(14000),
      });
      assert.equal(response.status, 200);
      const html = await response.text();
      console.log(path, response.status, Date.now() - start, "ms");
      return html;
    } catch (error) {
      console.warn(path, "attempt", attempt, error.name);
      if (attempt === 3) throw error;
    }
  }
}
const xml = await read("/rss.xml");
const map = await read("/sitemap.xml");
const news = await read("/articles?category=" + encodeURIComponent("뉴스"));
const rss = load(xml, { xml: true });
const sitemap = load(map, { xml: true });
const paths = new Set(
  sitemap("loc")
    .map((_, e) => sitemap(e).text())
    .get(),
);

const seen = new Set();
for (const item of rss("item").toArray()) {
  const body = rss(item).find("description").text();
  if (!body.includes("자동으로 등록한 일본판 소식")) continue;
  const link = rss(item).find("link").text();
  const path = new URL(link).pathname;
  assert.match(path, /^\/article\/[a-f0-9-]{36}$/);
  assert.ok(paths.has(origin + path));
  const isbn = body.match(/ISBN\s+(97[89]\d{10})/)?.[1];
  const key = isbn || rss(item).find("title").text();
  assert.ok(key && !seen.has(key));
  if (seen.size === 0) {
    assert.ok(news.includes(path));
    const html = await read(path);
    console.log("작품 소개",load(html)(".work-note p").length)
    assert.ok(
      (!isbn || html.includes(isbn)) &&
        /shonenjump[.]com|shonenmagazine[.]com/.test(html),
    );
  }
  seen.add(key);
}
console.log(
  "Public RSS and sitemap, unique upcoming edition notices",
  seen.size,
);
const route="/articles?category="+encodeURIComponent("뉴스")
for(const [market,label] of [["jp","일본 발매 예정"],["kr","한국 발매 예정"]]){
 const page=load(await read(route+"&market="+market))
 assert.equal(page(".news-markets [aria-current=page]").text(),label)
 console.log(label,page(".stories h3").length)
}
