import { load } from "cheerio";
import { download, feeds, jump, kodansha } from "./manga-feeds";

export const magazineIndex = "https://shonenmagazine.com/smaga/";
const normalized = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .replace(/[『』「」]/g, "");
const pocket = "https://pocket.shonenmagazine.com";
const jumpPath = /^https:\/\/www\.shonenjump\.com\/j\/rensai\/_list\/[\w-]+\/$/;
const pocketPath =
  /^https:\/\/pocket\.shonenmagazine\.com\/(?:title\/\d+\/episode\/\d+|red\/content\/\d+)\/?$/;
export function sourceAllowed(url: string) {
  return jumpPath.test(url) || pocketPath.test(url);
}

// The publisher sometimes removes a finished work from the serial index.
export function calendarLink(work: string, html: string) {
  const $ = load(html);
  const links = new Set<string>();
  for (const el of $("main .term-set .comic").toArray()) {
    const book = $(el);
    const name = book
      .children(".title")
      .text()
      .trim()
      .match(/^(.+?)（[０-９0-9]+）(?:\s+～[^～]+～)?$/u)?.[1];
    if (!name || normalized(name) !== normalized(work)) continue;
    for (const anchor of book.find("a[href]").toArray()) {
      const url = $(anchor).attr("href")!;
      if (pocketPath.test(url)) links.add(url);
    }
  }
  if (links.size === 1) return [...links][0];
}
// Only links from the unique matching Japanese title in the official series index.
export function magazineLink(work: string, index: string) {
  const $ = load(index);
  const links = new Set<string>();
  for (const el of $("main *").toArray()) {
    const element = $(el);
    if (
      element.children().length ||
      normalized(element.text()) !== normalized(work)
    )
      continue;
    const parent = element
      .parents()
      .filter((_, e) => $(e).find("a").length > 0)
      .first();
    if (!parent.length || parent.is("main,body,html")) continue;
    const paths = parent
      .find("a[href]")
      .toArray()
      .map((e) => $(e).attr("href")!)
      .filter((h) => pocketPath.test(h));
    if (paths.length === 1) links.add(paths[0]);
  }
  if (links.size === 1) return [...links][0];
}
export function japaneseIntro(work: string, url: string, html: string) {
  if (!sourceAllowed(url) || !work.trim()) return;
  const $ = load(html);
  if (jumpPath.test(url)) {
    const matched = $("article.c-comicsCard")
      .toArray()
      .some((e) => normalized($(e).text()).startsWith(normalized(work) + "【"));
    if (!matched) return;
  }
  const raw = ($('meta[name="description"]').first().attr("content") || "")
    .replace(/\s+/g, " ")
    .trim();
  if (
    pocketPath.test(url) &&
    !/^【(?:第1(?:話|夜|回|こねくと)|1話|1羽目|一番|#1|Lesson[.]1)】/i.test(
      raw.normalize("NFKC"),
    )
  )
    return;
  const text = raw
    .replace(/^【[^】]+】[^/／]*[/／]\s*/, "")
    .split(" / マガポケ")[0]
    .trim();
  if (
    text.length < 35 ||
    !/[ぁ-んァ-ン]/.test(text) ||
    /最新巻|前巻|最終巻|ネタバレ|無料試し読み|マガジン３兄弟|https?:|[<>]/i.test(
      text,
    )
  )
    return;
  return text.slice(0, 360);
}

export async function findIntro(
  provider: string,
  work: string,
  seriesUrl: string,
  index: () => Promise<string>,
  calendar: () => Promise<string> = () => download(feeds[kodansha]),
) {
  if (provider === jump && jumpPath.test(seriesUrl)) {
    const text = japaneseIntro(work, seriesUrl, await download(seriesUrl));
    if (text) return { url: seriesUrl, text };
  }
  if (provider !== kodansha) return;
  let url =
    calendarLink(work, await calendar().catch(() => "")) ??
    magazineLink(work, await index());
  if (!url) return;
  if (url.startsWith(pocket + "/red/")) {
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    });
    await response.body?.cancel();
    const location = response.headers.get("location");
    if (!location || ![301, 302, 307, 308].includes(response.status)) return;
    url = new URL(location, pocket).href;
    if (!pocketPath.test(url) || !url.startsWith(pocket + "/title/")) return;
  }
  const text = japaneseIntro(work, url, await download(url));
  if (text) return { url, text };
}
