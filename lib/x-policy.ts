import twitter from "twitter-text";
import type { Tx } from "./db";
export const types = ["공감형", "질문형", "전문지식형"] as const;
const normalize = (s: string) =>
  s
    .replace(/https?:\/\/\S+/g, "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
export const voiceExamples=["페이지를 넘기기 직전의 작은 칸. 그 안에서 시간은 얼마나 흐를까?","대사가 끊긴 뒤에야 배경이 눈에 들어온다.","같은 크기의 칸 세 개로 만드는 박자."]
const examples=voiceExamples
export function similar(a: string, b: string) {
  const x = normalize(a),
    y = normalize(b);
  if (!x || !y) return false;
  if (
    x === y ||
    (Math.min(x.length, y.length) >= 16 && (x.includes(y) || y.includes(x)))
  )
    return true;
  const grams = (s: string) =>
    new Set(
      Array.from({ length: Math.max(0, s.length - 2) }, (_, i) =>
        s.slice(i, i + 3),
      ),
    );
  const l = grams(x),
    r = grams(y);
  return (2 * [...l].filter((g) => r.has(g)).length) / (l.size + r.size) > 0.58;
}
export function review(body: string, ai = false) {
  if (!normalize(body) || !twitter.parseTweet(body).valid)
    throw Error("X 게시물 길이와 본문을 확인하세요.");
  if (
    /불법스캔|무단번역|반드시사야|구매하|구독하|힘내세요|충격적인|소름\s*돋/.test(
      body.replace(/\s+/g, ""),
    )
  )
    throw Error("권리 침해·단정 또는 홍보 표현을 수정하세요.");
  if (ai && /(^|\s)(나는|내가|나의|저는|제가|제\s|내\s)/.test(body))
    throw Error("운영자의 개인 경험처럼 서술할 수 없습니다.");
  if (examples.some((e) => similar(e, body)))
    throw Error("기획 예시와 유사합니다.");
}
export const needsFact = (s: string) =>
  /\d+명|\d+배|\d+점|\d+분의|\d+[.,]\d+|%|퍼센트|통계|논문|보고서|연구|실험|단행본|정발|발매|연재|출판사|수상|완결|휴재|애니화|증명|밝혀|에 따르면|높인다|줄인다|유발/.test(
    s,
  );
export async function uniqueX(
  t: Tx,
  body: string,
  id?: string,
  article?: string,
) {
  await t`select pg_advisory_xact_lock(24996)`;
  const existing =
    await t`select body from x_posts where id is distinct from ${id || null} and state not in ('반려','재검토')
union all select jsonb_array_elements_text(p.posts) from channel_posts p where channel='x' and article_id is distinct from ${article || null}`;
  if (existing.some((r) => similar(r.body, body)))
    throw Error("기존 X 원고와 유사합니다. 다른 장면과 관찰을 선택하세요.");
}
