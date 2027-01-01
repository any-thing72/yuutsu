import { krFeeds, dw, daewonList } from "./korean-schedules";
import { calendars, isCalendar, parseCalendar } from "./publisher-calendars";
import { load } from "cheerio";
import { dayAt, koreaDay } from "./trend-metrics";

const index = new URL("https://news.google.com/rss/search");
index.search = new URLSearchParams({
  q: "site:natalie.mu/comic/news when:14d",
  hl: "ja",
  gl: "JP",
  ceid: "JP:ja",
}).toString();
export const feeds = {
  ...calendars,
  ...krFeeds,
  "슈에이샤 · 점프 신간": "https://www.shonenjump.com/j/",
  "고단샤 · 매거진 신간": "https://shonenmagazine.com/comics/smaga/",
  "고단샤 · 주간 소년 매거진": "https://shonenmagazine.com/feed/",
  "쇼가쿠칸 · 웹 선데이": "https://websunday.net/feed/",
  "쇼가쿠칸 · 선데이 웨브리": "https://blog.www.sunday-webry.com/feed",
  "코믹 나탈리 · Google 뉴스 색인": index.href,
};
export type Provider = keyof typeof feeds;
export const kodansha: Provider = "고단샤 · 매거진 신간";
export const jump: Provider = "슈에이샤 · 점프 신간";
export const natalie: Provider = "코믹 나탈리 · Google 뉴스 색인";
export type Release = {
  market?: "jp" | "kr";
  work: string;
  volume: number;
  author: string;
  date: string;
  seriesUrl: string;
};
export type Lead = {
  provider: Provider;
  title: string;
  date: string;
  authors: string;
  sourceUrl: string;
  rights: string;
  note: string;
  release?: Release;
};
const clean = (v: string) => v.replace(/\s+/g, " ").trim();
function link(path: string, base: string) {
  if (!path.trim()) return;
  try {
    const u = new URL(path, base);
    if (
      u.origin !== new URL(base).origin ||
      u.username ||
      u.password ||
      u.pathname === "/"
    )
      return;
    u.hash = "";
    u.search = "";
    return u.href;
  } catch {
    return;
  }
}
const merchandise =
  /グッズ|プレゼント|キャンペーン|コラボカフェ|特典|抽選|ステッカー|ポップアップ|フェア|福袋|くじ|フィギュア|アクスタ|ぬいぐるみ|年賀状|無料公開|サイン会|チケット/;
const relevant =
  /新連載|連載|休載|再開|読切|読み切り|完結|最終回|漫画|マンガ|コミック|単行本|新刊|発売|アニメ化|映画化|ドラマ化|実写化|受賞|新人賞|大賞|ノミネート|電子書籍|創刊|休刊|廃刊|編集部/;
export function parseFeed(
  provider: keyof typeof feeds,
  xml: string,
  today = koreaDay(),
): Lead[] {
  if (provider === "고단샤 · 매거진 신간") return magazineSchedule(xml, today);
  if (provider === jump) return parseJump(xml, today);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error("format");
  const $ = load(xml, { xml: true });
  const entries = $("item,entry");
  if (!entries.length) throw Error("format");
  const found = new Map<string, Lead>();
  let valid = 0;
  for (const node of entries.toArray()) {
    const e = $(node);
    const title = clean(e.children("title").first().text()).replace(
      / - (コミック)?ナタリー$/,
      "",
    );
    const raw = e
      .children("link")
      .filter((_, l) => !$(l).attr("rel") || $(l).attr("rel") === "alternate")
      .first();
    const sourceUrl = link(
      raw.attr("href") || raw.text().trim(),
      feeds[provider],
    );
    const timestamp = Date.parse(
      e.children("published,pubDate").first().text(),
    );
    if (
      !sourceUrl ||
      !title ||
      title.length > 350 ||
      !Number.isFinite(timestamp)
    )
      continue;
    if (
      provider === natalie &&
      (e.children("source").attr("url")?.replace(/\/$/, "") !==
        "https://natalie.mu" ||
        !new URL(sourceUrl).pathname.startsWith("/rss/articles/"))
    )
      continue;
    const date = new Date(timestamp + 9 * 3600000).toISOString().slice(0, 10);
    valid++;
    if (
      date > today ||
      date < dayAt(today, -14) ||
      merchandise.test(title) ||
      !relevant.test(title)
    )
      continue;
    found.set(sourceUrl, {
      provider,
      title,
      date,
      authors: provider === natalie ? "ナタリー" : provider,
      sourceUrl,
      rights: "편집국 링크 확인용 · 원문과 이미지 복제 제외",
      note: "",
    });
  }
  if (!valid) throw Error("format");
  return [...found.values()].sort((a, b) => b.date.localeCompare(a.date));
}

