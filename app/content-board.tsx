import { googleDayStart } from "../lib/traffic-period";
import { googleReportStart } from "../lib/traffic-period";
import { sql } from "../lib/db";
import { pageId } from "../lib/visitor";
import { contentSignals } from "../lib/content-metrics";
import {
  change,
  groupBy,
  loadMetrics,
  periodFor,
  ratio,
  sum,
  values,
  origins,
  type Daily,
} from "../lib/content-metrics";
import { sources } from "../lib/visitor";
import { dayAt } from "../lib/trend-metrics";
import { gaSettings } from "../lib/ga-settings";
const percent = (x: number | null) =>
  x === null ? "—" : (100 * x).toFixed(1) + "%";
const seconds = (x: number | null) => (x === null ? "—" : x.toFixed(1) + "초");
const delta = (x: number | null) =>
  x === null ? "—" : (x > 0 ? "+" : "") + x.toFixed(1) + "%";
function Trend({
  title,
  points,
}: {
  title: string;
  points: (number | null)[];
}) {
  const max = Math.max(1, ...points.map((x) => x ?? 0));
  const step = 450 / points.length;
  return (
    <figure>
      <figcaption>{title}</figcaption>
      <svg
        role="img"
        aria-label={title + " 날짜별 추이"}
        width="100%"
        viewBox="0 0 450 90"
      >
        {points.map((x, i) =>
          x === null ? null : (
            <rect
              key={i}
              x={i * step}
              y={88 - (83 * x) / max}
              width={Math.max(0.1, step * 0.84)}
              height={(83 * x) / max}
              fill="#24644f"
            >
              <title>
                {(i+1)+"일째 · "+x.toFixed(1)}
              </title>
            </rect>
          ),
        )}
      </svg>
    </figure>
  );
}
function summary(rows: Daily[]) {
  const a = values(sum(rows));
  return [
    a.views,
    sum(rows.filter((x) => x.kind === "기사")).views,
    sum(rows.filter((x) => x.kind === "기획물")).views,
    a.avg,
    a.completion,
    a.naver,
    a.out,
    a.long,
    a.entries,
  ];
}
export async function ContentBoard({ q }: { q: Record<string, string> }) {
  const { start, end, length, previous } = periodFor(q);
  const rows = await loadMetrics(previous, end);
  const now = rows.filter((r) => r.date >= start),
    old = rows.filter((r) => r.date < start);
  const totals = values(sum(now)),
    current = summary(now),
    past = summary(old);
  const before = new Map(
    groupBy(old, (r) => r.target).map((x) => [x.name, x.views]),
  );
  const items = groupBy(now, (r) => r.target).map((x) => ({
    ...x,
    growth: change(x.views, before.get(x.name) ?? null),
  }));
  const sort =
    q.sort === "growth"
      ? "growth"
      : q.sort === "completion"
        ? "completion"
        : q.sort === "avg"
          ? "avg"
          : "views";
  const entries = items
    .filter(
      (r) =>
        r.first.kind !== "일반" &&
        (!q.category || r.first.category === q.category) &&
        (!q.term || r.first.title.includes(q.term)),
    )
    .sort((a, b) => (b[sort] ?? -Infinity) - (a[sort] ?? -Infinity));
  const days = new Map(groupBy(now, (r) => r.date).map((r) => [r.name, r]));
  const timeline = Array.from({ length }, (_, i) => dayAt(start, i));
  const observed = origins.reduce((n, o) => n + (totals.origins[o] || 0), 0);
  const labels = [
    "전체 페이지 조회",
    "기사 조회",
    "기획물 조회",
    "평균 활성 시간",
    "완독 추정률",
    "네이버 클릭률",
    "외부 클릭률",
    "30초 이상",
    "진입 조회",
  ];
  const [period]=await sql`select traffic_since,${googleDayStart}::text as ga_start from settings`
  const ready = gaSettings();
  const hints = await contentSignals();
  const [ga] =
    await sql`select item->'windows' windows,day::text from analytics_snapshots cross join lateral jsonb_array_elements(payload) item where day >= ${googleReportStart} and provider='ga4' and item->>'id'=${pageId(0)} order by day desc limit 1`;
  const gaPeriod = q.period === "7" ? 7 : q.period === "90" ? 90 : 30;
  const aux = ga?.windows?.[gaPeriod]?.current;
  return (
    <section className="own-metrics">
      <h2>자체 방문 통계</h2>
      {period.traffic_since && <p>독자 통계 시작 {period.traffic_since.toLocaleString("ko-KR",{timeZone:"Asia/Seoul"})} (한국 시간) · GA4는 일 단위 보고서이므로 {period.ga_start} 방문부터 다음 날 수집합니다. 운영자와 제외 브라우저는 집계하지 않습니다.</p>}
      <form method="get" className="bar">
        {[7, 30, 90].map((n) => (
          <a key={n} href={"/admin/analytics?period=" + n}>
            최근 {n}일
          </a>
        ))}
        <label>
          시작 <input type="date" name="from" defaultValue={start} />
        </label>
        <label>
          종료 <input type="date" name="to" defaultValue={end} />
        </label>
        <input type="hidden" name="period" value={q.period || "30"} />
        <button>기간 적용</button>
      </form>
      <p>
        {start} ~ {end} · 한국시간 · 직전 {length}일 대비
      </p>
      <div className="metric-grid">
        {labels.map((name, i) => (
          <div key={name}>
            <small>{name}</small>
            <strong>
              {i === 3
                ? seconds(current[i])
                : i >= 4 && i <= 7
                  ? percent(current[i])
                  : current[i]}
            </strong>
            <small>{delta(change(current[i], past[i]))}</small>
          </div>
        ))}
      </div>
      <p>
        조회수는 방문자 수와 다릅니다. 활성 시간은 측정된 {totals.timed}건,
        완독은 스크롤 측정 {totals.measured}건 중 90% 지점이 보인 비율입니다.
        실제로 읽었는지는 확인할 수 없습니다. 짧은 글은 처음부터 끝이 보일 수
        있습니다.
      </p>
      <div className="metric-trends">
        {(["views", "avg", "external", "clicks"] as const).map((key, i) => (
          <Trend
            key={key}
            title={
              ["조회수", "활성 시간(초)", "확인된 외부 유입", "네이버 이동"][i]
            }
            points={timeline.map((d) => days.get(d)?.[key] ?? null)}
          />
        ))}
      </div>
      <details>
        <summary>일별 수치</summary>
        <div className="metric-table">
          <table>
            <thead>
              <tr>
                {[
                  "날짜",
                  "조회",
                  "활성",
                  "완독 추정",
                  "외부 유입",
                  "네이버 클릭",
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {timeline.map((d) => {
                const r = days.get(d);
                return (
                  <tr key={d}>
                    <td>{d}</td>
                    <td>{r?.views ?? "—"}</td>
                    <td>{seconds(r?.avg ?? null)}</td>
                    <td>{percent(r?.completion ?? null)}</td>
                    <td>{r?.external ?? "—"}</td>
                    <td>{r?.clicks ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
      <h2>기사와 기획물 성과</h2>
      <form method="get" className="bar">
        <input type="hidden" name="from" value={start} />
        <input type="hidden" name="to" value={end} />
        <input type="hidden" name="period" value={q.period || "30"} />
        <input
          aria-label="제목"
          name="term"
          defaultValue={q.term}
          placeholder="제목 필터"
        />
        <select name="category" aria-label="카테고리" defaultValue={q.category}>
          <option value="">전체 분류</option>
          {[
            ...new Set(
              items
                .filter((r) => r.first.kind !== "일반")
                .map((r) => r.first.category),
            ),
          ].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select name="sort" aria-label="정렬" defaultValue={sort}>
          <option value="views">조회수</option>
          <option value="growth">증가율</option>
          <option value="avg">활성 시간</option>
          <option value="completion">완독 추정률</option>
        </select>
        <button>조회</button>
      </form>
      <div className="metric-table">
        <table>
          <thead>
            <tr>
              {[
                "제목",
                "분류",
                "발행일",
                "조회",
                "증감",
                "평균 활성",
                "30초 이상",
                "25%",
                "50%",
                "75%",
                "90% 완독 추정",
                "네이버 이동",
                "클릭률",
                "외부 클릭",
                "외부 클릭률",
              ].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {entries.map((r) => (
              <tr key={r.name}>
                <th>{r.first.title}</th>
                <td>{r.first.category}</td>
                <td>{r.first.published || "—"}</td>
                <td>{r.views}</td>
                <td>{delta(r.growth)}</td>
                <td>{seconds(r.avg)}</td>
                <td>{percent(r.long)}</td>
                {[r.reach25, r.reach50, r.reach75, r.reach90].map((v, i) => (
                  <td key={i}>{percent(ratio(v, r.measured))}</td>
                ))}
                <td>{r.clicks}</td>
                <td>{percent(r.naver)}</td>
                <td>{r.outbound}</td>
                <td>{percent(r.out)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <small>
        클릭률은 조회당 클릭 수로 여러 번 누르면 100%를 넘을 수 있습니다. 외부
        클릭에는 네이버 이동도 포함됩니다. 측정 실패와 도입 이전 자료는 일부
        지표에 반영되지 않습니다.
      </small>
      <details>
        <summary>유형과 카테고리별 참여</summary>
        {groupBy(now, (r) => r.kind + " · " + r.category).map((r) => (
          <p key={r.name}>
            {r.name} · {r.views}회 · 평균 {seconds(r.avg)} · 완독 추정{" "}
            {percent(r.completion)} · 30초 {percent(r.long)}
          </p>
        ))}
      </details>
      <h2>유입 출처와 진입 페이지</h2>
      <p>
        출처를 분류한 {observed}회 기준입니다. 직접 방문과 출처가 생략된 방문은
        구분할 수 없습니다. 출처별로 조회수만 집계합니다.
      </p>
      {origins.map((o) => (
        <details key={o}>
          <summary>
            {sources[o]} · {totals.origins[o]}회 ·{" "}
            {percent(ratio(totals.origins[o] || 0, observed))}
          </summary>
          {items
            .filter((x) => x.origins[o])
            .sort((a, b) => b.origins[o]! - a.origins[o]!)
            .map((x) => (
              <p key={x.name}>
                {x.first.title} · {x.origins[o]}회
              </p>
            ))}
        </details>
      ))}
      <h3>주요 외부 진입 페이지</h3>
      <ol>
        {items
          .filter((r) => r.external)
          .sort((a, b) => b.external - a.external)
          .slice(0, 10)
          .map((r) => (
            <li key={r.name}>
              {r.first.title} · {r.external}회
            </li>
          ))}
      </ol>
      <details>
        <summary>후속 편집 제안 · 어제까지 30일</summary>
        {hints
          .filter((x) => x.suggestions.length)
          .map((x, i) => (
            <p key={i}>
              {x.title} · {x.suggestions.join(" / ")} · 조회 {x.views}, 활성
              측정 {x.timed}, 스크롤 측정 {x.measured}
            </p>
          ))}
        <small>
          참여 판단은 각 측정 20건 이상에서만 제안합니다. 검색과 참여 지표는
          편집 참고용입니다.
        </small>
      </details>
      <h2>외부 검색과 보조 분석</h2>
      <p>
        GA4 일반 페이지 {gaPeriod}일 ·{" "}
        {aux
          ? ga.day +
            " 수집 · 조회 " +
            aux.views +
            "회 · 참여 " +
            Math.round(aux.seconds) +
            "초"
          : "자료 없음"}
      </p>
      <p>
        GA4 ·{" "}
        {ready.reason ? "비활성 · " + ready.reason : "홈·소개 동의자만 측정"} ·
        동의한 표본에는 선택 편향이 있습니다. 자체 조회와 합산하지 않습니다.
        기사별 GA4 자료는 해당 기간에 수집된 경우에만 표시됩니다. Search Console은
        지연된 검색 실적입니다. 아래 비교 기간은 별도로 선택합니다.
      </p>
    </section>
  );
}
