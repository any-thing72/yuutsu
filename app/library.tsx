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
        <form action={readerAction} className="bar">
          <label>
            댓글 닉네임{" "}
            <input
              required
              maxLength={20}
              name="nickname"
              defaultValue={
                (await sql`select nickname from profiles where id=${uid}`)[0]
                  ?.nickname
              }
            />
          </label>
          <button name="op" value="nickname">
            변경
          </button>
        </form>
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
        <details>
          <summary>회원 탈퇴</summary>
          <form action={readerAction} className="stack">
            <label>
              현재 비밀번호
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            <label>
              <input type="checkbox" required name="confirm" value="delete" />{" "}
              계정, 읽기 기록, 북마크와 회원 분석을 삭제합니다. 되돌릴 수
              없습니다.
            </label>
            <button name="op" value="close">
              회원 탈퇴 및 삭제
            </button>
          </form>
        </details>
      </div>
    );
  }
  const rows =
    await sql`select e.*,(select count(*) from collection_articles l join published p on l.article=p.id where l.collection=e.id and not p.paid and published_at<=now()) released from editorial_collections e where approved and not paid and exists(select from collection_articles l join published p on p.id=l.article where l.collection=e.id and not p.paid and p.published_at<=now()) order by updated desc`;
  const path = "/" + page + "/";
  if (!id)
    return (
      <div className="shelf">
        <h2>시리즈</h2>
        {!rows.length && <p>아직 공개된 글이 없습니다.</p>}
        {rows.map((r) => (
          <Link prefetch={false} key={r.id} className="row" href={path + r.id}>
            <h3>{r.title}</h3>
            <span>
              {r.serial_state} · {r.released}/{r.planned || "미정"}화 ·{r.intro}
            </span>
          </Link>
        ))}
      </div>
    );
  const r = rows.find((r) => r.id === id);
  if (!r) notFound();
  const links =
    await sql`select article,position from collection_articles join published p on p.id=article where collection=${id} and not paid and published_at<=now() order by position`;
  return (
    <article>
      <h2>{r.title}</h2>
      <Count id={r.id} content />
      <small>
        {r.serial_state} · {links.length} / {r.planned || "미정"}화 · 전체{" "}
        {links.reduce((total, l) => {
          const a = all.find((a) => a.id === l.article);
          return total + (a?.minutes || 0);
        }, 0)}
        분 읽기
      </small>
      {r.cover && <img src={r.cover || "/print-0.webp"} alt="시리즈 표지" />}
      <p>{r.intro}</p>
      <h2>목차</h2>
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
              {l.position && l.position + "화 · "}
              {a.title}
              {a.locked ? " · 유료" : ""}
            </Link>
          )
        );
      })}
      {r.naver_url && <NaverLink id={r.id} />}
    </article>
  );
}
export async function Connections({ id }: { id: string }) {
  if (id.startsWith("reading-")) return null;
  const [links] = await sql`select
    (select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'definition',c.definition)) from article_concepts r join concepts c on r.concept=c.id where article=${id} and approved) concepts,
    (select jsonb_build_object('reviewer',e.reviewer,'details',e.details) from expert_reviews e join articles a on e.article=a.id and e.version=a.version where a.id=${id}) review,
    (select jsonb_agg(jsonb_build_object('notice',notice,'created',created) order by created desc) from correction_records where article=${id}) fixes`;
  const concepts: { id: string; name: string; definition: string }[] =
    links.concepts ?? [];
  const review = links.review;
  const fixes: { notice: string; created: string }[] = links.fixes ?? [];
  return (
    <div className="connections">
      {concepts.map((x) => (
        <details key={x.id}>
          <summary>{x.name}</summary>
          <p>{x.definition}</p>
        </details>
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
