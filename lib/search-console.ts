import { periods, type Period } from "./interest";
import { dayAt } from "./trend-metrics";
type Metric = {
  clicks: number;
  impressions: number;
  position: number;
  ctr: number;
};
type Row = {
  keys: string[];
  clicks: number;
  impressions: number;
  position: number;
};
type Window = { current?: Metric; previous?: Metric };
export type SearchItem = {
  query?: string;
  id?: string;
  windows: Record<Period, Window>;
};
export type Report = {
  end: string;
  queries: SearchItem[];
  articles: SearchItem[];
  pairs: SearchItem[];
};
export function aggregateSearch(
  rows: Row[],
  end: string,
  dimensions: string[],
  site: string,
  ids: Set<string>,
) {
  const map = new Map<string, SearchItem>();
  for (const { keys, clicks, impressions, position } of rows) {
    const [date, ...values] = keys;
    const age = (Date.parse(end) - Date.parse(date)) / 86400000;
    if (
      keys.length !== dimensions.length + 1 ||
      !Number.isInteger(age) ||
      age < 0 ||
      age >= 180 ||
      ![clicks, impressions, position].every(Number.isFinite) ||
      impressions <= 0 ||
      clicks < 0 ||
      position < 1
    )
      throw Error("Search Console 형식 오류");
    const query = values[dimensions.indexOf("query")];
    if (query !== undefined && !/^[가-힣a-zA-Z ]{2,32}$/.test(query)) continue;
    let id: string | undefined;
    if (dimensions.includes("page")) {
      const url = new URL(values[dimensions.indexOf("page")]);
      const host = site.startsWith("sc-domain:")
        ? site.slice(10)
        : new URL(site).hostname;
      if (url.hostname !== host || !["http:", "https:"].includes(url.protocol))
        continue;
      id = /^\/article\/([a-f0-9-]{36})\/?$/.exec(url.pathname)?.[1];
      if (!id || !ids.has(id)) continue;
    }
    const key = JSON.stringify([query, id]);
    const item: SearchItem = map.get(key) ?? {
      query,
      id,
      windows: { 7: {}, 30: {}, 90: {} },
    };
    for (const n of periods) {
      if (age >= 2 * n) continue;
      const field = age < n ? "current" : "previous";
      const old = item.windows[n][field];
      const total = impressions + (old?.impressions ?? 0),
        hits = clicks + (old?.clicks ?? 0);
      item.windows[n][field] = {
        clicks: hits,
        impressions: total,
        ctr: hits / total,
        position:
          ((old?.position ?? 0) * (old?.impressions ?? 0) +
            position * impressions) /
          total,
      };
    }
    map.set(key, item);
  }
  return [...map.values()].filter((item) => {
    for (const n of periods)
      for (const key of ["current", "previous"] as const) {
        if (item.query && (item.windows[n][key]?.impressions ?? 0) < 5)
          delete item.windows[n][key];
      }
    return periods.some(
      (n) => item.windows[n].current || item.windows[n].previous,
    );
  });
}
export async function searchReport(
  site: string,
  day: string,
  ids: Set<string>,
  request: (body: object) => Promise<Row[]>,
): Promise<Report> {
  const cutoff = dayAt(day, -3);
  const dates = await request({
    startDate: dayAt(cutoff, -14),
    endDate: cutoff,
    dimensions: ["date"],
    dataState: "final",
    type: "web",
  });
  const end = dates
    .map((r) => r.keys[0])
    .filter(
      (x) =>
        /^\d{4}-\d{2}-\d{2}$/.test(x) && x <= cutoff && x >= dayAt(cutoff, -14),
    )
    .sort()
    .at(-1);
  if (!end) throw Error("확정 데이터 미수신");
  async function group(...dimensions: string[]) {
    const rows: Row[] = [];
    for (let startRow = 0; startRow < 100000; startRow += 25000) {
      const batch = await request({
        type: "web",
        dataState: "final",
        startDate: dayAt(end!, -179),
        endDate: end,
        dimensions: ["date", ...dimensions],
        rowLimit: 25000,
        startRow,
      });
      rows.push(...batch);
      if (batch.length < 25000)
        return aggregateSearch(rows, end!, dimensions, site, ids);
    }
    throw Error("Search Console 수집 한도");
  }
  return {
    end,
    queries: await group("query"),
    articles: await group("page"),
    pairs: await group("query", "page"),
  };
}
export function ranked(items: SearchItem[], n: Period) {
  return items
    .filter((x) => x.windows[n].current)
    .sort(
      (a, b) =>
        b.windows[n].current!.clicks - a.windows[n].current!.clicks ||
        b.windows[n].current!.impressions - a.windows[n].current!.impressions,
    );
}
