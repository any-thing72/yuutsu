import { topicStart } from "../lib/traffic-period";
import Link from "next/link";
import { interest, periods } from "../lib/interest";
import { dayAt } from "../lib/trend-metrics";
import { sql } from "../lib/db";

type Board = ReturnType<typeof interest>;
function Ranking({ board, side }: { board: Board; side: "naver" | "readers" }) {
  const search = side === "naver",
    date = search ? board.latest : board.readerDay;
  const list = board[side];
  return (
    <section style={{ minWidth: 0, margin: 0 }}>
      <h2 style={{ marginTop: 0 }}>
        {search ? "네이버 검색" : "자체 독자"} 관심 주제 TOP 10
      </h2>
      <small>
        {date
          ? dayAt(date, -board.period) + " ~ " + dayAt(date, -1)
          : search ? (board.collected ? "수집 완료 · 비교 자료 부족" : "첫 수집 대기") : "독자 방문 자료 대기"}{" "}
        · {search ? "기준어 대비 배수" : "자체 조회와 활성 시간"}
      </small>
      {!list.length && (
        <p>
          {search
            ? "같은 기간에 비교 가능한 네이버 자료가 없습니다."
            : "자체 일별 기사 조회와 활성 시간 자료가 필요합니다."}
        </p>
      )}
      <ol style={{ padding: 0, listStyle: "none" }}>
        {list.map((x) => (
          <li
            key={x.name}
            style={{
              borderTop: "1px solid #d8dfdc",
              padding: "12px 0",
              display: "grid",
              gridTemplateColumns: "2em 1fr auto",
              gap: 6,
            }}
          >
            <strong>{x.position}위</strong>
            <div>
              <strong>{x.name}</strong> {!x.articles && <small>미발행</small>}
              <div style={{ color: "#216050", fontSize: 13 }}>
                {x.label}
                {x.gap
                  ? " · " +
                    (x.gap > 0 ? "네이버" : "자체 독자") +
                    " " +
                    Math.abs(x.gap) +
                    "계단 우세"
                  : ""}
              </div>
              <div>
                {x.activity
                  ? x.activity.views.toLocaleString("ko-KR") +
                    "회 · " +
                    Math.round(x.activity.seconds).toLocaleString("ko-KR") +
                    "초"
                  : x.score + "배"}
              </div>
            </div>
            <span aria-label="직전 동기간 대비 순위 변동">
              {x.change === null
                ? "—"
                : x.change === 0
                  ? "유지"
                  : x.change > 0
                    ? "▲ " + x.change
                    : "▼ " + -x.change}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
export async function InterestBoard({ board }: { board: Board }) {
  const [last] =
    await sql`select plan from topics cross join lateral jsonb_array_elements(data->'interestPlans') plan
 where created>=${topicStart} and plan->>'days'=${String(board.period)} order by created desc limit 1`;
  const plan = last?.plan;
  return (
    <>
      <nav className="bar" aria-label="관심 주제 비교 기간">
        {periods.map((n) => (
          <Link
            key={n}
            href={"/admin/analytics?period=" + n}
            prefetch={false}
            aria-current={board.period === n ? "page" : undefined}
            style={{
              padding: "6px 14px",
              borderRadius: 18,
              background: board.period === n ? "#195542" : "#eef3ef",
              color: board.period === n ? "white" : "#195542",
            }}
          >
            최근 {n}일
          </Link>
        ))}
      </nav>
      <div
        style={{
          display: "grid",
          gap: 14,
          gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,310px),1fr))",
        }}
      >
        <Ranking board={board} side="naver" />
        <Ranking board={board} side="readers" />
      </div>
      <p>
        <small>
          네이버는 기준어의 최신 제공일까지 일별 값이 모두 있는 그룹만 비교합니다. 빠진 날짜는 0으로 간주하지 않습니다. ▲는 직전 {board.period}일보다 상승, ▼는 하락,
          — 는 비교 불가입니다. 공동 순위는 같은 숫자로 표시합니다. 자체 관심
          점수는 조회 수에 참여 시간(분)을 조회 수 한도까지 더합니다. 기사 한
          편이 여러 그룹에 포함될 수 있습니다.
        </small>
      </p>
      <p>
        <small>
          {board.comparable
            ? "양쪽 TOP 10에 들면 공통 관심, 한쪽에만 들면 해당 채널 상위로 표시합니다."
            : "두 채널의 같은 기간 자료가 확보되면 관심 차이를 비교합니다."}{" "}
          미발행은 해당 그룹에 매칭된 무료 공개 기사가 없다는 뜻입니다.
        </small>
      </p>
      <section>
        <h2>후속 콘텐츠 기획</h2>
        <p>
          <b>신규 독자 유입</b> ·{" "}
          {board.acquisition.map((x) => x.name).join(" · ") ||
            "네이버 관심 자료 대기"}
        </p>
        <p>
          <b>기존 독자 수요</b> ·{" "}
          {board.retention.map((x) => x.name).join(" · ") ||
            "자체 관심 자료 대기"}
        </p>
        {plan ? (
          <>
            <h3>
              주제 에이전트의 최근 분석 · {plan.end} 기준 {plan.days}일
            </h3>
            <p>{plan.analysis}</p>
            <p>신규 독자용 질문 · {plan.acquisition}</p>
            <p>기존 독자용 질문 · {plan.retention}</p>
          </>
        ) : (
          <p>
            두 채널을 비교할 수 있는 기간은 주제 발굴 작업 후 AI 분석이
            표시됩니다.
          </p>
        )}
      </section>
    </>
  );
}
