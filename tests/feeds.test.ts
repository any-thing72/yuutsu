import { test } from "node:test";
import assert from "node:assert/strict";
import { parseJump, parseFeed, natalie } from "../lib/manga-feeds";
const day = "2027-01-01";
const card = (
  date = "2027年01月04日(月)発売",
  url = "/j/rensai/_list/example/",
) =>
  `<p>${date}</p><ul><li><article class="c-newInfoCard"><a class="c-newInfoCard__link" href="${url}"><h3 class="c-newInfoCard__title">作例【2】</h3><p class="c-newInfoCard__text">例作者</p></a></article></li></ul>`;
test("official calendar checks series URL, date, weekday, volume and conflicting schedules", () => {
  const [row] = parseJump(card() + card(), day);
  assert.equal(row.release?.date, "2027-01-04");
  assert.equal(row.release?.volume, 2);
  assert.equal(
    parseJump(card() + card("2027年01月05日(火)発売"), day).length,
    0,
  );
  for (const html of [
    card("2027年01月04日(火)発売"),
    card("2027年01月04日(月)発売延期"),
    card(undefined, "https://example.org/"),
    card().replace("【2】", ""),
  ])
    assert.throws(() => parseJump(html, day));
});
test("RSS keeps timely same-origin links only and ignores copy, merch, tracking and images", () => {
  const item = (title: string, path: string) =>
    `<item><title>${title}</title><pubDate>Wed, 30 Dec 2026 15:00:27 +0000</pubDate><link>${path}</link><description>do not store</description></item>`;
  const xml =
    "<rss>" +
    item("新連載", "https://websunday.net/99/?utm_source=x") +
    item("新連載", "https://websunday.net/99/") +
    item("新連載", "https://other.example/story") +
    item("グッズ発売", "https://websunday.net/88/") +
    "</rss>";
  const provider = "쇼가쿠칸 · 웹 선데이";
  const result = parseFeed(provider, xml, day);
  assert.equal(result.length, 1);
  assert.equal(result[0].note, "");
  assert.equal(result[0].date, "2026-12-31");
  assert.equal(parseFeed(provider, xml, "2027-02-01").length, 0);
  assert.doesNotMatch(JSON.stringify(result), /do not store|utm_source/);
  assert.throws(() =>
    parseFeed(provider, "<html>Human Verification</html>", day),
  );
});
test("Atom and indexed reports remain leads; reject forged attribution", () => {
  const atom =
    '<feed><entry><title>読切</title><published>2026-12-30T00:00:00+09:00</published><link rel="alternate" href="https://blog.www.sunday-webry.com/entry/20261230"/></entry></feed>';
  assert.equal(
    parseFeed("쇼가쿠칸 · 선데이 웨브리", atom, day)[0].release,
    undefined,
  );
  const item =
    '<item><title>新連載 - ナタリー</title><pubDate>Thu, 31 Dec 2026 01:01:00 GMT</pubDate><link>https://news.google.com/rss/articles/id?oc=5</link><source url="https://natalie.mu">ナタリー</source></item>';
  assert.equal(parseFeed(natalie, item, day)[0].release, undefined);
  assert.throws(() =>
    parseFeed(
      natalie,
      item.replace("natalie.mu", "natalie.mu.example.org"),
      day,
    ),
  );
});
import { confirmJump } from "../lib/manga-feeds";
test("web automation requires a second matching Jump listing, valid ISBN when linked and future date", () => {
  const [row] = parseJump(card(), day);
  const html =
    '<article class="c-comicsCard">作例【2】 2027年1月4日(月)発売予定 <a href="https://www.shueisha.co.jp/books/items/contents.html?isbn=978-4-08-885318-5">紙版</a></article>';
  assert.equal(
    confirmJump(row, html.replace(/<a .+<\/a>/, ""), day)?.isbn,
    null,
  );
  assert.equal(confirmJump(row, html, day)?.isbn, "9784088853185");
  for (const other of [
    html + html,
    html.replace("318-5", "318-4"),
    html.replace("2】", "3】"),
    html.replace("4日", "5日"),
    html.replace("予定", "延期"),
    html.replace("shueisha", "other"),
  ])
    assert.equal(confirmJump(row, other, day), undefined);
  assert.equal(confirmJump(row, html, "2027-01-04"), undefined);
  assert.equal(
    confirmJump({ ...row, provider: natalie }, html, day),
    undefined,
  );
});
test("Kodansha listings without structured authors remain private", () => {
  const [item] = parseFeed(
    "고단샤 · 매거진 신간",
    '<main><div class="term-set">2027/01/15発売 <div class="comic">作例（２） 作者 購入する</div></div></main>',
    day,
  );
  assert.equal(item.title, "作例（２）");
  assert.equal(item.release, undefined);
  assert.equal(item.date, "2027-01-15");
});

import { confirmSchedule, kodansha } from "../lib/manga-feeds";
test("publisher schedule must confirm the precise future standard edition twice", () => {
  const listing = (date = "2027/01/15", title = "作例（２）") =>
    '<main><div class="term-set">' +
    date +
    '発売 <div class="comic"><div class="title">' +
    title +
    '</div> <div class="creator">作者</div> 購入する</div></div></main>';
  const sub = listing(undefined, "作例（２） ～副題～");
  const [regular] = parseFeed(
    kodansha,
    sub + listing(undefined, "作例（２）エキスパンションパス"),
    day,
  );
  assert.ok(confirmSchedule(regular, sub, day));
  assert.equal(
    parseFeed(kodansha, listing(undefined, "作例（２） 限定版"), day)[0]
      .release,
    undefined,
  );
  const [item] = parseFeed(kodansha, listing(), day);
  assert.ok(confirmSchedule(item, listing(), day));
  assert.equal(confirmSchedule(item, listing(), "2027-01-15"), undefined);
  assert.equal(confirmSchedule(item, listing("2027/01/16"), day), undefined);
  assert.equal(
    confirmSchedule(item, listing().replace("作者", "別人"), day),
    undefined,
  );
  assert.equal(
    confirmSchedule(item, listing() + listing("2027/01/16"), day),
    undefined,
  );
});
