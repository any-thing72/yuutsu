import { readFileSync } from "node:fs";
import { sql, json, local } from "../lib/db";
import { save } from "../lib/editor";
if (!local && !process.argv.includes("--import-draft"))
  throw Error("원격 가져오기 옵션 필요");
const sources = JSON.parse(readFileSync("editorial/sources.json", "utf8"));
const [intro, ...entries] = readFileSync("editorial/measurement.md", "utf8")
  .trim()
  .split(/^## /m);
const [title, subtitle] = intro.slice(2).split("\n\n");
try {
  await sql.begin(async (t) => {
    await t`select pg_advisory_xact_lock(92001)`;
    const id = "b4ef7609-1ff4-4ae0-9476-08a1cdbb6531";
    if (
      (
        await t`select id from editorial_collections where id=${id} or title=${title}`
      ).length
    )
      return;
    await t`insert into editorial_collections(id,title,intro,kind,paid,notes) values(${id},${title},${subtitle},'특집',true,'문항과 척도, 가설 검정, 표본 설계를 같은 정신건강 사례에 연결한 방법론 해설. 가상 사례는 실측 결과가 아니다. 출처별 문맥과 이용 조건을 다시 검토할 것.')`;
    for (const s of Object.values<any>(sources)) {
      const [ref] =
        await t`insert into sources(title,metadata) values(${s.title},${json({ sourceUrl: s.url, editorial: true })}::text::jsonb) returning id`;
      s.id = ref.id;
      await t`insert into source_documents(source_id,access,sections,rights) values(${s.id},'일부 본문 확보',${json([{ heading: s.location, text: s.extract }])}::text::jsonb,'출처 대조용 짧은 발췌 · 원문 재배포 금지')`;
    }
    for (const [i, e] of entries.entries()) {
      const [name, ...paragraphs] = e.trim().split("\n\n");
      const refs = paragraphs
        .pop()!
        .split(" | ")
        .slice(1)
        .map((k) => ({ id: sources[k].id, location: sources[k].location }));
      const context = await save(
        t,
        {
          title: name,
          category: i > 5 ? "사회와 정신건강" : "심리학",
          blocks: paragraphs.map((text) => ({ type: "문단", text })),
          refs,
        },
        undefined,
        undefined,
        undefined,
        "작성 중",
      );
      await t`insert into content_access_policies(article,paid,preview) values(${context.article},true,1)`;
      await t`insert into collection_articles values(${id},${context.article},${i + 1})`;
    }
    const [p] =
      await t`insert into products(name,kind,scope) values(${title},'특집','수록 기사 8편의 웹 열람') returning id`;
    await t`insert into product_contents select ${p.id},article from collection_articles where collection=${id}`;
  });
} finally {
  await sql.end();
}