export function parseJump(html: string, today = koreaDay()): Lead[] {
  const $ = load(html),
    base = feeds[jump];
  const found = new Map<string, Lead>();
  const conflicts = new Set<string>();
  let dated = 0;
  for (const el of $(".c-newInfoCard__title").toArray()) {
    const card = $(el).closest("article.c-newInfoCard");
    const label = clean(card.closest("ul").prev().text());
    const day =
      /^(\d{4})年(\d{2})月(\d{2})日[（(]([日月火水木金土])[）)]発売(?:予定)?$/.exec(
        label,
      );
    const name = /^(.+?)【([1-9]\d{0,2})】$/.exec(clean($(el).text()));
    const author = clean(card.find(".c-newInfoCard__text").first().text());
    const seriesUrl = link(
      card.find("a.c-newInfoCard__link").attr("href") || "",
      base,
    );
    if (
      !name ||
      !day ||
      !seriesUrl ||
      !seriesUrl.startsWith(base + "rensai/") ||
      !author
    )
      continue;
    const date = day.slice(1, 4).join("-");
    if (
      !Number.isFinite(Date.parse(date)) ||
      dayAt(date, 0) !== date ||
      "日月火水木金土"[new Date(date).getUTCDay()] !== day[4]
    )
      continue;
    const work = name[1].trim(),
      volume = Number(name[2]);
    if (
      !work ||
      work.length > 100 ||
      author.length > 120 ||
      /https?:|[<>\u0000-\u001f]|発売延期|発売中止|小説|ファンブック|画集|特装版|公式ガイド/i.test(
        work + author + label,
      )
    )
      continue;
    dated++;
    const title = work + "【" + volume + "】";
    const sourceUrl = base + "#:~:text=" + encodeURIComponent(title);
    if (
      found.has(sourceUrl) &&
      (found.get(sourceUrl)?.date !== date ||
        found.get(sourceUrl)?.authors !== author ||
        found.get(sourceUrl)?.release?.seriesUrl !== seriesUrl)
    )
      conflicts.add(sourceUrl);
    found.set(sourceUrl, {
      provider: jump,
      title,
      date,
      authors: author,
      sourceUrl,
      rights:
        "슈에이샤 공식 일정 · 일본판 서지 사실만 사용, 원문과 이미지 전재 제외",
      note:
        "슈에이샤 주간 소년 점프 단행본 일정에 기재된 일본판 발매일은 " +
        date +
        "이다. 작품과 권수는 " +
        title +
        ", 작가 표기는 " +
        author +
        "이다. 한국어판 일정은 이 자료로 확인할 수 없다.",
      release: { work, volume, author, date, seriesUrl },
    });
  }
  if (!dated) throw Error("format");
  return [...found.values()]
    .filter(
      (x) =>
        !conflicts.has(x.sourceUrl) &&
        x.date >= dayAt(today, -7) &&
        x.date <= dayAt(today, 90),
    )
    .sort((a, b) => a.date.localeCompare(b.date));
}

export async function download(url: string) {
  const r = await fetch(url, {
    headers: { "User-Agent": "MANAZASHI/1.0 (+https://yuutsu.vercel.app)" },
    redirect: "error",
    signal: AbortSignal.timeout(18000),
  });
  if (!r.ok) throw Error("HTTP " + r.status);
  if (!r.body) throw Error("format");
  const parts: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
    if ((bytes += chunk.byteLength) > 4000000) throw Error("size");
    parts.push(Buffer.from(chunk));
  }
  return Buffer.concat(parts).toString("utf8");
}
export async function readFeed(provider: keyof typeof feeds) {
  return parseFeed(provider, await download(feeds[provider]));
}

export function isbn13(value: string) {
  const digits = value.replaceAll("-", "");
  return (
    /^97[89]\d{10}$/.test(digits) &&
    [...digits].reduce((n, d, i) => n + Number(d) * (i % 2 ? 3 : 1), 0) % 10 ===
      0
  );
}

// A missing catalogue link does not establish print format. Never ignore a malformed ISBN.
export function confirmJump(lead: Lead, html: string, today = koreaDay()) {
  const r = lead.release;
  if (
    lead.provider !== jump ||
    !r ||
    r.date <= today ||
    r.date !== lead.date ||
    !/^https:\/\/www\.shonenjump\.com\/j\/rensai\/_list\/[a-zA-Z0-9_-]+\/$/.test(
      r.seriesUrl,
    )
  )
    return;
  const $ = load(html);
  const matches = $("article.c-comicsCard").filter((_, e) =>
    clean($(e).text()).startsWith(lead.title + " "),
  );
  if (matches.length !== 1) return;
  const text = clean(matches.text()).slice(lead.title.length).trim();
  const match =
    /^(\d{4})年(\d{1,2})月(\d{1,2})日[（(]([日月火水木金土])[）)]発売予定(?:\s|$)/.exec(
      text,
    );
  if (
    !match ||
    /延期|中止|未定|変更/.test(text) ||
    match
      .slice(1, 4)
      .map((x) => x.padStart(2, "0"))
      .join("-") !== lead.date ||
    "日月火水木金土"[new Date(lead.date).getUTCDay()] !== match[4]
  )
    return;
  const href = matches.find("a[href*='?isbn=']").first().attr("href") ?? "";
  if (!href && !matches.find("a[href*=isbn]").length && /発売予定$/.test(text))
    return { isbn: null, bookUrl: null };
  const code =
    /^https:\/\/www\.shueisha\.co\.jp\/books\/items\/contents\.html\?isbn=([\d-]+)$/.exec(
      href,
    )?.[1];
  if (code && isbn13(code))
    return { isbn: code.replaceAll("-", ""), bookUrl: href };
}

