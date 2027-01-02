import { StopMeasurement } from "./measurement";
import {Studio,SourceDesk,Images} from "./studio";
import { Analytics } from "./analytics";
import { z } from "zod";
import { Pending } from "./pending";
import { Details } from "./details";
import { DeferredDetail } from "./deferred-detail";
import { ApprovalForm } from "./approval-form";
import { canReject, manualEligible } from "../lib/editor";
import { SettingsForm } from "./settings-form";
import { DeskLink, DeskMenu } from "./desk-link";
import { XDesk } from "./x-desk";
import { Batch } from "./clipboard";
import { Manage, ReviewTools } from "./manage";
import Link from "next/link";
import { notFound } from "next/navigation";
import { sql, local, settings } from "../lib/db";
import { excludedBrowser } from "../lib/traffic";
import { identify } from "../lib/auth";
import { media, stages } from "../lib/model";
import { act } from "./actions";
import { Naver, XRecord } from "./manage";
import { Copy, Edit } from "./edit";
const menu: Record<string, string> = {
  "": "검토 대기함",
  rejected: "반려 원고",
  overview:"운영 현황",series:"시리즈",entities:"작품·작가",comments:"댓글 관리",
  topics: "주제 후보",
  concepts: "만화학 개념",
  collections: "연재 기획",
  analytics: "방문·검색 트렌드 분석",
  sales: "독자·판매 기록",
  sources: "자료 라이브러리",
  published: "발행된 기사",
  channels: "채널별 발행",
  x: "X 콘텐츠",
  runs: "실행 기록",
  settings: "설정",
};
const names: Record<string, string> = {
  categories: "카테고리",
  interests: "취재 분야",
  query: "영문 검색식",
  limit: "회당 수집 수",
  daily: "하루 기사 목표와 웹 발행 한도 (1~3편)",
  publishTimes:"웹 기본 예약 시각 (한국 시간, 쉼표로 구분)",
  naverDaily:"네이버 하루 수동 발행 계획 한도 (0은 제한 없음)",
  xDaily:"X 하루 예약 한도 (0은 제한 없음)",
  hours: "수집 간격 (시간)",
  model: "AI 모델",
  tokens: "호출당 출력 토큰",
  budget: "일일 한도 (USD)",
  weights: "배점 (참신성, 신뢰성, 관련성, 전달력, 차별성)",
  threshold: "채택 기준점",
};
const when = (d?: Date) =>
  d?.toLocaleString("ko", { timeZone: "Asia/Seoul" }) || "";
function Fields({
  id,
  v,
  back,
  channel,
}: {
  id: string;
  v?: number;
  back: string;
  channel?: string;
}) {
  return (
    <>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="version" value={v || 0} />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="channel" value={channel || "web"} />
    </>
  );
}
function Run({
  range,
  id = "",
  children,
}: {
  range: string;
  id?: string;
  children: string;
}) {
  return (
    <form action={act}>
      <Pending />
      <input type="hidden" name="range" value={range} />
      <input type="hidden" name="id" value={id} />
      <button name="op" value="run">
        {children}
      </button>
    </form>
  );
}
function Source({ s }: { s: Record<string, any> }) {
  return (
    <DeferredDetail
      kind="source"
      id={s.id}
      label={[s.metadata?.provider,s.metadata?.date,s.title,s.metadata?.intake==="취재 후보" && !s.metadata?.reviewed ? "확인 대기" : s.metadata?.intake==="공식 일정" ? "발매 일정" : s.access].filter(Boolean).join(" · ")}
    >
      <p>{s.doi}</p>
      <p>{s.rights}</p>
      <small>자료 ID {s.id}</small>
    </DeferredDetail>
  );
}
function reviewStatus(status: string, job?: string) {
  return status === "검증 중" &&
    job &&
    ["대기", "실행 중", "실패"].includes(job)
    ? "팩트체크 " + job
    : status;
}

