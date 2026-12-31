import { z } from "zod";
import { check, draft, save, enqueue } from "./editor";
import { json, Tx } from "./db";
const text = z.string().trim().min(1);
const ids = z.array(z.uuid());
const concept = z.object({
  name: text,
  english: text,
  aliases: z.array(text),
  field: text,
  definition: text,
  refs: text,
  gaps: text,
  relation: text,
  ids,
});
const edition = z.object({
  title: text,
  intro: text,
  comparison: text,
  next: text,
  ids,
  concept_ids: ids,
  chapters: z.array(draft).min(1).max(5),
});
export async function proposal(
  t: Tx,
  raw: unknown,
  kind: string,
  docs: Record<string, any>[],
  article?: string,
) {
  if (kind === "개념") {
    const p = concept.parse(raw);
    const terms = [p.name, p.english, ...p.aliases].map((s) =>
      s.normalize("NFKC").toLowerCase().replace(/[\s-]/g, ""),
    );
    const [old] =
      await t`select c.name from concepts c join concept_aliases a on c.id=a.concept where a.term in ${t(terms)}`;
    await t`insert into collection_proposals(kind,content) values(${kind},${json({ ...p, ids: [...new Set([article, ...p.ids])], gaps: (old ? "기존 개념과 연결 권장 · " + old.name + " · " : "") + p.gaps })}::text::jsonb)`;
    return;
  }
  const p = edition.parse(raw);
  if (p.ids.length)
    check(
      (await t`select id from published where id in ${t(p.ids)}`).length ===
        p.ids.length,
      "출처에 없는 기존 기사",
    );
  if (p.concept_ids.length)
    check(
      (await t`select id from concepts where id in ${t(p.concept_ids)}`)
        .length === p.concept_ids.length,
      "없는 개념 식별자",
    );
  check(
    p.ids.length + p.chapters.length >= 2 &&
      (kind !== "월간" || p.chapters.length >= 2),
    "특집 구성 부족",
  );
  // Compare research across the issue. Each chapter can focus on one study.
  const studies = new Set(p.chapters.flatMap(chapter => chapter.refs.map(ref => ref.id)));
  if (studies.size < 2 && p.ids.length) {
    const linked = await t`select distinct source_id from article_citations where article_id in ${t(p.ids)}`;
    for (const row of linked) if (row.source_id) studies.add(row.source_id);
  }
  check(studies.size >= 2, "특집 전체에서 비교할 연구가 필요합니다.");
  const allIds = [];
  for (const chapter of p.chapters) {
    check(
      chapter.refs.every((ref) => docs.some((d) => d.id === ref.id && d.sections.length)),
      "특집 근거 부족",
    );
    check(
      !chapter.blocks.some((b) => b.type === "차트" || b.type === "이미지"),
      "특집 시각화 검토 필요",
    );
    const context = await save(
      t,
      chapter,
      undefined,
      undefined,
      undefined,
      "가독성 편집 중",
    );
    await t`insert into content_access_policies(article,paid) values(${context.article},false)`;
    await enqueue(6, 8, context, t);
    allIds.push(context.article);
  }
  await t`insert into collection_proposals(kind,content) values(${kind},${json({ kind, title: p.title, intro: p.intro, paid: false, notes: p.comparison, next: p.next, ids: [...p.ids, ...allIds], concept_ids: p.concept_ids })}::text::jsonb)`;
}
