// Domestic spellings verified against Korean editions. Do not invent a translated title.
export const editions = new Map([
  ["黙示録の四騎士", ["묵시록의 4기사", "스즈키 나카바"]],
  ["真夜中ハートチューン", ["한밤중 하트튠", "이가라시 마사쿠니"]],
  ["ゼロとヒャク", ["제로와 햐쿠", "에도 쇼이치로"]],
  ["カッコウの許嫁", ["뻐꾸기 커플", "요시하라 미키"]],
  ["ガチアクタ", ["GACHIAKUTA", "우라나 케이 · 晏童秀吉"]],
  ["灰仭巫覡", ["회인무격", "오 그레이트"]],
  ["彼女、お借りします", ["여친, 빌리겠습니다", "미야지마 레이지"]],
  ["ブルーロック", ["블루록", "카네시로 무네유키 · 노무라 유스케"]],
  [
    "黒岩メダカに私の可愛いが通じない",
    ["쿠로이와 메다카에게 내 귀여움이 통하지 않아", "쿠제 란"],
  ],
  [
    "シャングリラ・フロンティア",
    ["샹그릴라 프론티어", "카타리나 · 후지 료스케"],
  ],
  ["ゆめねこねくと", ["유메네커넥트", "사와다 코우"]],
  ["ドリーム☆ジャンボ☆ガール", ["드림☆점보☆걸", "히로유키"]],
  ["さむわんへるつ", ["썸원 헤르츠", "야마노 에이"]],
  ["僕とロボコ", ["나와 로보코", "미야자키 슈헤이"]],
  ["鵺の陰陽師", ["누에의 음양사", "가와에 고타"]],
  ["悪祓士のキヨシくん", ["엑소시스트 키요시", "우스이 쇼이치"]],
  ["SAKAMOTO DAYS", ["사카모토 데이즈", "스즈키 유우토"]],
]);

import type { Article } from "./model";
export function releaseTitle(title: string) {
  return title.replace(
    /^『([^』]+)』(?= \d+권, 일본에서 \d+월 \d+일 발매 예정$)/,
    (original, work) =>
      editions.has(work) ? "『" + editions.get(work)![0] + "』" : original,
  );
}
// Keep the source snapshot unchanged, including the Japanese edition and its date.
export function readerEdition(data: Article): Article {
  if (
    data.category !== "뉴스" ||
    !data.blocks?.some((b) => b.text?.includes("자동으로 등록한 일본판 소식"))
  )
    return data;
  const title = releaseTitle(data.title);
  if (title === data.title) return data;
  const original = data.title.match(/^『([^』]+)』/)![1];
  const [name, author] = editions.get(original)!;
  return {
    ...data,
    title,
    blocks: data.blocks.map((b) => ({
      ...b,
      text: b.text
        .replace("『" + original + "』", "『" + name + "』(" + original + ")")
        .replace(/^작가  [^\n]+/, "작가  " + author),
    })),
  };
}
