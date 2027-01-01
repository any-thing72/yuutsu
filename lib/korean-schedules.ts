import { load } from "cheerio";
import type { Lead } from "./manga-feeds";
import { dayAt, koreaDay } from "./trend-metrics";
import { editions } from "./editions";

const store = (name: string) =>
  "https://www.yes24.com/Product/Search?domain=BOOK&query=" +
  encodeURIComponent(name) +
  "&dispNo2=001001008&order=RECENT";
export const dw = "대원씨아이 · 발행예정작",
  ak = "AK코믹스 · 공식 공지",
  hs = "학산문화사 · 발행예정작";
export const krFeeds = {
  [dw]: "https://www.dwci.co.kr/front",
  [ak]: "https://www.amusementkorea.co.kr/bbs/board.php?bo_table=m04_03",
  [hs]: "https://www.haksanpub.co.kr/ko/community/2101_swork",
  "서울미디어코믹스 · 예약": store("서울미디어코믹스"),
  "소미미디어 · 예약": store("소미미디어"),
  "AK코믹스 · 예약": store("에이케이커뮤니케이션즈"),
  "학산문화사 · 예약": store("학산문화사"),
  "대원씨아이 · 예약": store("대원"),
};
export type Kr = keyof typeof krFeeds;
export const isKorean = (p: string): p is Kr => Object.hasOwn(krFeeds, p);
const labels: Record<string, RegExp> = {
  서울미디어코믹스: /^서울미디어코믹스(?:\(서울문화사\))?$/,
  소미미디어: /^소미미디어$/,
  AK코믹스:
    /^(?:AK코믹스|AK\(에이케이커뮤니케이션즈\)|에이케이커뮤니케이션즈|AK커뮤니케이션즈)$/i,
  학산문화사: /^학산문화사(?:\(단행본\))?$/,
  대원씨아이: /^대원(?:씨아이)?(?:\(주\))?$/,
};
const clean = (x: string) =>
  x
    .replace(/[\u200b\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
const rights = "공개 서지정보와 출처 링크만 기록 · 원문 및 이미지 전재 제외";
const month = (y: string, m: string) => y + "-" + m.padStart(2, "0");
const relevant = (date: string, today: string) =>
  date >= today.slice(0, 7) && date <= dayAt(today, 90).slice(0, 7);
export function reservations(provider: Kr, html: string, today = koreaDay()) {
  const $ = load(html);
  if (
    !/예스24|YES24/i.test($("title").text()) ||
    (!$(".itemUnit").length &&
      !/검색결과가 없습니다|검색 결과가 없습니다/.test($("body").text()))
  )
    throw Error("format");
  const items = new Map<string, Lead>();
  for (const e of $(".itemUnit").toArray()) {
    const card = $(e),
      a = card.find(".gd_name").first();
    const publisher = clean(card.find(".info_pub").first().text()).replace(
      /\s/g,
      "",
    );
    if (
      !labels[provider.split(" · ")[0]]?.test(publisher) ||
      clean(card.find(".gd_res").first().text()) !== "[만화]" ||
      !card
        .find("em.txt")
        .toArray()
        .some((x) => clean($(x).text()) === "예약판매")
    )
      continue;
    const path = a.attr("href") || "";
    const m = clean(card.find(".info_pubGrp").text()).match(
      /(20\d\d)년\s*(\d{1,2})월/,
    );
    const title = clean(a.text());
    if (
      !/^\/product\/goods\/\d+$/i.test(path) ||
      !m ||
      !title ||
      title.length > 230 ||
      /세트|합본|박스판|화보집|아트북|웹툰|굿즈|캘린더/.test(title)
    )
      continue;
    const date = month(m[1], m[2]);
    if (!relevant(date, today)) continue;
    const sourceUrl = "https://www.yes24.com" + path.toLowerCase();
    items.set(sourceUrl, {
      provider,
      title,
      date,
      sourceUrl,
      authors: clean(card.find(".info_auth").first().text()).slice(0, 160),
      rights:
        rights + " · 예스24 예약 단계, 일본 원작 및 출판사 일정 확인 필요",
      note: "",
    });
  }
  return [...items.values()];
}

export function noticeLinks(
  provider: typeof dw | typeof ak | typeof hs,
  html: string,
  today = koreaDay(),
) {
  const $ = load(html);
  const found = new Map<string, Lead>();
  for (const el of $("a[href]").toArray()) {
    const title = clean($(el).text());
    let u: URL;
    try {
      u = new URL($(el).attr("href")!, krFeeds[provider]);
    } catch {
      continue;
    }
    if (
      u.origin !== new URL(krFeeds[provider]).origin ||
      u.username ||
      u.password
    )
      continue;
    const path = u.pathname + u.search;
    let date = "";
    if (
      provider === dw &&
      /^\/front\/event\/noticeView\?iIdx=\d+$/.test(path)
    ) {
      const m = title.match(/(20\d\d)-(\d\d)-\d\d.*?(\d{1,2})월\s*발행\s*예정/);
      if (!m) continue;
      date = month(String(+m[1] + (+m[2] === 12 && +m[3] === 1 ? 1 : 0)), m[3]);
    } else if (
      (provider === hs &&
        /^\/ko\/community\/2101_swork\/\d+$/.test(u.pathname)) ||
      (provider === ak &&
        /^\/bbs\/board\.php\?bo_table=m04_03&wr_id=\d+$/.test(path))
    ) {
      const m = title.match(
        /(20\d\d)년\s*(\d{1,2})월\s*(?:전자책\s*)?(?:신간|발행\s*예정)/,
      );
      if (!m) continue;
      date = month(m[1], m[2]);
      if (provider === hs) u.search = "";
    } else continue;
    if (!relevant(date, today)) continue;
    const sourceUrl = u.origin + u.pathname + u.search;
    found.set(sourceUrl, {
      provider,
      date,
      sourceUrl,
      title:
        date +
        " " +
        provider.split(" · ")[0] +
        (/전자책/.test(title) ? " 전자책" : "") +
        " 발행 예정 목록",
      authors: provider.split(" · ")[0],
      rights,
      note: "",
    });
  }
  if (
    !found.size &&
    !/공지사항|발행예정작|발행예정 작품목록/.test($("body").text())
  )
    throw Error("format");
  return [...found.values()];
}

// The notice promises a month, never a day. Only identify series whose Japanese
// origin and Korean edition have already been checked by the newsroom.
export function daewonList(url: string, html: string, today = koreaDay()) {
  if (
    !/^https:\/\/www\.dwci\.co\.kr\/front\/event\/noticeView\?iIdx=\d+$/.test(
      url,
    )
  )
    return [];
  const $ = load(html);
  const m = clean($(".view-tit").text()).match(
    /(\d{1,2})월\s*발행\s*예정\s*작품목록.*?(20\d\d)-(\d\d)-\d\d/,
  );
  if (!m) return [];
  const date = month(
    String(+m[2] + (+m[3] === 12 && +m[1] === 1 ? 1 : 0)),
    m[1],
  );
  if (!relevant(date, today)) return [];
  const body = $(".view-contents");
  body.find("br").replaceWith("\n");
  body.find("p,tr,li").each((_, e) => {
    $(e).after("\n");
  });
  const result = new Map<string, Lead>();
  for (const line of body.text().split("\n").map(clean)) {
    const parsed = line.match(
      /^(.{1,110}?)\s+([1-9]\d{0,2})(?:권)?(?:\s*\(완\))?$/,
    );
    if (!parsed || /연기|재판|취소|특별판|한정판|소설|세트/.test(line))
      continue;
    const work = parsed[1],
      volume = Number(parsed[2]);
    const author = [...editions.values()].find(([name]) => name === work)?.[1];
    const sourceUrl = url + "#:~:text=" + encodeURIComponent(line);
    result.set(sourceUrl, {
      provider: dw,
      title: work + " " + volume + "권",
      authors: author || "",
      sourceUrl,
      rights,
      date,
      note: "",
      release: author
        ? { work, volume, author, date, market: "kr", seriesUrl: url }
        : undefined,
    });
  }
  return [...result.values()];
}
