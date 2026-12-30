import { z } from "zod";
import { sql, json } from "./db";
import { analyse, dayAt, koreaDay } from "./trend-metrics";
import { discoverGroups, matches, type Group } from "./trend-candidates";

const endpoint = "https://naverapihub.apigw.ntruss.com/search-trend/v1/search";
const reference = { groupName: "공통 기준", keywords: ["건강"] };
export function requestBody(groups: Group[], day: string) {
  return {
    startDate: dayAt(day, -762),
    endDate: dayAt(day, -1),
    timeUnit: "date",
    keywordGroups: [
      reference,
      ...groups.map((g) => ({ groupName: g.name, keywords: g.terms })),
    ],
  };
}
const response = z.object({
  startDate: z.string(),
  endDate: z.string(),
  timeUnit: z.literal("date"),
  results: z.array(
    z.object({
      title: z.string(),
      data: z.array(
        z.object({ period: z.iso.date(), ratio: z.number().min(0).max(100) }),
      ),
    }),
  ),
});

async function reserve(groups: Group[], day: string, previous: string | null) {
  return sql.begin(async (t) => {
    const [cfg] = await t`select budget from trend_settings for update`;
    const revisions = groups.map((g) => g.revision);
    const [usage] =
      await t`select count(*) as n from trend_calls where day=${day}`;
    if (Number(usage.n) >= cfg.budget || koreaDay() !== day) return;
    const [last] =
      await t`select id,state,requested from trend_calls where day=${day} and revisions && ${revisions}::uuid[] order by id desc limit 1`;
    if (
      last &&
      String(last.id) !== previous &&
      !(
        last.state === "진행 중" &&
        Date.now() - last.requested.getTime() > 120000
      )
    )
      return;
    const body = requestBody(groups, day);
    const [call] =
      await t`insert into trend_calls(day,revisions,request) values(${day},${revisions},${json(body)}::text::jsonb) returning id`;
    return { body, id: String(call.id) };
  });
}
async function collect(groups: Group[], day: string, id: string, key: string) {
  let previous: string | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const call = await reserve(groups, day, previous);
    if (!call) return;
    previous = call.id;
    let state = "연결 오류",
      retry = true;
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        signal: AbortSignal.timeout(8000),
        redirect: "error",
        headers: {
          "X-NCP-APIGW-API-KEY-ID": id,
          "X-NCP-APIGW-API-KEY": key,
          "Content-Type": "application/json",
        },
        body: json(call.body),
      });
      state = "HTTP " + res.status;
      retry = res.status === 429 || res.status >= 500;
      if (res.ok) {
        state = "응답 형식 오류";
        const { results, startDate, endDate } = response.parse(
          await res.json(),
        );
        if (startDate !== call.body.startDate || endDate !== call.body.endDate)
          throw Error();
        const series = call.body.keywordGroups.map((g) => {
          const found = results.filter((r) => r.title === g.groupName);
          if (found.length !== 1) throw Error();
          const points = found[0].data;
          if (
            new Set(points.map((p) => p.period)).size !== points.length ||
            points.some((p) => p.period < startDate || p.period > endDate)
          )
            throw Error();
          return points.sort((a, b) => a.period.localeCompare(b.period));
        });
        state = "저장 오류";
        await sql.begin(async (t) => {
          for (const [i, g] of groups.entries()) {
            const points = series[i + 1],
              metrics = analyse(points, series[0], endDate);
            await t`insert into trend_series values(${g.revision},${day},${call.id},${json(points)}::text::jsonb,${json(metrics)}::text::jsonb) on conflict do nothing`;
          }
          await t`update trend_calls set state='완료',reference_points=${json(series[0])}::text::jsonb,finished=now() where id=${call.id}`;
        });
        return "완료";
      }
    } catch {
      /* Never log request headers, response text or credentials. */
    }
    await sql`update trend_calls set state=${state},finished=now() where id=${call.id}`;
    if (!retry || attempt === 2) return state;
    await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
  }
}
export async function refreshTrends(daily = false, priority: string[] = []) {
  const id = process.env.NAVER_API_CLIENT_ID?.trim(),
    key = process.env.NAVER_API_CLIENT_SECRET?.trim();
  if (!id || !key) {
    if (daily && process.env.GSC_SITE_URL) await discoverGroups(priority);
    if (daily)
      await sql`update trend_settings set state='인증정보 없음',checked_at=now()`;
    return;
  }
  const day = koreaDay();
  if (daily || priority.length) await discoverGroups(priority);
  const groups = await sql<Group[]>`select g.* from trend_groups g
 left join lateral (select day,metrics from trend_series where revision=g.revision order by day desc limit 1) s on true
 where g.enabled and not exists(select 1 from trend_calls where day=${day} and g.revision=any(revisions)
 and (state<>'진행 중' or requested>now()-interval '2 minutes'))
 order by s.day asc nulls first, (g.origin in ('관리자','기본')) desc,
 coalesce((s.metrics->'week'->>'change')::float>10,false) desc,g.created,g.name limit 2000`;
  if (!daily) {
    const rank = (g: Group) => (priority.some((t) => matches(g, t)) ? 1 : 0);
    groups.sort((a, b) => rank(b) - rank(a));
    groups.splice(4);
  }
  let state: string | undefined;
  for (let i = 0; i < groups.length; i += 4) {
    const outcome = await collect(groups.slice(i, i + 4), day, id, key);
    if (!outcome) break;
    state = outcome;
    if (outcome !== "완료") break;
  }
  if (state)
    await sql`update trend_settings set state=${state},checked_at=now()`;
}