function RejectDraft({id, v, title}: {id:string; v:number; title:string}) {
  return (
    <details className="reject-draft">
      <summary><span className="sr-only">{title} </span><span>반려</span><span>취소</span></summary>
      <form action={act} className="stack">
        <Pending />
        <Fields id={id} v={v} back="/admin" />
        <p>「{title}」을 검토 대기함에서 빼고 반려 원고로 옮깁니다. 원고와 버전 이력은 남습니다.</p>
        <label>반려 사유 (선택)
          <textarea name="value" maxLength={500} rows={2} placeholder="예) 기존 기사와 주제 중복" />
        </label>
        <button name="op" value="reject">반려 확정</button>
      </form>
    </details>
  );
}

async function InboxReview({id}: {id:string}) {
  const {categories} = await settings();
  return <Review id={id} categories={categories} inline />;
}

async function Review({
  inline = false,
  id,
  categories,
}: {
  id: string;
  categories: string[];
  inline?: boolean;
}) {
  const fresh = id === "new";
  const [[a], sources] = await Promise.all([
    fresh ? [] : sql`select exists(select from published where id=a.id) as live,a.version,a.id,a.status,v.data from articles a join article_versions v on v.article_id=a.id and v.version=a.version where a.id=${id}`,
    sql`select id,title from sources order by acquired desc`,
  ]);
  if (!a && !fresh) notFound();
  const initial = {
    title: "",
    category: categories[0],
    blocks: [{ type: "문단", text: "" }],
    refs: [],
  };
  const edit = (
    <div className="min-w-0">
    {a?.live && a.status !== "발행" && <p role="status">이전 발행본이 공개 중입니다. 이 수정본은 승인 후 발행해야 반영됩니다.</p>}
    <Edit
      inline={inline}
      key={id + ":" + a?.version}
      data={a?.data || initial}
      categories={categories}
      id={a?.id || ""}
      v={a?.version || 0}
      sources={sources.map((s) => ({ id: s.id, title: s.title }))}
    /></div>
  );
  if (fresh) return edit;
  return (
    <div className="split">
      {edit}
      <ReviewPanel inline={inline} id={id} a={{version:a.version,status:a.status,title:a.data.title,live:a.live}} />
    </div>
  );
}

