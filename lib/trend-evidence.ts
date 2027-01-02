import { topicStart } from "./traffic-period";
import { interest, periods, emptyWindows } from "./interest";
import { sql } from "./db";
import { context, audience, matches, type Group } from "./trend-candidates";
import {
  analyse,
  koreaDay,
  dayAt,
  type Metrics,
  type Point,
} from "./trend-metrics";
import { refreshTrends } from "./naver-trends";

type Row = Group & {
  day: Date | null;
  metrics: Metrics | null;
  points: Point[];
  call_id: string;
};
export async function dashboardData(withChart = true) {
  const rows = await sql<
    (Row & { reference: Point[] | null })[]
  >`select g.*,s.day,s.metrics,s.call_id,
    case when not (s.metrics ? 'asOf') then c.reference_points end as reference,
    case when not (s.metrics ? 'asOf') then s.points
         when ${withChart} then (select jsonb_agg(item order by item->>'period')
           from jsonb_array_elements(s.points) item
           where item->>'period'>=to_char((s.metrics->>'asOf')::date-89,'YYYY-MM-DD')) end points
    from trend_groups g left join lateral(select * from trend_series where revision=g.revision order by day desc limit 1)s on true
    left join trend_calls c on c.id=s.call_id order by g.created,g.name`;
  const groups = rows.map(({ reference, ...g }) => {
    // Recompute legacy snapshots from their own stored response, without API calls.
    const metrics =
      g.day && g.metrics && !("asOf" in g.metrics)
        ? analyse(
            g.points ?? [],
            reference ?? [],
            dayAt(g.day.toISOString().slice(0, 10), -1),
          )
        : g.metrics;
    const end = metrics?.asOf;
    // Interest and aggregateDays both use the exclusive upper boundary.
    const day = end ? new Date(dayAt(end, 1)) : null;
    const start = end && dayAt(end, -89);
    const points =
      withChart && start && end
        ? (g.points ?? []).filter((p) => p.period >= start && p.period <= end)
        : [];
    return { ...g, metrics, day, points, collected: g.day };
  });
  const today = koreaDay();
  const aligned = groups
    .flatMap((g) =>
      g.enabled && g.day && g.metrics?.week.relative != null
        ? [g.day.toISOString().slice(0, 10)]
        : [],
    )
    .filter((d) => d >= dayAt(today, -2) && d <= today)
    .sort()
    .at(-1);
  const ctx = await context(aligned ?? today);
  return {
    sources: ctx.snapshots,
    readerDay: ctx.readerDay,
    searchEnd: ctx.end,
    groups: groups.map((g) => ({ ...g, actual: audience(g, ctx) })),
  };
}
type Observed = Awaited<ReturnType<typeof dashboardData>>["groups"][number];
export function demand(m: Metrics, a: Observed["actual"], research: boolean) {
  const { relative } = m.month;
  if (relative === null || m.sustained === null) return null;
  const change = [m.week.change, m.quarter.change].filter(
    (x): x is number => x !== null,
  );
  const growth = change.length
    ? change.reduce((sum, x) => sum + Math.max(-1, Math.min(x / 100, 1)), 0) /
      change.length
    : 0;
  const level = relative / (1 + relative);
  const engagement =
    a.views >= 20 ? Math.min(1, a.ownSeconds / a.views / 60) : 0;
  const interest = Math.min(
    1,
    Math.log1p((a.views >= 20 ? a.views : 0) + (a.clicks ?? 0)) / Math.log(101),
  );
  const score =
    30 * level +
    (15 * (1 + (m.spike ? Math.min(0, growth) : growth))) / 2 +
    20 * m.sustained +
    10 / (1 + a.articles) +
    (research ? 15 : 0) +
    (8 * interest + 2 * engagement);
  return Math.round(score * 100) / 100;
}

