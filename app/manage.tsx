import { readerDayStart } from "../lib/traffic-period";
import {pages,pageId} from "../lib/visitor";
import { Pending } from "./pending";
import { manuscript } from "../lib/package";
import { PackagePreview } from "./package-preview";
import Link from "next/link";
import { sql } from "../lib/db";

import { rubric } from "../lib/manage";
import { update } from "./manage-action";
type Row = Record<string, any>;
const field = (name: string, label: string, value = "", multi = false) => (
  <label key={name}>
    {label}
    {multi ? (
      <textarea name={name} rows={3} defaultValue={value} />
    ) : (
      <input name={name} defaultValue={value} />
    )}
  </label>
);
const tick = (name: string, label: string, on = false) => (
  <label>
    <input type="checkbox" name={name} defaultChecked={on} /> {label}
  </label>
);
const button = (op: string, title: string) => (
  <button name="op" value={op}>
    {title}
  </button>
);
function Form({
  back,
  id = "",
  v,
  children,
}: {
  back: string;
  id?: string;
  v?: number;
  children: React.ReactNode;
}) {
  return (
    <form action={update} className="stack my-4">
      <Pending />
      <input name="back" type="hidden" value={"/admin/" + back} />
      <input name="id" type="hidden" value={id} />
      <input name="version" type="hidden" value={v} />
      {children}
    </form>
  );
}
function choose(name: string, values: string[], current?: string) {
  return (
    <select name={name} defaultValue={current}>
      {values.map((x) => (
        <option key={x}>{x}</option>
      ))}
    </select>
  );
}
function picks(name: string, items: Row[], selected: string[] = []) {
  return (
    <div className="picks">
      {items.map((r) => (
        <label key={r.id}>
          <input
            type="checkbox"
            value={r.id}
            name={name}
            defaultChecked={selected.includes(r.id)}
          />{" "}
          {r.title || r.name}
        </label>
      ))}
    </div>
  );
}
export function ReviewTools({ id, v, p, review, records }: {
  id: string;
  v: number;
  p?: Record<string, any>;
  review?: Record<string, any>;
  records: Record<string, any>[];
}) {
  const props = { back: "edit/" + id, id, v };
  return (
    <>
      <details>
        <summary>
          공개 범위 · {p?.paid ? "유료" : "무료"}　{p?.risk}
        </summary>
        <Form {...props}>
          {tick("paid", "유료", p?.paid)}
          <label>
            미리보기 블록 수
            <input
              type="number"
              min="0"
              name="preview"
              defaultValue={p?.preview || 0}
            />
          </label>
          {choose("risk", ["일반", "전문가 검토"], p?.risk)}
          <small>정책을 저장하면 공개와 기존 승인이 취소됩니다.</small>
          {button("policy", "정책 저장")}
        </Form>
      </details>
      <details>
        <summary>전문가 감수 · {review ? "확인" : "미등록"}</summary>
        {review ? (
          <p>
            {review.reviewer} {review.details}
          </p>
        ) : (
          <Form {...props}>
            {field("reviewer", "감수자 및 자격")}
            {field("details", "감수 날짜 및 범위")}
            {tick(
              "confirmed",
              "이 버전의 실제 감수와 공개 동의를 확인했습니다",
            )}
            {button("expert", "감수 기록")}
          </Form>
        )}
      </details>
      <details>
        <summary>편집장 평가</summary>
        <Form {...props}>
          {rubric.map((r, i) => (
            <label key={r} className="flex justify-between">
              {r}
              {choose("r" + i, ["보류", "예", "아니요"])}
            </label>
          ))}
          {button("rating", "평가 저장")}
        </Form>
      </details>
      <details>
        <summary>데이터 분석 기록</summary>
        {records.map((r, i) => (
          <div key={i}>
            <p>
              버전 {r.version} · {r.source}
            </p>
            <p>{r.method}</p>
            <pre className="whitespace-pre-wrap">{r.code}</pre>
            <p>
              {r.result} {r.limits}
            </p>
          </div>
        ))}
        <Form {...props}>
          {["출처", "방법", "재현 코드", "분석 결과", "한계"].map((s, i) =>
            field(
              ["source", "method", "code", "result", "limits"][i],
              s,
              "",
              true,
            ),
          )}
          {tick("publicData", "개인 식별 정보가 없는 공개 자료")}
          {tick("verified", "직접 재계산하거나 원문 수치와 대조함")}
          {button("analysis", "분석 기록")}
        </Form>
      </details>
      <details>
        <summary>오류 정정</summary>
        <Form {...props}>
          {field("notice", "공개 정정문", "", true)}
          {button("correction", "정정문 등록")}
        </Form>
      </details>
    </>
  );
}
export async function Manage({ tab }: { tab: string }) {
  const articles =
    await sql`select id,title,status from articles order by updated desc`;
  if (tab === "sales") {
    const [s] = await sql`select * from site_options`;
    return (
      <>
        <Reports />
        <details>
          <summary>사이트 정책</summary>
          <Form back={tab}>
            {tick("crawl", "검색 크롤러 허용", s.crawl)}
            {tick("ai", "AI 학습 크롤러 허용", s.ai_crawl)}
            {field("monthly", "AI 월 한도 (USD)", s.monthly)}
            {button("options", "정책 저장")}
          </Form>
        </details>
      </>
    );
  }
  const isConcept = tab === "concepts";
  const concepts =
    await sql`select c.*,array(select display from concept_aliases where concept=c.id and display not in(c.name,c.english)) aliases,array(select article from article_concepts where concept=c.id) ids from concepts c order by name`;
  const relations = await sql`select * from concept_relations`;
  const collections =
    await sql`select c.*,array(select article from collection_articles where collection=c.id order by position) ids,array(select concept from collection_concepts where collection=c.id) concept_ids from editorial_collections c order by updated desc`;
  const proposals =
    await sql`select * from collection_proposals where (kind='개념')=${isConcept} and status='검토 대기' order by created desc`;
  const schedules = await sql`select * from schedules`;
  function editor(r: Row) {
    return (
      <details key={r.id || r.proposal || "new"}>
        <summary>
          {r.proposal ? "AI 제안 · " : ""}
          {r.name || r.title || (isConcept ? "개념 추가" : "시리즈 추가")}　
          {r.id && (r.approved ? "공개" : "초안")}
        </summary>
        {r.proposal && (
          <>
            <p>
              {r.gaps} {r.comparison} {r.relation} {r.next}
            </p>
            <Form back={tab} id={r.proposal}>
              {button("dismiss", "제안 검토 종료")}
            </Form>
          </>
        )}
        <Form back={tab} id={r.id}>
          <input type="hidden" name="proposal" value={r.proposal || ""} />
          {isConcept ? (
            <>
              {field("name", "한국어 명칭", r.name)}
              {field("english", "영문 명칭", r.english)}
              {field("aliases", "유의어 (쉼표 구분)", r.aliases?.join(", "))}
              {field("definition", "정의", r.definition, true)}
              {field("field", "분야", r.field)}
              {field("refs", "참고문헌", r.refs, true)}
              <strong>관련 기사</strong>
              {picks("article", articles, r.ids)}
              {concepts
                .filter((c) => c.id !== r.id)
                .map((c) =>
                  field(
                    "rel-" + c.id,
                    c.name + "와의 관계",
                    relations.find(
                      (x) => x.origin === r.id && x.target === c.id,
                    )?.relation,
                  ),
                )}
              <div className="bar">
                {button("concept", "초안 저장")}
                {button("conceptApprove", "검토 후 공개")}
              </div>
            </>
          ) : (
            <>
              {choose(
                "kind",
                ["시리즈", "주간", "월간", "보고서", "큐레이션"],
                r.kind,
              )}
              {field("title", "제목", r.title)}
              {field("intro", "공개 소개", r.intro, true)}
              <label>
                대표 이미지
                <select name="cover" defaultValue={r.cover || "/print-0.webp"}>
                  {[0, 1, 2, 3].map((i) => (
                    <option key={i} value={"/print-" + i + ".webp"}>
                      삽화 {i + 1}
                    </option>
                  ))}
                </select>
              </label>
              {field("teaser", "공개 미리보기 (300자 이내)", r.teaser, true)}
              {field("url", "네이버 시리즈 URL", r.naver_url)}
              {tick("confirmed", "해당 시리즈의 실제 발행과 주소를 확인했습니다")}
              {field("notes", "추가 분석과 편집 메모", r.notes, true)}
              {tick("paid", "유료 시리즈", r.paid)}
              <strong>권장 순서 (빈칸은 제외)</strong>
              {articles.map((a) => (
                <label key={a.id} className="orderLine">
                  <input
                    type="number"
                    min="1"
                    name={"rank-" + a.id}
                    defaultValue={
                      r.ids?.includes(a.id) ? r.ids.indexOf(a.id) + 1 : ""
                    }
                  />
                  <Link prefetch={false} href={"/admin/edit/" + a.id}>
                    {a.title} · {a.status}
                  </Link>
                </label>
              ))}
              {picks("concept", concepts, r.concept_ids)}
              {tick("reviewed", "소개와 구성의 가독성 및 근거 검토 완료")}
              <div className="bar">
                {button("collection", "초안 저장")}
                {button("collectionApprove", "검토 후 공개")}
              </div>
            </>
          )}
        </Form>
        {isConcept && r.id && concepts.length > 1 && (
          <Form back={tab} id={r.id}>
            <label>
              병합 대상
              <select name="to">
                {concepts
                  .filter((c) => c.id !== r.id)
                  .map((c) => (
                    <option value={c.id} key={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              <input type="checkbox" required /> 대상 정의를 유지하고 공개를
              보류합니다.
            </label>
            {button("merge", "개념 병합")}
          </Form>
        )}
      </details>
    );
  }
  return (
    <>
      {(isConcept ? ["개념"] : ["주간", "월간"]).map((k) => {
        const s = schedules.find((x) => x.kind === k);
        return (
          <details key={k}>
            <summary>
              {k} 기획 실행 {s?.enabled ? "· 예약 중" : ""}
            </summary>
            <Form back={tab}>
              <input type="hidden" name="kind" value={k} />
              {isConcept ? (
                <select name="article" required>
                  {articles.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.title}
                    </option>
                  ))}
                </select>
              ) : (
                <>
                  {field("subject", "기획 주제", s?.subject)}
                  <label>
                    다음 실행 (한국 시간)
                    <input
                      type="datetime-local"
                      name="date"
                      defaultValue={
                        s?.next_at
                          ? new Date(+s.next_at + 32400000)
                              .toISOString()
                              .slice(0, 16)
                          : ""
                      }
                    />
                  </label>
                  {tick("schedule", "반복 예약", s?.enabled)}
                  {button("schedule", "예약 저장")}
                </>
              )}
              {button("plan", "지금 실행")}
            </Form>
          </details>
        );
      })}
      {editor({})}
      {proposals.map((p) => editor({ ...p.content, proposal: p.id }))}
      {(isConcept ? concepts : collections).map(editor)}
    </>
  );
}

export async function Naver({
  id,
  v,
  paid,
}: {
  id: string;
  v: number;
  paid: boolean;
}) {
  const [n] =
    await sql`select p.*,e.actor from channel_posts p left join editorial_approvals e on e.article_id=p.article_id and e.channel='naver' and e.version=p.version and e.revoked is null and e.snapshot=p.posts where p.article_id=${id} and p.channel='naver' and p.version=${v}`;
  const a = n?.posts;
  return (
    <details key={n?.revision || "empty"}>
      <summary>
        네이버 프리미엄콘텐츠 · {paid ? "유료" : "무료"}{" "}
        {n?.posted_at
          ? "발행 확인"
          : n?.failure
            ? "실패"
            : n?.actor
              ? "승인"
              : a
                ? "검토 대기"
                : ""}
      </summary>
      <Form back={"edit/" + id} id={id} v={v}>
        <input type="hidden" name="revision" value={n?.revision || ""} />
        {a && (
          <>
            <strong>{a.title}</strong>
            <small>{a.category}</small>
            {!n.actor && (
              <details>
                <summary>변환 원고 확인</summary>
                <p className="whitespace-pre-wrap">{manuscript(a).body}</p>
              </details>
            )}
          </>
        )}
        {!n?.actor ? (
          <>
            {a && (
              <>
                {field("description", "상품 소개", a.description, true)}
                {field("preview", "미리보기 발췌", a.preview, true)}
                {button("naverSave", "소개·미리보기 저장")}
              </>
            )}
            <div className="bar">
              {!a && button("naverPrepare", "원문 서식 변환")}
              {button("naverAI", "AI 변환 요청")}
            </div>
          </>
        ) : (
          <>
            <PackagePreview a={a} revision={n.revision} />
            {a.description !== a.title && <p>{a.description}</p>}
            {a.paid && <p>{a.preview}</p>}
            <a
              href="https://studio.premium.naver.com/"
              target="_blank"
              rel="noreferrer"
            >
              판매자 스튜디오 열기 ↗
            </a>
            {n.posted_at ? (
              <a href={n.external_url} target="_blank" rel="noreferrer">
                {n.posted_at.toLocaleString("ko", { timeZone: "Asia/Seoul" })}{" "}
                발행 확인 ↗
              </a>
            ) : (
              <>
                <label>
                  발행 예정일 (한국 시간)
                  <input
                    name="planned"
                    type="datetime-local"
                    defaultValue={
                      n.planned_at
                        ? new Date(n.planned_at.getTime() + 32400000)
                            .toISOString()
                            .slice(0, 16)
                        : ""
                    }
                  />
                </label>
                {field("failure", "실패 사유", n.failure)}
                {button("naverPlan", "일정·실패 기록 저장")}
                {field("url", "공개 게시물 URL")}
                <label>
                  실제 발행일 (한국 시간)
                  <input type="datetime-local" name="posted" />
                </label>
                {tick("confirmed", "실제 게시물과 공개 범위를 확인했습니다")}
                {button("naverRecord", "발행 완료 기록")}
              </>
            )}
            {button("naverCancel", "네이버 승인·연결 해제")}
          </>
        )}
      </Form>
      {a && !n.actor && (
        <Form back={"edit/" + id} id={id} v={v}>
          <input type="hidden" name="revision" value={n.revision} />
          {button("naverApprove", "저장된 네이버 원고 승인")}
        </Form>
      )}
    </details>
  );
}

async function Reports() {
  const items =
    await sql`select id,title from articles union all select id,title from editorial_collections order by title`;
  const rows =
    await sql`with costs as (select coalesce(j.context->>'article',a.id::text) target,sum(usage_cost) amount,count(*) filter(where usage_cost is null and cost>0) pending,to_char(r.created at time zone 'Asia/Seoul','YYYY-MM') period from agent_runs r join pipeline_jobs j on j.id=r.job_id left join articles a on j.context->>'topic'=a.topic_id::text where cost>0 group by 1,4), reads as (select target::text target, sum(views) views,sum(clicks) clicks,to_char(day,'YYYY-MM') period from audience_daily where day>=${readerDayStart} and (views>0 or clicks>0) group by 1,4) select * from reads full join costs using(target,period) order by period desc`;
  const reports =
    await sql`select *,to_char(period,'YYYY-MM') as report_month from studio_reports order by period desc`;
  const title = (id: string) =>
    items.find((i) => i.id === id)?.title || pages[pages.findIndex((_,i)=>pageId(i)===id)] ||
    (id === "all" ? "채널 전체" : "공통 제작");
  const labels = {
    subscribers: "유료 구독자",
    units: "개별 판매",
    renewals: "갱신",
    cancellations: "해지",
    fees: "수수료 (원)",
    settlement: "정산액 (원)",
  };
  const report = (r: Row) => (
    <Form back="sales">
      <label>
        기준 월
        <input
          type="month"
          name="period"
          required
          defaultValue={r.report_month}
        />
      </label>
      <label>
        집계 대상
        <select name="target" defaultValue={r.target}>
          <option value="all">채널 전체</option>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.title}
            </option>
          ))}
        </select>
      </label>
      {Object.entries(labels).map(([k, l]) => (
        <label key={k}>
          {l}
          <input type="number" name={k} defaultValue={r[k] ?? ""} />
        </label>
      ))}
      <small>
        같은 월과 대상의 기록은 새 값으로 대체합니다. 미확인 항목은 비워 두세요.
      </small>
      {button("report", "통계 저장")}
    </Form>
  );
  return (
    <>
      <h2>웹 독자와 제작 비용</h2>
      <div className="overflow-auto">
        <table className="w-full text-left">
          <thead>
            <tr>
              {["월", "콘텐츠", "조회", "네이버 클릭", "AI 비용 (USD)"].map(
                (x) => (
                  <th key={x}>{x}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>{r.period}</td>
                <td>{title(r.target)}</td>
                <td>{r.views ?? "—"}</td>
                <td>{r.clicks ?? "—"}</td>
                <td>
                  {r.amount ?? "—"}
                  {Number(r.pending) > 0 ? " · 미확정 포함" : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2>네이버 판매 기록</h2>
      <details>
        <summary>판매자 스튜디오 통계 입력</summary>
        {report({})}
      </details>
      {reports.map((r) => (
        <details key={r.report_month + r.target}>
          <summary>
            {r.report_month}　{title(r.target)}　
            {Object.entries(labels)
              .filter(([k]) => r[k] != null)
              .map(([k, l]) => l + " " + Number(r[k]).toLocaleString("ko"))
              .join("　")}
          </summary>
          {report(r)}
        </details>
      ))}
    </>
  );
}
export function XRecord({ id, v }: { id: string; v: number }) {
  return (
    <details>
      <summary>X 수동 발행 기록</summary>
      <Form back={"edit/" + id} id={id} v={v}>
        {field("urls", "게시물 순서대로 한 줄에 URL 하나", "", true)}
        <label>
          실제 발행일 (한국 시간)
          <input type="datetime-local" required name="posted" />
        </label>
        {tick("confirmed", "승인한 내용이 실제 게시된 것을 확인했습니다")}
        {button("xrecord", "X 발행 완료 기록")}
      </Form>
    </details>
  );
}