async function ReviewPanel({ id, a, inline }: {inline:boolean; id: string; a: {version:number;status:string;title:string;live:boolean}}) {
  const v = a.version,
    back = inline ? "/admin" : "/admin/edit/" + id;
  // One database round trip for the review panel. Render with the draft in
  // the initial HTML so approval never depends on a streamed React boundary.
  const [panel] = await sql<Record<string, Record<string, any>[]>[]>`select
    coalesce((select jsonb_agg(r) from (select version from naver_packages p where article=${id} and not exists(select 1 from exportable_naver e where e.article_id=p.article and e.revision=p.revision and e.version=p.version)) r), '[]') as packages,
    coalesce((select jsonb_agg(r) from (select s.id,s.title,s.doi,d.access,d.rights from sources s join article_citations c on s.id=c.source_id left join source_documents d on d.source_id=s.id where article_id=${id} order by position) r), '[]') as refs,
    coalesce((select jsonb_agg(r) from (select result from fact_checks where article_id=${id} and version=${v} order by created desc limit 1) r), '[]') as facts,
    coalesce((select jsonb_agg(r) from (select c.claim->>'sentence' sentence, c.claim->>'quote' quote, c.claim->>'location' location,s.title,s.metadata->>'sourceUrl' url from article_claims c join article_citations r on r.article_id=c.article_id and r.source_id::text=c.claim->>'id' join sources s on s.id=r.source_id where c.article_id=${id} and c.version=${v} and c.claim->>'source'='editorial-crosscheck' order by r.position,location) r), '[]') as checks,
    coalesce((select jsonb_agg(r) from (select * from readability_reviews where article_id=${id} order by created desc limit 1) r), '[]') as reviews,
    coalesce((select jsonb_agg(r) from (select version,channel,revoked,created,snapshot->>'reviewMode' as mode from editorial_approvals where article_id=${id} order by created desc) r), '[]') as approvals,
    coalesce((select jsonb_agg(r) from (select * from channel_posts where article_id=${id} and channel='x') r), '[]') as posts,
    coalesce((select jsonb_agg(r) from (select id,state from x_posts where source=${id} and version=${v} and state not in ('반려','재검토') and ${a.status}='발행' order by updated desc) r), '[]') as linked,
    coalesce((select jsonb_agg(r) from (select * from content_access_policies where article=${id}) r), '[]') as policies,
    coalesce((select jsonb_agg(r) from (select status from pipeline_jobs where ${a.status}='검증 중' and context->>'article'=${id} and context->>'version'=${String(v)} and stage=8 order by created desc limit 1) r), '[]') as jobs,
    coalesce((select jsonb_agg(r) from (select * from expert_reviews where article=${id} and version=${v}) r), '[]') as experts,
    coalesce((select jsonb_agg(r) from (select * from analysis_records where article=${id} order by created desc) r), '[]') as analyses`;
  const {packages:[oldPackage],refs,facts,checks,reviews:[read],approvals,
    posts:[x],linked:linkedPosts,policies:[access],jobs:[job],experts:[review],analyses:records} = panel;
  const pending = job?.status === "대기" || job?.status === "실행 중";
  const status = reviewStatus(a.status, job?.status);
  const ready =
    facts[0]?.result.pass && ["검토 대기", "발행", "승인"].includes(a.status);
  const manualApproved = approvals.some(
    (r) =>
      r.version === v &&
      r.channel === "web" &&
      !r.revoked &&
      r.mode === "manual",
  );
  const canSkip = !ready && (await manualEligible(sql, id, v, a.status));
  function controls(channel: "web" | "x") {
    const approved = approvals.some((r) => r.channel === channel && !r.revoked);
    if (!approved && channel === "web")
      return (
        <form action={act} className="bar">
          <Pending />
          <Fields {...{ id, v, back, channel }} />
          <button className="primary" name="op" value={canSkip ? "manualApprove" : "approve"}>
            {canSkip ? "AI 재검증 없이 웹 승인" : "웹 승인"}
          </button>
        </form>
      );
    if (!approved)
      return (
        <ApprovalForm id={id} version={v} channel="x" action={act}>
          <Fields {...{ id, v, back, channel }} />
          <button name="op" value="approve">X 승인</button>
        </ApprovalForm>
      );
    return (
      <form action={act} className="bar">
        <Pending />
        <Fields {...{ id, v, back, channel }} />
        {(channel === "web"
          ? a.status === "승인"
          : a.status === "발행" && x.results.length < x.posts.length) && (
          <>
            {channel==="web"&&<button name="op" value="slot">다음 기본 시각에 예약</button>}
            <label>
              직접 지정 (한국 시간, 비우면 즉시)
              <input name="due" type="datetime-local" />
            </label>
            <button name="op" value="publish">
              발행 요청
            </button>
          </>
        )}
        <button name="op" value="cancel">
          {channel === "web" ? "웹 발행·승인 취소" : "X 예약·승인 취소"}
        </button>
      </form>
    );
  }
  return (
      <aside className="stack">
        <b>
          버전 {v}　{status}
        </b>
        {pending && !canSkip && (
          <small>
            이 버전의 주장과 인용을 근거 자료와 대조합니다. 통과하면 직접 웹
            승인을 할 수 있어요.
          </small>
        )}
        {(ready || canSkip || manualApproved) && (
          <>
            <small className="unsaved">수정본을 먼저 저장해 주세요.</small>
            {controls("web")}
          </>
        )}
        <Images id={id}/>
        <ReviewTools id={id} v={v} p={access} review={review} records={records} />
        <h2>근거 자료</h2>
        {refs.map((r) => (
          <Source key={r.id} s={r} />
        ))}
        {read && (
          <details>
            <summary>가독성 검토 (버전 {read.version})</summary>
            <Details value={read.result} />
          </details>
        )}
        {checks.length > 0 && (
          <>
            <h2>원문 대조</h2>
            {Array.from(new Set(checks.map((c) => c.sentence))).map(
              (sentence) => (
                <details key={sentence}>
                  <summary>{sentence}</summary>
                  {checks
                    .filter((c) => c.sentence === sentence)
                    .map((c) => (
                      <section key={c.title + c.location}>
                        <a
                          target="_blank"
                          rel="noreferrer"
                          href={c.url||undefined}
                        >
                          {c.title} · {c.location}
                        </a>
                        <p lang="en" className="break-normal">
                          {c.quote}
                        </p>
                      </section>
                    ))}
                </details>
              ),
            )}
          </>
        )}
        <h2>{facts[0]?.result?.mode === "official_calendar" ? "공식 일정 대조" : "AI 팩트체크"}</h2>
        {facts.length ? (
          <details open={!checks.length}>
            <summary>자동 검증 결과</summary>
            <Details value={facts[0].result} />
          </details>
        ) : manualApproved || a.status === "수동 검토" ? (
          <small>AI 재검증 생략</small>
        ) : (
          <Link prefetch={false} href="/admin/runs">
            진행 상황 확인
          </Link>
        )}
        <form action={act}>
          <Pending />
          <Fields {...{ id, v, back }} />
          <textarea name="value" placeholder="편집 피드백" />
          <div className="bar">
            <button name="op" value="revise">
              AI 수정 요청
            </button>
            <button name="op" value="verify" disabled={pending}>
              재검증
            </button>

          </div>
        </form>
        {!inline && !a.live && canReject(a.status) && <RejectDraft id={id} v={v} title={a.title} />}
        {a.status === "발행" && (
          <Link href={"/article/" + id} prefetch={false}>
            웹 발행본 열기 ↗
          </Link>
        )}
        {oldPackage && (
          <small role="alert">
            네이버 패키지 버전 {oldPackage.version}은 현재 승인본과 일치하지
            않습니다. 재검증·승인 후 새로 생성됩니다.
          </small>
        )}
        {ready && <Naver id={id} v={v} paid={!!access?.paid} />}{" "}
        {a.status === "발행" && !access?.paid && (
          <>
            {linkedPosts.map((post) => (
              <Link key={post.id} href={"/admin/x/" + post.id}>
                X 게시물 · {post.state} ↗
              </Link>
            ))}
            {!linkedPosts.length && !x && (
              <Link href={"/admin/x?view=write&source=" + id}>
                이 기사로 X 원고 작성 ↗
              </Link>
            )}
          </>
        )}
        {ready && !access?.paid && (!!x || !linkedPosts.length) && (
          <>
            <h2>X 게시물</h2>
            <Link href="/admin/x?view=write">링크 없이 X 전용 원고 작성</Link>
            {x && <LegacyReview revision={x.revision} />}
            {x?.posts.map((p: string, i: number) => (
              <div key={i}>
                <p className="whitespace-pre-wrap">
                  {i + 1}. {p}
                </p>
                <Copy value={p} />
                {x.results[i] && <a href={x.results[i]}>게시물 열기</a>}
              </div>
            ))}
            {!x?.results.length && (
              <form action={act}>
                <Pending />
                <Fields {...{ id, v, back }} />
                <label>
                  게시물 사이에 --- 한 줄 입력
                  <textarea
                    rows={6}
                    name="value"
                    defaultValue={
                      x?.posts.join("\n---\n") ||
                      process.env.SITE_URL + "/article/" + id
                    }
                  />
                </label>
                <div className="bar">
                  <button name="op" value="xsave">
                    X 초안 저장
                  </button>
                  <button name="op" value="xgen">
                    AI로 {x ? "재" : ""}생성
                  </button>
                </div>
              </form>
            )}
            {x && controls("x")}
            {x &&
              !x.results.length &&
              a.status === "발행" &&
              approvals.some((r) => r.channel === "x" && !r.revoked) && (
                <XRecord id={id} v={v} />
              )}
          </>
        )}
        <details>
          <summary>수정 및 승인 이력</summary>
          {approvals.map((p, i) => (
            <p key={i}>
              {p.channel} 버전 {p.version} {p.revoked ? "취소" : "승인"}{" "}
              {p.mode === "manual" && "운영자 직접 검토 "}
              {new Date(p.created).toISOString()}
            </p>
          ))}
          <DeferredDetail key={v} kind="history" id={id} label="원고 버전 보기" />
        </details>
      </aside>
  );
}
async function LegacyReview({ revision }: { revision: string }) {
  const [j] =
    await sql`select j.status,j.error,r.output from pipeline_jobs j left join agent_runs r on r.job_id=j.id where j.stage=14 and j.context->>'legacy'=${revision} order by j.created desc limit 1`;
  return j ? (
    <details>
      <summary>X 문구 팩트체크 · {j.status}</summary>
      <p>{j.error}</p>
      <Details value={j.output} />
    </details>
  ) : null;
}
export default async function Desk({
  path,
  q,
}: {
  path: string[];
  q: Record<string, string>;
}) {
  const alternate = path.length === 1 && q.review;
  const tab = alternate ? "edit" : path[1] || "";
  const id = alternate || path[2];
  if (tab === "edit" && id !== "new" && !z.uuid().safeParse(id).success) notFound();
  const error = q.error && <p role="alert">{q.error}</p>;
  if (!(await identify()))
    return (
      <main className="desk login">
        <Link prefetch={false} href="/">
          {media}
        </Link>
        <h1>편집국 로그인</h1>
        {error}
        <form action={act} className="stack">
          <Pending />
          {tab === "edit" && <input type="hidden" name="back" value={"/admin/edit/" + id} />}
          {!local && (
            <label>
              이메일
              <input required type="email" name="email" />
            </label>
          )}
          <label>
            비밀번호
            <input type="password" name="password" required />
          </label>
          <button name="op" className="primary" value="login">
            로그인
          </button>
        </form>
      </main>
    );
  const cfg = tab === "settings" || tab === "edit" ? await settings() : null;
  const n = Math.max(1, Math.min(1000, Math.floor(Number(q.limit)) || 20));
  let content,
    more = false;
  if (["overview","comments","series","entities"].includes(tab))content=<Studio tab={tab} q={q} />;else if (tab === "analytics") content = <Analytics period={q.period} q={q} />;
  else if (tab === "x") content = <XDesk id={id} q={q} n={n} />;
  else if (["concepts", "collections", "sales"].includes(tab))
    content = <Manage tab={tab} />;
  else if (tab === "edit")
    content = (
      <Review id={id} categories={cfg!.categories} />
    );
  else if (tab === "settings") {
    const excluded=await excludedBrowser();
    content = (<>
      <form action={act} className="stack">
        <Pending />
        <input type="hidden" name="back" value="/admin/settings" />
        <label><input type="checkbox" name="exclude" value="1" defaultChecked={excluded} /> 이 브라우저의 방문을 독자 통계에서 제외</label>
        <p>로그아웃 후 제외 설정 · {excluded?"적용 중":"꺼짐"}<br />운영자 로그인 중에는 항상 제외합니다. 설정은 이 브라우저에 최대 1년간 유지되며 쿠키를 삭제하면 해제됩니다.</p>
        <button name="op" value="excludeBrowser">브라우저 설정 저장</button>
      </form>
      <SettingsForm>
        {Object.entries(names).map(([key, name]) => (
          <label key={key}>
            {name}
            <input
              required
              name={key}
              defaultValue={String(cfg![key as keyof NonNullable<typeof cfg>])}
            />
          </label>
        ))}
        <label>
          <input type="checkbox" name="enabled" defaultChecked={cfg!.enabled} />{" "}
          유료 AI 작업과 자동 수집 활성화
        </label>
        <label>
          <input type="checkbox" name="autoReleases" defaultChecked={cfg!.autoReleases} />{" "}
          출판사 공식 일정과 권수가 확인된 신간만 웹에 자동 공개 (월별 계획 포함)
        </label>
      </SettingsForm></>
    );
  } else if (tab === "sources") {
    const provider = typeof q.provider==="string" ? q.provider : "";
    const rows =
      await sql`select s.id,s.title,s.doi,s.metadata,access,rights from sources s left join source_documents d on d.source_id=s.id where (${provider}::text='' or s.metadata->>'provider'=${provider}) order by s.acquired desc,s.id limit ${n}`;
    more = rows.length === n;
    content = (
      <>
        <div className="bar">
          <Run range="0-1">Crossref 수집</Run>
          <Run range="2-8">보관 자료로 기사 제작</Run>

          <Run range="2-3">주제 발굴</Run>
        </div>
        <SourceDesk provider={provider}/>
        <details>
          <summary>자료 파일 추가</summary>
          <form action={act} className="stack">
            <Pending />
            <Fields id="" back="/admin/sources" />
            <label>
              서지정보
              <input name="title" required />
            </label>
            <input
              name="file"
              required
              type="file"
              accept=".txt,.epub,.pdf,.html,.xml"
            />
            <label>
              이용 조건
              <input name="rightsInfo" required />
            </label>
            <label>
              <input type="checkbox" name="rights" required /> 보관 및 외부 AI
              분석 허용 확인
            </label>
            <label>
              <input type="checkbox" name="complete" /> 전문 파일
            </label>
            <button name="op" value="upload">
              자료 저장
            </button>
          </form>
        </details>
        {rows.map((r) => (
          <section key={r.id}>
            <Source s={r} />
            <Run range="2-3" id={r.id}>
              이 자료로 주제 발굴
            </Run>
          </section>
        ))}
      </>
    );
  } else if (tab === "topics") {
    const rows =
      await sql`select t.*,a.id article,prev.question prior_question,prev.evaluation prior_evaluation from topics t left join topics prev on prev.id::text=t.data->>'improvedFrom' left join articles a on a.topic_id=t.id order by t.created desc limit ${n}`;
    more = rows.length === n;
    content = (
      <>
        <Run range="2-3">주제 발굴</Run>
        {rows.map((r) => (
          <section key={r.id}>
            <h2>{r.question}</h2>
            {r.prior_question && (
              <details>
                <summary>편집 전 질문 · {r.prior_evaluation?.total}점</summary>
                <p>{r.prior_question}</p>
                <p>{r.prior_evaluation?.reason}</p>
              </details>
            )}
            <Details
              value={{
                ...r.data,
                question: undefined,
                improvedFrom: undefined,
              }}
            />
            <Details value={r.evaluation} />
            {r.article ? (
              <Link prefetch={false} href={"/admin/edit/" + r.article}>
                원고 열기
              </Link>
            ) : (
              r.evaluation?.accepted && (
                <Run id={r.id} range="4-8">
                  기사 제작
                </Run>
              )
            )}
          </section>
        ))}
      </>
    );
  } else if (tab === "runs") {
    const rows =
      await sql`select j.*,coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'stage',r.stage,'status',r.status,'cost',r.cost,'error',r.error) order by r.created) from agent_runs r where r.job_id=j.id),'[]') runs
      from (select id,stage,status,created,error from pipeline_jobs where created>=(select magazine_since from settings) order by created desc limit ${n}) j order by j.created desc`;
    more = rows.length === n;
    content = (
      <>
        <div className="bar">
          <Link prefetch={false} href="/admin/analytics#tokens">토큰 사용량</Link>
          <details><summary>자동 제작</summary><Run range="0-8">수집부터 검증까지 실행</Run></details>
          <Run range="0-1">Crossref 수집</Run>
          <Run range="2-8">보관 자료로 기사 제작</Run>
          <Link prefetch={false} href="/admin/runs">
            새로고침
          </Link>
        </div>
        {rows.map((r) => (
          <section key={r.id}>
            <b>
              {stages[r.stage]}　{r.status}
            </b>{" "}
            {r.created.toLocaleString("ko", { timeZone: "Asia/Seoul" })}
            <p role="alert">{r.error}</p>
            {r.runs.map((s: Record<string, any>) => (
              <DeferredDetail
                key={s.id}
                kind="run"
                id={s.id}
                label={stages[s.stage] + "　" + s.status + "　$" + s.cost}
              >
                <form action={act}>
                  <Pending />
                  <Fields id={s.id} back="/admin/runs" />
                  <button name="op" value="retry">
                    이 단계부터 재실행
                  </button>
                </form>
                <p>{s.error}</p>
              </DeferredDetail>
            ))}
          </section>
        ))}
      </>
    );
  } else if (["", "published", "channels", "rejected"].includes(tab)) {
    const rows =
      await sql`select a.*,case when a.status='반려' then (select body from editorial_feedback where article_id=a.id and version=a.version order by created desc limit 1) end rejection,(select due from publication_jobs where article_id=a.id and channel='web' and status='예약' limit 1) scheduled,case when a.status='검증 중' then (select j.status from pipeline_jobs j where j.stage=8 and j.context->>'article'=a.id::text and j.context->>'version'=a.version::text order by j.created desc limit 1) end verification,n.revision,x.posts,x.results,x.posted_at xdate,n.planned_at,n.posted_at,n.failure,n.posts->>'paid' np,w.published_at, array(select channel from editorial_approvals e where e.article_id=a.id and revoked is null) approved,(select result->>'reason' from fact_checks f where article_id=a.id and f.version=a.version order by created desc limit 1) reason from articles a left join channel_posts x on x.article_id=a.id and x.channel='x' left join channel_posts n on n.article_id=a.id and n.channel='naver' left join published w on w.id=a.id where case ${tab}::text when 'rejected' then a.status='반려' when 'published' then a.status='발행' when 'channels' then a.status<>'반려' else a.status not in ('발행','반려') end order by case when ${tab}='' and status in ('검토 대기','수동 검토','수정 요청','승인') then 0 else 1 end,updated desc limit ${n}`;
    // Bound the inbox payload to one ready manuscript, even on long lists.
    const current = !tab && rows.find(r => ["검토 대기", "승인", "수동 검토", "수정 요청"].includes(r.status));
    more = rows.length === n;
    content = (
      <>
        {!tab && (
          <div className="bar inbox-actions">
            <Link prefetch={false} href="/admin/edit/new">
              새 원고
            </Link>
            <Link prefetch={false} href="/admin/rejected">반려 원고</Link>
            <details><summary>자동 제작</summary><Run range="0-8">수집부터 검증까지 실행</Run></details>
          </div>
        )}
        {tab === "channels" && (
          <Batch
            items={rows
              .filter((r) => r.revision && r.approved.includes("naver"))
              .map((r) => ({ title: r.title, value: r.id + ":" + r.revision }))}
          />
        )}
        {!rows.length && <p>{tab ? "표시할 기사가 없습니다." : "검토할 원고가 없습니다."}</p>}
        {tab === "rejected" && <Link href="/admin">검토 대기함으로</Link>}
        {rows.map((r) => (
          <div key={r.id} className={!tab && !r.published_at && canReject(r.status) ? "review-entry" : undefined}>
          {current === r ? (
          <details className="inbox-review" key={r.id}>
            <summary className="row">
              <strong>{r.title}</strong>
              <span>{r.scheduled?"예약 · "+when(r.scheduled):r.status}</span>
            </summary>
            <InboxReview id={r.id} />
          </details>
        ) : (
          <Link
            prefetch={false}
            className="row"
            href={"/admin/edit/" + r.id}
            key={r.id}
          >
            <strong>{r.title}</strong>
            <span>
              {tab === "channels" ? (
                <>
                  웹{" "}
                  {r.published_at
                    ? when(r.published_at)
                    : (r.scheduled?"예약 · "+when(r.scheduled):reviewStatus(r.status, r.verification))}
                  <br />
                  네이버 {r.np === "true" ? "유료 " : r.np ? "무료 " : ""}
                  {r.posted_at
                    ? when(r.posted_at)
                    : r.failure
                      ? "실패 · " + r.failure
                      : r.approved.includes("naver")
                        ? "승인 " +
                          (r.planned_at ? when(r.planned_at) + " 예정" : "")
                        : r.np
                          ? "초안"
                          : "미작성"}
                  <br />X{" "}
                  {r.results?.length === r.posts?.length && r.posts
                    ? when(r.xdate) || "발행"
                    : r.approved.includes("x")
                      ? "승인"
                      : r.posts
                        ? "초안"
                        : "미작성"}
                </>
              ) : (
                r.rejection || (r.scheduled?"예약 · "+when(r.scheduled):reviewStatus(r.status, r.verification)) + " " + (r.reason || "")
              )}
            </span>
          </Link>
          )}
          {!tab && !r.published_at && canReject(r.status) && <RejectDraft id={r.id} v={r.version} title={r.title} />}
          </div>
        ))}
        {tab === "channels" && (
          <>
            <h2>발행 기록</h2>
            {(
              await sql`select j.*,a.title from publication_jobs j join articles a on j.article_id=a.id order by j.created desc limit ${n}`
            ).map((r) => (
              <section key={r.id}>
                <Link prefetch={false} href={"/admin/edit/" + r.article_id}>
                  {r.title}　{r.channel}　{r.status}　
                  {r.due.toLocaleString("ko", { timeZone: "Asia/Seoul" })}
                </Link>
                <p role="alert">{r.error}</p>
                <Details value={r.result} />
                {r.status === "확인 필요" && (
                  <form action={act}>
                    <Pending />
                    <Fields id={r.id} back="/admin/channels" />
                    {r.channel === "x" && (
                      <label>
                        누락된 게시물 ID (미발행 시 비움)
                        <input name="remoteId" pattern="[0-9]+" />
                      </label>
                    )}
                    <label>
                      <input type="checkbox" name="confirmed" required /> 실제
                      발행 여부 확인
                    </label>
                    <button name="op" value="resolve">
                      결과 반영
                    </button>
                  </form>
                )}
              </section>
            ))}
          </>
        )}
      </>
    );
  } else notFound();
  return (
    <main className="wrap desk workspace">
      <StopMeasurement />
      <DeskMenu key={tab}>
        <DeskLink href="/">{media}</DeskLink>
        {Object.entries({
          원고: ["", "topics", "sources"],
          기획: ["series", "collections", "entities", "concepts"],
          발행: ["channels", "x", "published"],
          독자: ["comments", "analytics", "sales"],
          운영: ["overview", "runs", "settings"],
        }).map(([group, keys]) => (
          <div key={group}><strong>{group}</strong>
            {keys.map(k => <DeskLink key={k} active={tab === k} href={k ? "/admin/" + k : "/admin"}>{menu[k]}</DeskLink>)}
          </div>
        ))}
        <form action={act}>
          <Pending />
          <button name="op" value="logout">
            로그아웃
          </button>
        </form>
      </DeskMenu>
      <div className="desk-page">
      <h1>{menu[tab] || (id === "new" ? "새 원고" : "기사 검토")}</h1>
      {error}
      {content}
      {more && (
        <Link prefetch={false} href={"?limit=" + (n + 20) + (tab==="sources" && q.provider ? "&provider="+encodeURIComponent(q.provider) : "")}>
          더 보기
        </Link>
      )}
      </div>
    </main>
  );
}
