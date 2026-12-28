import { ApprovalForm } from "./approval-form";
import { manualEligible } from "../lib/editor";
import { SettingsForm } from "./settings-form";
import { DeskLink } from "./desk-link";
import { XDesk } from "./x-desk";
import { Batch } from "./clipboard";
import { Manage, ReviewTools } from "./manage";
import Link from "next/link";
import { notFound } from "next/navigation";
import { sql, local, settings } from "../lib/db";
import { identify, storage } from "../lib/auth";
import { media, stages } from "../lib/model";
import { act } from "./actions";
import { Naver, XRecord } from "./manage";
import { Copy, Edit } from "./edit";
const labels: Record<string, string> = {
  diagnosis: "편집이 필요한 이유",
  revision: "수정안",
  usable: "재평가 가능",
  supports: "뒷받침하는 내용",
  passage: "근거 구절",
  opening: "도입 제안",
  takeaway: "결말 제안",
  limitation: "해석의 한계",
  reason: "판단 근거",
  sentence: "주장",
  location: "근거 위치",
  quote: "원문",
  supported: "근거 확인",
  pass: "통과",
  sensitive: "전문가 검토 필요",
  help: "위기·도움 안내",
  readability: "가독성",
  claims: "주요 주장",
  issues: "문제",
  evidence: "근거",
  suggestion: "수정 제안",
  value: "독자 가치",
  knowledge: "핵심 지식",
  difference: "차별점",
  search: "추가 검색",
  ratings: "항목별 평가",
  total: "총점",
  accepted: "선정",
  duplicate: "중복",
  external: "외부 검증",
  fatal: "중대한 오류",
  ids: "관련 자료",
  heading: "항목",
  text: "내용",
  id: "자료 ID",
};
const menu: Record<string, string> = {
  "": "검토 대기함",
  topics: "주제 후보",
  concepts: "학술 개념",
  collections: "특집·교양서",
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
  interests: "연구 관심 분야",
  query: "영문 검색식",
  limit: "회당 수집 수",
  daily: "하루 최대 기사 수",
  hours: "수집 간격 (시간)",
  model: "AI 모델",
  tokens: "호출당 출력 토큰",
  budget: "일일 한도 (USD)",
  weights: "배점 (참신성, 신뢰성, 관련성, 전달력, 차별성)",
  threshold: "채택 기준점",
};
const when = (d?: Date) =>
  d?.toLocaleString("ko", { timeZone: "Asia/Seoul" }) || "";
function Details({ value }: { value: unknown }): React.ReactNode {
  if (Array.isArray(value))
    return value.map((v, i) => (
      <div className="my-3" key={i}>
        <Details value={v} />
      </div>
    ));
  if (value && typeof value === "object")
    return Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => (
        <div key={k}>
          <b>{labels[k] || k} </b>
          <Details value={v} />
        </div>
      ));
  return typeof value === "boolean"
    ? value
      ? "예"
      : "아니요"
    : String(value ?? "");
}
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
      <input type="hidden" name="range" value={range} />
      <input type="hidden" name="id" value={id} />
      <button name="op" value="run">
        {children}
      </button>
    </form>
  );
}
async function Source({ s }: { s: Record<string, any> }) {
  const url = s.path
    ? (await storage().createSignedUrl(s.path, 1800)).data?.signedUrl
    : s.metadata.sourceUrl ||
      (s.pmcid
        ? "https://pmc.ncbi.nlm.nih.gov/articles/" + s.pmcid + "/"
        : s.doi
          ? "https://doi.org/" + s.doi
          : "");
  return (
    <details>
      <summary>
        {s.title} · {s.access || "미확보"}
      </summary>
      {url && (
        <a href={url} target="_blank" rel="noreferrer">
          원문 열기 ↗
        </a>
      )}
      <p>
        {s.metadata.authors} {s.metadata.journal} {s.metadata.date} {s.doi}
      </p>
      <p>
        {s.rights} {s.metadata.flagged && "철회·정정 여부 확인 필요"}
      </p>
      <small>자료 ID {s.id}</small>
      <p>{s.metadata.abstract}</p>
      <Details value={s.sections} />
    </details>
  );
}
function reviewStatus(status: string, job?: string) {
  return status === "검증 중" &&
    job &&
    ["대기", "실행 중", "실패"].includes(job)
    ? "팩트체크 " + job
    : status;
}

