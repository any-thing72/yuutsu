import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { member } from "../lib/members";
import { mutate } from "../lib/comments";
import { sql, local } from "../lib/db";
import { siteOrigin } from "../lib/site";
import { z } from "zod";
async function respond(f: FormData) {
  "use server";
  const h = await headers();
  const article = z.uuid().parse(f.get("article"));
  let failed = false;
  try {
    if (h.get("origin") !== siteOrigin) throw Error();
    const ip = local ? "local" : h.get("x-vercel-forwarded-for");
    if (!ip) throw Error();
    await mutate(f, await member(), ip);
  } catch {
    failed = true;
  }
  revalidatePath("/article/" + article);
  redirect(
    "/article/" +
      article +
      (failed ? "?failed=1" : "?updated=" + Date.now()) +
      "#comments",
  );
}
export async function Comments({
  article,
  uid,
  q,
}: {
  article: string;
  uid: string | null;
  q: Record<string, string>;
}) {
  const [a] =
    await sql`select comments_paused from articles where id=${article}`;
  const rows = await sql`select id,parent,created,edited,state='공개' visible,
 case when state='공개' then nickname end nickname,case when state='공개' then body end body,
 spoiler,author is null guest,author=${uid} mine,(select count(*)::int from comment_votes where comment=c.id and kind='공감') likes
 from comments c where article=${article} order by created`;
  const fields = (id = "") => (
    <>
      <input type="hidden" name="article" value={article} />
      <input type="hidden" name="id" value={id} />
    </>
  );
  type Row = (typeof rows)[number];
  const form = (parent = "", item?: Row) => (
    <form action={respond}>
      {fields(item?.id)}
      <input type="hidden" name="parent" value={parent} />
      <input name="website" hidden tabIndex={-1} autoComplete="off" />
      {!item && !uid && (
        <input
          name="nickname"
          aria-label="닉네임"
          maxLength={20}
          placeholder="ㅇㅇ"
        />
      )}
      {(item ? item.guest : !uid) && (
        <input
          required
          name="password"
          type="password"
          aria-label="댓글 비밀번호"
          autoComplete="new-password"
          placeholder="비밀번호 8자 이상"
          minLength={8}
          maxLength={128}
        />
      )}
      <textarea
        aria-label="댓글 내용"
        defaultValue={item?.body}
        name="body"
        required
        maxLength={1200}
        placeholder="작품과 글에 관한 생각을 남겨 주세요."
      />
      <label>
        <input name="spoiler" type="checkbox" defaultChecked={item?.spoiler} />{" "}
        스포일러
      </label>
      {!a.comments_paused && (
        <button name="op" value={item ? "수정" : "작성"}>
          {item ? "수정" : "작성"}
        </button>
      )}
      {item && (
        <button formNoValidate name="op" value="삭제">
          삭제
        </button>
      )}
    </form>
  );
  const show = (c: Row) => (
    <div key={c.id} className={c.parent ? "reply" : "comment"}>
      {c.visible ? (
        <>
          <b>{c.nickname}</b>{" "}
          <small>
            {c.created.toLocaleString("ko", { timeZone: "Asia/Seoul" })}
            {c.edited ? " · 수정됨" : ""}
          </small>
          {c.spoiler ? (
            <details>
              <summary>스포일러 펼치기</summary>
              <p>{c.body}</p>
            </details>
          ) : (
            <p>{c.body}</p>
          )}
          <form action={respond}>
            {fields(c.id)}
            <button name="op" value="공감">
              공감 {c.likes}
            </button>
            <button name="op" value="신고">
              신고
            </button>
          </form>
          {!c.parent && !a.comments_paused && (
            <details>
              <summary>답글</summary>
              {form(c.id)}
            </details>
          )}
          {(c.mine || c.guest) && (
            <details>
              <summary>수정·삭제</summary>
              {form("", c)}
            </details>
          )}
        </>
      ) : (
        <small>표시할 수 없는 댓글입니다.</small>
      )}
      {!c.parent &&
        rows.filter((r) => r.parent === c.id && r.visible).map(show)}
    </div>
  );
  return (
    <section id="comments">
      <h2>댓글 {rows.filter((r) => r.visible).length}</h2>
      <a href="?sort=new#comments">최신순</a> ·{" "}
      <a href="?sort=likes#comments">공감순</a> · <a href="/policy">이용정책</a>
      {q.failed && (
        <p role="alert">
          처리하지 못했습니다. 비밀번호, 중복 내용, 링크와 요청 빈도를 확인해
          주세요.
        </p>
      )}
      {a.comments_paused ? <p>댓글 작성이 일시 중지되었습니다.</p> : form()}
      {rows
        .filter(
          (r) =>
            !r.parent &&
            (r.visible || rows.some((c) => c.parent === r.id && c.visible)),
        )
        .reverse()
        .sort((x, y) => (q.sort === "likes" ? y.likes - x.likes : 0))
        .map(show)}
    </section>
  );
}
