import { randomBytes, scrypt, timingSafeEqual, createHmac } from "node:crypto";
import { sql } from "./db";
import { z } from "zod";
const derive = (password: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password,
      salt,
      64,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (e, b) => (e ? reject(e) : resolve(b)),
    ),
  );
export async function hashPassword(password: string) {
  z.string().min(8).max(128).parse(password);
  const salt = randomBytes(16).toString("hex");
  return salt + "." + (await derive(password, salt)).toString("hex");
}
export async function authorizes(
  row: { author: string | null; secret: string | null },
  uid: string | null,
  password: string,
) {
  if (row.author) return uid === row.author;
  if (!row.secret || password.length < 8 || password.length > 128) return false;
  const [salt, digest] = row.secret.split(".");
  return timingSafeEqual(
    await derive(password, salt),
    Buffer.from(digest, "hex"),
  );
}
export function pseudonym(value: string) {
  const key =
    process.env.COMMENT_SECRET ||
    process.env.SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw Error("댓글 보호 키 필요");
  return createHmac("sha256", key)
    .update("comments:" + value)
    .digest("hex");
}
export async function cleanup() {
  await sql`update comments set actor=null where actor is not null and created<now()-interval '30 days'`;
  await sql`delete from comment_votes where created<now()-interval '30 days'`;
  await sql`delete from comment_blocks where expires<now()`;
}
export async function limit(actor: string, op: string, max: number) {
  const bucket = pseudonym(actor + op + Math.floor(Date.now() / 60000));
  const [r] =
    await sql`insert into request_counts values(${bucket},1,now()+interval '2 minutes') on conflict(bucket) do update set hits=request_counts.hits+1 returning hits`;
  if (r.hits > max) throw Error("잠시 후 다시 시도하세요");
}
export const erase = sql`state='삭제',body='',secret=null,author=null,nickname='삭제',actor=null,edited=now()`;
export async function mutate(f: FormData, uid: string | null, ip: string) {
  const get = (k: string) => String(f.get(k) || "");
  const op = z.enum(["작성", "수정", "삭제", "공감", "신고"]).parse(get("op"));
  const article = z.uuid().parse(get("article")),
    id = op === "작성" ? null : z.uuid().parse(get("id"));
  const key = pseudonym(ip),
    actor = uid ? pseudonym(uid) : key;
  const login = op === "삭제" || op === "수정";
  await limit(key, login ? "인증" : op, op === "공감" ? 15 : 5);
  if (login) await limit(id!, "검증", 10);
  const password = get("password");
  const body = get("body").normalize("NFKC").trim();
  const spoiler = f.has("spoiler");
  if (op === "작성" || op === "수정") {
    z.string().min(1).max(1200).parse(body);
    if (
      get("website") ||
      /https?:|www\.|\.(?:com|kr|net|xyz)\b|카톡문의|텔레그램|(.)\1{14}/iu.test(
        body,
      )
    )
      throw Error("스팸");
  }
  await sql.begin(async (t) => {
    const [a] =
      await t`select comments_paused from articles a join published p using(id) where a.id=${article} and not p.paid and published_at<=now() for share of a,p`;
    if (!a) throw Error("비공개");
    if (
      op !== "삭제" &&
      ((a.comments_paused && ["작성", "수정"].includes(op)) ||
        (
          await t`select 1 from comment_blocks where actor=${actor} and expires>now()`
        ).length)
    )
      throw Error("제한");
    const suspect = /(?:구매|무료|할인|홍보|가입|오픈채팅|광고)/.test(body);
    if (op === "작성") {
      const parent = get("parent") ? z.uuid().parse(get("parent")) : null;
      const name = uid
        ? (await t`select nickname from profiles where id=${uid}`)[0].nickname
        : get("nickname").trim() || "ㅇㅇ";
      z.string()
        .trim()
        .min(1)
        .max(20)
        .regex(/^[\p{L}\p{N} _-]+$/u)
        .parse(name);
      await t`select pg_advisory_xact_lock(hashtext(${actor}))`;
      if (
        (
          await t`select 1 from comments where created>now()-interval '10 minutes' and actor=${actor} and regexp_replace(body,'[[:space:]]','','g')=${body.replace(/\s/g, "")}`
        ).length
      )
        throw Error("반복");
      await t`insert into comments(article,parent,author,nickname,secret,actor,body,spoiler,suspect) values(${article},${parent},${uid},${name},${uid ? null : await hashPassword(password)},${actor},${body},${spoiler},${suspect})`;
      return;
    }
    const [c] =
      await t`select author,secret,state from comments where id=${id} and article=${article} and state<>'삭제' for update`;
    if (!c || (c.state !== "공개" && op !== "삭제")) throw Error("비공개");
    if (!login) {
      await t`insert into comment_votes(comment,actor,kind) values(${id},${actor},${op}) on conflict do nothing`;
      return;
    }
    if (
      !(await authorizes(
        c as { author: string | null; secret: string | null },
        uid,
        password,
      ))
    )
      throw Error("권한");
    if (op === "삭제") await t`update comments set ${erase} where id=${id}`;
    else
      await t`update comments set body=${body},spoiler=${spoiler},suspect=${suspect},edited=now() where id=${id}`;
  });
}
