import { sql } from "./db";
import { pageId, pages, sources, type Source } from "./visitor";
import { dayAt, koreaDay } from "./trend-metrics";
import { z } from "zod";

export const keys = [
  "views",
  "clicks",
  "outbound",
  "timed",
  "active_seconds",
  "read30",
  "measured",
  "reach25",
  "reach50",
  "reach75",
  "reach90",
] as const;
export const origins = Object.keys(sources) as Source[];
type Counts = Record<(typeof keys)[number], number> & {
  origins: Partial<Record<Source, number>>;
};
export type Daily = Counts & {
  target: string;
  date: string;
  title: string;
  category: string;
  kind: string;
  published: string;
};
export function sum(rows: Counts[]) {
  const totals = { origins: {} } as Counts;
  for (const k of keys) totals[k] = 0;
  for (const row of rows) {
    for (const k of keys) totals[k] += Number(row[k] || 0);
    for (const o of origins)
      totals.origins[o] = (totals.origins[o] || 0) + (row.origins[o] || 0);
  }
  return totals;
}
export const ratio = (v: number, n: number) => (n ? v / n : null);
export const change = (v: number | null, prev: number | null) =>
  v !== null && prev ? (v / prev - 1) * 100 : null;
export function values(c: Counts) {
  const entries = origins.reduce(
    (a, o) => a + (o === "internal" ? 0 : c.origins[o] || 0),
    0,
  );
  return {
    ...c,
    entries,
    external: entries - (c.origins.unknown || 0),
    avg: ratio(c.active_seconds, c.timed),
    completion: ratio(c.reach90, c.measured),
    long: ratio(c.read30, c.timed),
    naver: ratio(c.clicks, c.views),
    out: ratio(c.outbound, c.views),
  };
}
export function groupBy(rows: Daily[], key: (row: Daily) => string) {
  const groups = new Map<string, Daily[]>();
  for (const r of rows) {
    const k = key(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  return [...groups].map(([name, items]) => ({
    name,
    first: items[0],
    ...values(sum(items)),
  }));
}
export function periodFor(q: Record<string, string>) {
  const today = koreaDay(),
    n = q.period === "90" ? 90 : q.period === "7" ? 7 : 30;
  const custom =
    z.iso.date().safeParse(q.from).success &&
    z.iso.date().safeParse(q.to).success &&
    q.to >= q.from &&
    q.to <= today &&
    q.from >= "2020-01-01";
  const end = custom ? q.to : today,
    start = custom ? q.from : dayAt(today, 1 - n);
  const length = 1 + (Date.parse(end) - Date.parse(start)) / 86400000;
  return { start, end, length, previous: dayAt(start, -length) };
}
const cache = new Map<string, { expires: number; data: Daily[] }>();
export async function loadMetrics(start: string, end: string) {
  const key = start + end;
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.data;
  const data = await sql<
    Daily[]
  >`select a.*,a.day::text as date,coalesce(p.data->>'title',c.title,'') as title,
 coalesce(p.data->>'category',c.kind,'일반') as category,
 case when p.id is not null then '기사' when c.id is not null then '기획물' else '일반' end kind,
 (p.published_at at time zone 'Asia/Seoul')::date::text as published
 from audience_daily a left join published p on p.id=a.target left join editorial_collections c on c.id=a.target where a.day >= (select (magazine_since at time zone 'Asia/Seoul')::date from settings) and a.day between ${start} and ${end} order by a.day`;
  for (const r of data) {
    for (const k of keys) r[k] = Number(r[k] || 0);
    const index = pages.findIndex((_, i) => pageId(i) === r.target);
    if (!r.title) r.title = pages[index] ?? "현재 비공개";
  }
  if (cache.size >= 8) cache.delete(cache.keys().next().value!);
  cache.set(key, { data, expires: Date.now() + 60000 });
  return data;
}
export async function contentSignals() {
  const day = koreaDay();
  const data = await loadMetrics(dayAt(day, -90), dayAt(day, -1));
  const rows = data.filter(
    (r) => r.kind === "기사" && r.date >= dayAt(day, -30),
  );
  const items = groupBy(rows, (r) => r.target);
  const median =
    items.map((r) => r.views).sort((a, b) => a - b)[
      Math.floor(items.length / 2)
    ] || 0;
  const [latest] =
    await sql`select payload->0->'articles' articles from analytics_snapshots where day >= (select (magazine_since at time zone 'Asia/Seoul')::date from settings) and provider='gsc' and day>=${dayAt(day, -7)} and payload->0 ? 'articles' order by day desc limit 1`;
  const search = new Map<string, { impressions: number; ctr: number }>(
    (latest?.articles ?? []).map(
      (x: { id: string; windows: Record<number, { current: unknown }> }) => [
        x.id,
        x.windows[30].current,
      ],
    ),
  );
  const sustained = new Map<string, Set<string>>();
  for (const r of data)
    if (r.views > 0) {
      if (!sustained.has(r.target)) sustained.set(r.target, new Set());
      sustained.get(r.target)!.add(r.date);
    }
  const out = items.map((r) => {
    const g = search.get(r.name),
      suggestions: string[] = [];
    const enough = r.timed >= 20 && r.measured >= 20;
    const high = r.views >= Math.max(30, median);
    if (enough && r.long! >= 0.5 && r.completion! >= 0.5)
      suggestions.push(high ? "관련 심화 취재" : "관련 기사 연결과 노출 개선");
    if (enough && high && r.long! < 0.25 && r.completion! < 0.25)
      suggestions.push("구성과 가독성 검토");
    if ((sustained.get(r.name)?.size ?? 0) >= 60)
      suggestions.push("장기 관심 기사 보강");
    if (g && g.impressions >= 100 && g.ctr < 0.02)
      suggestions.push("검색 제목과 설명의 정확성 개선");
    return {
      title: r.first.title,
      category: r.first.category,
      views: r.views,
      measured: r.measured,
      timed: r.timed,
      completion: r.completion,
      active30: r.long,
      avg: r.avg,
      search: g,
      suggestions,
    };
  });
  return out
    .sort(
      (a, b) =>
        b.suggestions.length - a.suggestions.length || b.views - a.views,
    )
    .slice(0, 12);
}
