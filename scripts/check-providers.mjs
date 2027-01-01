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
let news = "";
const rss = load(xml, { xml: true });
const sitemap = load(map, { xml: true });
const paths = new Set(
  sitemap("loc")
    .map((_, e) => sitemap(e).text())
    .get(),
);

const route = "/articles?category=" + encodeURIComponent("뉴스");
for (const [market, label] of [
  ["jp", "일본 발매 예정"],
  ["kr", "한국 발매 예정"],
]) {
  const page = load(await read(route + "&market=" + market));
  assert.equal(page(".news-markets [aria-current=page]").text(), label);
  console.log(label, page(".stories h3").length);
  if (market === "jp") news = page.html();
  else {
    const first = page(".stories a[href^='/article/']").first().attr("href");
    if (first && /^\/article\/[a-f0-9-]{36}$/.test(first)) {
      const html = await read(first);
      console.log(
        "한국 발매 예정 첫 기사 작품 소개",
        load(html)(".work-note p").length,
      );
    }
  }
}

if (process.env.CHROME) {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({
    executablePath: process.env.CHROME,
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.route("**/*", (r) =>
      new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
    );
    for (const market of ["jp", "kr"]) {
      const res = await page.goto(origin + route + "&market=" + market, {
        waitUntil: "domcontentloaded",
        timeout: 25000,
      });
      assert.equal(res?.status(), 200);
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 840 });
        const rows = await page
          .locator(".news-markets a")
          .evaluateAll((links) =>
            links.map((l) => l.getBoundingClientRect().top),
          );
        assert.equal(rows.length, 3);
        assert.equal(new Set(rows).size, 1);
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      }
      console.log(
        market,
        "320 / 390 / 1280 px",
        await page.locator(".stories h3").count(),
        "articles",
      );
    }
  } finally {
    await browser.close();
  }
}
const domestic = rss("item")
  .toArray()
  .filter((item) =>
    rss(item).find("description").text().includes("대원씨아이의 월별 계획"),
  );
for (const item of domestic) {
  const link = rss(item).find("link").text();
  assert.ok(paths.has(link));
  const path = new URL(link).pathname;
  assert.match(path, /^\/article\/[a-f0-9-]{36}$/);
  const html = await read(path);
  assert.ok(html.includes("www.dwci.co.kr"));
  assert.ok(load(html)(".work-note p").length);
}
console.log("한국 월별 발행 예정 기사와 작품 소개 확인", domestic.length);
const releases = rss("item")
  .toArray()
  .filter((item) =>
    /일본에서 .*발매 예정/.test(rss(item).find("title").text()),
  );
const withNotes = releases.filter((item) =>
  rss(item).find("description").text().includes("공식 작품 소개"),
);
console.log(
  "Japanese releases with introductions",
  withNotes.length,
  "/",
  releases.length,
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
    console.log("작품 소개", load(html)(".work-note p").length);
    assert.ok(
      (!isbn || html.includes(isbn)) &&
        /shonenjump[.]com|shonenmagazine[.]com|kodansha[.]co[.]jp|shogakukan-comic[.]jp|kadokawa[.]co[.]jp|square-enix[.]com|hakusensha[.]co[.]jp|akitashoten[.]co[.]jp/.test(
          html,
        ),
    );
  }
  seen.add(key);
}
console.log(
  "Public RSS and sitemap, unique upcoming edition notices",
  seen.size,
);
