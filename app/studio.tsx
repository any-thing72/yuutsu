import { readerDayStart } from "../lib/traffic-period";
import {workNotes} from "../lib/releases"
import {reviewStory} from "../lib/story-review";
import { sql } from "../lib/db";
import { identify } from "../lib/auth";
import { register, https } from "../lib/sources";
import { erase } from "../lib/comments";
import { defaults } from "../lib/model";
import { audit, writers } from "../lib/magazine";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { findPress, pressOrigins } from "../lib/press";
const facts = ["출판사", "연재지", "연재 상태", "시작", "종료", "한국 정발", "공개용 작품 소개"];
const providers = [
  "공식 발표",
  "뉴스",
  "작품 정보",
  "창작론",
  "학술 자료",
  "산업 통계",
  "서지",
];
async function change(f: FormData) {
  "use server";
  if (!(await identify())) throw Error("관리자 인증 필요");
  const g = (k: string) => String(f.get(k) || "").trim();
  const op = g("op"),
    id = g("id");
  const ids = (k: string) =>
    g(k)
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((x) => z.uuid().parse(x));
  if (op === "공식 이미지 검색") {
    await findPress(z.uuid().parse(id));
  } else if (op === "자료") {
    await register(Object.fromEntries(f.entries()));
  } else
    await sql.begin(async (t) => {
      switch (op) {
        case "숨김":
        case "복원":
        case "삭제":
          await t`update comments set ${op === "삭제" ? erase : t`state=${op === "숨김" ? "숨김" : "공개"}`} where id=${id} and state<>'삭제'`;
          break;
        case "7일 제한":
          await t`insert into comment_blocks select actor,now()+interval '7 days' from comments where id=${id} and actor is not null and created>now()-interval '30 days' on conflict(actor) do update set expires=excluded.expires`;
          break;
        case "중지":
        case "재개":
          await t`update articles set comments_paused=${op === "중지"} where id=${id}`;
          break;
        case "시리즈": {
          const [e] =
            await t`insert into editorial_collections(id,kind,title,intro,category,planned,serial_state,approved,cover) values(coalesce(${id || null}::uuid,gen_random_uuid()),'시리즈',${g("title")},${g("intro")},${g("category")},${+g("planned")},${g("state")},${f.has("approve")},${g("cover") || null}) on conflict(id) do update set title=excluded.title,intro=excluded.intro,category=excluded.category,planned=excluded.planned,serial_state=excluded.serial_state,approved=excluded.approved,cover=excluded.cover,updated=now() returning id`;
          const articles = ids("articles");
          if (
            articles.length > +g("planned") ||
            (f.has("approve") && !articles.length)
          )
            throw Error("회차 확인 필요");
          await t`delete from collection_articles where collection=${e.id}`;
          for (const [i, a] of articles.entries())
            await t`insert into collection_articles values(${e.id},${a},${i + 1})`;
          await t`delete from collection_concepts where collection=${e.id}`;
          for (const c of ids("concepts"))
            await t`insert into collection_concepts values(${e.id},${c})`;
          break;
        }
        case "정보": {
          if(g("공개용 작품 소개")&&(g("kind")!=="작품"||!g("official")||!g("checked")||g("공개용 작품 소개").length>200))throw Error("작품 소개는 공식 주소와 확인일을 입력하고 200자 이내로 작성하세요.")
          const [row] =
            await t`insert into manga_entities(kind,name,original,official,checked,facts) values(${g("kind")},${g("name")},${g("original")},${g("official") ? https.parse(g("official")) : null},${g("checked") || null},${t.json(Object.fromEntries(facts.map((k) => [k, g(k)])))}) on conflict(kind,name) do update set original=excluded.original,official=excluded.official,checked=excluded.checked,facts=excluded.facts returning id`;
          await t`delete from article_entities where entity=${row.id}`;
          for (const a of ids("articles"))
            await t`insert into article_entities values(${a},${row.id})`;
          await t`delete from manga_links where work=${row.id}`;
          for (const a of ids("links"))
            await t`insert into manga_links values(${row.id},${a})`;
          break;
        }
        case "후보":
          await t`insert into press_images(article,version,kind,original,page,work,credit,terms) select id,version,${g("kind")},${https.parse(g("original"))},${https.parse(g("page"))},${g("work")},${g("credit")},${g("terms")} from articles where id=${id} on conflict do nothing`;
          break;
        case "이미지 승인":
          const [image] =
            await t`select original from press_images where id=${id} for update`;
          if (
            !f.has("rights") ||
            !pressOrigins().includes(new URL(image.original).origin)
          )
            throw Error("허용 출처와 권리 확인 필요");
          await t`update press_images set work=${g("work")},credit=${g("credit")},terms=${g("terms")},page=${https.parse(g("page"))} where id=${id}`;
          await t`update press_images set approved=true where id=${id} and length(trim(credit))>0 and length(trim(terms))>0 and not (terms||credit) ~ '미확인|불명|검토 필요'`;
          break;
        case "이미지 제거":
          await t`delete from press_images where id=${id}`;
          break;
        case "소개 승인":
        case "소개 반려":
          await reviewStory(t,z.uuid().parse(id),op==="소개 승인",g("story"))
          break;
        case "근거":
          await t`update source_documents set sections=${t.json([{ heading: "편집자 확인 메모", text: z.string().min(8).max(1500).parse(g("note")) }])},access='일부 본문 확보',rights=${g("rights")} where source_id=${id} and access='원문 접근 불가'`;
          await t`update sources set metadata=metadata||'{"reviewed":true}' where id=${id}`;
          break;
        default:
          throw Error();
      }
    });
  revalidatePath("/", "layout");
}
const field = (name: string, label: string, value = "", required = false) => (
  <label key={name}>
    {label}
    <input name={name} defaultValue={value} required={required} />
  </label>
);
const hidden = (id: string) => <input type="hidden" name="id" value={id} />;
const buttons = (...ops: string[]) =>
  ops.map((x) => (
    <button key={x} name="op" value={x}>
      {x}
    </button>
  ));