async function Review({
  id,
  categories,
}: {
  id: string;
  categories: string[];
}) {
  const fresh = id === "new";
  const [a] = fresh ? [] : await sql`select * from articles where id=${id}`;
  if (!a && !fresh) notFound();
  const sources =
    await sql`select id,title from sources order by acquired desc`;
  const initial = {
    title: "",
    category: categories[0],
    blocks: [{ type: "문단", text: "" }],
    refs: [],
  };
  const history = fresh
    ? []
    : await sql`select * from article_versions where article_id=${id} order by version desc`;
  const edit = (
    <Edit
      key={a?.version}
      data={history[0]?.data || initial}
      categories={categories}
      id={a?.id || ""}
      v={a?.version || 0}
      sources={sources.map((s) => ({ id: s.id, title: s.title }))}
    />
  );
  if (fresh) return edit;
  const [oldPackage] =
    await sql`select version from naver_packages p where article=${id} and not exists(select 1 from exportable_naver e where e.article_id=p.article and e.revision=p.revision and e.version=p.version)`;
  const v = a.version,
    back = "/admin/edit/" + id;
  const refs =
    await sql`select s.*,d.access,d.sections,d.rights,d.path from sources s join article_citations c on s.id=c.source_id left join source_documents d on d.source_id=s.id where article_id=${id} order by position`;
  const facts =
    await sql`select * from fact_checks where article_id=${id} and version=${v} order by created desc`;
  const checks =
    await sql`select c.claim->>'sentence' sentence, c.claim->>'quote' quote, c.claim->>'location' location,s.pmcid from article_claims c join article_citations r on r.article_id=c.article_id and r.source_id::text=c.claim->>'id' join sources s on s.id=r.source_id where c.article_id=${id} and c.version=${v} and c.claim->>'source'='editorial-crosscheck' order by r.position,location`;
  const [read] =
    await sql`select * from readability_reviews where article_id=${id} order by created desc limit 1`;
  const approvals =
    await sql`select * from editorial_approvals where article_id=${id} order by created desc`;
  const [x] =
    await sql`select * from channel_posts where article_id=${id} and channel='x'`;
  const linkedPosts =
    a.status === "발행"
      ? await sql`select id,state from x_posts where source=${id} and version=${v} and state not in ('반려','재검토') order by updated desc`
      : [];
  const [access] =
    await sql`select paid from content_access_policies where article=${id}`;
  const [job] =
    a.status === "검증 중"
      ? await sql`select status from pipeline_jobs where context->>'article'=${id} and context->>'version'=${String(v)} and stage=8 order by created desc limit 1`
      : [];
  const pending = job?.status === "대기" || job?.status === "실행 중";
  const status = reviewStatus(a.status, job?.status);
  const ready =
    facts[0]?.result.pass && ["검토 대기", "발행", "승인"].includes(a.status);
  const manualApproved = approvals.some(
    (r) =>
      r.version === v &&
      r.channel === "web" &&
      !r.revoked &&
      r.snapshot?.reviewMode === "manual",
  );
  const canSkip = !ready && (await manualEligible(sql, id, v, a.status));
  function controls(channel: "web" | "x") {
    const approved = approvals.some((r) => r.channel === channel && !r.revoked);
    if (!approved)
      return (
        <ApprovalForm id={id} version={v} channel={channel}>
          {canSkip && channel === "web" ? (
            <button name="op" value="manualApprove">
              AI 재검증 없이 웹 승인
            </button>
          ) : (
            <button name="op" value="approve">
              {channel === "x" ? "X" : "웹"} 승인
            </button>
          )}
        </ApprovalForm>
      );
    return (
      <form action={act} className="bar">
        <Fields {...{ id, v, back, channel }} />
        {(channel === "web"
          ? a.status === "승인"
          : a.status === "발행" && x.results.length < x.posts.length) && (
          <>
            <label>
              예약 시각 (한국 시간, 비우면 즉시)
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
    <div className="split">
      {edit}
      <aside className="stack">
        <b>
          버전 {v}　{status}
        </b>
        {pending && !canSkip && (
          <small>
            이 버전의 주장과 인용을 논문 원문과 대조합니다. 통과하면 직접 웹
            승인을 할 수 있어요.
          </small>
        )}
        {(ready || canSkip || manualApproved) && (
          <>
            <small className="unsaved">수정본을 먼저 저장해 주세요.</small>
            {controls("web")}
          </>
        )}
        <ReviewTools id={id} v={v} />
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
                      <section key={c.pmcid + c.location}>
                        <a
                          target="_blank"
                          rel="noreferrer"
                          href={
                            "https://pmc.ncbi.nlm.nih.gov/articles/" +
                            c.pmcid +
                            "/"
                          }
                        >
                          {c.pmcid} · {c.location}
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
        <h2>AI 팩트체크</h2>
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
          <Fields {...{ id, v, back }} />
          <textarea name="value" placeholder="편집 피드백" />
          <div className="bar">
            <button name="op" value="revise">
              AI 수정 요청
            </button>
            <button name="op" value="verify" disabled={pending}>
              재검증
            </button>
            <button name="op" value="reject">
              반려
            </button>
          </div>
        </form>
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
              {p.snapshot?.reviewMode === "manual" && "운영자 직접 검토 "}
              {p.created.toISOString()}
            </p>
          ))}
          {history.map((h) => (
            <details key={h.version}>
              <summary>버전 {h.version}</summary>
              <Details value={h.data} />
            </details>
          ))}
        </details>
      </aside>
    </div>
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
  const [, tab = "", id] = path;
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
  const cfg = await settings();
  const n = Math.max(1, Math.min(1000, Math.floor(Number(q.limit)) || 20));
  let content,
    more = false;
  if (tab === "x") content = <XDesk id={id} q={q} n={n} />;
  else if (["concepts", "collections", "sales"].includes(tab))
    content = <Manage tab={tab} />;
  else if (tab === "edit")
    content = <Review id={id} categories={cfg.categories} />;
  else if (tab === "settings")
    content = (
      <SettingsForm>
        {Object.entries(names).map(([key, name]) => (
          <label key={key}>
            {name}
            <input
              required
              name={key}
              defaultValue={String(cfg[key as keyof typeof cfg])}
            />
          </label>
        ))}
        <label>
          <input type="checkbox" name="enabled" defaultChecked={cfg.enabled} />{" "}
          유료 AI 작업과 자동 수집 활성화
        </label>
      </SettingsForm>
    );
  else if (tab === "sources") {
    const rows =
      await sql`select s.*,access,sections,path,rights from sources s left join source_documents d on d.source_id=s.id order by s.acquired desc limit ${n}`;
    more = rows.length === n;
    content = (
      <>
        <div className="bar">
          <Run range="0-1">논문 수집</Run>
          <Run range="2-8">보관 자료로 기사 제작</Run>
          <Run range="2-3">주제 발굴</Run>
        </div>
        <details>
          <summary>자료 추가</summary>
          <form action={act} className="stack">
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
      await sql`select * from pipeline_jobs order by created desc limit ${n}`;
    more = rows.length === n;
    content = (
      <>
        <div className="bar">
          <Run range="0-8">전체 실행</Run>
          <Run range="0-1">논문 수집</Run>
          <Run range="2-8">보관 자료로 기사 제작</Run>
          <Link prefetch={false} href="/admin/runs">
            새로고침
          </Link>
        </div>
        {await Promise.all(
          rows.map(async (r) => (
            <section key={r.id}>
              <b>
                {stages[r.stage]}　{r.status}
              </b>{" "}
              {r.created.toLocaleString("ko", { timeZone: "Asia/Seoul" })}
              <p role="alert">{r.error}</p>
              {(
                await sql`select * from agent_runs where job_id=${r.id} order by created`
              ).map((s) => (
                <details key={s.id}>
                  <summary>
                    {stages[s.stage]}　{s.status}　${s.cost}
                  </summary>
                  <form action={act}>
                    <Fields id={s.id} back="/admin/runs" />
                    <button name="op" value="retry">
                      이 단계부터 재실행
                    </button>
                  </form>
                  <Details value={s.output} />
                  <details>
                    <summary>사용 자료와 입력</summary>
                    <Details value={s.input} />
                  </details>
                  <p>{s.error}</p>
                </details>
              ))}
            </section>
          )),
        )}
      </>
    );
  } else if (["", "published", "channels"].includes(tab)) {
    const rows =
      await sql`select a.*,case when a.status='검증 중' then (select j.status from pipeline_jobs j where j.stage=8 and j.context->>'article'=a.id::text and j.context->>'version'=a.version::text order by j.created desc limit 1) end verification,n.revision,x.posts,x.results,x.posted_at xdate,n.planned_at,n.posted_at,n.failure,n.posts->>'paid' np,w.published_at, array(select channel from editorial_approvals e where e.article_id=a.id and revoked is null) approved,(select result->>'reason' from fact_checks f where article_id=a.id and f.version=a.version order by created desc limit 1) reason from articles a left join channel_posts x on x.article_id=a.id and x.channel='x' left join channel_posts n on n.article_id=a.id and n.channel='naver' left join published w on w.id=a.id where ${tab}='channels' or (${tab}='published')=(status='발행') order by updated desc limit ${n}`;
    more = rows.length === n;
    content = (
      <>
        {!tab && (
          <div className="bar">
            <Link prefetch={false} href="/admin/edit/new">
              새 원고
            </Link>
            <Run range="0-8">전체 실행</Run>
          </div>
        )}
        {tab === "channels" && (
          <Batch
            items={rows
              .filter((r) => r.revision && r.approved.includes("naver"))
              .map((r) => ({ title: r.title, value: r.id + ":" + r.revision }))}
          />
        )}
        {!rows.length && <p>표시할 기사가 없습니다.</p>}
        {rows.map((r) => (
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
                    : reviewStatus(r.status, r.verification)}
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
                reviewStatus(r.status, r.verification) + " " + (r.reason || "")
              )}
            </span>
          </Link>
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
    <main className="wrap desk">
      <div className="bar desk-menu" role="navigation" aria-label="편집국">
        <DeskLink href="/">{media}</DeskLink>
        {Object.entries(menu).map(([k, v]) => (
          <DeskLink
            key={k}
            active={tab === k}
            href={k ? "/admin/" + k : "/admin"}
          >
            {v}
          </DeskLink>
        ))}
        <form action={act}>
          <button name="op" value="logout">
            로그아웃
          </button>
        </form>
      </div>
      <h1>{menu[tab] || "기사 검토"}</h1>
      {error}
      {content}
      {more && (
        <Link prefetch={false} href={"?limit=" + (n + 20)}>
          더 보기
        </Link>
      )}
    </main>
  );
}
