const day = (d: Date) => d.toLocaleDateString("ko", { timeZone: "Asia/Seoul" });
import Link from "next/link";
import { sql } from "../lib/db";
import { Article } from "../lib/model";
import { Count, NaverLink } from "./clipboard";
import { readerAction } from "./member-actions";

import { notFound } from "next/navigation";
export async function Library({
  uid,
  page,
  id,
  all,
  q,
}: {
  uid: string | null;
  page: string;
  id?: string;
  all: Article[];
  q: Record<string, string>;
}) {
  if (page === "account") {
    const message = q.message && <p>{q.message}</p>;
    if (!uid)
      return (
        <div className="desk login">
          <h1>독자 로그인</h1>
          {message}
          <form className="stack" action={readerAction}>
            <label>
              이메일
              <input required type="email" name="email" autoComplete="email" />
            </label>
            <label>
              비밀번호 (10자 이상)
              <input name="password" type="password" required minLength={10} />
            </label>
            <button className="primary" name="op" value="login">
              로그인
            </button>
            <button name="op" value="join">
              무료 회원가입
            </button>
          </form>
        </div>
      );
    const [user] = await sql`select email from profiles where id=${uid}`;
    const history =
      await sql`select * from reading_history where user_id=${uid} order by visited desc limit 60`;
    const saved =
      await sql`select * from bookmarks where user_id=${uid} order by saved desc`;
    const list = (items: Record<string, any>[], recent = false) =>
      items.map((i) => {
        const a = all.find((a) => a.id === i.article);
        return a ? (
          <div key={a.id} className="bar">
            <Link
              prefetch={false}
              className="grow"
              href={"/article/" + a.id + (recent ? "?resume=1" : "")}
            >
              {a.title}
            </Link>
            <form action={readerAction}>
              <input type="hidden" name="id" value={a.id} />
              <button name="op" value={recent ? "delete" : "remove"}>
                {recent ? "기록 삭제" : "북마크 해제"}
              </button>
            </form>
          </div>
        ) : null;
      });
    return (
      <div className="desk shelf">
        <h1>내 서재</h1>
        {message}
        <form className="bar" action={readerAction}>
          {user?.email}
          <button name="op" value="logout">
            로그아웃
          </button>
        </form>
        <section>
          <h2>최근 읽은 기사</h2>
          {history.length ? list(history, true) : "아직 읽은 기사가 없습니다."}
        </section>
        <section>
          <h2>북마크</h2>
          {saved.length ? list(saved) : "저장한 기사가 없습니다."}
        </section>
        <details><summary>회원 탈퇴</summary>
        <form action={readerAction} className="stack">
          <label>현재 비밀번호<input name="password" type="password" autoComplete="current-password" required /></label>
          <label><input type="checkbox" required name="confirm" value="delete" /> 계정, 읽기 기록, 북마크와 회원 분석을 삭제합니다. 되돌릴 수 없습니다.</label>
          <button name="op" value="close">회원 탈퇴 및 삭제</button>
        </form></details>
      </div>
    );
  }
  const concepts = page === "concepts";
  const rows = concepts
    ? await sql`select *,name title,definition intro from concepts where approved order by name`
    : await sql`select * from editorial_collections where approved and (kind='월간')=${page === "books"} order by updated desc`;
  const path = "/" + page + "/";
  if (!id)
    return (
      <div className="shelf">
        <h1 className="pageTitle">
          {concepts
            ? "학술 개념 사전"
            : page === "books"
              ? "월간 교양서"
              : "기획 특집"}
        </h1>
        {!rows.length && <p>아직 공개된 글이 없습니다.</p>}
        {rows.map((r) => (
          <Link prefetch={false} key={r.id} className="row" href={path + r.id}>
            <h3>{r.title}</h3>
            <span>
              {r.paid ? "유료 · " : ""}
              {r.intro}
            </span>
          </Link>
        ))}
      </div>
    );
  const r = rows.find((r) => r.id === id);
  if (!r) notFound();
  const links = concepts
    ? await sql`select article from article_concepts where concept=${id}`
    : await sql`select article from collection_articles where collection=${id} order by position`;
  const related = concepts
    ? await sql`select c.*,relation from concept_relations r join concepts c on c.id=r.target where origin=${id} and approved`
    : await sql`select c.* from collection_concepts r join concepts c on c.id=r.concept where collection=${id} and approved`;
  return (
    <article>
      <small>
        {r.english || r.kind} {r.field} {r.paid ? " · 유료" : ""}
      </small>
      <h1>{r.title}</h1>
      {!concepts && (
        <>
          <Count id={r.id} content />
          <small>
            전체{" "}
            {links.reduce((total, l) => {
              const a = all.find((a) => a.id === l.article);
              return total + (a?.minutes || 0);
            }, 0)}
            분 읽기
          </small>
          {r.paid && <img src={r.cover || "/print-0.webp"} alt="특집 삽화" />}
        </>
      )}
      <p>{r.intro}</p>
      {r.paid && (
        <>
          <h2>미리보기</h2>
          <p>
            {r.teaser ||
              links
                .map((l) => all.find((a) => a.id === l.article))
                .find((a) => a?.locked)?.blocks[0]?.text ||
              links
                .map((l) => all.find((a) => a.id === l.article)?.title)
                .join(" · ")}
          </p>
        </>
      )}

      {concepts && (
        <small>
          {(
            await sql`select display from concept_aliases where concept=${id} and display not in (${r.name},${r.english})`
          )
            .map((x) => x.display)
            .join(", ")}
        </small>
      )}
      {links.length > 0 && <h2>{concepts ? "관련 기사" : "수록 기사"}</h2>}
      {links.map((l) => {
        const a = all.find((a) => a.id === l.article);
        return (
          a && (
            <Link
              prefetch={false}
              className="row"
              key={a.id}
              href={"/article/" + a.id}
            >
              {a.title}
              {a.locked ? " · 유료" : ""}
            </Link>
          )
        );
      })}
      {r.naver_url && <NaverLink id={r.id} />}
      {related.length > 0 && <h2>관련 개념</h2>}
      {related.map((x) => (
        <Link
          prefetch={false}
          className="row"
          key={x.id}
          href={"/concepts/" + x.id}
        >
          {x.name}　{x.relation}
        </Link>
      ))}
      {r.refs && <div className="refs">참고문헌　{r.refs}</div>}
    </article>
  );
}
export async function Connections({ id }: { id: string }) {
  if (id.startsWith("reading-")) return null;
  const [links] = await sql`select
    (select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name)) from article_concepts r join concepts c on r.concept=c.id where article=${id} and approved) concepts,
    (select jsonb_agg(jsonb_build_object('id',c.id,'title',c.title,'kind',c.kind)) from collection_articles r join editorial_collections c on r.collection=c.id where article=${id} and approved) collections,
    (select jsonb_build_object('reviewer',e.reviewer,'details',e.details) from expert_reviews e join articles a on e.article=a.id and e.version=a.version where a.id=${id}) review,
    (select jsonb_agg(jsonb_build_object('notice',notice,'created',created) order by created desc) from correction_records where article=${id}) fixes`;
  const concepts: { id: string; name: string }[] = links.concepts ?? [];
  const collections: { id: string; title: string; kind: string }[] =
    links.collections ?? [];
  const review = links.review;
  const fixes: { notice: string; created: string }[] = links.fixes ?? [];
  return (
    <div className="connections">
      {concepts.map((x) => (
        <Link prefetch={false} key={x.id} href={"/concepts/" + x.id}>
          {x.name}
        </Link>
      ))}
      {collections.map((x) => (
        <Link
          prefetch={false}
          key={x.id}
          href={(x.kind === "월간" ? "/books/" : "/features/") + x.id}
        >
          {x.title}
        </Link>
      ))}
      {review && (
        <p>
          전문가 감수　{review.reviewer}　{review.details}
        </p>
      )}
      {fixes.map((f) => (
        <p key={String(f.created)}>
          정정　{day(new Date(f.created))}　{f.notice}
        </p>
      ))}
    </div>
  );
}
