import { sql, json, type Tx } from "./db";
import { release, save, snapshot } from "./editor";
import { confirmSchedule, kodansha, jump, type Lead } from "./manga-feeds";
import { koreaDay } from "./trend-metrics";

import { editions } from "./editions";
import { marketFor } from "./releases";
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
  return titles.some(
    ({ data }) =>
      marketFor(data) !== (lead.release?.market === "kr" ? "jp" : "kr") &&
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
  const publisher = lead.provider.split(" · ")[0];
  const market = lead.release.market || "jp";
  const korean = market === "kr";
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
      (korean ? date < koreaDay().slice(0, 7) : date <= koreaDay())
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
    const name = "『" + (local || work) + "』";
    const title =
      name +
      " " +
      volume +
      "권, " +
      (korean
        ? month + "월 한국 발매 예정 목록에 포함"
        : "일본에서 " + month + "월 " + day + "일 발매 예정");
    const blocks = [
      {
        type: "문단",
        text: korean
          ? "대원씨아이가 공개한 " +
            year +
            "년 " +
            month +
            "월 발행 예정 목록에 " +
            name +
            " " +
            volume +
            "권이 포함됐다. 목록에는 개별 발매일이 적혀 있지 않다."
          : publisher +
            "의 신간 일정에 따르면 " +
            name +
            (local && local !== work ? "(" + work + ")" : "") +
            " " +
            volume +
            "권은 " +
            year +
            "년 " +
            month +
            "월 " +
            day +
            "일 일본에서 발매될 예정이다.",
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
        text: korean
          ? "대원씨아이의 월별 계획을 기준으로 자동 등록했습니다. 실제 출간은 앞당겨지거나 늦어질 수 있습니다."
          : "출판사 공식 신간표에서 권수와 발매일을 확인해 자동으로 등록한 일본판 소식입니다. 한국어판 발매일은 별도입니다.",
      },
    ];
    const refs = [
      {
        id: s.id,
        location: korean ? "한국 월별 발행 예정 목록" : "일본 신간 발매 일정",
      },
    ];
    const suffix = proof.isbn ? " · ISBN " + proof.isbn : "";
    if (lead.provider === jump) {
      const [book] =
        await t`insert into sources(title,metadata) values(${work + " " + volume + suffix},${t.json({ provider: jump, sourceUrl: seriesUrl + "#:~:text=" + encodeURIComponent(lead.title), authors: author, date, isbn: proof.isbn, bookUrl: proof.bookUrl, intake: "공식 일정", editorial: true })}) returning id`;
      await t`insert into source_documents(source_id,access,sections,rights) values(${book.id},'일부 본문 확보',${t.json([{ heading: "권별 서지", text: lead.title + " · " + date + suffix }])},'공식 서지 사실만 기록')`;
      refs.push({ id: book.id, location: "작품별 단행본 목록" });
    }
    const { article: id } = await save(
      t,
      { title, category: "뉴스", releaseMarket: market, blocks, refs },
      undefined,
      undefined,
      undefined,
      "승인",
    );
    const evidence = {
      mode: "official_calendar",
      market,
      isbn: proof.isbn,
      date,
      seriesUrl,
      bookUrl: proof.bookUrl,
      calendar: lead.sourceUrl,
    };
    await t`insert into fact_checks(article_id,version,result) values(${id!},1,${t.json({ ...evidence, pass: true, reason: korean ? "공식 월간 계획에서 발행 예정 월과 권수 확인" : lead.provider !== jump ? publisher + " 공식 신간표에서 발매 예정일·권수 재확인" : "공식 일정과 작품별 발매 예정일·권수 일치" + (proof.isbn ? ", ISBN-13 검증" : "") })})`;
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
