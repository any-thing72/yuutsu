import { readInputs } from "./calendar-input";
import { isCalendar, calendarUrl } from "../lib/publisher-calendars";
import { dw, isKorean } from "../lib/korean-schedules";
import { sql, settings } from "../lib/db";
import {
  feeds,
  kodansha,
  readFeed,
  download,
  confirmSchedule,
  type Provider,
  type Lead,
} from "../lib/manga-feeds";
import { alreadyCovered, publishOfficial } from "../lib/official-news";
import { storeCalendar, storeRecord } from "../lib/sources";
import { koreaDay } from "../lib/trend-metrics";

const live = process.env.AUTO_RELEASES === "1";
function reason(e: unknown) {
  const msg = e instanceof Error ? e.message : "";
  if (/^HTTP \d{3}$|^format$|^size$/.test(msg)) return msg;
  if (e instanceof Error && e.name === "TimeoutError") return "시간 초과";
  const code = (e as { code?: string })?.code;
  return code && /^[A-Z0-9_]{5,20}$/.test(code) ? code : "수집 또는 저장 오류";
}
let magazineCheck: Promise<string> | undefined;
const checks = new Map<string, Promise<string>>();
async function verify(item: Lead) {
  const r = item.release;
  if (isCalendar(item.provider) || isKorean(item.provider)) {
    if (!r) return 0;
    const url = r.seriesUrl;
    if (
      isCalendar(item.provider)
        ? url !== calendarUrl(item.provider)
        : item.provider !== dw ||
          !/^https:\/\/www\.dwci\.co\.kr\/front\/event\/noticeView\?iIdx=\d+$/.test(
            url,
          )
    )
      return 0;
    if (await alreadyCovered(sql, item)) return 0;
    if (!checks.has(url)) {
      await new Promise((resolve) => setTimeout(resolve, 950));
      checks.set(url, download(url));
    }
    const html = await checks.get(url)!;
    return Number(live && (await publishOfficial(item, html)));
  }
  if (
    !r ||
    r.date <= koreaDay() ||
    (item.provider === kodansha
      ? r.seriesUrl !== feeds[kodansha]
      : !/^https:\/\/www\.shonenjump\.com\/j\/rensai\/_list\/[a-zA-Z0-9_-]+\/$/.test(
          r.seriesUrl,
        )) ||
    (await alreadyCovered(sql, item))
  )
    return 0;
  await new Promise((resolve) => setTimeout(resolve, 800));
  const details = await (item.provider === kodansha
    ? (magazineCheck ??= download(feeds[kodansha]))
    : download(r.seriesUrl));
  const proof = confirmSchedule(item, details);
  if (!proof) {
    console.log("대조 보류", item.title);
    return 0;
  }
  console.log("일정 일치", item.title, r.date, proof.isbn);
  return Number(live && (await publishOfficial(item, details)));
}
async function collect(provider: Provider) {
  let imported = 0,
    published = 0,
    total = 0;
  const errors = new Set<string>();
  try {
    const batch = isCalendar(provider) || isKorean(provider);
    const leads = batch ? await readInputs(provider) : await readFeed(provider);
    if (batch) imported = await storeCalendar(leads);
    total = leads.length;
    for (const item of leads) {
      try {
        if (item.sourceUrl.length > 1900) continue;
        if (
          !batch &&
          (await storeRecord(item, {
            kind: item.release ? "공식 일정" : "취재 후보",
            seriesUrl: item.release?.seriesUrl,
          }))
        )
          imported++;
        published += await verify(item);
      } catch (e) {
        errors.add(reason(e));
      }
    }
  } catch (e) {
    errors.add(reason(e));
  }
  const error = [...errors].join(", ") || null;
  console.log(provider, { total, imported, published, error });
  await sql`insert into source_health(provider,last_ok,error,imported) values(${provider},${error ? null : new Date()},${error},${imported}) on conflict(provider) do update set attempted=now(),last_ok=coalesce(excluded.last_ok,source_health.last_ok),error=excluded.error,imported=excluded.imported`;
  if (error) console.warn("::warning::" + provider + " " + error);
  return !error;
}
try {
  if (!process.env.DATABASE_URL) throw Error("DATABASE_URL");
  if ((await settings()).enabled) {
    let successes = 0;
    for (const provider of (Object.keys(feeds) as Provider[]).sort(
      (a, b) =>
        Number(isKorean(a) || isCalendar(a)) -
        Number(isKorean(b) || isCalendar(b)),
    ))
      successes += Number(await collect(provider));
    if (!successes) process.exitCode = 1;
  } else console.log("자동화 중지");
} catch (e) {
  console.error(reason(e));
  process.exitCode = 1;
} finally {
  await sql.end();
}
