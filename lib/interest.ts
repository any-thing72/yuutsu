import { dayAt, type Metrics } from "./trend-metrics";

export const periods = [7, 30, 90] as const;
export type Period = (typeof periods)[number];
type Activity = { views: number; seconds: number };
export type ActivityDay = Activity & { id: string; date: string };
export type Windows = Record<Period, { current: Activity; previous: Activity }>;
export function emptyWindows(): Windows {
  const pair = () => ({
    current: { views: 0, seconds: 0 },
    previous: { views: 0, seconds: 0 },
  });
  return { 7: pair(), 30: pair(), 90: pair() };
}
function add(to: Activity, from: Activity) {
  to.views += from.views;
  to.seconds += from.seconds;
}
export function combine(items: Windows[]) {
  const out = emptyWindows();
  for (const item of items)
    for (const n of periods) {
      add(out[n].current, item[n].current);
      add(out[n].previous, item[n].previous);
    }
  return out;
}
// Collapse GA4 daily rows before persistence. The 30-day projection stays compatible.
export function aggregateDays(days: ActivityDay[], runDay: string) {
  const perArticle = new Map<string, Windows>();
  for (const row of days) {
    const age = (Date.parse(runDay) - Date.parse(row.date)) / 86400000;
    if (
      !Number.isInteger(age) ||
      age < 1 ||
      age > 180 ||
      ![row.views, row.seconds].every((x) => Number.isFinite(x) && x >= 0)
    )
      throw Error("GA4 집계 형식 오류");
    const periodsForId = perArticle.get(row.id) ?? emptyWindows();
    for (const n of periods)
      if (age <= 2 * n)
        add(age <= n ? periodsForId[n].current : periodsForId[n].previous, row);
    perArticle.set(row.id, periodsForId);
  }
  return Array.from(perArticle, ([id, windows]) => ({
    id,
    windows,
    ...windows[30].current,
  }));
}

type Topic = {
  name: string;
  enabled: boolean;
  day: Date | null;
  metrics: Metrics | null;
  actual: { articles: number; windows: Windows | null };
};
type Entry = {
  name: string;
  articles: number;
  score: number;
  before: number | null;
  activity?: Activity;
};
function rank(entries: Entry[]) {
  const sorted = entries
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "ko"));
  const complete = entries.every((x) => x.before != null);
  return sorted
    .map((x) => {
      const position = sorted.findIndex((y) => y.score === x.score) + 1;
      const previous =
        complete && x.before
          ? 1 + entries.filter((y) => (y.before ?? 0) > (x.before ?? 0)).length
          : null;
      return {
        ...x,
        position,
        change: previous === null ? null : previous - position,
      };
    })
    .slice(0, 10);
}
function readerScore(a: Activity) {
  return a.views + Math.min(a.views, a.seconds / 60);
}
export function interest(
  groups: Topic[],
  n: Period,
  today: string,
  readerDay: string | undefined,
) {
  const active = groups.filter((g) => g.enabled);
  const field = n === 7 ? "week" : n === 30 ? "month" : "quarter";
  const latest = active
    .flatMap((g) =>
      g.day && g.metrics?.[field].relative != null
        ? [g.day.toISOString().slice(0, 10)]
        : [],
    )
    .filter((d) => d >= dayAt(today, -2))
    .sort()
    .at(-1);
  const search: Entry[] = [],
    read: Entry[] = [];
  for (const g of active) {
    const shared = { name: g.name, articles: g.actual.articles };
    const m = g.metrics?.[field];
    if (
      latest &&
      g.day?.toISOString().slice(0, 10) === latest &&
      m?.relative != null
    ) {
      search.push({
        ...shared,
        score: m.relative,
        before: m.previousRelative ?? null,
      });
    }
    const a = g.actual.windows?.[n];
    if (a && readerDay && shared.articles)
      read.push({
        ...shared,
        score: readerScore(a.current),
        before: readerScore(a.previous),
        activity: a.current,
      });
  }
  const naver = rank(search),
    readers = rank(read);
  const comparable =
    !!latest && latest === readerDay && naver.length > 0 && readers.length > 0;
  function label(name: string) {
    if (!comparable || !search.some((s) => s.name === name)) return "비교 보류";
    const left = naver.find((x) => x.name === name),
      right = readers.find((x) => x.name === name);
    if (left && right) return "공통 관심";
    return left ? "네이버 상위" : "자체 독자 상위";
  }
  const rows = (list: ReturnType<typeof rank>) =>
    list.map((x) => {
      const l = naver.find((y) => y.name === x.name),
        r = readers.find((y) => y.name === x.name);
      return {
        ...x,
        label: label(x.name),
        gap: comparable && l && r ? r.position - l.position : null,
      };
    });
  const left = rows(naver),
    right = rows(readers);
  const acquisition = [...left]
    .sort(
      (a, b) =>
        Number(!!a.articles) - Number(!!b.articles) ||
        Number(a.label === "공통 관심") - Number(b.label === "공통 관심") ||
        (b.gap ?? 0) - (a.gap ?? 0),
    )
    .slice(0, 3);
  const retention = [...right]
    .sort(
      (a, b) =>
        Number(b.label === "자체 독자 상위") -
          Number(a.label === "자체 독자 상위") || (a.gap ?? 0) - (b.gap ?? 0),
    )
    .slice(0, 3);
  return {
    collected: active.some(g=>!!g.metrics),
    period: n,
    latest,
    readerDay,
    comparable,
    naver: left,
    readers: right,
    acquisition,
    retention,
  };
}
