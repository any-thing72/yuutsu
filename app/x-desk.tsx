import { Pending } from "./pending";
import { ApprovalForm } from "./approval-form";
import { CandidateRefresh } from "./candidate-refresh";
import { SettingsForm } from "./settings-form";
import { DeskLink } from "./desk-link";
import Link from "next/link";
import { notFound } from "next/navigation";
import { sql } from "../lib/db";
import { types } from "../lib/x-policy";
import { xSourceEligible, finalText, xPlan } from "../lib/x";
import { Clip } from "./clipboard";
import { XForm } from "./x-form";
import { changeX } from "./x-action";
type Row = Record<string, any>;
const metrics = {
  likes: "좋아요",
  reposts: "재게시",
  views: "조회",
  clicks: "링크 클릭",
};
const date = (d: Date) =>
  d.toLocaleString("ko", {
    timeZone: "Asia/Seoul",
    dateStyle: "medium",
    timeStyle: "short",
  });
const button = (op: string, title: string, primary = false) => (
  <button name="op" value={op} className={primary ? "primary" : ""}>
    {title}
  </button>
);
const hidden = (name: string, value: string | number) => (
  <input type="hidden" name={name} value={value} />
);
const check = (name: string, label: string) => (
  <label>
    <input type="checkbox" name={name} required /> {label}
  </label>
);
function Fields({ p }: { p: Row }) {
  return (
    <>
      {hidden("id", p.id)}
      {hidden("revision", p.revision)}
    </>
  );
}
function Choices({ p, articles }: { p: Row; articles: Row[] }) {
  return (
    <>
      <label>
        콘텐츠 유형
        <select name="kind" defaultValue={p.kind}>
          {types.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <label>
        소재
        <input
          name="subject"
          maxLength={250}
          defaultValue={p.subject}
          placeholder="답장을 기다리면서 알림을 꺼 두는 마음"
        />
      </label>
      <label>
        참고 기사
        <select name="source" defaultValue={p.source || ""}>
          <option value="">독립 게시물</option>
          {articles.map((a) => (
            <option key={a.id} value={a.id}>
              {a.title}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
function Compose({ p, articles }: { p: Row; articles: Row[] }) {
  return (
    <XForm>
      {hidden("back", "write")}
      {p.id && <Fields p={p} />}
      {p.candidate && (
        <>
          {hidden("candidate", p.candidate)}
          {hidden("choice", p.choice || 0)}
        </>
      )}
      <Choices p={p} articles={articles} />
      <label>
        게시물
        <textarea name="body" rows={5} required defaultValue={p.body} />
      </label>
      <label>
        게시물 링크
        <select name="link" defaultValue={p.mode || "none"}>
          <option value="none">링크 없음</option>
          <option value="web">참고 기사 웹 주소</option>
          <option value="naver">확인된 네이버 발행 주소</option>
        </select>
      </label>
      <label>
        <input type="checkbox" name="claim" defaultChecked={p.needs_check} />{" "}
        작품 정보·연구 결과·통계 포함
      </label>
      <small>
        전문지식형과 학술 주장은 참고 기사와 근거 대조가 필요합니다.
      </small>
      {button("save", "검토용 원고 저장", true)}
    </XForm>
  );
}
async function Detail({
  p,
  articles,
  hours,
}: {
  p: Row;
  articles: Row[];
  hours: number;
}) {
  const [[time], [run], logs] = await Promise.all([
    sql`select greatest(now(),coalesce(max(coalesce(posted,due)),now()))+${hours}*interval '1 hour' slot from x_posts where state in ('발행','예약')`,
    sql`select status,error from pipeline_jobs where stage=14 and context->>'post'=${p.id} and context->>'revision'=${String(p.revision)} order by created desc limit 1`,
    sql`select * from x_events where post=${p.id} order by created desc`,
  ]);
  const text = finalText(p);
  const waiting = p.state === "검토 대기" && p.needs_check && !p.evidence;
  const pending = waiting && ["대기", "실행 중"].includes(run?.status);
  return (
    <div className="stack">
      <p>
        {p.kind}　{p.state}　
        {p.legacy
          ? "기사에서 발행"
          : p.candidate
            ? "AI 후보 편집"
            : p.source
              ? "기사 연결"
              : "직접 작성"}
      </p>
      <p className="text-lg whitespace-pre-wrap">{text}</p>
      {p.source && (
        <Link href={"/admin/edit/" + p.source}>참고 기사와 근거 확인 ↗</Link>
      )}
      {p.failure && <p role="alert">{p.failure}</p>}
      {p.needs_check && (
        <section>
          <strong>
            팩트체크 ·{" "}
            {p.evidence
              ? p.evidence.pass
                ? "통과"
                : "수정 필요"
              : run?.status || "검증 작업 없음"}
          </strong>
          <p>{p.evidence?.reason || run?.error}</p>
          {p.evidence?.claims?.map((c: Row, i: number) => (
            <p key={i}>
              {c.sentence}
              <br />
              {c.quote} · {c.location}
            </p>
          ))}
          {p.evidence?.issues?.map((c: Row, i: number) => (
            <p key={i}>
              {c.sentence} · {c.reason} · {c.suggestion}
            </p>
          ))}
          {pending && <CandidateRefresh checking running={run.status === "실행 중"} />}
          {waiting && !pending && <p>검증이 완료되지 않았습니다. 실행 기록에서 작업을 확인하세요.</p>}
          {waiting && <Link href="/admin/runs">실행 기록</Link>}
          {p.state === "검토 대기" && !p.evidence?.pass && (
            <div className="bar">
              <button type="button" disabled>X 발행 승인</button>
              {pending && <a href={"/admin/x/" + p.id}>결과 새로고침</a>}
              {p.evidence && <small>아래 원고 수정에서 문구를 고쳐 저장하면 다시 검증합니다.</small>}
            </div>
          )}
        </section>
      )}
      {p.state === "검토 대기" && (!p.needs_check || p.evidence?.pass) && (
        <ApprovalForm channel="post" id={p.id} version={p.revision} action={changeX}>
          <Fields p={p} />
          {check(
            "safe",
            "자기비하·절망·고립을 강화하거나 진단을 단정하지 않습니다.",
          )}
          {check(
            "original",
            "경험을 꾸미거나 타인의 글을 모방하지 않았고 기존 소재와 구별됩니다.",
          )}
          {check(
            "verified",
            p.needs_check
              ? "원문 근거, 수치와 한계를 대조했습니다."
              : "작품 정보, 연구 결과, 통계가 없습니다.",
          )}
          {button("approve", "X 발행 승인", true)}
        </ApprovalForm>
      )}
      {["검토 대기", "재검토", "반려"].includes(p.state) && (
        <details>
          <summary>원고 수정</summary>
          <Compose
            p={{
              ...p,
              mode: !p.link
                ? "none"
                : p.link.startsWith("https://contents.premium.naver.com/")
                  ? "naver"
                  : "web",
            }}
            articles={articles}
          />
        </details>
      )}
      {["승인", "예약", "실패"].includes(p.state) && (
        <form action={changeX} className="stack">
          <Pending />
          <Fields p={p} />
          {p.state === "예약" ? (
            <p>{date(p.due)} 발행 예정</p>
          ) : (
            <>
              <label>
                발행 일시 (한국 시간)
                <input
                  type="datetime-local"
                  name="due"
                  defaultValue={new Date(time.slot.getTime() + 32400000)
                    .toISOString()
                    .slice(0, 16)}
                />
              </label>
              {button("schedule", "예약 발행", true)}
            </>
          )}
          {button("cancel", "예약·승인 취소")}
        </form>
      )}
      {["검토 대기", "재검토"].includes(p.state) && (
        <form action={changeX}>
          <Pending />
          <Fields p={p} />
          {button("reject", "반려")}
        </form>
      )}
      {["승인", "실패", "확인 필요"].includes(p.state) && (
        <>
          {p.state !== "확인 필요" && <Clip label="게시물" text={text} />}
          <details>
            <summary>
              {p.state === "확인 필요"
                ? "실제 발행 여부 확인"
                : "수동 발행 기록"}
            </summary>
            <form className="stack" action={changeX}>
              <Pending />
              <Fields p={p} />
              <label>
                실제 게시물 URL
                <input name="url" required type="url" />
              </label>
              <label>
                실제 발행일 (한국 시간)
                <input name="posted" required type="datetime-local" />
              </label>
              {check("confirmed", "승인한 문구가 게시된 것을 확인했습니다.")}
              {button("record", "발행 완료 기록")}
            </form>
          </details>
          {p.state === "확인 필요" && (
            <form className="stack" action={changeX}>
              <Pending />
              <Fields p={p} />
              {check(
                "confirmed",
                "X에서 게시되지 않은 것을 직접 확인했습니다.",
              )}
              {button("notPosted", "미발행 확인 후 재검토")}
            </form>
          )}
        </>
      )}
      {p.posted && (
        <>
          <a href={p.url} target="_blank" rel="noreferrer">
            {date(p.posted)} 게시물 열기 ↗
          </a>
          <form className="stack" action={changeX}>
            <Pending />
            <Fields p={p} />
            <strong>X에서 확인한 누적 반응</strong>
            {Object.entries(metrics).map(([k, label]) => (
              <label key={k}>
                {label}
                <input
                  type="number"
                  min="0"
                  name={k}
                  defaultValue={p.metrics[k] ?? ""}
                />
              </label>
            ))}
            <small>확인하지 못한 수치는 비워 두세요.</small>
            {button("metrics", "반응 저장", true)}
          </form>
        </>
      )}
      {logs.length > 0 && (
        <details>
          <summary>수정·승인·발행 이력</summary>
          {logs.map((l, i) => (
            <section key={i}>
              {date(l.created)}　{l.actor} · {l.snapshot.state}
              <p>{finalText(l.snapshot)}</p>
              {l.snapshot.failure}
            </section>
          ))}
        </details>
      )}
    </div>
  );
}
export async function XDesk({
  id,
  q,
  n,
}: {
  id?: string;
  q: Record<string, string>;
  n: number;
}) {
  const view = q.view || "list";
  const [[connection], plan, articles] = await Promise.all([
    view === "settings" && !id
      ? sql`select connected_at from x_oauth_tokens`
      : [],
    id || view === "settings"
      ? sql`select * from x_settings`.then(([s]): Row => s)
      : (xPlan(sql) as Promise<Row>),
    id || view === "write" || view === "candidates"
      ? sql`select a.id,a.title from published p join articles a using(id) where not paid and p.published_at<=now() and ${xSourceEligible} order by p.published_at desc`
      : [],
  ]);
  const nav = (
    <div className="bar desk-menu" role="navigation" aria-label="X 콘텐츠">
      {Object.entries({
        list: "원고·예약",
        write: "직접 작성",
        candidates: "AI 후보",
        history: "발행 이력",
        stats: "유형별 반응",
        settings: "운영 설정",
      }).map(([v, l]) => (
        <DeskLink
          key={v}
          href={"/admin/x?view=" + v}
          active={!id && view === v}
        >
          {l}
        </DeskLink>
      ))}
    </div>
  );
  let body;
  if (
    (id && !/^[a-f0-9-]{36}$/.test(id)) ||
    (q.run && !/^[a-f0-9-]{36}$/.test(q.run))
  )
    notFound();
  if (id) {
    const [p] = await sql`select * from x_posts where updated>=(select magazine_since from settings) and id=${id}`;
    if (!p) notFound();
    body = <Detail p={p} hours={plan.hours} articles={articles} />;
  } else if (view === "settings") {
    body = (
      <SettingsForm channel="x">
        <strong>콘텐츠 구성 비율</strong>
        {["empathy", "question", "knowledge"].map((name, i) => (
          <label key={name}>
            {types[i]} (%)
            <input
              name={name}
              type="number"
              min={0}
              max={100}
              required
              defaultValue={plan[name]}
            />
          </label>
        ))}
        <label>
          기본 발행 간격 (시간)
          <input
            name="hours"
            type="number"
            min={1}
            max={720}
            required
            defaultValue={plan.hours}
          />
        </label>
        <label>
          <input
            type="checkbox"
            name="automatic"
            defaultChecked={plan.automatic}
          />{" "}
          같은 간격으로 AI 후보 생성
        </label>
        <small>
          발행·예약·승인 건수에 따라 유형을 추천합니다. 발행은 운영자가 승인하고
          예약한 글에만 적용됩니다.
        </small>
      </SettingsForm>
    );
  } else if (view === "write") {
    let p: Row = articles.some((a) => a.id === q.source)
      ? { kind: "질문형", source: q.source, mode: "web" }
      : { kind: plan.next };
    if (q.run) {
      const [r] =
        await sql`select input,output from agent_runs where created>=(select magazine_since from settings) and id=${q.run} and stage=13 and status='완료'`;
      const c = r?.output?.choices?.[Number(q.choice)];
      if (!c) notFound();
      p = {
        ...r.input.context,
        source: c.source || r.input.context.source,
        candidate: q.run,
        choice: q.choice,
        body: c.text,
        needs_check: c.claim,
        mode: c.link,
      };
    }
    body = <Compose articles={articles} p={p} />;
  } else if (view === "candidates") {
    const rows =
      await sql`select j.id,j.status,j.context,j.created,j.error,r.output,r.id run from pipeline_jobs j left join agent_runs r on j.id=r.job_id where j.created>=(select magazine_since from settings) and j.stage=13 order by j.created desc limit ${n}`;
    body = (
      <>
        <form className="stack" action={changeX}>
          <Pending />
          {hidden("back", "candidates")}
          <Choices articles={articles} p={{ kind: plan.next }} />
          {button("brief", "게시물 후보 생성", true)}
        </form>
        {rows.some((r) => ["대기", "실행 중"].includes(r.status)) && (
          <CandidateRefresh
            running={rows.some((r) => r.status === "실행 중")}
          />
        )}
        {rows.map((r) => (
          <section key={r.id}>
            <strong>
              {r.context.kind}　{r.context.subject}　{r.status}
            </strong>
            {["대기", "실행 중"].includes(r.status) && (
              <small>　{date(r.created)} 요청</small>
            )}
            {r.error && <p>{r.error}</p>}
            {r.status === "완료" &&
              r.output?.choices?.map((c: Row, i: number) => (
                <Link
                  className="row"
                  key={i}
                  href={"/admin/x?view=write&run=" + r.run + "&choice=" + i}
                >
                  {c.text}
                  <span>{c.reason}</span>
                  {c.link !== "none" && (
                    <span>
                      관련 기사 제안 ·{" "}
                      {articles.find((a) => a.id === c.source)?.title}
                    </span>
                  )}
                  이 후보로 편집
                </Link>
              ))}
          </section>
        ))}
        {rows.length === n && (
          <Link href={"/admin/x?view=candidates&limit=" + (n + 20)}>
            더 보기
          </Link>
        )}
      </>
    );
  } else if (view === "stats") {
    const rows = await sql`select kind,metrics from x_posts where state='발행'`;
    body = (
      <>
        <h2>유형별 평균 반응</h2>
        <small>
          확인한 게시물만 계산합니다. 괄호 안은 항목별 집계 건수입니다.
        </small>
        <div className="overflow-auto">
          <table className="x-stats text-left w-full">
            <thead>
              <tr>
                <th>유형</th>
                <th>발행</th>
                {Object.values(metrics).map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {types.map((k) => {
                const subset = rows.filter((r) => r.kind === k);
                return (
                  <tr key={k}>
                    <td>{k}</td>
                    <td>{subset.length}</td>
                    {Object.keys(metrics).map((m) => {
                      const v = subset
                        .map((r) => r.metrics[m])
                        .filter(Number.isFinite);
                      return (
                        <td key={m}>
                          {v.length
                            ? (
                                v.reduce((a, b) => a + b, 0) / v.length
                              ).toLocaleString("ko", {
                                maximumFractionDigits: 1,
                              }) +
                              " (" +
                              v.length +
                              ")"
                            : "—"}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </>
    );
  } else {
    const rows =
      await sql`select id,body,state,kind,posted,due,failure,needs_check,evidence->>'pass' as passed,(select status from pipeline_jobs where stage=14 and context->>'post'=x_posts.id::text and context->>'revision'=x_posts.revision::text order by created desc limit 1) as verification from x_posts where updated>=(select magazine_since from settings) and (state='발행')=${view === "history"} order by coalesce(posted,updated) desc limit ${n}`;
    body = (
      <>
        {view !== "history" && <p>다음 추천 유형　{plan.next}</p>}
        {!rows.length && (
          <p className="my-5">
            {view === "history"
              ? "발행 기록이 없습니다."
              : "검토하거나 예약한 원고가 없습니다."}
          </p>
        )}
        {rows.map((r) => (
          <Link key={r.id} className="row" href={"/admin/x/" + r.id}>
            {r.body}
            <span>
              {r.kind}　{r.state === "검토 대기" && r.needs_check
                ? r.passed === "true" ? "승인 검토 가능" : r.passed === "false" ? "수정 필요" : "팩트체크 " + (r.verification || "확인 필요")
                : r.state}　
              {r.posted
                ? date(r.posted)
                : r.state === "예약"
                  ? date(r.due)
                  : r.failure}
            </span>
          </Link>
        ))}
        {rows.length === n && (
          <Link href={"/admin/x?view=" + view + "&limit=" + (n + 20)}>
            더 보기
          </Link>
        )}
      </>
    );
  }
  return (
    <>
      <div className="x-desk">
        {nav}
        {view === "settings" && !id && (
          <form className="bar" action="/api/x/connect" method="post">
            {q.oauth === "failed" && (
              <p role="alert">
                연결 실패 · X 앱 권한과 Callback URI를 확인하세요.
              </p>
            )}
            {connection && (
              <span>마지막 X 인증 {date(connection.connected_at)}</span>
            )}
            <button>{connection ? "X 계정 다시 연결" : "X 계정 연결"}</button>
          </form>
        )}
        {body}
      </div>
    </>
  );
}
