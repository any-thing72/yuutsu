export const menu = ["뉴스", "1분 만화학", "산업", "작품 발견"];
export const minute = (s: string) => s === "비평 이론" || s === "창작";
export const section = (s: string) => (minute(s) ? "1분 만화학" : s);
const short =
  "본문만 300~500자. 한 개념을 비전공자에게 설명하고 구체적인 만화 사례, 적용과 한계를 보여 준다. 짧고 자연스러운 한국어로 쓴다. 독자가 눈으로 따라갈 동작부터 보여 준다. 번역투와 반복을 뺀다.";
export const writers: Record<string, string> = {
  뉴스: "가장 최근 공식 발표에서 누가 언제 무엇을 발표했는지 먼저 쓴다. 일본과 한국 발매일, 확정과 예정, 휴재와 완결을 구분한다.",
  "비평 이론":
    short +
    " 이론가의 관점과 논쟁을 밝히고 같은 장면의 다른 독해 가능성을 열어 둔다.",
  창작:
    short +
    " 칸 크기, 시점, 대사 등 한 가지 선택을 바꿨을 때 읽는 리듬의 차이를 보여 준다.",
  산업: "발표 기관, 조사 시점과 대상, 단위, 지표 정의를 확인한다. 종이와 전자, 매출과 발행 부수를 구분하고 비교 범위를 명시한다.",
  "작품 발견":
    "국내 서지를 확인하고 정식 한국어판 제목과 작가 표기를 우선한다. 원제는 첫 등장에만 병기한다. 지난 수상 소식은 배경으로 두고 작품 속 구체적인 상황부터 소개한다. 공식 소개만 확인했다면 첫 문장에 이를 밝힌다. 읽은 척 감상을 쓰지 말고 작가와 형식, 정발 상태를 소개한다. 반전은 공개하지 않는다.",
};
export const audit =
  "작품명·작가·출판사·연재지·발매일·정발 여부, 통계 단위, 서지·인용, 이론 정의와 해석, 실제 작품 사례, 스포일러 경고, 저작권, 중복과 가독성을 점검한다. 근거 부족 시 pass=false. 권리 검토가 필요하면 sensitive=true, help=false. focused는 한 주제에 집중하는지, answersTitle은 제목에 답하는지 판단한다.";
export const bodyLength = (blocks: { text: string; type: string }[]) =>
  Array.from(
    blocks
      .filter((b) => !["이미지", "참고문헌", "그림 설명"].includes(b.type))
      .map((b) => b.text.trim())
      .join(""),
  ).length;
