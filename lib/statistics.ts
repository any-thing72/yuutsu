import { z } from "zod";
const triggers = {
  "척도 방향": /척도|점수|\d점(?:이|에)|높을수록|낮을수록/,
  "계수 부호": /회귀|계수|상관|[βγ]|[br]\s*=/i,
  "변수 역할": /변수|매개|조절효과|회귀|간접효과/,
  "직접·간접·총효과": /매개|(?:직접|간접|총)\s*효과/,
  "상호작용과 조건부 효과": /상호작용|조건부|조절\s*효과/,
  "유의성과 효과 크기": /유의|효과|p\s*[<=>]/i,
  "신뢰구간과 불확실성": /신뢰\s*구간|CI\b|효과|유의/i,
  "전체와 하위집단": /하위|집단|군별|그룹/,
  "상관과 인과": /상관|관련|연관|인과|영향|매개|횡단/,
  "탐색과 확증": /탐색|사전\s*등록|확증|사후\s*분석/,
  "발매와 연재 정보": /정발|연재일|발매일|발행 부수|휴재/
};
export const items = Object.keys(triggers) as (keyof typeof triggers)[];
export const auditSchema = z.array(
  z.object({
    item: z.enum(items),
    verdict: z.enum(["확인", "해당 없음", "오류", "근거 부족"]),
    finding: z.string(),
    passages: z.array(z.string()),
  }),
);
const strength = z.enum(["높음", "낮음"]);
export const contrasts = z.array(
  z.object({
    sentence: z.string(),
    scale: z.string(),
    scalePassage: z.string(),
    resultPassage: z.string(),
    highScoreMeans: strength,
    largerAtScore: strength,
    describedAt: strength,
  }),
);
export const kind = z.enum(["관찰", "해석", "한계", "질문", "예시", "소제목"]);
export function numbers(s: string) {
  return (
    s
      .replaceAll("−", "-")
      .replace(/(\d)[–~](?=\d)/g, "$1 ")
      .replace(/(\d),(?=\d{3}\b)/g, "$1")
      .replace(/\b[A-Za-z]+-?\d+\b/g, "")
      .match(/[+-]?(?:\d*\.\d+|\d+)(?:\s*[%‰])?/g) ?? []
  ).map((x) => String(parseFloat(x)) + (x.match(/[%‰]/)?.[0] ?? ""));
}
type Passage = { id: string; quote: string; location: string };
export function auditArticle(
  raw: {
    checks?: unknown;
    contrasts?: unknown;
    claims: {
      sentence: string;
      quote: string;
      kind?: string;
      supported: boolean;
    }[];
  },
  sentences: Record<string, string>,
  evidence: Map<string, Passage>,
) {
  const problems: string[] = [];
  const parsed = auditSchema.safeParse(raw.checks);
  const checks = (parsed.success ? parsed.data : []).map((row) => ({
    ...row,
    passages: row.passages.map((p) => evidence.get(p)),
  }));
  const body = Object.values(sentences).join("\n");
  for (const item of items) {
    const rows = checks.filter((c) => c.item === item),
      row = rows[0];
    if (
      rows.length !== 1 ||
      !row.finding.trim() ||
      !(row.verdict === "해당 없음"
        ? !triggers[item].test(body)
        : row.verdict === "확인" &&
          row.passages.length &&
          row.passages.every(Boolean))
    )
      problems.push(item + " 검증 필요 " + (row?.finding ?? ""));
  }
  const parsedContrasts = contrasts.safeParse(raw.contrasts ?? []);
  const comparisons = parsedContrasts.success ? parsedContrasts.data : [];
  if (!parsedContrasts.success) problems.push("조건별 효과 검증 형식 오류");
  for (const row of comparisons) {
    const expected =
      row.largerAtScore === "높음"
        ? row.highScoreMeans
        : row.highScoreMeans === "높음"
          ? "낮음"
          : "높음";
    if (
      !sentences[row.sentence] ||
      !row.scale.trim() ||
      expected !== row.describedAt ||
      !evidence.has(row.scalePassage) ||
      !evidence.has(row.resultPassage) ||
      evidence.get(row.scalePassage)?.id !==
        evidence.get(row.resultPassage)?.id ||
      !raw.claims.some(
        (c) => c.sentence === row.sentence && c.quote === row.resultPassage,
      )
    ) {
      problems.push(
        row.sentence + " " + row.scale + " 척도 방향과 조건별 효과 재확인",
      );
    }
  }
  for (const [id, line] of Object.entries(sentences)) {
    if (
      /간접\s*효과|매개\s*효과/.test(line) &&
      /높을수록|낮을수록|점수[가이]? (?:높|낮)/.test(line) &&
      !comparisons.some((row) => row.sentence === id)
    )
      problems.push(id + " 조건별 척도 대조 누락");
    const claims = raw.claims.filter((c) => c.sentence === id);
    const quotes = claims
      .map((c) => evidence.get(c.quote)?.quote ?? "")
      .join("\n");
    if (
      !claims.length ||
      claims.some(
        (c) =>
          !c.supported ||
          !kind.safeParse(c.kind).success ||
          !evidence.has(c.quote),
      )
    )
      problems.push(id + " 근거 미확인 " + line);
    const available = new Set(numbers(quotes));
    const missing = numbers(line).filter((x) => !available.has(x));
    if (missing.length)
      problems.push(
        id + " 원문과 수치 또는 부호 불일치 " + missing.join(", ") + " " + line,
      );
    if (
      /유의하지 않.{0,16}효과가? 없(?:다|었다|다고)/.test(line) &&
      !/단정할 수 없|뜻은 아니/.test(line)
    )
      problems.push(id + " 비유의를 효과 부재로 단정");
  }
  return {
    checks,
    problems,
    contrasts: comparisons.map((row) => ({
      ...row,
      scalePassage: evidence.get(row.scalePassage),
      resultPassage: evidence.get(row.resultPassage),
    })),
  };
}
