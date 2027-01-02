import { readerDayStart, topicStart } from "../lib/traffic-period";
import {TokenUsage} from "./token-usage";
import { ContentBoard } from "./content-board";
import { SearchBoard } from "./search-board";
import { InterestBoard } from "./interest-board";
import { interest } from "../lib/interest";
import { sql } from "../lib/db";
import { dashboardData } from "../lib/trend-evidence";
import { dayAt, koreaDay, type Point } from "../lib/trend-metrics";
import type { Group } from "../lib/trend-candidates";
import { update } from "./manage-action";

function GroupForm({ group: g }: { group?: Group }) {
  return (
    <form className="stack" action={update}>
      <input type="hidden" name="back" value="/admin/analytics" />
      <input type="hidden" name="id" value={g?.id ?? ""} />
      <label>
        그룹 이름
        <input
          required
          name="name"
          minLength={2}
          maxLength={40}
          defaultValue={g?.name}
        />
      </label>
      <label>
        검색어 (쉼표로 구분, 최대 20개)
        <input required name="terms" defaultValue={g?.terms.join(", ")} />
      </label>
      <label>
        <input
          type="checkbox"
          name="enabled"
          defaultChecked={g?.enabled ?? true}
        />{" "}
        수집 및 평가에 사용
      </label>
      <button name="op" value="trendGroup">
        {g ? "변경 저장" : "그룹 추가"}
      </button>
    </form>
  );
}
function Chart({
  points,
  name,
  end,
}: {
  points: Point[];
  name: string;
  end: string;
}) {
  const data = new Map(points.map((p) => [p.period, p.ratio]));
  const peak = Math.max(0.001, ...points.map((p) => p.ratio));
  let connected = false;
  const d = Array.from({ length: 90 }, (_, i) => {
    const x = data.get(dayAt(end, i - 89));
    if (x === undefined) {
      connected = false;
      return "";
    }
    const cmd = connected ? "L" : "M";
    connected = true;
    return cmd + i * 5 + " " + (78 - (74 * x) / peak);
  }).join(" ");
  return (
    <figure style={{ margin: "12px 0" }}>
      <svg
        role="img"
        aria-label={name + " 90일 상대 관심도"}
        viewBox="0 0 445 80"
        width="100%"
        style={{ maxHeight: 120, background: "#f4f7f6" }}
      >
        <path d={d} fill="none" stroke="#15614e" strokeWidth="2" />
      </svg>
      <figcaption>
        {dayAt(end, -89)} ~ {end} · 그룹 내 최댓값{" "}
        {Math.max(0, ...points.map((p) => p.ratio))} · 빈 구간은 미관측
      </figcaption>
    </figure>
  );
}
const time = (x?: Date) =>
  x ? x.toLocaleString("ko-KR", { timeZone: "Asia/Seoul" }) : "없음";
