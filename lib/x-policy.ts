import twitter from "twitter-text";
import type { Tx } from "./db";
export const types = ["공감형", "질문형", "전문지식형"] as const;
const normalize = (s: string) =>
  s
    .replace(/https?:\/\/\S+/g, "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
export const voiceExamples = [
  "약속 취소돼서 아쉽다고 했는데 진짜 아쉽긴 함. 근데 씻으러 안 가도 돼서 너무 좋음.",
  "뭐가 먹고 싶냐는 질문보다 뭐는 먹기 싫냐고 물어보는 쪽이 대답하기 훨씬 쉽다.",
  "집에 가고 싶은 게 아니라 집에 가서 아무것도 안 해도 되는 시간까지 한 번에 가고 싶을 때가 있음.",
];
const examples = [
  ...voiceExamples,
  "사람을 만나고 싶은 마음과 사람을 만날 에너지가 전혀 없는 상태는 동시에 존재할 수 있다.",
  "취미를 만들고 싶은데 좋아하는 게 뭔지 모르겠고, 좋아하는 게 뭔지 알아보려면 일단 무언가를 해야 한다. 그게 제일 어렵다.",
  "누군가와 대화하고 싶은데 막상 무슨 이야기를 나누고 싶은지는 모르겠는 상태.",
  "재미있는 일이 없는 것과 재미를 느끼기 어려운 것은 겉으로 보면 꽤 비슷하다.",
  "하루가 빨리 끝났으면 좋겠는데 내일이 특별히 기다려지는 것도 아닌 날이 있다.",
  "막상 좋아하는 음식을 먹으면 맛있는데 먹으러 갈 생각은 별로 안 든다. 즐거움을 느끼는 것과 기대하는 것은 같은 능력일까?",
  "우울증 검사에서 똑같은 점수를 받은 두 사람은 비슷한 상태인 걸까?",
  "의욕이 생겨야 움직이는 걸까, 움직이다 보면 의욕이 생기는 걸까?",
];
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
    /자살|자해|죽고\s*싶|살아갈\s*이유|살\s*이유|죽어|죽는|쓸모없|쓰레기같|살가치|희망이?없|답이없|못난사람|너만있으면|평생외롭|평생혼자|가치가?\s*없|한심한|영원히|평생\s*이|절대.*못|살아야|너밖에|없으면.*못\s*살|우울.*아름답|병의\s*증거|우울증(이다|입니다|이야)|구매하|구독하|힘내세요|충격적인|소름\s*돋/.test(
      body.replace(/\s+/g, ""),
    )
  )
    throw Error("위기·자기비하·단정 또는 홍보 표현을 수정하세요.");
  if (ai && /(^|\s)(나는|내가|나의|저는|제가|제\s|내\s)/.test(body))
    throw Error("운영자의 개인 경험처럼 서술할 수 없습니다.");
  if (examples.some((e) => similar(e, body)))
    throw Error("기획 예시와 유사합니다.");
}
export const needsFact = (s: string) =>
  /\d+명|\d+배|\d+점|\d+분의|\d+[.,]\d+|%|퍼센트|통계|논문|보고서|연구|실험|환자|진단|치료|처방|약물|항우울|우울증|장애|발병|위험이|위험을|재발|완치|복용|부작용|질환|환자의|임상|유병|위험도|호르몬|도파민|세로토닌|뇌[가의는에]|신경|증상|효과|원인|상관관계|의학|증명|밝혀|에 따르면|높인다|줄인다|유발/.test(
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
