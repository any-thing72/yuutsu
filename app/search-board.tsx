import { googleReportStart } from "../lib/traffic-period";
import { sql } from "../lib/db";
import { dayAt, koreaDay } from "../lib/trend-metrics";
import { ranked, type Report, type SearchItem } from "../lib/search-console";
import type { Period, Windows } from "../lib/interest";

function metric(value: number, previous?: number, digits = 0) {
  const change = previous ? (100 * (value - previous)) / previous : null;
  return (
    <td>
      {value.toFixed(digits)}
      <br />
      <small>
        {change === null
          ? "—"
          : (change > 0 ? "+" : "") + change.toFixed(1) + "%"}
      </small>
    </td>
  );
}
export async function SearchBoard({ n }: { n: Period }) {
  const [latest] =
    await sql`select payload->0->>'error' error,day::text from analytics_snapshots where day >= (select (magazine_since at time zone 'Asia/Seoul')::date from settings) and provider='gsc' order by day desc limit 1`;
  const [data] =
    await sql`select payload->0 report,day::text from analytics_snapshots where day >= (select (magazine_since at time zone 'Asia/Seoul')::date from settings) and provider='gsc' and payload->0 ? 'queries' order by day desc limit 1`;
  const r: Report | undefined = data?.report;
  if (!r)
    return (
      <section>
        <h2>Google Search Console</h2>
        <p>{latest?.error || "신규 집계 대기"}</p>
      </section>
    );
  const [ga] =
    await sql`select payload,day::text from analytics_snapshots where day >= ${googleReportStart} and provider='ga4' order by day desc limit 1`;
  const byId = new Map<string, Windows>(
    (ga?.payload ?? []).map((a: { id: string; windows: Windows }) => [
      a.id,
      a.windows,
    ]),
  );
  const titles = new Map(
    (
      await sql`select id,data->>'title' title from published where not paid and published_at<=now()`
    ).map((a) => [a.id, a.title]),
  );
  function table(items: SearchItem[], articles = false) {
    if (!items.length) return <p>표시할 집계 없음</p>;
    return (
      <div style={{ overflowX: "auto", maxHeight: 420 }}>
        <table style={{ minWidth: 560 }}>
          <thead>
            <tr>
              <th>검색어 / 기사</th>
              <th>노출</th>
              <th>클릭</th>
              <th>CTR (%)</th>
              <th>평균 순위</th>
              {articles && (
                <>
                  <th>GA4 조회</th>
                  <th>GA4 참여(초)</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {items.map(({ query, id, windows }, i) => {
              const { current: a, previous: b } = windows[n],
                g = id ? byId.get(id)?.[n] : null;
              if (!a || (id && !titles.has(id))) return null;
              return (
                <tr key={i}>
                  <th scope="row">
                    {query}{" "}
                    {id && <a href={"/article/" + id}>{titles.get(id)}</a>}
                  </th>
                  {metric(a.impressions, b?.impressions)}
                  {metric(a.clicks, b?.clicks)}
                  {metric(a.ctr * 100, b && b.ctr * 100, 2)}
                  {metric(a.position, b?.position, 2)}
                  {articles &&
                    (g ? (
                      <>
                        {metric(g.current.views, g.previous.views)}
                        {metric(g.current.seconds, g.previous.seconds)}
                      </>
                    ) : (
                      <>
                        <td>—</td>
                        <td>—</td>
                      </>
                    ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }
  const queries = ranked(r.queries, n);
  return (
    <section>
      <h2>Google Search Console · 검색 유입 TOP 10</h2>
      {latest?.error && (
        <p role="status">
          {latest.day} · {latest.error} · 마지막 성공 자료 표시
        </p>
      )}
      <p>
        {dayAt(r.end, 1 - n)} ~ {r.end} (미국 태평양 시간) · 확정 자료 지연 최소
        3일 · 마지막 수집 {data.day}
        {r.end < dayAt(koreaDay(), -3) && " · 최신 자료 지연"}
      </p>
      <small>
        클릭순 · 아래 수치는 직전 {n}일 대비 변화율입니다. 평균 순위는 낮을수록
        상위입니다. 비교 자료가 없거나 분모가 0이면 — 로 표시합니다. 익명 처리
        및 노출 5회 미만 등으로 일부 검색어가 제외되어 기사 합계와 다를 수
        있습니다.
      </small>
      {table(
        queries.filter((x) => x.windows[n].current!.clicks > 0).slice(0, 10),
      )}
      <details>
        <summary>전체 표시 가능 검색어</summary>
        {table(queries)}
      </details>
      <details>
        <summary>기사별 Google 검색 유입과 과거 GA4 기사 집계 비교</summary>
        <p>
          GA4{" "}
          {ga
            ? dayAt(ga.day, -n) + " ~ " + dayAt(ga.day, -1) + " (서울)"
            : "수집 대기"}{" "}
          · 기사 기준 집계이며 같은 방문자를 뜻하지 않습니다.
        </p>
        {table(ranked(r.articles, n), true)}
      </details>
      <details>
        <summary>외부 검색어별 연결 기사</summary>
        {table(ranked(r.pairs, n))}
      </details>
    </section>
  );
}
