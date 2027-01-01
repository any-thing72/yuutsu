import { sql, json, type Tx } from "./db";
import { release, save, snapshot } from "./editor";
import { confirmSchedule, kodansha, jump, type Lead } from "./manga-feeds";
import { koreaDay } from "./trend-metrics";

// Domestic spellings verified against Korean editions. Do not invent a translated title.
const editions = new Map([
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
export function covered(lead: Lead, text: string, local?: string) {
  if (!lead.release) return false;
  const { work, volume } = lead.release;
  return [work, local, editions.get(work)?.[0]].some((name) => {
    if (!name) return false;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(escaped + "[』」）)\\s]*" + volume + "\\s*권", "iu").test(
      text,
    );
  });
}
export async function alreadyCovered(
  t: Tx | typeof sql,
  lead: Lead,
  local?: string,
) {
  if (!lead.release) return true;
  const [existing] =
    await t`select 1 from sources s join article_citations c on c.source_id=s.id where s.metadata->>'sourceUrl'=${lead.sourceUrl} limit 1`;
  if (existing) return true;
  const titles =
    await t`select v.data from article_versions v where v.data->>'category'='뉴스' and (v.data::text ilike ${"%" + lead.release.work + "%"} or v.data::text ilike ${"%" + (local || editions.get(lead.release.work)?.[0] || lead.release.work) + "%"})`;
  return titles.some(({ data }) =>
    covered(
      lead,
      [data.title, ...data.blocks.map((b: { text: string }) => b.text)].join(
        "\n",
      ),
      local,
    ),
  );
}

export async function publishOfficial(lead: Lead, details: string) {
  const proof = confirmSchedule(lead, details);
  if (!proof || !lead.release) return false;
  const { work, author, volume, date, seriesUrl } = lead.release;
  const magazine = lead.provider === kodansha;
  const publisher = magazine ? "고단샤" : "슈에이샤";
  return sql.begin(async (t) => {
    await t`select pg_advisory_xact_lock(24998)`;
    const [s] =
      await t`select id,metadata from sources where metadata->>'sourceUrl'=${lead.sourceUrl} and metadata->>'provider'=${lead.provider} and metadata->>'intake' in ('공식 일정','취재 후보') and title=${lead.title} for update`;
    if (
      !s ||
      s.metadata.date !== date ||
      (!magazine &&
        (s.metadata.intake !== "공식 일정" ||
          s.metadata.seriesUrl !== seriesUrl ||
          s.metadata.authors !== author)) ||
      (magazine && s.metadata.authors && s.metadata.authors !== author) ||
      s.metadata.flagged ||
      s.metadata.reported ||
      date <= koreaDay()
    )
      return false;
    const [cfg] = await t`select data from settings for share`;
    if (!cfg.data.enabled || cfg.data.autoReleases !== true) return false;
    const [entity] =
      await t`select name from manga_entities where kind='작품' and original=${work} and checked is not null and official is not null and facts->>'한국 정발' in ('정발','발매','예') limit 1`;
    const names = editions.get(work);
    const local = entity?.name || names?.[0];
    if (await alreadyCovered(t, lead, local)) return false;
    if (
      proof.isbn &&
      (
        await t`select 1 from publication_jobs where result->>'isbn'=${proof.isbn}`
      ).length
    )
      return false;
    const [year, month, day] = date.split("-").map(Number);
    const creator = names?.[1] || author;
    const title =
      "『" +
      (local || work) +
      "』 " +
      volume +
      "권, 일본에서 " +
      month +
      "월 " +
      day +
      "일 발매 예정";
    const blocks = [
      {
        type: "문단",
        text:
          (magazine
            ? "고단샤가 『주간 소년 매거진』 신간 일정에 『"
            : "슈에이샤가 『주간 소년 점프』 신간 일정에 『") +
          (local || work) +
          "』" +
          (local && local !== work ? "(" + work + ")" : "") +
          " " +
          volume +
          "권을 올렸다. 일본판 발매 예정일은 " +
          year +
          "년 " +
          month +
          "월 " +
          day +
          "일이다.",
      },
      {
        type: "목록",
        text:
          "작가  " +
          creator +
          "\n출판사  " +
          publisher +
          (proof.isbn ? "\nISBN  " + proof.isbn : ""),
      },
      {
        type: "그림 설명",
        text:
          (magazine
            ? "출판사 공식 신간표에서 권수와 발매일을 확인해"
            : "출판사 공식 일정과 작품별 단행본 목록을 대조해") +
          " 자동으로 등록한 일본판 소식입니다. 한국어판 발매일은 별도입니다.",
      },
    ];
    const refs = [{ id: s.id, location: "일본 신간 발매 일정" }];
    const suffix = proof.isbn ? " · ISBN " + proof.isbn : "";
    if (!magazine) {
      const [book] =
        await t`insert into sources(title,metadata) values(${work + " " + volume + suffix},${t.json({ provider: jump, sourceUrl: seriesUrl + "#:~:text=" + encodeURIComponent(lead.title), authors: author, date, isbn: proof.isbn, bookUrl: proof.bookUrl, intake: "공식 일정", editorial: true })}) returning id`;
      await t`insert into source_documents(source_id,access,sections,rights) values(${book.id},'일부 본문 확보',${t.json([{ heading: "권별 서지", text: lead.title + " · " + date + suffix }])},'공식 서지 사실만 기록')`;
      refs.push({ id: book.id, location: "작품별 단행본 목록" });
    }
    const { article: id } = await save(
      t,
      { title, category: "뉴스", releaseMarket:"jp", blocks, refs },
      undefined,
      undefined,
      undefined,
      "승인",
    );
    const evidence = {
      mode: "official_calendar",
      isbn: proof.isbn,
      date,
      seriesUrl,
      bookUrl: proof.bookUrl,
      calendar: lead.sourceUrl,
    };
    await t`insert into fact_checks(article_id,version,result) values(${id!},1,${t.json({ ...evidence, pass: true, reason: magazine ? "고단샤 공식 신간표에서 발매 예정일·권수 재확인" : "공식 일정과 작품별 발매 예정일·권수 일치" + (proof.isbn ? ", ISBN-13 검증" : "") })})`;
    if (magazine)
      await t`update sources set metadata=metadata||${t.json({ authors: author, seriesUrl })} where id=${s.id}`;
    const snap = await snapshot(t, id!);
    await t`insert into editorial_approvals(article_id,version,channel,actor,snapshot) values(${id!},1,'web','system:official_calendar',${json({ ...snap, reviewMode: evidence.mode })}::jsonb)`;
    await t`insert into publication_jobs(article_id,version,channel,due,status,result) values(${id!},1,'web',now(),'발행',${t.json(evidence)})`;
    await release(t, id!, 1);
    await t`update sources set metadata=metadata||${t.json({ reported: id, isbn: proof.isbn, authors: author, intake: "공식 일정" })} where id=${s.id}`;
    return true;
  });
}
