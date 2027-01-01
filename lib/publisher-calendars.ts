import { load } from "cheerio";
import type { Lead } from "./manga-feeds";
import { dayAt, koreaDay } from "./trend-metrics";
import { editions } from "./editions";
import { workNotes } from "./releases";

export const calendars = {
  "고단샤 · 종이책 발매표": "https://www.kodansha.co.jp/comic/calendar",
  "쇼가쿠칸 · 코믹스": "https://shogakukan-comic.jp/release",
  "KADOKAWA · 코믹스":
    "https://www.kadokawa.co.jp/calendar/?target=&largeGenre=13",
  "스퀘어에닉스 · 발매 예정":
    "https://magazine.jp.square-enix.com/top/calendar/",
  "하쿠센샤 · 신간": "https://www.hakusensha.co.jp/shinkan/",
  "아키타쇼텐 · 발매 예정": "https://www.akitashoten.co.jp/books/upcoming",
};
export type Calendar = keyof typeof calendars;
export function isCalendar(p: string): p is Calendar {
  return Object.hasOwn(calendars, p);
}
export function calendarUrl(p: Calendar, today = koreaDay()) {
  return (
    calendars[p] +
    (p === "고단샤 · 종이책 발매표"
      ? "/" + today.slice(0, 7).replace("-", "")
      : "")
  );
}
const normalize = (s: string) => s.replace(/\s+/g, " ").trim();
export function parseCalendar(
  provider: Calendar,
  html: string,
  today = koreaDay(),
): Lead[] {
  const $ = load(html);
  const origin = calendarUrl(provider, today);
  const list = new Map<string, Lead>(),
    conflicts = new Set<string>();
  const [year, month] = today.split("-");
  let recognized = 0;
  function add(label: string, authors: string, dateParts: string[], path = "") {
    const date = dateParts.map((x) => x.padStart(2, "0")).join("-");
    if (
      !/^20\d\d-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      dayAt(date, 0) !== date
    )
      return;
    recognized++;
    if (date <= today || date > dayAt(today, 90)) return;
    const title = normalize(label),
      author = normalize(authors);
    if (
      !title ||
      title.length > 170 ||
      !author ||
      author.length > 240 ||
      /未定|中止|延期|特装版|限定版|電子版|画集|グッズ|写真集|小説|ノベル|雑誌|ムック|ファンブック|公式ガイド|<|>|https?:/i.test(
        title + author,
      )
    )
      return;
    const numbered = title.match(
      /^(.+?)(?:\s*[(（]([０-９0-9]{1,3})[)）]|\s*第([０-９0-9]{1,3})巻|\s+([０-９0-9]{1,3})巻?)(?:\s+～[^～]+～)?$/,
    );
    if (!numbered) return;
    const work = numbered[1].trim(),
      volume = Number(
        (numbered[2] || numbered[3] || numbered[4]).normalize("NFKC"),
      );
    if (!work || !volume) return;
    const key = work + "【" + volume + "】";
    const sourceUrl = path
      ? new URL(path, origin).href
      : origin + "#:~:text=" + encodeURIComponent(title);
    if (
      new URL(sourceUrl).origin !== new URL(origin).origin ||
      sourceUrl.length > 1800
    )
      return;
    if (
      list.has(key) &&
      (list.get(key)?.date !== date || list.get(key)?.authors !== author)
    )
      conflicts.add(key);
    // The general calendars also contain imports and titles in other media.
    // Only treat a known Japanese series as verified for hands-off release.
    const known =
      editions.has(work) ||
      workNotes({
        title: "『" + work + "』",
        category: "뉴스",
        releaseMarket: "jp",
      }).length > 0;
    list.set(key, {
      provider,
      title: key,
      authors: author,
      date,
      sourceUrl,
      note: "",
      rights: "공식 신간표 · 서지 사실과 원문 링크만 사용",
      release: known
        ? { market: "jp", work, volume, date, author, seriesUrl: origin }
        : undefined,
    });
  }
  switch (provider) {
    case "고단샤 · 종이책 발매표":
      $("a[href*='/comic/products/']").each((_, e) => {
        const p = $(e).children("p"),
          d = normalize(p.eq(0).text()).match(/^(20\d\d)年(\d+)月(\d+)日発売$/);
        if (d && /定価/.test(p.eq(3).text()))
          add(p.eq(1).text(), p.eq(2).text(), d.slice(1), $(e).attr("href"));
      });
      break;
    case "하쿠센샤 · 신간":
      $("tr").each((_, e) => {
        const row = $(e),
          a = row.find('a[href*="/comicslist/"]').first(),
          d = row.find(".releaseDate").text().trim().split(".");
        if (a.length && d.length === 3)
          add(a.text(), row.find("td").eq(1).text(), d, a.attr("href"));
      });
      break;
    case "스퀘어에닉스 · 발매 예정":
      $("li .dates").each((_, e) => {
        const row = $(e).closest("li");
        if (
          /定価/.test(row.text()) &&
          !/ゲーム|ノベル|書籍/.test(row.find(".tit01").text())
        )
          add(
            row.find(".tit02").text(),
            row.find(".moreTxt").text(),
            $(e).text().trim().split("."),
          );
      });
      break;
    case "쇼가쿠칸 · 코믹스":
      $("ul.new_comic li").each((_, e) => {
        const row = $(e),
          d = normalize(row.find(".sc_release_date").text()).match(
            /^(\d+)\/(\d+)発売$/,
          );
        const path = row.find("a[href^='/book?isbn=']").attr("href");
        if (
          path &&
          d &&
          Number(d[1]) === Number(month) &&
          row.children("p").find("em").length
        )
          add(
            row.children("p").text(),
            row.children("span").text(),
            [year, d[1], d[2]],
            path,
          );
      });
      break;
    case "KADOKAWA · 코믹스": {
      const ym = $("title")
        .text()
        .match(/コミック.*?(20\d\d)年(\d+)月/);
      if (ym)
        $(".calendar-book-detail").each((_, e) => {
          const row = $(e),
            day = row
              .closest(".calendar-result-list")
              .parent()
              .prev(".calendar-day")
              .find("p")
              .first()
              .text()
              .trim();
          if (
            row.find(".large-genre-13").length &&
            row.find(".book-info-price").text().includes("定価")
          )
            add(
              row.find(".book-title").text(),
              row.find(".book-auther").text(),
              [ym[1], ym[2], day],
            );
        });
      break;
    }
    case "아키타쇼텐 · 발매 예정":
      if (
        $("button")
          .toArray()
          .some((e) => $(e).text().trim() === Number(month) + "月")
      )
        $("a[href^='/books/978']").each((_, e) => {
          const a = $(e),
            day = a
              .parent()
              .parent()
              .children()
              .first()
              .find("a")
              .first()
              .find("span")
              .first()
              .text()
              .trim();
          if (/^\d{1,2}$/.test(day))
            add(
              a.find("h3").text(),
              a.find("p").text(),
              [year, month, day],
              a.attr("href"),
            );
        });
      break;
  }
  if (!recognized) throw Error("format");
  return [...list].filter(([k]) => !conflicts.has(k)).map(([, v]) => v);
}
