import { z } from "zod";
import { type Tx, sql } from "./db";
import { defaults } from "./model";
import { dayAt, koreaDay } from "./trend-metrics";
export const timesSchema = z
  .string()
  .transform((s) =>
    s
      .split(",")
      .map((x) => x.trim())
      .sort(),
  )
  .pipe(
    z
      .array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/))
      .min(1)
      .max(24)
      .refine((a) => new Set(a).size === a.length),
  );
export const formats=["뉴스","1분 만화학","자유"]
export function editionCategories(edition: string | undefined, configured: string[]) {
  return configured.filter(category => edition === "뉴스" ? category === "뉴스"
    : edition === "1분 만화학" ? ["창작", "비평 이론"].includes(category) : true);
}
export const editionGuide="수상 뉴스는 주최 측의 실제 발표일을 오늘과 대조한다. 수집일이나 재게시일로 대신하지 않는다. 발표일이 불명확하거나 시의성이 지난 수상은 뉴스로 선정하지 않는다. 새 공식 발표가 있으면 그것을 중심에 두고 이전 수상은 배경으로만 다룬다. 뉴스는 신선도, 1분 만화학은 장기적 가치와 정확성을 우선한다. 자유 슬롯은 산업 또는 작품 발견을 우선하고 자료가 부족하면 추가 뉴스 또는 만화학을 검토한다. 근거가 부족하면 제작하지 않는다."
export async function queueEdition() {
  return sql.begin(async (t) => {
    const [row] =
      await t`select data,last_run, (last_run is null or (coalesce((data->>'hours')::int,24)=24 and last_run<date_trunc('day',now(),'Asia/Seoul')) or last_run<=now()-coalesce((data->>'hours')::int,24)*interval '1 hour') collect from settings for update`;
    if (!row.data.enabled) return false;
    const day = koreaDay();
    const [counts] = await t`select
   exists(select 1 from pipeline_jobs where status in ('대기','실행 중') and stage<>13) busy,
   (select count(*) from article_versions v where version=1 and not exists(select from publication_jobs pj where pj.article_id=v.article_id and pj.version=1 and pj.result->>'mode'='official_calendar') and created>=date_trunc('day',now(),'Asia/Seoul') and not exists(select from content_access_policies a where a.article=v.article_id and paid)) drafts,
   (select count(*) from pipeline_jobs where context->>'editionDay'=${day} and context ? 'editionIndex') attempts,
   (select count(*) from pipeline_jobs where context->>'editionDay'=${day} and context ? 'editionIndex' and not context ? 'article') missed`;
    const daily = Math.min(3, Number(row.data.daily ?? defaults.daily));
    const index = Math.max(+counts.drafts + +counts.missed, +counts.attempts);
    if (counts.busy || index >= daily) return false;
    // Collection and extraction run once per collection interval. The next free
    // turn uses the archive even if the collection job failed.
    if (row.collect) {
      await t`update settings set last_run=now()`;
      await t`insert into pipeline_jobs(stage,until_stage,context) values(0,1,${t.json({ editionDay: day })})`;
    } else {
      await t`insert into pipeline_jobs(stage,until_stage,context) values(2,8,${t.json({ library: true, editionDay: day, editionIndex: index, edition: formats[index] })})`;
    }
    return true;
  });
}
export function koreaDate(when: Date) {
  return new Date(when.getTime() + 9 * 3600000).toISOString().slice(0, 10);
}
async function caps(t: Tx) {
  await t`select pg_advisory_xact_lock(24998)`;
  return {
    ...defaults,
    ...(await t`select data from settings`)[0].data,
  } as typeof defaults;
}
async function webTimes(t: Tx, day: string) {
  return t`select due from publication_jobs where channel='web' and (result->>'mode') is distinct from 'official_calendar' and status in ('발행','예약','발행 중','확인 필요') and (coalesce((result->>'releasedAt')::timestamptz,due) at time zone 'Asia/Seoul')::date=${day}::date`;
}
export async function webTime(t: Tx, due: string) {
  const cfg = await caps(t),
    now = new Date(),
    daily = Math.min(3, cfg.daily);
  if (due !== "slot") {
    const date = due ? new Date(due + ":00+09:00") : now;
    const rows = await webTimes(t, koreaDate(date));
    if (
      rows.length >= daily ||
      rows.some((r) => due && r.due.getTime() === date.getTime())
    )
      throw Error("해당 날짜의 웹 한도 또는 예약 시각을 확인하세요.");
    return date;
  }
  for (let i = 0; i < 366; i++) {
    const day = dayAt(koreaDate(now), i);
    const rows = await webTimes(t, day);
    if (rows.length >= daily) continue;
    for (const slot of cfg.publishTimes) {
      const date = new Date(day + "T" + slot + ":00+09:00");
      if (date > now && !rows.some((r) => r.due.getTime() === date.getTime()))
        return date;
    }
  }
  throw Error("예약 가능한 기본 시각 없음");
}
export async function guardRelease(t: Tx) {
  const cfg = await caps(t);
  const [row] =
    await t`select count(*) n from publication_jobs where channel='web' and (result->>'mode') is distinct from 'official_calendar' and status='발행' and coalesce((result->>'releasedAt')::timestamptz,due)>=date_trunc('day',now(),'Asia/Seoul')`;
  if (+row.n >= Math.min(3, cfg.daily))
    throw Error("오늘 웹 발행 한도 도달 · 새 시각으로 예약하세요.");
}
export async function channelQuota(
  t: Tx,
  channel: "x" | "naver",
  when: Date,
  id: string,
  dispatch = false,
) {
  const cfg = await caps(t),
    limit = channel === "x" ? cfg.xDaily : cfg.naverDaily;
  if (!limit) return;
  const day = koreaDate(when);
  const [r] =
    channel === "naver"
      ? await t`select count(*) n from channel_posts where channel='naver' and article_id<>${id} and (coalesce(posted_at,planned_at) at time zone 'Asia/Seoul')::date=${day}`
      : await t`select (select count(*) from x_posts where id<>${id} and state in ('예약','발행 중','발행','확인 필요') and (coalesce(posted,due) at time zone 'Asia/Seoul')::date=${day} and (not ${dispatch} or state<>'예약'))+
   (select count(*) from publication_jobs where article_id<>${id} and channel='x' and status in ('예약','발행 중','발행','확인 필요') and (due at time zone 'Asia/Seoul')::date=${day} and (not ${dispatch} or status<>'예약')) n`;
  if (+r.n >= limit) throw Error("해당 채널의 일일 한도 도달");
}
