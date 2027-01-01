import { releaseTitle } from "./editions";
export const markets = {
  all: "전체",
  jp: "일본 발매 예정",
  kr: "한국 발매 예정",
} as const;
export type ReleaseMarket = keyof typeof markets;
export function marketFor(article: {
  category: string;
  title: string;
  releaseMarket?: string | null;
}): ReleaseMarket {
  if (article.category !== "뉴스") return "all";
  if (
    article.releaseMarket === "jp" ||
    article.releaseMarket === "kr" ||
    article.releaseMarket === "all"
  )
    return article.releaseMarket;
  const headline = article.title.replace(/『[^』]+』/g, "");
  if (!/(발매|출간|출시)\s*예정/.test(headline)) return "all";
  const jp = /일본|일판/.test(headline);
  const kr = /한국|국내|정발/.test(headline);
  return jp === kr ? "all" : jp ? "jp" : "kr";
}

export type Note = { name: string; text: string; url: string };
const jump = (name: string, slug: string, text: string): Note => ({
  name,
  text,
  url: "https://www.shonenjump.com/j/rensai/_list/" + slug + "/",
});
const pocket = (name: string, path: string, text: string): Note => ({
  name,
  text,
  url: "https://pocket.shonenmagazine.com/title/" + path,
});
const notes: Note[] = [
  pocket(
    "アイドラトリィ",
    "02901/episode/420905",
    "응원하던 아이돌 그룹이 해체되자 고등학생 준나는 낙담한다. 좋아하는 멤버가 100인 오디션에 도전한다는 소식을 들은 준나는 그를 우승시키려고 자신도 참가 신청을 한다.",
  ),
  pocket(
    "よわよわ先生",
    "01992/episode/361797",
    "새 학기 담임은 기분을 거스르면 저주를 내린다는 소문이 도는 히와무라 선생님이다. 그런데 방과 후 아비쿠라가 우연히 마주친 선생님의 모습은 반 친구들이 겁내던 모습과 딴판이다.",
  ),
  pocket(
    "묵시록의 4기사",
    "01320/episode/316984",
    "세상과 동떨어진 ‘신의 손가락’에서 할아버지와 단둘이 살아가는 퍼시벌. 낯선 기사가 찾아와 두 사람의 평온한 일상을 깨뜨리자 퍼시벌은 긴 모험길에 오른다.",
  ),
  pocket(
    "한밤중 하트튠",
    "02253/episode/384915",
    "야마부키가 아는 라디오 진행자 ‘아폴로’의 단서는 목소리 하나뿐이다. 잠 못 들던 밤마다 자신을 위로해 준 그 사람을 찾아, 야마부키는 고등학교 방송부의 문을 두드린다.",
  ),
  pocket(
    "魔法使いの夜 ＷＩＴＣＨ ＯＮ ＴＨＥ ＨＯＬＹ ＮＩＧＨＴ",
    "03401/episode/446786",
    "1980년대 후반, 언덕 위 저택에는 마녀 두 사람이 산다. 도시로 내려온 소년 시즈키 소주로가 아오자키 아오코와 쿠온지 아리스를 만나면서 세 사람의 일상이 얽힌다.",
  ),
  pocket(
    "千仙戦記",
    "03243/episode/439618",
    "작은 나라가 정복당하고 한 소년이 포로로 잡힌다. 백성들을 정복자의 손에서 구해 내기 위해 소년은 인간의 힘을 뛰어넘는 ‘선인’이 되기로 한다.",
  ),
  pocket(
    "제로와 햐쿠",
    "02988/episode/427505",
    "키도 힘도 부족한 고교 농구 선수 레이의 무기는 정확한 양손 슛이다. 남자 농구에서는 통하지 않는다는 말에 자신감을 잃어 갈 무렵, 미국에서 길거리 농구를 익힌 전학생 햐쿠를 만난다.",
  ),
  pocket(
    "スルガメテオ",
    "02753/episode/409337",
    "배팅 센터에는 누구도 쳐 내지 못한 시속 160km의 직구가 있다. 공을 던지는 건 기계가 아니라 수줍음 많은 열다섯 살 소년이다. 그 소년과 작은 야구부의 열정 넘치는 주장이 만난다.",
  ),
  pocket(
    "뻐꾸기 커플",
    "01061/episode/304265",
    "약혼자를 만나러 가던 에리카가 우연히 마주친 나기에게 남자 친구 행세를 부탁한다. 두 사람은 아기 때 서로 뒤바뀐 사이이자 양가가 정한 결혼 상대다.",
  ),
  pocket(
    "GACHIAKUTA",
    "01672/episode/337756",
    "범죄자의 후손이라는 이유로 차별받는 빈민가에서 양아버지와 살아가는 소년 루도. 저지르지도 않은 죄를 뒤집어쓴 루도는 빈민가 사람들조차 두려워하는 ‘나락’으로 떨어진다.",
  ),
  pocket(
    "회인무격",
    "02556/episode/397163",
    "재앙 ‘밤’이 찾아오면 소년들은 신의 힘을 빌리기 위해 춤을 춘다. 일본 시골 마을에 사는 소년 진이 ‘밤’ 때문에 고향을 잃은 영국 군인 가오와 만나며 이야기가 시작된다.",
  ),
  pocket(
    "青のミブロー新選組編ー",
    "01529/episode/329427",
    "1863년 교토. 가족을 아끼는 소년 니오는 마을 사람들이 꺼리는 낭사 집단의 히지카타 도시조와 오키타 소지를 만난다. 훗날 신선조가 되는 이들을 소년의 눈으로 그린 시대극이다.",
  ),

  {
    name: "여친, 빌리겠습니다",
    url: "https://shonenmagazine.com/special_page/kanokari/",
    text: "실연한 대학생 카즈야는 렌털 애인 서비스를 통해 치즈루를 만난다. 가족들 앞에서 진짜 연인인 척한 두 사람은 데이트가 끝난 뒤에도 거짓말을 이어 가야 한다.",
  },
  {
    name: "쿠로이와 메다카에게 내 귀여움이 통하지 않아",
    url: "https://shonenmagazine.com/special_page/monaxmedaka/",
    text: "어딜 가나 주목받는 모나에게 유독 무심한 전학생 메다카. 어떻게든 그의 눈길을 끌어 보려던 모나가 도리어 메다카를 의식하게 되는 학원 로맨틱 코미디다.",
  },
  {
    name: "블루록",
    url: "https://shonenmagazine.com/special_page/bluelock/",
    text: "일본 축구를 월드컵 우승으로 이끌 공격수 한 명을 뽑기 위해 고교생 공격수 300명이 모인다. 이사기 요이치는 오늘 함께 골을 만들어 낸 동료와 내일은 살아남기 위해 맞서야 한다.",
  },
  {
    name: "샹그릴라 프론티어",
    url: "https://shonenmagazine.com/special_page/shanfro/",
    text: "버그투성이 게임만 골라 깨던 게이머가 이번에는 완성도 높기로 소문난 가상현실 게임에 접속한다. 엉성한 게임에서 익힌 별난 공략법이 새 세계에서도 통할까?",
  },
  {
    name: "ズレた解釈のぼくら",
    url: "https://pocket.shonenmagazine.com/title/03245/episode/441037",
    text: "엄격한 풍기위원장 메구리에게는 남몰래 열중하는 러브 코미디가 있다. 같은 작품을 좋아하는 전학생을 만난 날, 반가움도 잠시 두 사람은 작품 해석을 두고 맞붙는다.",
  },
  {
    name: "드림☆점보☆걸",
    url: "https://pocket.shonenmagazine.com/title/02758/episode/418285",
    text: "미래가 불안해 도쿄대 입시를 준비하던 고등학생 앞에 친구가 산 복권이 7억 엔에 당첨됐다는 소식이 날아든다. 돈 걱정이 사라지자 이번에는 공부가 손에 잡히지 않는다.",
  },
  {
    name: "유메네커넥트",
    url: "https://pocket.shonenmagazine.com/title/02631/episode/402635",
    text: "고등학교 입학 첫 주를 앓아누워 친구 사귈 때를 놓친 주인공은 혼자가 편한 독서광 행세를 한다. 친구가 필요하다는 그 앞에 나타난 건 우주에서 영업하러 온 외계인 나노다.",
  },

  jump(
    "나와 로보코",
    "roboko",
    "집집마다 메이드 로봇을 두는 시대. 초등학생 본드가 손꼽아 기다리던 로봇은 상상과 딴판인 로보코다. 주인보다 앞서 나가는 로보코가 일으키는 소동을 그린 개그 만화다.",
  ),
  jump(
    "누에의 음양사",
    "nueno",
    "어릴 때부터 남들 눈에 보이지 않는 존재를 보던 소년이 고등학교의 숨겨진 방을 발견한다. 그곳에서 게임을 좋아하는 요괴 누에를 만나며 시작되는 학원 퇴마극이다.",
  ),
  jump(
    "엑소시스트 키요시",
    "exorcistkiyoshi",
    "소중한 사람들을 지키고 싶었던 키요시는 열여섯에 최강의 퇴마사가 됐다. 악마를 상대하는 데는 거침없는 그에게도 남에게 털어놓지 못하는 비밀이 있다.",
  ),
  jump(
    "썸원 헤르츠",
    "someone",
    "심야 라디오를 즐겨 듣는 미메이는 같은 반 친구 쿠라게가 방송에 재치 있는 사연을 보내는 단골 청취자라는 걸 알게 된다. 자신도 웃겨 보고 싶은 미메이가 사연 쓰기에 뛰어드는 청춘 코미디다.",
  ),
  jump(
    "HAL FORMULA",
    "halformula",
    "사고에 대한 두려움 때문에 제 기량을 발휘하지 못하던 레이서가 팀에서 방출 통보를 받는다. 마지막 경기에 나선 그를 다시 달리게 하는 건 동생의 응원이다.",
  ),
  jump(
    "ウラのレポート",
    "uranoreport",
    "평범한 고등학생처럼 보이는 모모타로의 진짜 직업은 나라를 지키는 비밀 요원이다. 새 임무는 같은 반 친구이자 오니의 후손인 우라를 감시하는 일이다.",
  ),
  jump(
    "グレイキースの魔界語訳録",
    "glaykeith",
    "마계와 교류를 시작한 지 반세기, 도쿄는 마법이 일상이 된 도시로 바뀌었다. 서로 다른 세계에서 온 사람들 사이에 마계어 번역가 그레이키스가 있다.",
  ),
  jump(
    "カノンマスター",
    "cannonmaster",
    "전쟁이 남긴 거대 병기가 마을을 위협하는 모래의 땅. 병기를 쓰러뜨리는 영웅으로 이름난 바라트는 사실 자신보다 훨씬 강한 제자 우루 덕에 명성을 얻었다.",
  ),
  jump(
    "사카모토 데이즈",
    "sakamoto",
    "전설적인 킬러 사카모토 타로는 사랑에 빠져 은퇴한 뒤 가족과 함께 동네 상점을 꾸린다. 옛 동료와 적들이 찾아오면서 가게와 가족을 지키는 일이 새 임무가 된다.",
  ),
];
export function workNotes(article: {
  workNote?: Note | null;
  title: string;
  category: string;
  releaseMarket?: string | null;
}) {
  if (marketFor(article) === "all") return [];
  if (article.workNote && /^https:\/\//.test(article.workNote.url))
    return [article.workNote];
  const title = releaseTitle(article.title);
  return notes.filter((n) => title.includes("『" + n.name + "』"));
}
