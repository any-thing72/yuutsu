import { sql } from "../lib/db";
import { stages } from "../lib/model";
import { dayAt, koreaDay } from "../lib/trend-metrics";
import { type Call, tokenReport, tokens } from "../lib/token-usage";

const fmt = (x: number | null) =>
  x === null ? "미확인" : Math.round(x).toLocaleString("ko-KR");
export async function TokenUsage() {
  const today = koreaDay();
  // The admin-only dashboard needs no prompts, manuscript text or credentials.
  const rows = await sql<
    Call[]
  >`select r.id,r.job_id job,r.created,(r.created at time zone 'Asia/Seoul')::date::text as day,
 r.stage,r.status,coalesce(r.input->'openai'->>'model',r.input->>'model','미확인') as model,
 r.input->'openai'->'usage' as usage,
 coalesce(r.input->'context'->>'article',j.context->>'article',a.id::text) article
 from agent_runs r left join pipeline_jobs j on j.id=r.job_id
 left join articles a on a.topic_id::text=j.context->>'topic'
 where r.created >= (${dayAt(today, -29)}::date::timestamp at time zone 'Asia/Seoul')
 and (r.input ? 'openai' or r.usage_cost is not null) order by r.created desc`;
  const {
    periods,
    daily,
    agents,
    models,
    articleAverage,
    articleCount,
    incomplete,
  } = tokenReport(rows, today);
  const max = Math.max(1, ...daily.map((x) => x.total ?? 0)),
    total = periods[2].total;
  function breakdown(label: string, items: typeof agents) {
    return (
      <div className="metric-table">
        <table>
          <thead>
            <tr>
              {[
                label,
                "호출",
                "입력",
                "캐시 포함분",
                "출력",
                "전체",
                "비중",
                "회당 평균",
                "전체 미확인",
              ].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((x) => (
              <tr key={x.name}>
                <th>{x.name}</th>
                <td>{x.calls}</td>
                <td>{fmt(x.input)}</td>
                <td>{fmt(x.cached)}</td>
                <td>{fmt(x.output)}</td>
                <td>{fmt(x.total)}</td>
                <td>
                  {total && x.total !== null
                    ? ((100 * x.total) / total).toFixed(1) + "%"
                    : "—"}
                </td>
                <td>{fmt(x.average)}</td>
                <td>{x.missing}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <section id="tokens" className="own-metrics">
      <h2>에이전트 토큰 사용량</h2>
      <div className="metric-grid">
        {periods.map((x) => (
          <div key={x.n}>
            <small>{x.n === 1 ? "오늘" : "최근 " + x.n + "일"}</small>
            <strong>{x.calls ? fmt(x.total) : "—"}</strong>
            <small>
              호출 {x.calls}회 · 전체 미확인 {x.missing}회
            </small>
          </div>
        ))}
        <div>
          <small>기사 한 편당 · 30일</small>
          <strong>{fmt(articleAverage)}</strong>
          <small>
            집계 {articleCount}편 · 제외 {incomplete}편
          </small>
        </div>
      </div>
      <p>
        한국시간 기준 오늘까지 30일입니다. 캐시 토큰은 입력에 포함됩니다.
        재시도는 각각 한 번으로 셉니다. 각 열은 응답에서 확인된 값만 합산하며
        이전 기록을 추정하지 않습니다.
      </p>
      <figure>
        <figcaption>
          일별 전체 토큰 · {daily[0].day} ~ {today}
        </figcaption>
        <svg
          role="img"
          aria-label="일별 토큰 사용량"
          width="100%"
          viewBox="0 0 600 110"
        >
          {daily.map(({ day, calls, total }, i) => (
            <rect
              key={day}
              x={i * 20}
              width="16"
              y={105 - (total === null ? 2 : (100 * total) / max)}
              height={total === null ? 2 : (100 * total) / max}
              fill={total === null ? "#bccac3" : "#195542"}
            >
              <title>
                {day+" · "+(calls ? fmt(total) : "호출 없음")}
              </title>
            </rect>
          ))}
        </svg>
      </figure>
      <details>
        <summary>일별 상세</summary>
        {breakdown("날짜", daily.map((x) => ({ ...x, name: x.day })).reverse())}
      </details>
      {breakdown("에이전트", agents)}
      {breakdown("모델", models)}
      <small>
        비중과 회당 평균은 전체 토큰이 확인된 호출 기준입니다. 기사 평균은 기간
        내 기사 ID에 연결된 호출을 합산한 뒤 전체 토큰 미확인이 없는 기사 수로
        나눕니다. 기사로 이어지지 않은 작업도 전체 사용량에는 포함됩니다.
      </small>
      <details>
        <summary>최근 호출 기록 · 최대 100건</summary>
        <div className="metric-table">
          <table>
            <thead>
              <tr>
                {[
                  "실행 일시",
                  "에이전트",
                  "모델",
                  "입력",
                  "캐시 포함분",
                  "출력",
                  "전체",
                  "결과",
                  "작업 ID",
                  "기사 ID",
                  "실행 ID",
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 100).map((r) => {
                const v = tokens(r.usage);
                return (
                  <tr key={r.id}>
                    <td>
                      {r.created.toLocaleString("ko-KR", {
                        timeZone: "Asia/Seoul",
                      })}
                    </td>
                    <td>{stages[r.stage]}</td>
                    <td>{r.model}</td>
                    <td>{fmt(v.input)}</td>
                    <td>{fmt(v.cached)}</td>
                    <td>{fmt(v.output)}</td>
                    <td>{fmt(v.total)}</td>
                    <td>{r.status}</td>
                    <td>{r.job}</td>
                    <td>{r.article || "—"}</td>
                    <td>{r.id}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
