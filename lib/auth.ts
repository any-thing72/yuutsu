import { cookies } from "next/headers";
import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { local } from "./db";
const env = process.env;
export function storage() {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY)
    throw Error("Supabase Storage 서버 키가 없습니다.");
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).storage.from("research");
}
const auth = () =>
  createClient(env.SUPABASE_URL!, env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).auth;
function sign(value: string) {
  return createHmac("sha256", env.SESSION_SECRET!).update(value).digest("hex");
}
const equal = (a: string, b: string) =>
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));
export async function identify() {
  const token = (await cookies()).get("editor")?.value;
  if (!token) return null;
  if (local) {
    const [expires, sig] = token.split(".");
    return env.SESSION_SECRET &&
      Number(expires) > Date.now() &&
      equal(sign(expires), sig || "")
      ? "local"
      : null;
  }
  if (!env.ADMIN_USER_ID) return null;
  const { data } = await auth().getUser(token);
  return data.user?.id === env.ADMIN_USER_ID ? data.user.id : null;
}
export async function login(email: string, password: string) {
  let token = "";
  if (local && env.LOCAL_PASSWORD && env.SESSION_SECRET) {
    if (!equal(sign(password), sign(env.LOCAL_PASSWORD)))
      throw Error("로그인 정보를 확인하세요.");
    const expires = String(Date.now() + 3600000);
    token = expires + "." + sign(expires);
  } else {
    if (
      !env.ADMIN_USER_ID ||
      !env.SUPABASE_URL ||
      !env.SUPABASE_PUBLISHABLE_KEY
    )
      throw Error("Supabase 인증 설정이 필요합니다.");
    const { data } = await auth().signInWithPassword({ email, password });
    if (data.user?.id !== env.ADMIN_USER_ID || !data.session)
      throw Error("로그인 정보를 확인하세요.");
    token = data.session.access_token;
  }
  (await cookies()).set("editor", token, {
    httpOnly: true,
    sameSite: "strict",
    secure: !local,
    path: "/",
    maxAge: 3600,
  });
}
