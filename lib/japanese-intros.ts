import { load } from "cheerio";
import { download, jump, kodansha } from "./manga-feeds";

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
    !/^【第(?:1|１|一)(?![0-9０-９])[^】]*】/.test(raw)
  )
    return;
  const text = raw.replace(/^【[^】]+】[^/／]*[/／]\s*/, "").trim();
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
) {
  if (provider === jump && jumpPath.test(seriesUrl)) {
    const text = japaneseIntro(work, seriesUrl, await download(seriesUrl));
    if (text) return { url: seriesUrl, text };
  }
  if (provider !== kodansha) return;
  let url = magazineLink(work, await index());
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
