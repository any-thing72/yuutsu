import { adapters } from "../lib/sources.ts";
const results = await adapters.Crossref("Japanese manga", 3);
if (!results.length) throw Error("Crossref 응답 확인 필요");
console.log("Crossref metadata", results.length);

// Only request public URLs on the production domain. Do not follow feed links off-site.
import { load } from "cheerio";
import assert from "node:assert/strict";
const origin = "https://yuutsu.vercel.app";
async function read(path) {
  const start = Date.now();
  const response = await fetch(origin + path, {
    redirect: "error",
    signal: AbortSignal.timeout(24000),
    headers: {
      "User-Agent": "MANAZASHI-check/1.0",
      Connection: "close",
      "Accept-Encoding": "identity",
    },
  });
  assert.equal(response.status, 200);
  console.log("headers", path, Date.now() - start, "ms");
  const html = await response.text();
  console.log(path, response.status, Date.now() - start, "ms");
  return html;
}
const [xml, map, news] = await Promise.all([
  read("/rss.xml"),
  read("/sitemap.xml"),
  read("/articles?category=" + encodeURIComponent("뉴스")),
]);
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
