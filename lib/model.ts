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
    (b) => b.type !== "이미지" || /^\/(?:print-[0-3]\.webp|panel-paths\.png)$/.test(b.text),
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
  workNote?:import("./releases").Note|null;
  releaseMarket?: "jp"|"kr"|"all"|null;
  date?:string; count?:number; tags?:string;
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
  categories:["뉴스","비평 이론","창작","산업","작품 발견"],
  interests:"일본 만화, 칸 구성, 서사학, 만화상, 출판 산업",
  query:"Japanese manga",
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
  autoReleases: false,
};
export const stages = [
  "자료 수집",
  "자료 접근 확인",
  "주제 발굴",
  "참신성 검증",
  "심층 연구",
  "집필",
  "가독성 편집",
  "시각화",
  "팩트체크",
  "X 초안",
  "지식 구조 기획",
  "시리즈 기획",
  "네이버 프리미엄콘텐츠 변환",
  "X 전용 후보",
  "X 문구 팩트체크",
  "주제 품질 편집",
];
export const media = "마나자시";
