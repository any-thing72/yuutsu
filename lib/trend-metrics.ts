export type Point = { period: string; ratio: number };
export const dayAt = (day: string, offset: number) =>
  new Date(Date.parse(day) + offset * 86400000).toISOString().slice(0, 10);
export const koreaDay = () =>
  new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const round = (x: number) => Math.round(x * 1000) / 1000;

// Missing observations are unknown. Never splice ratios from separate requests.
export function analyse(points: Point[], reference: Point[], end: string) {
  // The requested last day may not yet be available. Use the common
  // reference from this response, never a different end for a sparse term.
  const asOf = reference.reduce<string | null>(
    (last, p) =>
      p.period <= end && (!last || p.period > last) ? p.period : last,
    null,
  );
  end = asOf ?? end;
  const data = new Map(points.map((p) => [p.period, p.ratio]));
  const anchor = new Map(reference.map((p) => [p.period, p.ratio]));
  function values(n: number, offset = 0, series = data) {
    const a: number[] = [];
    for (let i = 0; i < n; i++) {
      const x = series.get(dayAt(end, -offset - i));
      if (x === undefined) return null;
      a.push(x);
    }
    return a;
  }
  function window(n: number) {
    const a = values(n),
      b = values(n, n),
      ref = values(n, 0, anchor),
      priorRef = values(n, n, anchor);
    const observed = Array.from({ length: n }, (_, i) => dayAt(end, -i)).filter(
      (date) => data.has(date),
    ).length;
    if (!a)
      return {
        observed,
        index: null,
        change: null,
        relative: null,
        previousRelative: null,
      };
    return {
      observed,
      index: round(mean(a)),
      change: b && mean(b) > 0 ? round(100 * (mean(a) / mean(b) - 1)) : null,
      previousRelative:
        b && priorRef && mean(priorRef) > 0
          ? round(mean(b) / mean(priorRef))
          : null,
      relative: ref && mean(ref) > 0 ? round(mean(a) / mean(ref)) : null,
    };
  }
  const week = window(7),
    month = window(30),
    quarter = window(90);
  const recent = values(7),
    baseline = values(30, 7),
    long = values(90);
  const spike =
    recent && baseline
      ? Math.max(...recent) > 3 * mean(baseline) &&
        recent.filter((x) => x > 2 * mean(baseline)).length <= 2
      : null;
  const sustained = long
    ? round(long.filter((x) => x > 0 && x >= mean(long) * 0.5).length / 90)
    : null;
  // Compare the same calendar months across two complete years.
  const years = [new Map<number, number[]>(), new Map<number, number[]>()];
  const lastMonth = Number(end.slice(0, 4)) * 12 + Number(end.slice(5, 7));
  for (const { period, ratio } of points) {
    const m = Number(period.slice(5, 7)),
      delta = lastMonth - (Number(period.slice(0, 4)) * 12 + m);
    if (delta < 1 || delta > 24) continue;
    const months = years[Math.floor((delta - 1) / 12)];
    months.set(m, [...(months.get(m) ?? []), ratio]);
  }
  const seasonal = years.every(
    (y) => y.size === 12 && [...y.values()].every((v) => v.length >= 28),
  )
    ? [...years[0].keys()].filter((m) =>
        years.every(
          (y) => mean(y.get(m)!) > 1.25 * mean([...y.values()].map(mean)),
        ),
      )
    : null;
  return { asOf, week, month, quarter, spike, sustained, seasonal };
}
export type Metrics = ReturnType<typeof analyse>;
