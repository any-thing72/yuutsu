import { stages } from "./model";
import { dayAt } from "./trend-metrics";
type Amount = number | null;
type Tokens = { input: Amount; cached: Amount; output: Amount; total: Amount };
type Usage = {
  input_tokens?: number;
  input_tokens_details?: { cached_tokens?: number };
  output_tokens?: number;
  total_tokens?: number;
};
export type Call = {
  id: string;
  job: string;
  article: string | null;
  stage: number;
  model: string;
  created: Date;
  day: string;
  status: string;
  usage: Usage | null;
};
const actual = (n?: number) =>
  n !== undefined && Number.isSafeInteger(n) && n >= 0 ? n : null;
export function tokens(usage?: Usage | null): Tokens {
  const input = actual(usage?.input_tokens),
    cached = actual(usage?.input_tokens_details?.cached_tokens);
  return {
    input,
    cached: input !== null && cached !== null && cached > input ? null : cached,
    output: actual(usage?.output_tokens),
    total: actual(usage?.total_tokens),
  };
}
function aggregate(rows: Call[]) {
  const values = rows.map((r) => tokens(r.usage));
  const sum = (key: keyof Tokens) =>
    values.reduce<Amount>(
      (acc, v) => (v[key] === null ? acc : (acc ?? 0) + v[key]),
      null,
    );
  const known = values.filter((t) => t.total !== null).length;
  const total = sum("total");
  return {
    calls: rows.length,
    missing: rows.length - known,
    total,
    input: sum("input"),
    cached: sum("cached"),
    output: sum("output"),
    average: total === null ? null : total / known,
  };
}
function group(rows: Call[], key: (r: Call) => string) {
  const sets = new Map<string, Call[]>();
  for (const row of rows) {
    const name = key(row);
    if (!sets.has(name)) sets.set(name, []);
    sets.get(name)!.push(row);
  }
  return [...sets]
    .map(([name, list]) => ({ name, ...aggregate(list) }))
    .sort((a, b) => (b.total ?? -1) - (a.total ?? -1));
}
export function tokenReport(calls: Call[], today: string) {
  const rows = calls.filter(
    (r) => r.day >= dayAt(today, -29) && r.day <= today,
  );
  const daily = Array.from({ length: 30 }, (_, i) => {
    const day = dayAt(today, i - 29);
    return { day, ...aggregate(rows.filter((r) => r.day === day)) };
  });
  const periods = [1, 7, 30].map((n) => ({
    n,
    ...aggregate(rows.filter((r) => r.day >= dayAt(today, 1 - n))),
  }));
  const articles = group(
    rows.filter((r) => r.article),
    (r) => r.article!,
  );
  const complete = articles.filter((a) => a.missing === 0);
  return {
    daily,
    periods,
    agents: group(rows, (r) => stages[r.stage] ?? "기타"),
    models: group(rows, (r) => r.model),
    articleAverage: complete.length
      ? complete.reduce((s, a) => s + a.total!, 0) / complete.length
      : null,
    articleCount: complete.length,
    incomplete: articles.length - complete.length,
  };
}
