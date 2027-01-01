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
import { marketFor } from "../lib/releases";
test("regional news tabs only classify scheduled book releases", () => {
  const article = {
    category: "뉴스",
    title: "『작품』 2권, 일본에서 1월 15일 발매 예정",
  };
  assert.equal(marketFor(article), "jp");
  assert.equal(
    marketFor({ ...article, title: "『일본 여행』 국내 정식 출간 예정" }),
    "kr",
  );
  assert.equal(
    marketFor({ ...article, title: "애니메이션 일본 방영 예정" }),
    "all",
  );
  assert.equal(marketFor({ ...article, category: "산업" }), "all");
  assert.equal(marketFor({ ...article, releaseMarket: "all" }), "all");
  assert.equal(
    marketFor({ ...article, title: "다음 달 출간 소식", releaseMarket: "kr" }),
    "kr",
  );
});

import { workNotes } from "../lib/releases";
test("confirmed works have short credited introductions and unrelated headlines stay unchanged", () => {
  for (const title of [
    "나와 로보코",
    "누에의 음양사",
    "엑소시스트 키요시",
    "썸원 헤르츠",
    "HAL FORMULA",
    "ウラのレポート",
    "グレイキースの魔界語訳録",
    "カノンマスター",
    "사카모토 데이즈",
    "여친, 빌리겠습니다",
    "블루록",
    "드림☆점보☆걸",
    "유메네커넥트",
    "쿠로이와 메다카에게 내 귀여움이 통하지 않아",
    "샹그릴라 프론티어",
    "ズレた解釈のぼくら",
  ]) {
    const [note] = workNotes({
      category: "뉴스",
      title: "『" + title + "』 1권 일본 발매 예정",
    });
    assert.ok(note.text.length > 30 && note.text.length < 155);
    assert.match(
      note.url,
      /^https:\/\/(www\.shonenjump\.com|(?:pocket\.)?shonenmagazine\.com)\//,
    );
  }
  assert.equal(
    workNotes({ category: "뉴스", title: "『블루록』 영화화" }).length,
    0,
  );
});

import {
  magazineLink,
  japaneseIntro,
  sourceAllowed,
} from "../lib/japanese-intros";
test("Japanese title lookup excludes ambiguous, unrelated and later volume copy", () => {
  const jumpUrl = "https://www.shonenjump.com/j/rensai/_list/example/";
  const pocket = "https://pocket.shonenmagazine.com/title/01234/episode/123456";
  const blurb =
    "小さな町で暮らす少年が、ある日出会った不思議な猫と一緒に旅に出る物語です。";
  const meta = (s: string) => '<meta name="description" content="' + s + '">';
  const html =
    meta(blurb) +
    '<article class="c-comicsCard">作例【2】 最新巻の結末</article>';
  assert.equal(japaneseIntro("作例", jumpUrl, html), blurb);
  assert.equal(japaneseIntro("作例外伝", jumpUrl, html), undefined);
  const index =
    '<main><section><div>作例</div><a href="' +
    pocket +
    '">読む</a></section></main>';
  assert.equal(magazineLink("作例", index), pocket);
  assert.equal(
    magazineLink("作例", index + index.replace("123456", "654321")),
    undefined,
  );
  assert.equal(
    magazineLink("作例", index.replace(".com/", ".com.other/")),
    undefined,
  );
  assert.equal(sourceAllowed("https://example.org/"), false);
  assert.equal(
    japaneseIntro("作例", pocket, meta("【第1話】始まり / " + blurb)),
    blurb,
  );
  assert.equal(
    japaneseIntro("作例", pocket, meta("【第12話】秘密 / " + blurb)),
    undefined,
  );
});