export async function trendInput(
  stage: number,
  question: string,
  titles: string[],
  job: string,
) {
  if (stage !== 2 && stage !== 3) return;
  try {
    const [cfg] = await sql`select weight,exploration from trend_settings`;

    // Stable exploration cohort across retries and both topic stages.
    if (
      parseInt(job.replaceAll("-", "").slice(0, 8), 16) % 100 <
      cfg.exploration
    )
      return;
    if (cfg.weight)
      await refreshTrends(false, stage === 2 ? titles : [question]).catch(
        () => undefined,
      );
    const dashboard = await dashboardData(false);
    const { readerDay, searchEnd } = dashboard;
    // Keep small samples visible to editors but out of AI prompts and rankings.
    const groups = dashboard.groups.map((g) => {
      const a = g.actual,
        own = a.views >= 20,
        ga = (a.ga ?? 0) >= 20;
      const windows = emptyWindows();
      for (const n of periods) {
        const w = a.windows?.[n];
        if (w && w.current.views >= 20) windows[n].current = w.current;
        if (w && w.previous.views >= 20) windows[n].previous = w.previous;
      }
      return {
        ...g,
        actual: {
          ...a,
          windows,
          views: own ? a.views : 0,
          ownSeconds: own ? a.ownSeconds : 0,
          ga: ga ? a.ga : null,
          seconds: ga ? a.seconds : 0,
        },
      };
    });
    const entries = groups
      .flatMap((g) => {
        if (
          !cfg.weight ||
          !g.enabled ||
          !g.metrics ||
          !g.day ||
          g.day.toISOString().slice(0, 10) < dayAt(koreaDay(), -2)
        )
          return [];
        const research = titles.some((t) => matches(g, t));
        if (stage === 3 && !matches(g, question)) return [];
        const value = demand(g.metrics, g.actual, research);
        if (value === null) return [];
        return [
          {
            name: g.name,
            terms: g.terms.slice(0, 4),
            asOf: dayAt(g.day.toISOString().slice(0, 10), -1),
            call: g.call_id,
            metrics: g.metrics,
            actual: {
              articles: g.actual.articles,
              ga: g.actual.ga,
              views: g.actual.views,
              ownSeconds: g.actual.ownSeconds,
              seconds: g.actual.seconds,
              clicks: g.actual.clicks,
            },
            research,
            value,
          },
        ];
      })
      .sort(
        (a, b) =>
          Number(b.research) - Number(a.research) ||
          b.name.length - a.name.length,
      );
    const comparisons =
      stage === 2 && cfg.weight
        ? periods.flatMap((n) => {
            const board = interest(groups, n, koreaDay(), readerDay);
            if (!board.comparable) return [];
            const compact = (rows: typeof board.naver) =>
              rows.map(({ name, position, change, label, articles }) => ({
                name,
                position,
                change,
                label,
                articles,
              }));
            return [
              {
                days: n,
                end: dayAt(board.latest!, -1),
                naver: compact(board.naver),
                readers: compact(board.readers),
                acquisition: board.acquisition.map((x) => x.name),
                retention: board.retention.map((x) => x.name),
              },
            ];
          })
        : [];
    const searchConsole = groups
      .filter(
        (g) =>
          g.enabled &&
          g.actual.impressions !== null &&
          (stage === 2 || matches(g, question)),
      )
      .sort((a, b) => b.actual.impressions! - a.actual.impressions!)
      .slice(0, 10)
      .map(({ name, actual: a }) => ({
        name,
        end: searchEnd,
        days: 30,
        impressions: a.impressions,
        ctr: a.ctr,
        position: a.position,
        clicks: a.clicks,
        articles: a.articles,
        gaViews: a.ga,
        gaSeconds: a.seconds,
        ownViews: a.views,
      }));
    if (!entries.length && !comparisons.length && !searchConsole.length) return;
    const [previous] = comparisons.length
      ? await sql`select data->'interestPlans' plans from topics
       where created>=${topicStart} and data ? 'interestPlans' and created>now()-interval '30 days' order by created desc limit 1`
      : [];
    const asOf = entries
      .map((e) => e.asOf)
      .sort()
      .at(-1);
    return {
      searchConsole,
      comparisons,
      previousPlan: previous?.plans?.find(
        (p: { days: number }) => p.days === 30,
      ),
      weight: Number(cfg.weight),
      entries: entries
        .filter((e) => e.asOf === asOf)
        .slice(0, stage === 3 ? 1 : 10),
    };
  } catch {
    return;
  }
}
export type TrendInput = Awaited<ReturnType<typeof trendInput>>;
