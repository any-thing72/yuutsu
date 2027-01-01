import { chromium } from "playwright-core";
import {
  ak,
  hs,
  dw,
  krFeeds,
  noticeLinks,
  reservations,
  daewonList,
  type Kr,
} from "../lib/korean-schedules";
import {
  calendars,
  calendarUrl,
  isCalendar,
  parseCalendar,
  type Calendar,
} from "../lib/publisher-calendars";
import { download, type Lead } from "../lib/manga-feeds";

export const schedules = { ...calendars, ...krFeeds };
async function haksan() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME,
    env: {
      PATH: process.env.PATH || "/usr/bin",
      HOME: process.env.HOME || "/tmp",
    },
  });
  try {
    const page = await browser.newPage();
    await page.route("**/*", (r) =>
      ["image", "font", "media"].includes(r.request().resourceType())
        ? r.abort()
        : r.continue(),
    );
    await page.goto(krFeeds[hs], { waitUntil: "domcontentloaded" });
    await page
      .locator('main a[href*="2101_swork/"]')
      .first()
      .waitFor({ timeout: 18000 });
    return await page.content();
  } finally {
    await browser.close();
  }
}
export async function readInputs(p: Calendar | Kr): Promise<Lead[]> {
  if (isCalendar(p)) return parseCalendar(p, await download(calendarUrl(p)));
  const html = p === hs ? await haksan() : await download(krFeeds[p]);
  if (p !== dw && p !== hs && p !== ak) return reservations(p, html);
  const notices = noticeLinks(p, html);
  if (p !== dw) return notices;
  const results = notices.slice();
  for (const n of notices.slice(0, 2)) {
    await new Promise((r) => setTimeout(r, 900));
    results.push(
      ...daewonList(n.sourceUrl, await download(n.sourceUrl)).filter(
        (l) => l.date === n.date,
      ),
    );
  }
  return results;
}
