import { cookies } from "next/headers";
import { createClient } from "@supabase/supabase-js";
import {
  randomBytes,
  createHash,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { local, sql } from "./db";
import { check } from "./editor";
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const auth = () =>
  createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  ).auth;
export async function member(): Promise<string | null> {
  const key = (await cookies()).get("reader")?.value;
  if (!key) return null;
  if (local)
    return (
      (
        await sql`select user_id from reader_sessions where token=${digest(key)} and expires>now()`
      )[0]?.user_id || null
    );
  const { data } = await auth().getUser(key);
  return data.user?.id || null;
}
export async function account(op: string, email: string, password: string) {
  const jar = await cookies();
  if (op === "logout") {
    const key = jar.get("reader")?.value;
    if (local && key)
      await sql`delete from reader_sessions where token=${digest(key)}`;
    jar.delete("reader");
    return;
  }
  check(
    /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) &&
      password.length >= 10 &&
      password.length <= 256,
    "이메일과 비밀번호를 확인하세요.",
  );
  let token: string;
  if (local) {
    if (op === "join") {
      const salt = randomBytes(16).toString("hex");
      await sql`insert into profiles(email,local_hash) values(${email},${salt + "." + scryptSync(password, salt, 64).toString("hex")})`;
    }
    const [profile] = await sql`select * from profiles where email=${email}`;
    const [salt, value] = profile?.local_hash?.split(".") || ["", ""];
    check(
      value &&
        timingSafeEqual(
          scryptSync(password, salt, 64),
          Buffer.from(value, "hex"),
        ),
      "이메일과 비밀번호를 확인하세요.",
    );
    token = randomBytes(32).toString("hex");
    await sql`insert into reader_sessions values(${digest(token)},${profile.id},now()+interval '1 hour')`;
  } else {
    const client = auth();
    const { data, error } =
      op === "join"
        ? await client.signUp({ email, password })
        : await client.signInWithPassword({ email, password });
    check(!error, "계정 정보를 확인하세요.");
    if (!data.session || !data.user) return "이메일 인증 후 로그인하세요.";
    await sql`insert into profiles(id,email) values(${data.user.id},${email}) on conflict(id) do update set email=excluded.email`;
    token = data.session.access_token;
  }
  jar.set("reader", token, {
    secure: !local,
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 3600,
  });
}
export async function note(uid: string, id: string, op: string, pos = 0) {
  if (!local || !/^reading-[0-4]$/.test(id)) {
    const [row] =
      await sql`select can_read_article(${uid},${id},${billingMode()}) ok from published where id=${id}`;
    check(row && (op !== "read" || row.ok), "열람 권한을 확인하세요.");
  }
  if (op === "read")
    await sql`insert into reading_history(user_id,article,position) values(${uid},${id},${pos}) on conflict(user_id,article) do update set position=excluded.position,visited=now()`;
  if (op === "save")
    await sql`insert into bookmarks(user_id,article) values(${uid},${id}) on conflict do nothing`;
  if (op === "remove")
    await sql`delete from bookmarks where user_id=${uid} and article=${id}`;
}
export const billingPaused = true;
export function billingMode() {
  const mode = process.env.PAYMENT_MODE;
  if (billingPaused) return "off";
  return mode === "mock" && local
    ? "mock"
    : mode === "test" || mode === "live"
      ? mode
      : "off";
}
export async function catalog(uid: string | null, admin = false, id?: string) {
  const only = id ? sql`and p.id=${id}::uuid` : sql``;
  return sql`select p.id,p.paid,n.external_url is not null linked, (select greatest(1,ceil(sum(length(b->>'text'))/460.0)) from jsonb_array_elements(p.data->'blocks') b) minutes,case when not p.paid or ${admin} then p.data
 else jsonb_build_object('id',p.id,'title',p.data->'title','category',p.data->'category','cover',p.data->'cover','locked',true,'refs','[]'::jsonb,'blocks',coalesce((select jsonb_agg(b order by n) from jsonb_array_elements(p.data->'blocks') with ordinality as x(b,n) where n<=coalesce(c.preview,0) and n<jsonb_array_length(p.data->'blocks')),'[]'::jsonb)) end as data from published p left join confirmed_naver n on n.article_id=p.id left join content_access_policies c on c.article=p.id where published_at<=now() ${only} order by published_at desc`;
}

// Card data only. Never send a paid excerpt or a reference through recommendations.
export async function relatedCards(id: string, category: string) {
  return sql`select p.id,p.paid,p.data->>'category' category,p.data->>'title' title,p.data->>'cover' cover,
    case when not p.paid then left(p.data->'blocks'->0->>'text',90) end summary,
    case when not p.paid then (select greatest(1,ceil(sum(length(b->>'text'))/460.0)) from jsonb_array_elements(p.data->'blocks') b) end minutes
    from published p where p.published_at<=now() and p.id<>${id}
    order by (p.data->>'category'=${category}) desc, p.published_at desc limit 3`;
}
