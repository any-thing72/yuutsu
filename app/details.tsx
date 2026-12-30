const labels: Record<string, string> = {
  edition:"권장 기사 형식",
  checks: "통계 검증",
  contrasts: "척도와 조건별 효과",
  scale: "개념",
  scalePassage: "척도 정의",
  resultPassage: "조건별 결과",
  highScoreMeans: "고득점에서의 실제 개념 수준",
  largerAtScore: "효과가 더 큰 조건의 점수",
  describedAt: "기사에서 설명한 개념 수준",
  item: "항목",
  kind: "주장 유형",
  verdict: "판정",
  finding: "검토 내용",
  passages: "근거 구절",
  rechecked: "자동 수정 후 재검증",
  observation: "관찰 결과",
  meaning: "발견의 의미",
  unknown: "확인할 수 없는 점",
  statistics: "통계와 척도",
  searchConsole: "Google 검색 유입",
  comparison: "기존 기사 비교",
  closest: "가장 유사한 기사",
  archive: "비교한 기사",
  overlap: "겹치는 내용",
  newFinding: "새롭게 알 수 있는 점",
  repeatsCore: "핵심 결과 중복",
  selected: "선정한 연구",
  contribution: "답에 보태는 근거",
  focused: "모든 문단이 질문과 관련됨",
  answersTitle: "결말에서 제목의 질문에 답함",
  diagnosis: "편집이 필요한 이유",
  revision: "수정안",
  usable: "재평가 가능",
  supports: "뒷받침하는 내용",
  passage: "근거 구절",
  opening: "도입 제안",
  takeaway: "결말 제안",
  limitation: "해석의 한계",
  reason: "판단 근거",
  sentence: "주장",
  location: "근거 위치",
  quote: "원문",
  supported: "근거 확인",
  pass: "통과",
  sensitive: "전문가 검토 필요",
  help: "위기·도움 안내",
  readability: "가독성",
  claims: "주요 주장",
  issues: "문제",
  evidence: "근거",
  suggestion: "수정 제안",
  value: "독자 가치",
  knowledge: "핵심 지식",
  difference: "차별점",
  search: "추가 검색",
  ratings: "항목별 평가",
  total: "총점",
  accepted: "선정",
  duplicate: "중복",
  external: "외부 검증",
  fatal: "중대한 오류",
  ids: "관련 자료",
  heading: "항목",
  text: "내용",
  id: "자료 ID",
};
export function Details({ value }: { value: unknown }): React.ReactNode {
  if (Array.isArray(value))
    return value.map((v, i) => (
      <div className="my-3" key={i}>
        <Details value={v} />
      </div>
    ));
  if (value && typeof value === "object")
    return Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => (
        <div key={k}>
          <b>{labels[k] || k} </b>
          <Details value={v} />
        </div>
      ));
  return typeof value === "boolean"
    ? value
      ? "예"
      : "아니요"
    : String(value ?? "");
}
