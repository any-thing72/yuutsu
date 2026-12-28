import type { Block } from "./model";

// Present parallel observations in place, using the terms and observations in the approved text.
// Only use labels already present in the same paragraph.
export function comparison(text: string): Block[] | undefined {
  if (text.includes("|")) return;
  const sentences = text.split(/(?<=[.!?])\s+/u);
  for (let i = 0; i < sentences.length; i++) {
    const line = sentences[i];
    const pair = line.match(
      /^([A-Za-z][\w-]*)에서는 ([^,]+빈도)를, ([A-Za-z][\w-]*)에서는 ([^,]+정도)를 가져왔다[.]$/u,
    );
    const next = sentences[i + 1];
    let rows: string[], count: number;
    if (pair && pair[1] !== pair[3]) {
      rows = [
        "설문|선택한 문항이 묻는 것",
        pair[1] + "|" + pair[2],
        pair[3] + "|" + pair[4],
      ];
      count = 1;
    } else if (
      next?.startsWith("반면 ") &&
      line.includes("단어 수") &&
      line.includes("말한 시간") &&
      next.includes("억양의 변화") &&
      text.includes("말의 양") &&
      line.includes("무쾌감 점수") &&
      line.includes("면담")
    ) {
      rows = [
        "면담 지표|무쾌감 점수와의 관계",
        "말의 양|" + line,
        "억양의 변화|" + next,
      ];
      count = 2;
    } else continue;
    const result: Block[] = [];
    if (i) result.push({ type: "문단", text: sentences.slice(0, i).join(" ") });
    result.push({ type: "비교", text: rows.join("\n") });
    if (i + count < sentences.length)
      result.push({ type: "문단", text: sentences.slice(i + count).join(" ") });
    return result;
  }
}

// Only one inferred comparison per article. Preserve block indices for reading history.
export function comparisonIndex(blocks: Block[]) {
  if (
    blocks.some(
      (b) => !["문단", "소제목", "정의", "인용", "참고문헌"].includes(b.type),
    )
  )
    return -1;
  return blocks.findIndex((b) => b.type === "문단" && comparison(b.text));
}
