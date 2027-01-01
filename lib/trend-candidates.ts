import { readerDayStart, googleReportStart } from "./traffic-period";
import type { Report } from "./search-console";
import { aggregateDays, combine, type Windows } from "./interest";
import { sql } from "./db";
import { dayAt, koreaDay } from "./trend-metrics";

export type Group = {
  id: string;
  name: string;
  terms: string[];
  revision: string;
  origin: string;
  enabled: boolean;
};
const phrases: Record<string, string[]> = {
  만화상:["만화대상","漫画賞"],만화연출:["칸 구성","페이지 연출"],일본만화:["manga","일본 만화"],서사학:["서사이론"],만화잡지:["만화지"]
};
const norm = (s: string) => s.toLowerCase().replace(/[\s-]/g, "");
export function matches(g: Pick<Group, "name" | "terms">, text: string) {
  const hay = norm(text);
  return [
    g.name,
    ...g.terms,
    ...(Object.hasOwn(phrases, g.name) ? phrases[g.name] : []),
  ].some((t) => hay.includes(norm(t)));
}
export function discover(text: string, origin: string) {
  const output: { name: string; terms: string[]; origin: string }[] = [];
  for (const [name, aliases] of Object.entries(phrases)) {
    if (matches({ name, terms: aliases }, text))
      output.push({
        name,
        terms: [name, ...aliases.filter((x) => /[가-힣]/.test(x))],
        origin,
      });
  }
  // Only extract topical noun phrases. Do not forward raw questions, passages or identities.
  for (const m of text.matchAll(
    /([가-힣]{0,7}(?:만화상|만화|연재|출판|서사학|만화가|잡지|애니메이션|기호학))/g,
  )) {
    const name = m[1];
    if (name.length < 2 || output.some((x) => matches(x, name))) continue;
    output.push({ name, terms: [name, "일본 만화 " + name], origin });
  }
  return output;
}
type Ga = { id: string; views: number; seconds: number; windows?: Windows };
type Gsc = {
  query: string;
  clicks: number;
  impressions: number;
  position?: number;
};
export async function context() {
  const snapshots =
    await sql`select distinct on(provider) * from analytics_snapshots where day >= case when provider='ga4' then ${googleReportStart} else (select (magazine_since at time zone 'Asia/Seoul')::date from settings) end and day>=${dayAt(koreaDay(), -7)} and not (payload->0 ? 'error') is true order by provider,day desc`;
  const ga: Ga[] = snapshots.find((x) => x.provider === "ga4")?.payload ?? [];
  const payload = snapshots.find((x) => x.provider === "gsc")?.payload ?? [];
  const report: Report | undefined = payload[0]?.queries
    ? payload[0]
    : undefined;
  const queries: Gsc[] = report
    ? report.end < dayAt(koreaDay(), -10)
      ? []
      : report.queries.flatMap((x) =>
          x.windows[30].current
            ? [{ query: x.query!, ...x.windows[30].current }]
            : [],
        )
    : payload;
  const today = koreaDay();
  const days =
    await sql`select a.target id,a.day::text as date,a.views,a.active_seconds from audience_daily a join published p on p.id=a.target where not p.paid and p.published_at<=now() and a.day>=${readerDayStart} and (a.views>0 or a.clicks>0 or a.outbound>0 or a.timed>0 or a.measured>0 or a.active_seconds>0) and a.day between ${dayAt(today, -180)} and ${dayAt(today, -1)}`;
  const own = new Map(
    aggregateDays(
      days.map((r) => ({
        id: r.id,
        date: r.date,
        views: Number(r.views),
        seconds: Number(r.active_seconds),
      })),
      today,
    ).map((a) => [a.id, a]),
  );
  const articles = await sql`select p.id,p.data->>'title' title,
  (select string_agg(b->>'text',' ') from jsonb_array_elements(p.data->'blocks') b where b->>'type'='소제목') headings
  from published p where not p.paid and p.published_at<=now() order by p.published_at desc`;
  const library = articles.map((a) => ({
    text: a.title + " " + (a.headings ?? ""),
    views: own.get(a.id)?.views ?? 0,
    own: own.get(a.id),
    ga: ga.find((x) => x.id === a.id),
  }));
  return {
    library,
    end: report?.end,
    readerDay: own.size ? today : undefined,
    queries,
    snapshots: snapshots.map(
      (x) => x.provider + " " + x.day.toISOString().slice(0, 10),
    ),
  };
}
export function audience(g: Group, c: Awaited<ReturnType<typeof context>>) {
  const hits = c.library.filter((a) => matches(g, a.text));
  const queries = c.queries.filter((q) => matches(g, q.query));
  const impressions = queries.reduce((s, q) => s + q.impressions, 0);
  const clicks = queries.reduce((s, q) => s + q.clicks, 0);
  return {
    ctr: impressions ? clicks / impressions : null,
    position:
      impressions && queries.every((q) => q.position !== undefined)
        ? queries.reduce((s, q) => s + q.impressions * q.position!, 0) /
          impressions
        : null,
    articles: hits.length,
    windows: c.readerDay
      ? combine(hits.flatMap((a) => (a.own?.windows ? [a.own.windows] : [])))
      : null,
    ownSeconds: hits.reduce((s, a) => s + (a.own?.seconds ?? 0), 0),
    views: hits.reduce((s, a) => s + a.views, 0),
    ga: c.snapshots.some((x) => x.startsWith("ga4"))
      ? hits.reduce((s, a) => s + (a.ga?.views ?? 0), 0)
      : null,
    seconds: hits.reduce((s, a) => s + (a.ga?.seconds ?? 0), 0),
    impressions: impressions || null,
    clicks: queries.length ? clicks : null,
  };
}
export async function discoverGroups(priority: string[] = []) {
  const c = await context();
  const sources =
    await sql`select title from sources where not(metadata ? 'editorial') order by acquired desc limit 100`;
  const topics =
    await sql`select question,data->'readerTerms' as terms from topics order by created desc limit 60`;
  const rising = await sql`select name from trend_groups g join lateral
 (select metrics from trend_series where revision=g.revision order by day desc limit 1) s on true
 where enabled and (metrics->'week'->>'change')::float>10 and (metrics->>'spike')::boolean is false`;
  const known = await sql<Group[]>`select * from trend_groups`;
  const candidates = [
    ...topics.flatMap(({ terms, question }) =>
      Array.isArray(terms) &&
      terms.length >= 2 &&
      terms.length <= 5 &&
      terms.every((t) => typeof t === "string" && /^[가-힣 ]{2,32}$/.test(t)) &&
      question.includes(terms[0]) &&
      terms[0] !== "공통 기준"
        ? [
            {
              name: terms[0] as string,
              terms: terms as string[],
              origin: "주제 에이전트",
            },
          ]
        : [],
    ),
    ...priority.flatMap((x) => discover(x, "현재 검토")),
    ...c.queries.flatMap((x) => discover(x.query, "Search Console")),
    ...c.library
      .filter((a) => a.views >= 20)
      .sort((a, b) => b.views - a.views)
      .flatMap((a) => discover(a.text, "자체 방문")),
    ...c.library
      .filter((x) => (x.ga?.views??0)>=20)
      .sort((a, b) => b.ga!.views - a.ga!.views)
      .flatMap((x) => discover(x.text, "GA4")),
    ...sources.flatMap((x) => discover(x.title, "논문")),
    ...topics.flatMap((x) => discover(x.question, "주제 후보")),
    ...c.library.flatMap((x) => discover(x.text, "발행 기사")),
  ];
  // Derive a more specific query from a rising topic and co-occurring
  // research, never from an assumed list of trending searches.
  const pairs = new Map<string, (typeof candidates)[number]>();
  for (const r of rising) {
    const group = known.find((g) => g.name === r.name);
    if (!group) continue;
    if (group.origin.startsWith("상승 연관")) continue;
    for (const text of [
      ...priority,
      ...sources.map((s) => s.title),
      ...topics.map((t) => t.question),
    ]) {
      if (!matches(group, text)) continue;
      for (const other of discover(text, "상승 연관")) {
        if (matches(group, other.name) || matches(other, group.name)) continue;
        const name = group.name + " " + other.name;
        if (name.length <= 40)
          pairs.set(name, {
            name,
            terms: [name, group.name + " " + other.terms.at(-1)],
            origin: "상승 연관",
          });
      }
    }
  }
  candidates.push(...pairs.values());
  let added = 0;
  for (const candidate of candidates) {
    const { name, origin } = candidate;
    const terms = [...new Set(candidate.terms)];
    if (
      known.some(
        (g) =>
          (matches(g, name) && norm(g.name).length >= norm(name).length) ||
          g.terms.some((x) => norm(x) === norm(name)),
      )
    )
      continue;

    const gap = !c.library.some((a) => matches(candidate, a.text));
    const label = origin + (gap ? " · 미발행" : "");
    const [row] = await sql<
      Group[]
    >`insert into trend_groups(name,terms,origin) values(${name},${terms},${label}) on conflict do nothing returning *`;
    if (row) {
      known.push(row);
      if (++added >= 12) break;
    }
  }
}
