import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { sql } from "./db";
const scopes = "tweet.read users.read tweet.write offline.access";
function config() {
  const { X_CLIENT_ID: id, X_CLIENT_SECRET: secret } = process.env;
  if (!id || !secret) throw Error("X Client ID와 Secret을 확인하세요.");
  const key = createHash("sha256")
    .update("yuutsu/x/oauth/v1:" + secret)
    .digest();
  return { id, secret, key };
}
export function callback() {
  const origin = new URL(process.env.SITE_URL || "").origin;
  if (!origin.startsWith("https://")) throw Error("SITE_URL HTTPS 설정 필요");
  return origin + "/api/x/callback";
}
export function authorize() {
  const verifier = randomBytes(48).toString("base64url"),
    state = randomBytes(32).toString("base64url");
  const url = new URL("https://x.com/i/oauth2/authorize");
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: config().id,
    redirect_uri: callback(),
    scope: scopes,
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  return { url, state, verifier };
}
function seal(raw: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", config().key, iv);
  const payload = Buffer.concat([cipher.update(raw), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), payload]).toString("base64");
}
function open(raw: string) {
  const buf = Buffer.from(raw, "base64");
  const d = createDecipheriv("aes-256-gcm", config().key, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString(),
  );
}
async function exchange(params: Record<string, string>) {
  const { id, secret } = config();
  const r = await fetch("https://api.x.com/2/oauth2/token", {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization:
        "Basic " + Buffer.from(id + ":" + secret).toString("base64"),
    },
    body: new URLSearchParams(params),
  });
  if (!r.ok)
    throw Error("X 인증 오류 HTTP " + r.status + " · 계정을 다시 연결하세요.");
  const data = await r.json();
  const refresh = data.refresh_token || params.refresh_token;
  if (
    !data.access_token ||
    !refresh ||
    !Number.isFinite(data.expires_in) ||
    data.expires_in <= 60 ||
    !scopes.split(" ").every((s) => data.scope?.split(" ").includes(s))
  )
    throw Error("X 쓰기 및 갱신 권한을 확인하세요.");
  return {
    ciphertext: seal(JSON.stringify({ access: data.access_token, refresh })),
    expires: new Date(Date.now() + data.expires_in * 1000),
    access: String(data.access_token),
  };
}
export async function connectX(code: string, verifier: string) {
  const t = await exchange({
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
    redirect_uri: callback(),
  });
  await sql`insert into x_oauth_tokens(ciphertext,expires_at) values(${t.ciphertext},${t.expires}) on conflict(singleton) do update set ciphertext=excluded.ciphertext,expires_at=excluded.expires_at,connected_at=now()`;
}
// Owner opt-in for the production deployment only. Explicit settings take priority.
export function xEnabled(env: NodeJS.ProcessEnv = process.env) {
  if (env.X_ENABLED !== undefined) return env.X_ENABLED === "1";
  return (
    env.VERCEL_ENV === "production" &&
    env.SITE_URL === "https://yuutsu.vercel.app" &&
    !!env.X_CLIENT_ID &&
    !!env.X_CLIENT_SECRET
  );
}
export async function xToken(): Promise<string> {
  if (!xEnabled()) throw Error("X_ENABLED 설정 필요 · 수동 복사 가능");
  if (
    !process.env.X_CLIENT_ID &&
    !process.env.X_CLIENT_SECRET &&
    process.env.X_USER_TOKEN
  )
    return process.env.X_USER_TOKEN;
  config();
  return sql.begin(async (t) => {
    const [row] = await t`select * from x_oauth_tokens for update`;
    if (!row) throw Error("편집국에서 X 계정을 연결하세요.");
    const creds = open(row.ciphertext);
    if (+row.expires_at > Date.now() + 60000) return String(creds.access);
    const next = await exchange({
      grant_type: "refresh_token",
      refresh_token: creds.refresh,
    });
    await t`update x_oauth_tokens set ciphertext=${next.ciphertext}, expires_at=${next.expires} where singleton`;
    return next.access;
  });
}