export async function Analytics({
  period,
  q = {},
}: {
  period?: string;
  q?: Record<string, string>;
}) {
  const [ready] = await sql`select to_regclass('public.trend_settings') ok`;
  if (!ready.ok)
    return <p>검색 트렌드 데이터베이스 마이그레이션이 필요합니다.</p>;
  const day = koreaDay();
  const [cfg] =
    await sql`select *, (select count(*) from trend_calls where day=${day}) calls,
 (select count(*) from trend_calls where day=${day} and state not in ('완료','진행 중')) errors,
 (select max(finished) from trend_calls where state='완료') latest from trend_settings`;
  const history =
    await sql`select requested,state from trend_calls order by id desc limit 8`;
  const { groups, sources, readerDay } = await dashboardData();
  const decisions =
    await sql`select t.question,t.evaluation->'naver' evidence,t.evaluation->>'total' score,t.evaluation->>'accepted' accepted,
 p.published_at, (select sum(views) from audience_daily where target=p.id and day>=${readerDayStart} and day between (p.published_at at time zone 'Asia/Seoul')::date and (p.published_at at time zone 'Asia/Seoul')::date+29) views
 from topics t left join articles a on a.topic_id=t.id left join published p on p.id=a.id and not p.paid and p.published_at<=now()
 where t.created>=${topicStart} and t.evaluation ? 'naver' order by t.created desc limit 30`;
  const fresh = groups.filter(
    (g) =>
      g.enabled &&
      g.metrics &&
      g.day &&
      g.day.toISOString().slice(0, 10) >= dayAt(day, -2),
  );
  const rising = fresh.filter(
    (g) => (g.metrics!.week.change ?? 0) > 10 && !g.metrics!.spike,
  );
  const sustained = fresh.filter((g) => (g.metrics!.sustained ?? 0) >= 0.8);
  const gaps = fresh.filter(
    (g) =>
      g.actual.articles < 2 &&
      (g.metrics!.month.relative ?? 0) > 0 &&
      (sustained.includes(g) || rising.includes(g)),
  );
  const labels = (items: typeof groups) =>
    items.map((g) => g.name).join(" · ") || "확인된 그룹 없음";
  return (
    <>
      <ContentBoard q={q} />
      <TokenUsage />
      <p>
        네이버 지수는 실제 검색 횟수가 아닙니다. 각 요청의 최댓값이 100이며 서로
        다른 그래프의 높이는 비교할 수 없습니다. 같은 종료일의 기준어 ‘만화’
        대비 배수만 그룹 간 비교에 사용하세요. — 는 비교할 자료가 부족하다는
        뜻입니다.
      </p>
      <InterestBoard
        board={interest(
          groups,
          period === "7" ? 7 : period === "90" ? 90 : 30,
          day,
          readerDay,
        )}
      />
      <SearchBoard n={period === "7" ? 7 : period === "90" ? 90 : 30} />
      <section>
        <h2>API 연결 및 수집</h2>
        <p>
          NAVER API HUB · {cfg.state ?? "수집 전"} · 마지막 확인{" "}
          {time(cfg.checked_at)}
        </p>
        <p>
          마지막 갱신 {time(cfg.latest)} · 오늘 {cfg.calls} / {cfg.budget}회 ·
          오류 {cfg.errors}회 (한국시간)
        </p>
        <p>최근 7일 Google 집계 · {sources.join(" · ") || "자료 없음"}</p>
        <details>
          <summary>최근 요청과 설정</summary>
          {history.map((h, i) => (
            <p key={i}>
              {time(h.requested)} · {h.state}
            </p>
          ))}
          <form action={update} className="stack">
            <input type="hidden" name="back" value="/admin/analytics" />
            {(
              [
                ["budget", "일일 최대 호출 수", 500],
                ["weight", "네이버 평가 비중 (%)", 100],
                [
                  "exploration",
                  "검색 수요와 독립적으로 탐색할 작업 비율 (%)",
                  100,
                ],
              ] as const
            ).map(([key, label, max]) => (
              <label key={key}>
                {label}
                <input
                  name={key}
                  type="number"
                  required
                  min={0}
                  max={max}
                  defaultValue={cfg[key]}
                />
              </label>
            ))}
            <button name="op" value="trendSettings">
              설정 저장
            </button>
          </form>
        </details>
      </section>
      <section>
        <h2>독자 수요와 기사 기회</h2>
        <p>주간 10% 초과 상승 (급등 제외) · {labels(rising)}</p>
        <p>90일 중 80% 이상 지속 · {labels(sustained)}</p>
        <p>관련 기사 2편 미만 · {labels(gaps)}</p>
        <h3>추천 기사 질문</h3>
        {gaps.length ? (
          gaps.map((g) => (
            <p key={g.id}>
              {g.terms.at(-1)} — {g.name}에 관해 연구에서 확인된 내용과 한계는
              무엇일까?
            </p>
          ))
        ) : (
          <p>지속 또는 상승 수요와 콘텐츠 공백이 함께 확인되면 표시합니다.</p>
        )}
      </section>
      <section>
        <h2>주제 선정 근거와 발행 후 성과</h2>
        {!decisions.length && <p>검색 수요가 반영된 평가가 아직 없습니다.</p>}
        {decisions.map(
          (
            { question, evidence: e, score, accepted, published_at, views },
            i,
          ) => (
            <details key={i}>
              <summary>
                {accepted === "true" ? "선정" : "미선정"} · {question}
              </summary>
              <p>
                {e.asOf} · {e.name} · 요청 #{e.call} · 기존{" "}
                {Number(e.base).toFixed(1)}점 → 최종 {score}점
              </p>
              <p>
                수요 평가 {e.value}점 × {e.weight}% · 기준어 대비{" "}
                {e.metrics.month.relative}배 · 지속{" "}
                {Math.round(e.metrics.sustained * 100)}% · 연구 제목 일치{" "}
                {e.research ? "있음" : "없음"}
              </p>
              <p>
                선정 당시 관련 기사 {e.actual.articles}편 · 자체 조회{" "}
                {e.actual.views} · GA4 {e.actual.ga ?? "—"} · 검색 클릭{" "}
                {e.actual.clicks ?? "—"}
              </p>
              <p>
                {published_at
                  ? "발행 첫 30일 누적 조회 " + (views ?? "집계 없음")
                  : "공개 발행 전"}
              </p>
            </details>
          ),
        )}
      </section>
      <h2>키워드 그룹과 90일 추이</h2>
      <details>
        <summary>새 그룹 추가</summary>
        <GroupForm />
      </details>
      {groups.map((g) => {
        const m = g.metrics,
          a = g.actual;
        return (
          <section key={g.id}>
            <h3>
              {g.name} · {g.enabled ? g.origin : "비활성"}
            </h3>
            {g.enabled && m && g.day ? (
              <>
                <p>
                  {m.asOf}까지 · {fresh.includes(g) ? "" : "이전 자료 · 평가 제외"}{" "}
                  {m.spike ? "단기 급등" : " "} · 지속률{" "}
                  {m.sustained === null
                    ? "—"
                    : Math.round(100 * m.sustained) + "%"}{" "}
                  · 계절성{" "}
                  {m.seasonal === null
                    ? "—"
                    : m.seasonal.map((x) => x + "월").join(", ") ||
                      "반복 상승 없음"}
                </p>
                <Chart
                  name={g.name}
                  points={g.points ?? []}
                  end={dayAt(g.day.toISOString().slice(0, 10), -1)}
                />
                {[m.week, m.month, m.quarter].map((w, i) => (
                  <p key={i}>
                    {[7, 30, 90][i]}일 평균 {w.index ?? "—"}{w.relative===null && " (비교 자료 부족 · "+w.observed+"일 관측)"} · 직전 동기간 대비{" "}
                    {w.change === null ? "—" : w.change + "%"} · 기준어 대비{" "}
                    {w.relative === null ? "—" : w.relative + "배"}
                  </p>
                ))}
              </>
            ) : g.enabled ? (
              <p>{g.collected ? "수집 완료 · 기준어 자료 부족" : "첫 수집 대기"}</p>
            ) : null}
            <p>
              관련 기사 {a.articles}편 · 30일 자체 조회 {a.views} · GA4 조회{" "}
              {a.ga ?? "—"} · 참여{" "}
              {a.ga === null ? "—" : Math.round(a.seconds) + "초"} · Search
              Console 클릭 {a.clicks ?? "—"}
            </p>
            <details>
              <summary>검색어 편집 · {g.terms.join(", ")}</summary>
              <GroupForm group={g} />
            </details>
          </section>
        );
      })}
    </>
  );
}
