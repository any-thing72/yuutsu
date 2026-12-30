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
  우울증: ["depression", "depressive", "우울장애", "우울감"],
  과다수면: ["hypersomnia", "hypersomnolence", "잠이 너무 많음"],
  무쾌감: ["anhedonia", "무쾌감증", "즐겁지 않음"],
  무기력: ["avolition", "apathy", "의욕 저하"],
  항우울제: ["antidepressant", "ssri", "우울증 약"],
  불면증: ["insomnia", "잠이 안 와요", "수면 장애"],
  반추: ["rumination", "생각이 멈추지 않을 때", "부정적인 생각 반복"],
  사회적고립: ["social isolation", "loneliness", "외로움", "혼자 있고 싶음"],
  인지기능: ["cognitive impairment", "집중이 안 될 때", "기억력 저하"],
  불안: ["anxiety", "이유 없이 불안함", "불안 증상"],
  피로: ["fatigue", "자도 피곤함", "만성 피로"],
  행동활성화: ["behavioral activation", "우울할 때 활동", "우울증 운동"],
  수면리듬: ["circadian", "밤낮 바뀜", "수면 패턴"],
  스트레스: ["stress", "스트레스 증상"],
  자존감: ["self-esteem", "자존감 낮을 때"],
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
    /([가-힣]{0,7}(?:장애|증후군|공포증|불안|피로|우울증|수면|중독|스트레스|소진|고립|치료|기억력|과식|불면|자존감|집중력|회피|번아웃|외로움|상실감|수치심|죄책감|무기력|식욕|강박|공황|걱정|분노|슬픔|두통|통증|악몽|고독|명상|운동))/g,
  )) {
    const name = m[1];
    if (name.length < 2 || output.some((x) => matches(x, name))) continue;
    output.push({ name, terms: [name, "우울증 " + name], origin });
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
    await sql`select distinct on(provider) * from analytics_snapshots where day>=${dayAt(koreaDay(), -7)} and not (payload->0 ? 'error') is true order by provider,day desc`;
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
    await sql`select a.target id,a.day::text as date,a.views,a.active_seconds from audience_daily a join published p on p.id=a.target where not p.paid and a.day between ${dayAt(today, -180)} and ${dayAt(today, -1)}`;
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
      .filter((a) => a.views > 0)
      .sort((a, b) => b.views - a.views)
      .flatMap((a) => discover(a.text, "자체 방문")),
    ...c.library
      .filter((x) => x.ga?.views)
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
