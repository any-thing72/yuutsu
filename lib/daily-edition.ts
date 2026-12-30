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
export const formats = ["질문형", "연구 소개", "심화 해설"];
export const editionGuide =
  " edition의 형식은 권장 구성이다. 질문형은 일상 질문에 답하고 연구 소개는 새 연구의 뜻밖의 발견과 한계를, 심화 해설은 한 개념과 가능한 기제를 깊게 다룬다. 근거와 수요에 따라 바꿔도 된다. today의 질문·핵심 답·증상과 겹치지 않게 하고 다른 분류와 독자 질문을 우선한다. 분량이나 편수를 채우려 약한 근거를 택하지 않는다. 연구 대상과 적용 범위를 밝히고 관용적인 도입과 결말을 반복하지 않는다.";
export async function queueEdition() {
  return sql.begin(async (t) => {
    const [row] =
      await t`select data,last_run, (last_run is null or (coalesce((data->>'hours')::int,24)=24 and last_run<date_trunc('day',now(),'Asia/Seoul')) or last_run<=now()-coalesce((data->>'hours')::int,24)*interval '1 hour') collect from settings for update`;
    if (!row.data.enabled) return false;
    const day = koreaDay();
    const [counts] = await t`select
   exists(select 1 from pipeline_jobs where status in ('대기','실행 중') and stage<>13) busy,
   (select count(*) from article_versions v where version=1 and created>=date_trunc('day',now(),'Asia/Seoul') and not exists(select from content_access_policies a where a.article=v.article_id and paid)) drafts,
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
  return t`select due from publication_jobs where channel='web' and status in ('발행','예약','발행 중','확인 필요') and (coalesce((result->>'releasedAt')::timestamptz,due) at time zone 'Asia/Seoul')::date=${day}::date`;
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
    await t`select count(*) n from publication_jobs where channel='web' and status='발행' and coalesce((result->>'releasedAt')::timestamptz,due)>=date_trunc('day',now(),'Asia/Seoul')`;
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
