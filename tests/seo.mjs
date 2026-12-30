// Run against a running site with public articles: node tests/seo.mjs <origin>
import assert from "node:assert/strict";
import { load } from "cheerio";

const origin = new URL(process.argv[2]).origin;
async function get(path, type) {
  const res = await fetch(origin + path, {
    headers: { "User-Agent": "Googlebot" },
  });
  assert.equal(res.status, 200, path);
  assert.ok(res.headers.get("content-type").includes(type), path);
  return res.text();
}
const robots = await get("/robots.txt", "text/plain");
assert.ok(robots.includes("Sitemap: " + origin + "/sitemap.xml"));
const site = load(await get("/sitemap.xml", "xml"), { xml: true });
const urls = new Set(
  site("loc")
    .map((_, el) => site(el).text())
    .get(),
);
const feed = load(await get("/rss.xml", "application/rss+xml"), { xml: true });
const items = feed("channel > item");
assert.ok(items.length > 0 && items.length <= 50);
let previous = Infinity;
for (const el of items) {
  const item = feed(el);
  const url = item.find("link").text();
  assert.ok(urls.has(url) && url.startsWith(origin + "/article/"));
  assert.equal(item.find("guid").text(), url);
  const time = Date.parse(item.find("pubDate").text());
  assert.ok(time <= previous);
  previous = time;
  assert.ok(item.find("description").text().length);
}
const first = items.first();
const link = first.find("link").text();
for (const path of ["/", new URL(link).pathname + "?resume=1"]) {
  const page = load(await get(path, "text/html"));
  for (const name of ["naver-site-verification", "google-site-verification"])
    assert.ok(page('head meta[name="' + name + '"]').attr("content"));
  assert.equal(
    page('head link[type="application/rss+xml"]').attr("href"),
    origin + "/rss.xml",
  );
  if (path === "/") continue;
  const schema = JSON.parse(page('script[type="application/ld+json"]').text());
  assert.equal(schema["@type"], "Article");
  assert.equal(schema.headline, first.find("title").text());
  assert.ok(page("title").text().includes(schema.headline));
  assert.equal(
    schema.description,
    page('head meta[name="description"]').attr("content"),
  );
  assert.equal(schema.url, link);
  assert.equal(page('head link[rel="canonical"]').attr("href"), link);
  assert.equal(
    new Date(schema.datePublished).toUTCString(),
    first.find("pubDate").text(),
  );
}
console.log("SEO and RSS checks passed", items.length);