import { calendarLink } from "../lib/japanese-intros";
import { readerEdition } from "../lib/editions";
test("a volume's own preview works for a series missing from the serial index", () => {
  const url = "https://pocket.shonenmagazine.com/title/02901/episode/420905";
  const listing =
    '<main><div class="term-set"><div class="comic"><div class="title">アイドラトリィ（７）</div><a href="' +
    url +
    '">試し読み</a></div></div></main>';
  assert.equal(calendarLink("アイドラトリィ", listing), url);
  assert.equal(calendarLink("アイドラ", listing), undefined);
  assert.equal(
    calendarLink(
      "アイドラトリィ",
      listing + listing.replace("420905", "999999"),
    ),
    undefined,
  );
  for (const label of [
    "Lesson.1",
    "#1",
    "一番",
    "1羽目",
    "第1夜",
    "1話",
    "第11夜",
    "Lesson.10",
    "#12",
  ]) {
    const note = japaneseIntro(
      "作例",
      url,
      '<meta name="description" content="【' +
        label +
        '】始まり / 小さな町で暮らす少年が、ある日出会った不思議な猫と一緒に旅に出る物語です。 / マガポケ | 少年マガジン公式無料漫画アプリ">',
    );
    assert.equal(!!note, !["第11夜", "Lesson.10", "#12"].includes(label));
  }
});
test("all February series have an introduction, including works without Korean titles", () => {
  for (const name of [
    "よわよわ先生",
    "黙示録の四騎士",
    "真夜中ハートチューン",
    "魔法使いの夜 ＷＩＴＣＨ ＯＮ ＴＨＥ ＨＯＬＹ ＮＩＧＨＴ",
    "千仙戦記",
    "ゼロとヒャク",
    "スルガメテオ",
    "カッコウの許嫁",
    "ガチアクタ",
    "灰仭巫覡",
    "青のミブロー新選組編ー",
    "アイドラトリィ",
  ]) {
    const a = {
      category: "뉴스",
      title: "『" + name + "』 1권, 일본에서 2월 17일 발매 예정",
    };
    assert.equal(workNotes(a).length, 1);
  }
  const data = readerEdition({
    id: "a",
    title: "『ゼロとヒャク』 5권, 일본에서 2월 17일 발매 예정",
    category: "뉴스",
    refs: [],
    blocks: [
      { type: "문단", text: "『ゼロとヒャク』 자동으로 등록한 일본판 소식" },
    ],
  });
  assert.match(data.title, /제로와 햐쿠/);
  assert.match(data.blocks[0].text, /ゼロとヒャク/);
});

import {
  dw,
  daewonList,
  noticeLinks,
  reservations,
} from "../lib/korean-schedules";
import { parseCalendar } from "../lib/publisher-calendars";
test("Korean monthly list preserves month precision and rejects unverified volumes", () => {
  const [notice] = noticeLinks(
    dw,
    '<a href="/front/event/noticeView?iIdx=120">2026-12-29 [공지] 1월 발행예정 작품목록</a>',
    day,
  );
  assert.equal(notice.date, "2027-01");
  const html =
    '<div class="view-tit">1월 발행예정 작품목록 2026-12-29</div><div class="view-contents">사카모토 데이즈 29<br>다른 작품 4<br>연기 1</div>';
  const [book, unknown] = daewonList(notice.sourceUrl, html, day);
  assert.equal(book.release?.date, "2027-01");
  assert.ok(confirmSchedule(book, html, day));
  assert.ok(!confirmSchedule(book, html.replace("29<br>", "30<br>"), day));
  assert.equal(unknown.release, undefined);
  assert.equal(daewonList(notice.sourceUrl, html, "2027-02-01").length, 0);
});
test("bookstore presales stay private and must match the publisher", () => {
  const html =
    '<title>YES24</title><div class="itemUnit"><span class="info_pubGrp"><b class="info_pub">소미미디어</b>2027년 1월</span><i class="gd_res">[만화]</i><em class="txt">예약판매</em><a class="gd_name" href="/product/goods/123">작품 1</a></div>';
  assert.equal(
    reservations("소미미디어 · 예약", html, day)[0].release,
    undefined,
  );
  assert.equal(reservations("학산문화사 · 예약", html, day).length, 0);
});
test("publisher listing requires matching future volume, creator and date", () => {
  const html =
    '<a href="/comic/products/123"><p>2027年1月15日発売</p><p>ブルーロック（４２）</p><p>作家</p><p>定価</p></a>';
  const p = "고단샤 · 종이책 발매표";
  const [lead] = parseCalendar(p, html, day);
  assert.ok(confirmSchedule(lead, html, day));
  assert.equal(confirmSchedule(lead, html.replace("15", "16"), day), undefined);
  assert.equal(parseCalendar(p, html, "2027-01-15").length, 0);
});
