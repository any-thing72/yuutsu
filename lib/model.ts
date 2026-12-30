import { z } from "zod";
export const kinds = [
  "문단",
  "소제목",
  "정의",
  "이미지",
  "그림 설명",
  "표",
  "목록",
  "인용",
  "비교",
  "차트",
  "과정도",
  "개념도",
  "연구 시각화",
  "인터랙티브",
  "참고문헌",
] as const;
export const block = z
  .object({
    type: z.enum(kinds),
    text: z.string().trim().min(1),
    source: z.string().optional(),
  })
  .refine(
    (b) => b.type !== "이미지" || /^\/print-[0-3]\.webp$/.test(b.text),
    "등록된 삽화만 사용할 수 있습니다",
  )
  .refine(
    (b) =>
      b.type !== "차트" ||
      (b.source?.trim() &&
        b.text.split("\n").every((row) => /^[^|]+\|\d+(?:\.\d+)?$/.test(row))),
    "차트 수치와 출처 확인 필요",
  );
export type Block = z.infer<typeof block>;
export type Article = {
  linked?: boolean;
  minutes?: number;
  locked?: boolean;
  paid?: boolean;
  id: string;
  title: string;
  category: string;
  cover?: string;
  blocks: Block[];
  refs: { title: string; url: string; location?: string }[];
  summary?: string;
};
export const defaults = {
  categories: [
    "뇌과학",
    "정신의학",
    "심리학",
    "사회와 정신건강",
    "회복과 일상",
  ],
  interests:
    "우울증, 역치하 우울증, 무쾌감, 정신적 침체, 무기력, 행동 활성화, 보상 회로, 동기와 의지, 신경가소성, 정신약리학, 인지심리학, 사회적 고립, 외로움, 정신역학, 삶의 의미",
  query: "anhedonia AND depression",
  limit: 20,
  daily: 3,
  publishTimes: ["08:00","13:00","19:00"],
  naverDaily: 0,
  xDaily: 0,
  hours: 24,
  model: "gpt-4.1-mini",
  tokens: 3500,
  budget: 1,
  weights: [30, 30, 20, 10, 10],
  threshold: 80,
  enabled: false,
};
export const stages = [
  "자료 수집",
  "원문 확보",
  "주제 발굴",
  "참신성 검증",
  "심층 연구",
  "집필",
  "가독성 편집",
  "시각화",
  "팩트체크",
  "X 초안",
  "지식 구조 기획",
  "심화 특집 기획",
  "네이버 프리미엄콘텐츠 변환",
  "X 전용 후보",
  "X 문구 팩트체크",
  "주제 품질 편집",
];
export const media = process.env.MEDIA_NAME || "우울 톺아보기";