export async function Images({ id }: { id: string }) {
  const rows =
    await sql`select i.* from press_images i join articles a on a.id=i.article and i.version=a.version where article=${id}`;
  const links =
    await sql`select distinct metadata->>'sourceUrl' url,title from article_citations l join sources s on s.id=l.source_id where article_id=${id} and metadata->>'sourceUrl' like 'https://%' union select official,name from article_entities l join manga_entities e on l.entity=e.id where article=${id} and official is not null`;
  return (
    <details>
      <summary>공식 이미지 후보 · {rows.length}</summary>
      {process.env.SEARCH_ENDPOINT && pressOrigins().length ? (
        <form action={change}>
          {hidden(id)}
          {buttons("공식 이미지 검색")}
        </form>
      ) : (
        <p>검색 연결과 허용 출처 설정 전에는 공식 링크에서 직접 확인하세요.</p>
      )}
      {links.map((l) => (
        <p key={l.url}>
          <a href={l.url} target="_blank" rel="noreferrer">
            {l.title} · 공식 자료 확인 ↗
          </a>
        </p>
      ))}
      <form className="stack" action={change}>
        {hidden(id)}
        {field("kind", "유형", "표지", true)}
        {field("work", "작품명", "", true)}
        {field("page", "공식 출처 페이지", "", true)}
        {field("original", "표시 허용 이미지 URL", "", true)}
        {field("credit", "권리자 표기", "", true)}
        {field("terms", "이용 조건", "", true)}
        {buttons("후보")}
      </form>
      {rows.map((i) => (
        <form className="stack" key={i.id} action={change}>
          {hidden(i.id)}
          <a href={i.page} rel="noreferrer">
            {i.kind} · {i.work} · {i.credit} ·{" "}
            {i.collected.toISOString().slice(0, 10)}
          </a>
          <a href={i.original} rel="noreferrer">
            이미지 확인 ↗
          </a>
          {i.terms}
          {i.approved ? (
            "승인됨"
          ) : (
            <>
              {field("work", "작품", i.work)}
              {field("page", "출처 페이지", i.page)}
              {field("credit", "권리자", i.credit)}
              {field("terms", "이용 조건", i.terms)}
              <label>
                <input name="rights" type="checkbox" /> 권리자·공식 출처·외부
                표시 범위 확인 완료
              </label>
              {buttons("이미지 승인")}
            </>
          )}
          {buttons("이미지 제거")}
        </form>
      ))}
    </details>
  );
}
export async function SourceDesk({provider}:{provider:string}) {
  const stories = (await sql`select r.id,r.input,r.output,p.data from agent_runs r join published p on p.id::text=r.input->>'article' where r.input->>'kind'='jp_story' and r.status='검토 대기' order by r.created desc limit 50`).filter(r=>!workNotes(r.data).length)
  const health = await sql`select * from source_health order by provider`;
  const unchecked =
    await sql`select id,title,metadata from sources join source_documents on id=source_id where access='원문 접근 불가' and not (metadata ? 'reported') and (${provider}::text='' or metadata->>'provider'=${provider}) order by sources.acquired desc,sources.id limit 100`;
  return (
    <section>
      {stories.length>0&&<details>
        <summary>일본어 자료로 작성한 작품 소개 · 검토 대기 {stories.length}건</summary>
        <p>작품 원제와 설정을 확인하세요. 승인하면 같은 작품의 신간 기사와 RSS에 표시됩니다.</p>
        {stories.map(r=><form key={r.id} className="stack" action={change}>
          {hidden(r.id)}
          <a href={r.output.url} target="_blank" rel="noreferrer">{r.input.work} · 일본어 공식 소개 ↗</a>
          <textarea name="story" aria-label="한국어 작품 소개" defaultValue={r.output.summary} maxLength={200}/>
          <div className="bar">{buttons("소개 승인","소개 반려")}</div>
        </form>)}
      </details>}
      <details>
      <summary>수집 상태 · 자료원 {health.length}곳 · 오류 {health.filter(h=>h.error).length}건</summary>
      <p>대원씨아이의 월별 계획은 발매 예정 월만 표시합니다. 서점 예약과 이미지 공지는 검토 후보입니다. 집필에 쓸 자료에는 확인 메모를 등록하세요.</p>
      {!health.length && "Crossref · 실행 전"}
      {health.map((h) => (
        <p key={h.provider}>
          {h.provider} · 최근 성공 {h.last_ok?.toLocaleString("ko-KR",{timeZone:"Asia/Seoul"}) || "없음"} ·{" "}
          신규 {h.imported}건 {h.error}
        </p>
      ))}
      </details>
      <details>
        <summary>공식 링크와 확인 메모 등록</summary>
        <form action={change} className="stack">
          <select name="provider" aria-label="자료 유형">
            {providers.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          {field("title", "제목", "", true)}
          {field("sourceUrl", "원문 HTTPS 주소", "", true)}
          {field("authors", "저자·기관")}
          {field("date", "발행일")}
          {field("rights", "접근·이용 조건", "", true)}
          <textarea
            aria-label="확인 메모"
            name="note"
            maxLength={1500}
            placeholder="검증한 사실과 위치만 직접 요약하세요. 비워 두면 집필 근거에서 제외합니다."
          />
          <label>
            <input type="checkbox" required /> 공식 출처와 메모의 AI 이용 권한
            확인
          </label>
          {buttons("자료")}
        </form>
      </details>
      <form className="bar" method="get" action="/admin/sources">
        <label>수집처 <select name="provider" defaultValue={provider}>
          <option value="">전체 자료</option>
          {health.map(h=><option key={h.provider} value={h.provider}>{h.provider}</option>)}
        </select></label>
        <button>조회</button>
      </form>
      <details>
      <summary>원문 확인 대기 · 최근 {unchecked.length}건</summary>
      {unchecked.map((r) => (
        <details key={r.id}>
          <summary>{r.metadata.provider} · {r.metadata.date} · {r.title}</summary>
          <a href={r.metadata.sourceUrl} target="_blank" rel="noreferrer">원문 확인 ↗</a>
          <form className="stack" action={change}>
            {hidden(r.id)}
            {field("rights", "확인한 이용 조건", "", true)}
            {field("note", "AI 이용 가능한 자체 확인 메모와 위치", "", true)}
            {buttons("근거")}
          </form>
        </details>
      ))}
      </details>
    </section>
  );
}
export async function Studio({
  tab,
  q,
}: {
  tab: string;
  q: Record<string, string>;
}) {
  const articles =
    await sql`select id,title,comments_paused from articles where status<>'반려' order by updated desc`;
  if (tab === "comments") {
    const rows =
      await sql`select c.id,c.body,c.article,c.nickname,c.state,c.suspect,c.created,a.title,b.expires,(select count(*)::int from comment_votes where comment=c.id and kind='신고') reports from comments c join articles a on c.article=a.id left join comment_blocks b on c.actor=b.actor where (${q.article || ""}='' or a.id::text=${q.article || ""}) and case ${q.filter || ""}::text when '신고' then exists(select from comment_votes where comment=c.id and kind='신고') when '질문' then body ~ '[?？]' when '스팸' then suspect else true end order by c.created desc limit 100`;
    const days =
      await sql`select (created at time zone 'Asia/Seoul')::date::text as day,count(*) n from comments group by 1 order by 1 desc limit 14`;
    return (
      <>
        <p>{days.map((d) => d.day + " · " + d.n + "건").join(" / ")}</p>
        <form className="bar">
          <select aria-label="게시물" name="article" defaultValue={q.article}>
            <option value="">전체 기사</option>
            {articles.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title}
              </option>
            ))}
          </select>
          <select name="filter" aria-label="댓글 필터" defaultValue={q.filter}>
            {["최신", "신고", "스팸", "질문"].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <button>조회</button>
        </form>
        {articles
          .filter((a) => a.id === q.article)
          .map((a) => (
            <form key={a.id} action={change}>
              {hidden(a.id)}댓글 작성{" "}
              {buttons(a.comments_paused ? "재개" : "중지")}
            </form>
          ))}
        {rows.map((c) => (
          <section key={c.id}>
            <small>
              {c.title} · {c.created.toLocaleString("ko")} · {c.nickname} ·{" "}
              {c.state} · 신고 {c.reports} {c.suspect ? "스팸 의심" : ""}{" "}
              {c.expires && "제한 중"}
            </small>
            <p>{c.body}</p>
            {c.state !== "삭제" && (
              <form action={change} className="bar">
                {hidden(c.id)}
                {buttons(
                  c.state === "공개" ? "숨김" : "복원",
                  "삭제",
                  "7일 제한",
                )}
              </form>
            )}
          </section>
        ))}
      </>
    );
  }
  if (tab === "overview") {
    const [start] = await sql`select coalesce(traffic_since,magazine_since) as magazine_since from settings`;
    const rows =
      await sql`select p.id,p.data->>'category' category,p.data->>'title' title,e.title series,l.position,coalesce((select sum(views) from audience_daily where day>=${readerDayStart} and target=p.id),0) views,(select count(*) from comments where article=p.id and state='공개') replies from published p left join collection_articles l on l.article=p.id left join editorial_collections e on e.id=l.collection where not p.paid and published_at<=now() order by views desc`;
    return (
      <>
        <p>
          독자 통계 시작 {start.magazine_since.toISOString()} · 전체 원고{" "}
          {articles.length}편
        </p>
        {defaults.categories.map((k) => {
          const items = [...new Map(rows.filter(x=>x.category===k).map(x=>[x.id,x])).values()];
          return (
            <p key={k}>
              {k} · {items.length}편 ·{" "}
              {items.reduce((n, r) => n + Number(r.views), 0)}회
            </p>
          );
        })}
        <h2>인기 시리즈</h2>
        {(await sql`select e.id,e.title,coalesce(sum(d.views),0) views from editorial_collections e join collection_articles l on e.id=l.collection join published p on p.id=l.article left join audience_daily d on d.target=p.id and d.day>=${readerDayStart} where e.approved and not e.paid and not p.paid and p.published_at<=now() group by e.id having sum(d.views)>0 order by views desc limit 10`).map(r=><p key={r.id}>{r.title} · 회차 합계 {r.views}회</p>)}
        <h2>시리즈 · 회차별 조회와 댓글</h2>
        {rows.map((r, i) => (
          <p key={i}>
            {r.series} {r.position} {r.title} · 조회 {r.views} · 댓글{" "}
            {r.replies} · 조회 대비 댓글{" "}
            {+r.views ? ((100 * r.replies) / r.views).toFixed(1) + "%" : "—"}
          </p>
        ))}
        <details>
          <summary>집필과 검증 프롬프트</summary>
          {Object.entries(writers).map(([k, v]) => (
            <p key={k}>
              {k} · {v}
            </p>
          ))}
          <p>{audit}</p>
        </details>
      </>
    );
  }
  const series = tab === "series";
  const rows = series
    ? await sql`select e.*,array(select article from collection_articles where collection=e.id order by position) articles,array(select concept from collection_concepts where collection=e.id) concepts from editorial_collections e order by title`
    : await sql`select e.*,array(select article from article_entities where entity=e.id) articles,array(select related from manga_links where work=e.id) links from manga_entities e order by name`;
  return (
    <>
      <details>
        <summary>연결할 기사와 개념 ID</summary>
        {articles.map((a) => (
          <p key={a.id}>
            {a.title} · {a.id}
          </p>
        ))}
        {(await sql`select id,name from concepts`).map((c) => (
          <p key={c.id}>
            {c.name} · {c.id}
          </p>
        ))}
      </details>
      {[null, ...rows].map((r) => (
        <details key={r?.id || "new"}>
          <summary>
            {r?.title || r?.name || "신규 등록"} {r?.approved ? "공개" : ""}{" "}
            {r?.serial_state}
          </summary>
          <form className="stack" action={change}>
            {hidden(r?.id || "")}
            {series ? (
              <>
                {field("title", "제목", r?.title, true)}
                {field("intro", "설명", r?.intro, true)}
                <select
                  aria-label="분류"
                  name="category"
                  defaultValue={r?.category}
                >
                  {defaults.categories.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
                {field("planned", "예정 회차", r?.planned, true)}
                {field("concepts", "관련 개념 ID", r?.concepts.join(","))}
                <select
                  name="state"
                  aria-label="연재 상태"
                  defaultValue={r?.serial_state}
                >
                  {["기획", "연재", "휴재", "완결"].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
                <select
                  name="cover"
                  aria-label="표지"
                  defaultValue={r?.cover || ""}
                >
                  <option value="">표지 없음</option>
                  {[0, 1, 2, 3].map((i) => (
                    <option key={i} value={"/print-" + i + ".webp"}>
                      도식 {i + 1}
                    </option>
                  ))}
                </select>
                <label>
                  <input
                    type="checkbox"
                    name="approve"
                    defaultChecked={r?.approved}
                  />{" "}
                  시리즈 공개 승인
                </label>
              </>
            ) : (
              <>
                {r?.id}
                <select name="kind" aria-label="유형" defaultValue={r?.kind}>
                  {[
                    "작품",
                    "작가",
                    "출판사",
                    "잡지",
                    "플랫폼",
                    "만화상",
                    "장르",
                    "주제",
                  ].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
                {field("name", "이름 또는 정식 발매명", r?.name, true)}
                {field("original", "일본어 원제", r?.original)}
                {field("links", "관련 작가·기관 등 ID", r?.links.join(","))}
                {facts.map((k) => field(k, k, r?.facts[k]))}
                {field("official", "공식 주소", r?.official)}
                {field(
                  "checked",
                  "확인일 YYYY-MM-DD",
                  r?.checked?.toISOString().slice(0, 10),
                )}
              </>
            )}
            {field(
              "articles",
              "기사 ID · 순서대로 쉼표 구분",
              r?.articles.join(","),
            )}
            {buttons(series ? "시리즈" : "정보")}
          </form>
        </details>
      ))}
    </>
  );
}