// Use only regular volumes with a dedicated title and author in a dated schedule.
function magazineSchedule(html: string, today: string) {
  const provider = "고단샤 · 매거진 신간";
  const $ = load(html);
  const result = new Map<string, Lead>();
  const conflict = new Set<string>();
  let dated = 0;
  for (const term of $("main .term-set").toArray()) {
    const label = clean($(term).text()).match(/^(\d{4}\/\d{2}\/\d{2})発売/);
    if (!label) continue;
    const date = label[1].replaceAll("/", "-");
    if (!Number.isFinite(Date.parse(date)) || dayAt(date, 0) !== date) continue;
    for (const book of $(term).find(".comic").toArray()) {
      const title = clean($(book).text()).match(
        /^(.{1,110}?（[０-９0-9]{1,3}）)(?=\s|$)/u,
      )?.[1];
      if (!title || /[<>]|特装版|小説|画集/.test(title)) continue;
      dated++;
      if (date < dayAt(today, -7) || date > dayAt(today, 90)) continue;
      const sourceUrl =
        feeds[provider] + "#:~:text=" + encodeURIComponent(title);
      const heading = clean($(book).children(".title").text()),
        byline = clean($(book).children(".creator").text());
      const number = /^(.+?)（([０-９0-9]{1,3})）$/u.exec(title)!;
      const volume = Number(number[2].normalize("NFKC"));
      const author = byline || "";
      const confirmed =
        (heading === title ||
          (heading.startsWith(title) &&
            /^～[^～]{1,90}～$/u.test(heading.slice(title.length).trim()))) &&
        volume > 0 &&
        author.length > 0 &&
        author.length <= 100 &&
        !/購入|試し読み|https?:|[<>]/.test(author) &&
        !/延期|中止|変更|未定|特装版|限定版|特別版|エキスパンションパス|小説|画集|ガイドブック/.test(
          clean($(book).text()),
        );
      if (result.has(sourceUrl)) conflict.add(sourceUrl);
      result.set(sourceUrl, {
        provider,
        sourceUrl,
        date,
        title,
        authors: confirmed ? author : "",
        release: confirmed
          ? {
              work: number[1],
              author,
              volume,
              date,
              seriesUrl: feeds[kodansha],
            }
          : undefined,
        rights:
          "고단샤 단행본 일정 · 원문 확인용 링크, 이미지와 본문 전재 제외",
        note: "",
      });
    }
  }
  if (!dated) throw Error("format");
  return [...result.values()].filter((x) => !conflict.has(x.sourceUrl));
}

export function confirmSchedule(lead: Lead, html: string, today = koreaDay()) {
  const r = lead.release;
  if (!r) return;
  if (lead.provider === dw || isCalendar(lead.provider)) {
    const fresh =
      lead.provider === dw
        ? daewonList(r.seriesUrl, html, today)
        : parseCalendar(lead.provider, html, today);
    const match = fresh.find((l) => l.sourceUrl === lead.sourceUrl);
    const other = match?.release;
    if (
      !match ||
      !other ||
      match.title !== lead.title ||
      match.date !== lead.date ||
      match.authors !== lead.authors ||
      other.market !== r.market ||
      other.work !== r.work ||
      other.volume !== r.volume ||
      other.author !== r.author ||
      other.date !== r.date ||
      other.seriesUrl !== r.seriesUrl
    )
      return;
    return { isbn: null, bookUrl: null };
  }
  if (r.market === "kr") return;
  if (lead.provider === jump) return confirmJump(lead, html, today);
  if (
    lead.provider !== kodansha ||
    !lead.release ||
    lead.date <= today ||
    lead.release.seriesUrl !== feeds[kodansha]
  )
    return;
  const current = magazineSchedule(html, today).find(
    (x) => x.sourceUrl === lead.sourceUrl,
  );
  if (
    !current?.release ||
    current.date !== lead.date ||
    current.title !== lead.title ||
    current.authors !== lead.authors ||
    current.release.work !== lead.release.work ||
    current.release.volume !== lead.release.volume ||
    current.release.author !== lead.release.author ||
    current.release.date !== lead.release.date
  )
    return;
  return { isbn: null, bookUrl: null };
}
