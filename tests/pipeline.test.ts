import {items,auditArticle} from "../lib/statistics";
const checks=items.map(item=>({item,verdict:"해당 없음",finding:"수치 없는 예시",passages:[]}));
const titleClaim={sentence:"T",quote:"P1",kind:"질문",supported:true};
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { sql, json } from "../lib/db";
import { acquire, collect, extract, remember } from "../lib/research";
import { score, step, verify, reserve, recoverInterrupted } from "../lib/pipeline";
import { command, save, enqueue, reconcile, rerun } from "../lib/editor";
import { dispatch, tick } from "../lib/dispatch";
import { defaults } from "../lib/model";
import { zipSync, strToU8 } from "fflate";
delete process.env.SEARCH_ENDPOINT;
assert.match(process.env.DATABASE_URL!, /55432\/test_\d+$/);
after(async () => {
  await sql.end();
});
const testRecords = [1, 2].map((i) => ({
  title: "TEST " + i,
  doi: "10.0000/test" + i,
  pmid: String(i),
  pmcid: "PMC" + i,
  isOpenAccess: "Y",
  license: "cc by",
}));
const xml =
  '<article><license xlink:href="https://creativecommons.org/licenses/by/4.0/"/><body><sec><title>Results</title><p>Evidence fixture</p></sec></body></article>';
let remoteX = "123";
let ai: unknown,
  x = 403,
  ok = true;
global.fetch = async (url, init) => {
  const u = String(url);
  if (
    u.includes("amazonaws.com") ||
    u.includes("efetch.fcgi") ||
    u.includes("metadataPrefix=pmc")
  )
    return new Response(null, { status: 404 });
  if (u.includes("api.crossref.org")) return Response.json({message:{items:testRecords.map(r=>({DOI:r.doi,title:[r.title]}))}})
  if (u.includes("eutils"))
    return ok
      ? Response.json({ esearchresult: { idlist: ["1", "2"] } })
      : new Response("", { status: 503 });
  if (u.includes("fullTextXML"))
    return new Response(
      xml
        .replace(
          "<article>",
          "<article><front><article-meta><article-id pub-id-type='pmc'>" +
            u.match(/PMC(\d+)/)?.[1] +
            "</article-id><permissions>",
        )
        .replace("<body>", "</permissions></article-meta></front><body>"),
    );
  if (u.includes("ebi.ac.uk"))
    return Response.json({ resultList: { result: testRecords } });
  if (u.includes("api.x.com"))
    return Response.json({ data: { id: remoteX } }, { status: x });
  if (u.includes("openai.com"))
    return Response.json({
      object: "response",
      status: "completed",
      output: [
        {
          type: "message",
          content: [
            { type: "output_text", text: ai === null ? "bad" : json(ai) },
          ],
        },
      ],
      model:"gpt-4.1-mini-snapshot",
      usage: { input_tokens: 50, input_tokens_details:{cached_tokens:15},output_tokens: 20,total_tokens:70 },
    });
  throw Error("Unexpected network");
};
const comparison = {closest:"A1",overlap:"같은 연구, 다른 측정",newFinding:"별도의 측정 결과",repeatsCore:false};
const ratings = {
  comparison,
  ratings: [1, 1, 1, 1, 1],
  fatal: false,
  duplicate: false,
  reason: "test",
};
async function advance(output?: unknown) {
  ai = output;
  assert.ok(await step());
  const [job] =
    await sql`select * from pipeline_jobs order by created desc limit 1`;
  assert.notEqual(job.status, "실패", job.error);
  return job.context;
}
test("collection failure", async () => {
  ok = false;
  await assert.rejects(collect("test", 2), /503/);
  ok = true;
});
test("identifier deduplication, inaccessible full text", async () => {
  const id = await remember({ title: "restricted", doi: "10.0/TEST" });
  assert.equal(await remember({ title: "restricted", doi: "10.0/test" }), id);
  assert.equal((await acquire(id))?.access, "원문 접근 불가");
});
test("EPUB and XML", async () => {
  assert.match(
    (
      await extract(
        zipSync({ "1.xhtml": strToU8("<body><p>Hello</p></body>") }),
        "epub",
      )
    )[0].text,
    /Hello/,
  );
  assert.equal((await extract(strToU8(xml), "xml"))[0].heading, "Results");
});
test("evidence gate", () => {
  assert.equal(
    score({ ...ratings, ratings: [1, 0.5, 1, 1, 1] }, defaults).accepted,
    false,
  );
  assert.equal(score({ ...ratings, fatal: true }, defaults).accepted, false);
});
test("RLS denies editorial reads", async () => {
  await assert.rejects(
    sql.begin(async (t) => {
      await t`set local role anon`;
      await t`select * from articles`;
    }),
    /permission denied/,
  );
});
test("research to reviewed release and independent X approval", async () => {
  await sql`update settings set data='{"enabled":true}'`;
  await enqueue(0, 8, {});
  const { ids } = await advance();
  assert.equal(ids.length,2)
  await sql`update sources set metadata=metadata||'{"reviewed":true}' where id in ${sql(ids)}`
  await sql`update source_documents set access='일부 본문 확보',sections='[{"heading":"Results","text":"Evidence fixture"}]' where source_id in ${sql(ids)}`
  await advance();
  await advance({
    ids,
    question: "Test?",
    search: "test",
    value: "test",
    knowledge: "test",
    difference: "test",
  });
  await advance(ratings);
  await advance({ analysis: "test", limitations: "test", sufficient: true, selected: ids.map((id:string)=>({id,contribution:"answer"})) });
  const article = {
    title: "Test",
    category: "산업",
    blocks: [{ type: "문단" as const, text: "Test." }],
    refs: ids.map((id: string) => ({ id, location: "Results" })),
  };
  await advance({...article,comparison});
  const retried = await advance({
    review: "test",
    article: {
      ...article,
      blocks: [{ type: "문단", text: "Test 3000~3500Hz." }],
    },
  });
  assert.equal(retried.numberRetry, true);
  assert.equal(retried.version, 1);
  assert.equal(
    (await sql`select version from articles where id=${retried.article}`)[0]
      .version,
    1,
  );
  const restored = await advance({ review: "test", edits: [{target:"B0",text:"Test 999명."}] });
  assert.equal(restored.version, 2);
  assert.equal(restored.numberRetry, undefined);
  let { article: id, version: v } = await advance({
    reason: "different measures",
    visual: {type:"비교",after:1,sources:ids,rows:[{label:"빈도",detail:"얼마나 자주"},{label:"정도",detail:"얼마나 많이"}]},
  });
  const fact = {
    comparison,
    checks,
    focused: true,
    answersTitle: true,
    pass: true,
    sensitive: false,
    help: false,
    readability: "test",
    reason: "test",
    claims: [
      {
        sentence: "Test.",
        id: ids[0],
        location: "Results",
        quote: "Evidence fixture",
        supported: true,
      },
    ],
    issues: [],
  };
  assert.equal(verify(fact, [], article).pass, false);
  const missingEvidence = verify({
    ...fact,
    issues: [{sentence:"S1",reason:"원문에 없음",evidence:" ",suggestion:"삭제"}],
  }, [], article);
  assert.equal(missingEvidence.pass, false);
  assert.equal(missingEvidence.issues[0].evidence, "근거 미제시");
  // A pass covering only the prose cannot approve an unsupported visual.
  const repair = await advance({ ...fact, claims: ids.map((_:string,i:number)=>({sentence:"S1",quote:"P"+(i+1),supported:true})) });
  assert.match(repair.feedback,/행별 출처/);
  assert.equal(repair.factRepair, true);
  assert.equal(repair.version, v);
  await assert.rejects(command(id, v, "approve", "tester"));
  const corrected = await advance({ review: "rechecked", article });
  assert.equal(corrected.article, id);
  assert.equal(corrected.version, v + 1);
  v = corrected.version;
  await assert.rejects(command(id, v, "approve", "tester"));
  await advance({
    ...fact,
    claims: [titleClaim,...ids.map((_: string, i: number) => ({
      kind:"관찰",
      sentence: "S1",
      quote: "P" + (i + 1),
      supported: true,
    }))],
  });
  const args = { id, version: String(v) };
  await run({ ...args, op: "naverAI" });
  await advance({ preview: "Te", description: "테스트" });
  const [n] = await sql`select * from channel_posts where channel='naver'`;
  assert.deepEqual(n.posts.blocks, article.blocks);
  const fields = { ...args, revision: n.revision };
  await assert.rejects(
    run({
      ...fields,
      op: "naverSave",
      preview: "not in text",
      description: "test",
    }),
  );
  const record = {
    ...fields,
    op: "naverRecord",
    url: "https://contents.premium.naver.com/test/channel/contents/12345",
    posted: "2025-01-01T09:00",
    confirmed: "on",
  };
  await assert.rejects(run(record));
  await run({ ...fields, op: "naverApprove" });
  await assert.rejects(run({ ...record, url: "https://example.com" }));
  await assert.rejects(run({ ...record, confirmed: "" }));
  await run({ ...fields, op: "naverPlan", failure: "test" });
  assert.equal((await sql`select * from confirmed_naver`).length, 0);
  await run(record);
  await assert.rejects(run(record));
  assert.equal((await sql`select * from confirmed_naver`).length, 1);
  assert.equal((await sql`select * from published`).length, 0);
  await command(id, v, "approve", "tester");
  await command(id, v, "publish", "tester");
  await assert.rejects(command(id, v, "publish", "tester"));
  assert.equal(
    (
      await sql.begin(async (t) => {
        await t`set local role anon`;
        return await t`select * from published`;
      })
    ).length,
    1,
  );
  await command(id, v, "xgen", "tester");
  await advance({
    posts: ["Test. " + process.env.SITE_URL + "/article/" + id],
  });
  await assert.rejects(command(id, v, "publish", "tester", "", "", "x"));
  await command(id, v, "approve", "tester", "", "", "x");
  await command(id, v, "publish", "tester", "", "", "x");
  await tick(true);
  assert.match(
    (await sql`select error from publication_jobs where channel='x'`)[0].error,
    /403/,
  );
  x = 503;
  await command(id, v, "publish", "tester", "", "", "x");
  await dispatch();
  const [ambiguous] =
    await sql`select id from publication_jobs where status='확인 필요'`;
  await assert.rejects(command(id, v, "publish", "tester", "", "", "x"));
  await reconcile(ambiguous.id, "");
  x = 201;
  await command(id, v, "publish", "tester", "", "", "x");
  await dispatch();
  await assert.rejects(command(id, v, "publish", "tester", "", "", "x"));
  await sql.begin(async (t) => {
    await save(t, { ...article, title: "Revised" }, id, v);
  });
  assert.equal((await sql`select * from published`).length, 0);
  assert.equal(
    (await sql`select * from editorial_approvals where revoked is null`).length,
    0,
  );
  await assert.rejects(command(id, v, "approve", "tester"));
  assert.equal((await sql`select * from confirmed_naver`).length, 0);
  await command(id, v + 1, "verify", "tester");
  await advance({ ...fact, claims: [] });
  await assert.rejects(command(id, v + 1, "approve", "tester"));
});
test("resubmission, scheduled publication and source changes", async () => {
  const [r] =
    await sql`select * from agent_runs where stage=8 order by created desc limit 1`;
  const { article: id, version: v } = r.input.context;
  const refs =
    await sql`select source_id from article_citations where article_id=${id} order by position`;
  const source = refs[0];
  await rerun(r.id);
  await advance({
    comparison,
    checks,
    focused: true,
    answersTitle: true,
    pass: true,
    sensitive: false,
    help: false,
    readability: "test",
    reason: "test",
    claims: [titleClaim,...refs.map((ref, i) => ({
      kind:"관찰",
      id: ref.source_id,
      quote: "P" + (i + 1),
      sentence: "S1",
      supported: true,
      location: "Results",
    }))],
    issues: [],
  });
  await command(id, v, "approve", "tester");
  await command(id, v, "publish", "tester", "", "2020-01-01T00:00");
  assert.equal((await sql`select * from published`).length, 0);
  await dispatch();
  assert.equal((await sql`select * from published`).length, 1);
  await remember({ ...testRecords[0], authorString: "Changed" });
  assert.equal((await sql`select * from published`).length, 0);
  assert.equal(
    (await sql`select * from editorial_approvals where revoked is null`).length,
    0,
  );
});
test("budget refuses paid work", async () => {
  const [r] = await sql`select id from agent_runs limit 1`;
  await assert.rejects(reserve(r.id, 1, 0), /비용/);
});
test("invalid AI output persisted", async () => {
  ai = null;
  await enqueue(2, 3, {});
  await step();
  assert.match(
    (await sql`select error from agent_runs order by created desc limit 1`)[0]
      .error,
    /JSON/,
  );
  assert.equal((await sql`select status from pipeline_jobs order by created desc limit 1`)[0].status,"대기");
  await advance({ ids: testRecords.map(r => r.title), question: "bad" });
  await sql`update settings set data='{}'`;
  await assert.rejects(tick(), /편집국/);
});

import { manage, merge } from "../lib/manage";
import { catalog, note, relatedCards } from "../lib/members";
import {
  beginOrder,
  complete,
  settle,
  mockReceipt,
  refund,
  renewDue,
  webhook,
} from "../lib/payments";
const uid = crypto.randomUUID(),
  other = crypto.randomUUID();
const paid = crypto.randomUUID(),
  free = crypto.randomUUID(),
  product = crypto.randomUUID();
const aId = crypto.randomUUID(),
  bId = crypto.randomUUID(),
  feature = crypto.randomUUID();
const run = (data: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [key, value] of Object.entries(data))
    for (const s of [value].flat()) f.append(key, s);
  return manage("tester", f);
};
async function allowed(user: string | null) {
  const rows = await catalog(user);
  return rows.find((r) => r.id === paid)?.data.blocks.length === 2;
}
test("paid projection, anonymous RLS and expert review guard", async () => {
  process.env.PAYMENT_MODE = "mock";
  await sql`insert into profiles(id,email) values(${uid},'one@example.org'),(${other},'two@example.org')`;
  for (const id of [paid, free]) {
    const title = id === paid ? "검증용 심화 기사" : "검증용 무료 기사";
    await sql`insert into articles(id,title,category,status) values(${id},${title},'산업','발행')`;
    const data = {
      id,
      title,
      category: "산업",
      refs: [],
      blocks: [
        { type: "문단", text: "공개 소개" },
        {
          type: "문단",
          text: id === paid ? "secret-content-4829" : "읽기 테스트",
        },
      ],
    };
    if (id === paid) {
      await sql`insert into content_access_policies values(${id},true,1,'전문가 검토')`;
      await assert.rejects(
        sql`insert into published(id,data) values(${id},${json(data)}::text::jsonb)`,
        /전문가/,
      );
      await sql`insert into expert_reviews(article,version,reviewer,details) values(${id},1,'test fixture','mock')`;
    }
    await sql`insert into published(id,data) values(${id},${json(data)}::text::jsonb)`;
  }
  const single=await catalog(null,false,paid);
  assert.equal(single.length,1);
  assert.equal(single[0].data.blocks.length,1);
  assert.equal((await catalog(null,false,crypto.randomUUID())).length,0);
  const cards=await relatedCards(free,"산업");
  assert.equal(cards.find(r=>r.id===paid)?.summary,null);
  assert.ok(!JSON.stringify(cards).includes("secret-content-4829"));
  for (const role of ["anon", "authenticated"]) {
    const rows = await sql.begin(async (t) => {
      await t.unsafe("set local role " + role);
      return await t`select id from published`;
    });
    assert.deepEqual(
      rows.map((r) => r.id),
      [free],
    );
    for (const table of [
      "studio_reports",
      "audience_daily",
      "confirmed_naver",
      "naver_packages",
      "x_settings",
      "x_events",
      "x_posts",
      "exportable_naver",
      "naver_images",
      "channel_posts",
      "bookmarks",
      "reading_history",
      "orders",
      "subscriptions",
      "profiles",
      "payments",
      "article_versions",
      "concepts",
      "editorial_collections",
    ])
      await assert.rejects(
        sql.begin(async (t) => {
          await t.unsafe("set local role " + role);
          await t.unsafe("select * from " + table);
        }),
        /permission denied/,
      );
  }
  assert.equal(await allowed(null), false);
  assert.equal(await allowed(uid), false);
  await note(uid, free, "save");
  await note(uid, free, "read", 1);
  await assert.rejects(note(uid, paid, "read"));
  assert.equal(
    (await sql`select * from reading_history where user_id=${other}`).length,
    0,
  );
});
test("concept reuse, aliases, merge and curated order", async () => {
  const base = {
    name: "표본",
    english: "Sample",
    refs: "test",
    field: "방법론",
    definition: "test",
    article: [paid, free],
    aliases: "표집 대상",
  };
  await run({ ...base, id: aId, op: "concept" });
  assert.equal((await sql`select * from concepts where approved`).length, 0);
  await assert.rejects(
    run({ ...base, id: bId, name: "중복", english: "sample", op: "concept" }),
  );
  await run({
    ...base,
    id: bId,
    name: "모집단",
    english: "Population",
    aliases: "",
    op: "concept",
  });
  await sql.begin((t) => merge(t, bId, aId));
  assert.equal(
    (await sql`select * from article_concepts where concept=${aId}`).length,
    2,
  );
  await run({ ...base, id: aId, op: "conceptApprove" });
  const issue = {
    id: feature,
    title: "테스트 특집",
    kind: "특집",
    paid: "on",
    notes: "test",
    reviewed: "on",
    ["rank-" + free]: "2",
    ["rank-" + paid]: "1",
    concept: aId,
  };
  await run({ ...issue, op: "collection" });
  assert.equal(
    (await sql`select * from editorial_collections where approved`).length,
    0,
  );
  await run({ ...issue, op: "collectionApprove" });
  assert.deepEqual(
    (await sql`select article from collection_articles order by position`).map(
      (r) => r.article,
    ),
    [paid, free],
  );
});
test("PG disabled even with live environment, reports retain missing values", async () => {
  process.env.PAYMENT_MODE = "live";
  assert.equal(billingMode(), "off");
  await assert.rejects(sql`update site_options set sales=true`);
  await assert.rejects(run({ op: "product" }));
  await assert.rejects(beginOrder(uid, product));
  await run({
    op: "report",
    period: "2026-09",
    target: paid,
    units: "0",
    settlement: "1000",
  });
  await run({ op: "report", period: "2026-09", target: paid, units: "4" });
  const rows = await sql`select * from studio_reports`;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].units, 4);
  assert.equal(rows[0].settlement, null);
});
test("concept, weekly and monthly planning stay private with review jobs and monthly limit", async () => {
  await sql`update settings set data='{"enabled":true}'`;
  const [a] = await sql`select * from articles where title='Revised'`;
  await enqueue(10, 10, { article: a.id, kind: "개념" });
  await advance({
    name: "표본",
    english: "Sample",
    definition: "test",
    field: "test",
    refs: "test",
    gaps: "test",
    relation: "test",
    ids: [],
    aliases: [],
  });
  const refs = (await sql`select id from sources where doi like '10.0000/test%'`).map(
    (s) => ({ id: s.id, location: "Results" }),
  );
  const chapter = {
    title: "특집 초안",
    category: "산업",
    blocks: [{ type: "문단", text: "test" }],
    refs,
  };
  for (const kind of ["주간", "월간"]) {
    await enqueue(11, 11, { kind, subject: "테스트" });
    ai = {
      title: kind,
      comparison: "test",
      next: "test",
      intro: "test",
      ids: [free],
      concept_ids: [],
      chapters: [{...chapter,refs:[refs[0]]}, { ...chapter, title: "새 질문",refs:[refs[1]] }],
    };
    await step();
    const [r] =
      await sql`select * from agent_runs order by created desc limit 1`;
    assert.equal(r.status, "완료", r.error);
    assert.equal(
      (await sql`select * from pipeline_jobs where stage=6 and status='대기'`)
        .length,
      2,
    );
    await sql`update pipeline_jobs set status='테스트 종료' where stage=6`;
  }
  assert.equal((await sql`select * from collection_proposals`).length, 3);
  assert.equal((await sql`select * from published`).length, 2);
  await sql`update site_options set monthly=0`;
  await assert.rejects(
    reserve((await sql`select id from agent_runs limit 1`)[0].id, 0.1, 1),
    /월간/,
  );
  await sql`update settings set data='{}'`;
});

import { billingMode } from "../lib/members";
import { renderEdition } from "../lib/edition";
test("Naver HTML escapes text and chart matches supplied data", () => {
  const data = renderEdition({
    title: "A",
    category: "test",
    description: "test",
    paid: true,
    preview: "",
    id: paid,
    refs: [],
    blocks: [
      { type: "문단", text: "<script>bad" },
      { type: "차트", text: "A|23", source: "표 1" },
    ],
  });
  assert.ok(!data.html.includes("<script>"));
  assert.match(data.html, />23</);
});
test("paid Naver exports are independent, X manual results require approval", async () => {
  for (const id of [paid, free]) {
    await sql`insert into fact_checks(article_id,version,result) values(${id},1,'{"pass":true}')`;
    await sql`insert into article_blocks select id,ordinality,block from published cross join lateral jsonb_array_elements(data->'blocks') with ordinality as x(block,ordinality) where id=${id}`;
  }
  await run({ id: paid, version: "1", op: "naverPrepare" });
  const [n] =
    await sql`select * from channel_posts where article_id=${paid} and channel='naver'`;
  assert.equal(n.posts.paid, true);
  assert.equal(n.posts.preview, "공개 소개");
  await run({
    id: paid,
    version: "1",
    op: "naverApprove",
    revision: n.revision,
  });
  assert.equal(await allowed(uid), false);
  assert.equal((await catalog(uid)).find((r) => r.id === paid)?.linked, false);
  const manual = {
    op: "xrecord",
    id: free,
    version: "1",
    urls: "https://x.com/test/status/12345",
    posted: "2025-01-01T10:00",
    confirmed: "on",
  };
  await assert.rejects(run(manual));
  await command(
    free,
    1,
    "xsave",
    "tester",
    "Free " + process.env.SITE_URL + "/article/" + free,
  );
  await command(free, 1, "approve", "tester", "", "", "x");
  await run(manual);
  await assert.rejects(run(manual));
});
import { archive, packageFor, pendingPackages } from "../lib/package";
import { unzipSync, strFromU8 } from "fflate";
import sharp from "sharp";
import { writeFile } from "node:fs/promises";
test("approved Korean packages preserve text, split visuals, cache, batch, refresh and forbid stale files", async () => {
  const [ref] = await sql`select id from sources limit 1`;
  const body = "원문 그대로 12.50%와 25.00%를 비교합니다.";
  const table = [
    "항목|첫 집단|다음 집단",
    ...Array.from(
      { length: 19 },
      (_, i) => "측정 항목 " + i + "|긴 한글 설명과 단위 12.50%|25.00%",
    ),
  ].join("\n");
  const article = {
    title: "발행 패키지 한글 검증",
    cover: "/print-1.webp",
    category: "산업",
    refs: [{ id: ref.id, location: "표 1과 결과 문단" }],
    blocks: [
      { type: "소제목", text: "측정 기준" },
      { type: "문단", text: body },
      {
        type: "차트",
        text: "첫 집단 (%)|12.50\n다음 집단 (%)|25.00",
        source: "출처 · 검증 자료 표 1",
      },
      { type: "그림 설명", text: "두 집단의 차이" },
      { type: "표", text: table, source: "검증 자료 표 2" },
      { type: "이미지", text: "/print-1.webp" },
      { type: "과정도", text: "관찰\n측정\n분석" },
      { type: "인터랙티브", text: "결과|25.00%|추가 정보" },
    ],
  };
  const { article: id } = await sql.begin((t) => save(t, article));
  async function approve(version: string) {
    await sql`update articles set status='검토 대기' where id=${id}`;
    await sql`insert into fact_checks(article_id,version,result) values(${id},${Number(version)},'{"pass":true}')`;
    await run({ id, version, op: "naverPrepare" });
    const [n] =
      await sql`select revision from channel_posts where article_id=${id} and channel='naver'`;
    await run({ id, version, op: "naverApprove", revision: n.revision });
    return n.revision;
  }
  const revision = await approve("1");
  const [before] = await sql`select count(*) n from agent_runs`;
  const [m, m2] = await Promise.all([packageFor(id), packageFor(id)]);
  assert.ok(m);
  assert.deepEqual(m, m2);
  const files = unzipSync((await archive([{ id }]))!);
  assert.equal(
    strFromU8(files["본문.txt"]),
    "측정 기준\n\n" + body + "\n\n두 집단의 차이",
  );
  assert.match(strFromU8(files["참고문헌.txt"]), /표 1과 결과 문단/);
  assert.ok(!files["미리보기.txt"]);
  assert.ok(files["대표이미지.png"]);
  assert.match(strFromU8(files["발행안내.txt"]), /추가 정보/);
  assert.ok(m.images.filter((i) => i.index === 4).length >= 4);
  assert.deepEqual(
    m.images.slice(1).map((i) => i.name),
    m.images
      .slice(1)
      .map((_, j) => "본문이미지/" + String(j + 1).padStart(2, "0") + ".png"),
  );
  for (const i of m.images) {
    const png = files[i.name];
    assert.equal((await sharp(png).metadata()).format, "png");
    if (i.index === 2 || i.index === 4) {
      assert.equal((await sharp(png).metadata()).width, 1080);
      if (i.page === 0)
        await writeFile(
          ".local/check-" + i.index + ".png",
          await sharp(png).resize(360).png().toBuffer(),
        );
    }
  }
  const { data, info } = await sharp(files["본문이미지/01.png"])
    .raw()
    .toBuffer({ resolveWithObject: true });
  const lengths = new Set<number>();
  for (let y = 0; y < info.height; y++) {
    let count = 0;
    for (let x = 0; x < info.width; x++) {
      const off = (y * info.width + x) * info.channels;
      if (data[off] === 35 && data[off + 1] === 99 && data[off + 2] === 72)
        count++;
    }
    if (count) lengths.add(count);
  }
  assert.ok(lengths.has(492) && lengths.has(984));
  const [images] = await sql`select count(*) n from naver_images`;
  assert.equal(Number(images.n), m.images.length - 1);
  await pendingPackages();
  const batch = unzipSync((await archive([{ id }, { id: paid }], true))!);
  assert.equal(strFromU8(batch[paid + "-v1/미리보기.txt"]), "공개 소개");
  assert.equal(strFromU8(batch[id + "-v1/제목.txt"]), article.title);
  await sql.begin((t) => save(t, { ...article, title: "수정본" }, id, 1));
  assert.equal(await packageFor(id), null);
  await approve("2");
  assert.equal(await packageFor(id, revision), null);
  const next = await packageFor(id);
  assert.equal(next?.version, 2);
  assert.equal(next?.texts["제목.txt"], "수정본");
  assert.deepEqual(next?.images, m.images);
  assert.equal((await sql`select count(*) n from naver_images`)[0].n, images.n);
  assert.equal((await sql`select count(*) n from agent_runs`)[0].n, before.n);
});
import { autoBrief, editX, xPlan } from "../lib/x";
import { dispatchNote } from "../lib/dispatch";
const doX = (op: string, fields: Record<string, string> = {}) => {
  const f = new FormData();
  f.set("op", op);
  for (const [key, value] of Object.entries(fields)) f.set(key, value);
  return editX("editor", f);
};
const checked = { original: "yes", safe: "yes", verified: "yes" };
const noteBody =
  "약속이 취소됐다는 연락에 안도하고, 준비해 둔 이야기가 떠올라 조금 아쉽다.";
test("X independent safety, duplication, ratio, approval, ambiguous delivery and metrics", async () => {
  const [cfg] = await sql`select * from x_settings`;
  assert.deepEqual(
    [cfg.empathy, cfg.question, cfg.knowledge, cfg.automatic],
    [50, 30, 20, false],
  );
  await assert.rejects(
    doX("config", {
      empathy: "60",
      question: "30",
      knowledge: "20",
      hours: "6",
    }),
  );
  const args = { kind: "공감형", body: noteBody };
  for (const body of [
    "올해 정발 확정",
    "반드시 사야 하는 책",
    "연구에 따르면 13%다.",
    "https://example.org 같이 읽어요.",
    "대사가 끊긴 뒤에야 배경이 눈에 들어온다.",
  ])
    await assert.rejects(doX("save", { ...args, body }));
  const [before] = await sql`select count(*) n from pipeline_jobs`;
  const id = await doX("save", args);
  assert.equal(
    (await sql`select count(*) n from pipeline_jobs`)[0].n,
    before.n,
  );
  await assert.rejects(doX("save", { ...args, body: noteBody + " 정말." }));
  const ref = { id, revision: "1" };
  const schedule = { ...ref, due: "2020-03-01T09:00" };
  await assert.rejects(doX("schedule", schedule));
  await assert.rejects(doX("approve", ref));
  await doX("approve", { ...ref, ...checked });
  await assert.rejects(doX("save", { ...args, ...ref }));
  await doX("schedule", schedule);
  x = 503;
  process.env.X_ENABLED = "0";
  await tick(true);
  assert.equal(
    (await sql`select state from x_posts where id=${id}`)[0].state,
    "예약",
  );
  process.env.X_ENABLED = "1";
  await tick(true);
  assert.equal(
    (await sql`select state from x_posts where id=${id}`)[0].state,
    "확인 필요",
  );
  await assert.rejects(doX("schedule", schedule));
  await doX("notPosted", { ...ref, confirmed: "on" });
  await doX("approve", { ...ref, ...checked, revision: "2" });
  await doX("schedule", { ...schedule, revision: "2" });
  x = 403;
  await dispatchNote();
  assert.equal(
    (await sql`select state from x_posts where id=${id}`)[0].state,
    "실패",
  );
  await doX("schedule", { ...schedule, revision: "2" });
  x = 201;
  remoteX = "777";
  assert.deepEqual(
    (await Promise.all([dispatchNote(id), dispatchNote(id)])).sort(),
    [false, true],
  );
  assert.equal(await dispatchNote(), false);
  await doX("metrics", { id, revision: "2", likes: "0", views: "105" });
  const [row] = await sql`select * from x_posts where id=${id}`;
  assert.equal(row.link, null);
  assert.equal(row.metrics.likes, 0);
  assert.equal(row.metrics.clicks, null);
  assert.equal(row.url, "https://x.com/i/status/777");
  await assert.rejects(doX("schedule", { ...schedule, revision: "2" }));
});
test("X one low-cost candidate call, filtering, source-free editing, no automatic posting", async () => {
  await sql`update site_options set monthly=30`;
  await sql`update settings set data='{"enabled":true}'`;
  const config = { empathy: "0", question: "100", knowledge: "0", hours: "12" };
  await doX("config", { ...config, automatic: "on" });
  assert.equal((await sql.begin(xPlan)).next, "질문형");
  await autoBrief();
  await autoBrief();
  assert.equal(
    (await sql`select * from pipeline_jobs where stage=13`).length,
    1,
  );
  await advance({
    choices: [
      "페이지를 넘길 때 장면의 시간은 얼마나 흘렀을까?",
      "말풍선의 모양만 바꿔도 목소리가 다르게 들릴까?",
      noteBody,
      "나는 어제 슬펐을까?",
      "무단 번역본을 찾아볼까?",
    ].map((text) => ({
      text,
      safe: true,
      novel: true,
      claim: false,
      reason: "일상 관찰",
      link: "web",
    })),
  });
  const [r] = await sql`select * from agent_runs where stage=13`;
  assert.equal(r.output.choices.length, 2);
  assert.equal(r.output.choices[0].link, "none");
  const id = await doX("save", {
    kind: "질문형",
    candidate: r.id,
    choice: "1",
    body: r.output.choices[1].text,
  });
  assert.equal(
    (await sql`select state from x_posts where id=${id}`)[0].state,
    "검토 대기",
  );
  await doX("config", {
    empathy: "50",
    question: "30",
    knowledge: "20",
    hours: "24",
  });
});
test("X knowledge requires post-level verification, stale linked approval is revoked", async () => {
  const [doc] =
    await sql`select source_id from source_documents where sections::text like '%Evidence fixture%' limit 1`;
  await sql`insert into article_citations(article_id,position,source_id,location) values(${free},1,${doc.source_id},'Results')`;
  const args = {
    kind: "전문지식형",
    body: "서로 다른 측정 기준을 비교한 연구입니다.",
    source: free,
    link: "web",
  };
  await assert.rejects(doX("save", { ...args, source: paid }));
  const id = await doX("save", args);
  const ref = { id, revision: "1", ...checked };
  await assert.rejects(doX("approve", ref));
  const report = {
    pass: true,
    reason: "ok",
    readability: "ok",
    help: false,
    sensitive: false,
    issues: [],
    claims: [
      {
        sentence: "S1",
        id: doc.source_id,
        quote: "P1",
        location: "Results",
        supported: true,
      },
    ],
  };
  await advance({ ...report, claims: [] });
  await assert.rejects(doX("approve", ref));
  await doX("save", { ...args, id, revision: "1" });
  await advance(report);
  await doX("approve", { ...ref, revision: "2" });
  await doX("schedule", { id, revision: "2", due: "2035-01-01T12:00" });
  await sql
    .begin(async (t) => {
      await t`delete from published where id=${free}`;
      const [post] = await t`select * from x_posts where id=${id}`;
      assert.equal(post.state, "재검토");
      assert.equal(post.approval, null);
      assert.equal(post.due, null);
      throw Error("fixture rollback");
    })
    .catch((e) => {
      if (e.message !== "fixture rollback") throw e;
    });
});
test("X rejects unsupported numbers even if the model passes them, and records a confirmed manual URL once", async () => {
  const [r] =
    await sql`select source_id from article_citations where article_id=${free} limit 1`;
  const body = "응답자의 87%가 선택했다고 보고한 연구다.";
  const id = await doX("save", { kind: "전문지식형", body, source: free });
  await advance({
    pass: true,
    reason: "test",
    readability: "ok",
    sensitive: false,
    help: false,
    issues: [],
    claims: [
      {
        sentence: "S1",
        id: r.source_id,
        quote: "P1",
        location: "Results",
        supported: true,
      },
    ],
  });
  const [post] = await sql`select evidence from x_posts where id=${id}`;
  assert.equal(post.evidence.pass, false);
  assert.match(post.evidence.reason, /수치/);
  await assert.rejects(doX("approve", { id, revision: "1", ...checked }));
  await doX("reject", { id, revision: "1" });
  const manual = await doX("save", {
    kind: "공감형",
    body: "새벽 3시에 잠깐 눈을 떴다가, 답장하지 못한 메시지가 생각났다.",
  });
  const f = {
    id: manual,
    revision: "1",
    confirmed: "yes",
    url: "https://x.com/example/status/123456789",
    posted: "2020-03-01T12:00",
  };
  await assert.rejects(doX("record", f));
  await doX("approve", { ...f, ...checked });
  await doX("record", f);
  await assert.rejects(doX("record", f));
  assert.equal(
    (await sql`select url from x_posts where id=${manual}`)[0].url,
    f.url,
  );
});
test("article-based X drafts with research still require a fresh check after edits", async () => {
  const [src] =
    await sql`select source_id from source_documents where sections::text like '%Evidence fixture%' limit 1`;
  const { article: id } = await sql.begin((t) =>
    save(t, {
      title: "X 검증 원고",
      category: "산업",
      blocks: [{ type: "문단", text: "연구 대상은 누구일까?" }],
      refs: [{ id: src.source_id, location: "Results" }],
    }),
  );
  await sql`update articles set status='검토 대기' where id=${id}`;
  await sql`insert into fact_checks(article_id,version,result) values(${id},1,'{"pass":true}')`;
  const post = "연구 대상은 누구일까?";
  const url = " " + process.env.SITE_URL + "/article/" + id;
  await command(id, 1, "xsave", "editor", post + url);
  await assert.rejects(
    command(id, 1, "approve", "editor", "", "", "x"),
    /팩트체크/,
  );
  await advance({
    pass: true,
    reason: "test",
    readability: "good",
    sensitive: false,
    help: false,
    issues: [],
    claims: [
      {
        sentence: "S1",
        id: src.source_id,
        location: "Results",
        quote: "P1",
        supported: true,
      },
    ],
  });
  await command(id, 1, "approve", "editor", "", "", "x");
  await command(
    id,
    1,
    "xsave",
    "editor",
    "이번 연구는 누구를 조사했을까?" + url,
  );
  await assert.rejects(
    command(id, 1, "approve", "editor", "", "", "x"),
    /팩트체크/,
  );
});

test("X OAuth PKCE, encrypted storage, disabled dispatch and concurrent refresh", async () => {
  const { authorize, connectX, xToken } = await import("../lib/x-oauth");
  const orig = global.fetch,
    env = { ...process.env };
  try {
    Object.assign(process.env, {
      SITE_URL: "https://example.org",
      X_CLIENT_ID: "test",
      X_CLIENT_SECRET: "secret",
      X_ENABLED: "0",
    });
    const a = authorize();
    assert.notEqual(a.state, authorize().state);
    assert.equal(a.url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(
      a.url.searchParams.get("redirect_uri"),
      "https://example.org/api/x/callback",
    );
    let calls = 0;
    global.fetch = async (url, opts) => {
      assert.equal(url, "https://api.x.com/2/oauth2/token");
      const body = opts?.body as URLSearchParams;
      if (!calls) assert.equal(body.get("code_verifier"), a.verifier);
      else assert.equal(body.get("refresh_token"), "refresh-test-1");
      calls++;
      return Response.json({
        access_token: "access-test-" + calls,
        refresh_token: "refresh-test-" + calls,
        expires_in: 7200,
        scope: "tweet.read users.read tweet.write offline.access",
      });
    };
    await connectX("code", a.verifier);
    await assert.rejects(xToken(), /X_ENABLED/);
    process.env.X_ENABLED = "1";
    assert.equal(await xToken(), "access-test-1");
    const [row] =
      await sql`update x_oauth_tokens set expires_at=now() returning ciphertext`;
    assert.doesNotMatch(row.ciphertext, /access-test|refresh-test/);
    assert.deepEqual(await Promise.all([xToken(), xToken()]), [
      "access-test-2",
      "access-test-2",
    ]);
    assert.equal(calls, 2);
  } finally {
    global.fetch = orig;
    process.env = env;
  }
});

test("PMC 404 checks Europe PMC identity, rights and notices before using text", async () => {
  const original = global.fetch;
  try {
    const id = await remember({
      title: "fallback",
      pmcid: "PMC987",
      abstractText: "abstract",
      license: "cc by",
      isOpenAccess: "Y",
    });
    const full = xml
      .replace(
        "<article>",
        "<article><front><article-meta><article-id pub-id-type='pmc'>987</article-id><permissions>",
      )
      .replace("<body>", "</permissions></article-meta></front><body>");
    for (const doc of [
      null,
      full.replace("987", "888"),
      full.replace("by/", "by-nc/"),
      full,
      full.replace("<article>", "<article article-type='retraction'>"),
    ]) {
      global.fetch = async (url) =>
        String(url).includes("efetch.fcgi") || !doc
          ? new Response(null, { status: 404 })
          : new Response(doc);
      await sql`update source_documents set acquired=now()-interval '8 days' where source_id=${id}`;
      const result = await acquire(id);
      assert.equal(result?.access, doc === full ? "전문 확보" : "초록만 확보");
      assert.match(result!.warnings[0], /404/);
    }
  } finally {
    global.fetch = original;
  }
});

test("manual full run keeps processing after a timeout and stops before AI if no body is available", async () => {
  const original = global.fetch;
  const id = async (n: number) =>
    remember({
      title: "network " + n,
      pmcid: "PMC555" + n,
      abstractText: "abstract",
      license: "cc by",
      isOpenAccess: "Y",
    });
  const a = await id(1),
    b = await id(2);
  let attempts = 0;
  try {
    global.fetch = async (url, opts) => {
      if (String(url).endsWith("PMC5551/fullTextXML")) {
        attempts++;
        throw new DOMException("timeout", "TimeoutError");
      }
      return original(url, opts);
    };
    await sql`update pipeline_jobs set status='테스트 종료' where status='대기'`;
    await enqueue(1, 8, { ids: [a] });
    await step();
    await step();
    await step();
    const [failed] =
      await sql`select status,error from pipeline_jobs order by created desc limit 1`;
    assert.equal(attempts, 0); // Legacy medical retrieval must not run in the magazine worker.
    assert.equal(failed.status, "실패");
    assert.match(failed.error, /활용 가능한 본문/);
    await enqueue(1, 1, { ids: [a, b] });
    await advance();
    const [result] =
      await sql`select access from source_documents where source_id=${b}`;
    assert.equal(result, undefined);
  } finally {
    global.fetch = original;
  }
});

test("nested JATS licence, fallback, reuse and archive-based discovery without fresh search", async () => {
  const original = global.fetch;
  const { libraryIds } = await import("../lib/pipeline");
  let downloads = 0;
  try {
    const ids = [];
    for (const pmcid of ["PMC77881", "PMC77882"]) {
      const id = await remember({
        title: "Library " + pmcid,
        pmcid,
        license: "cc by",
        isOpenAccess: "Y",
      });
      ids.push(id);
      global.fetch = async (url) => {
        if (String(url).includes("efetch"))
          return new Response(null, { status: 404 });
        assert.match(String(url), /pmc-oa-opendata/);
        downloads++;
        return new Response(
          `<article><front><article-meta><article-id pub-id-type="pmcid">${pmcid}</article-id><permissions><license><license-p><ext-link xlink:href="https://creativecommons.org/licenses/by/4.0/">CC BY</ext-link></license-p></license></permissions></article-meta></front><body><sec><title>Methods</title><p>Test evidence</p></sec></body></article>`,
        );
      };
      assert.equal((await acquire(id))?.access, "전문 확보");
      assert.equal((await acquire(id))?.cached, true);
    }
    assert.equal(downloads, 2);
    const library = await libraryIds(20);
    assert.ok(ids.every((id) => library.includes(id)));
    await sql`update settings set data='{"enabled":true}'`;
    let external = 0;
    global.fetch = async (url, opts) => {
      if (!String(url).includes("openai.com")) external++;
      return original(url, opts);
    };
    const single = {
      question: "Only one?",
      ids: [ids[0]],
      search: "test",
      knowledge: "k",
      value: "v",
      difference: "d",
    };
    await enqueue(2, 2, { library: true });
    await advance({ ...single, ids: null });
    await advance({ ...single, ids: null });
    assert.equal(
      (
        await sql`select status from pipeline_jobs order by created desc limit 1`
      )[0].status,
      "근거 부족",
    );
    assert.equal(
      (await sql`select 1 from topics where question='Only one?'`).length,
      0,
    );
    await enqueue(2, 4, { library: true });
    assert.deepEqual((await advance(single)).ids, single.ids);
    await advance(ratings);
    await advance({analysis:"A",limitations:"L",sufficient:true,selected:[{id:ids[0],contribution:"direct"}]});
    await enqueue(2,4,{library:true});
    await advance({
      ids,
      question: "Archive?",
      search: "test",
      knowledge: "k",
      value: "v",
      difference: "d",
    });
    await advance(ratings);
    const focused = await advance({ analysis: "A", limitations: "L", sufficient: true,
      selected:[{id:ids[0],contribution:"answers the question"}] });
    assert.deepEqual(focused.ids,[ids[0]]);
    // Rejected scores start a new question, not another rating of the same one.
    await enqueue(2, 8, { library: true });
    const low = { ...ratings, ratings: [0.7, 0.9, 0.6, 0.8, 0.65] };
    await advance({ ...single, ids, question: "Low?" });
    const before = await advance(low);
    assert.equal(before.attempts.length, 0);
    const revision = {
      ...single,
      question: "Sharper?",
      knowledge: "comparison",
      opening: "opening",
      takeaway: "answer",
      limitation: "limits",
      evidence: [
        { passage: "P1", supports: "first" },
        { passage: "P2", supports: "second" },
      ],
    };
    const revised = await advance({ diagnosis: "needs focus", revision });
    assert.equal(revised.editParent, before.topic);
    assert.notEqual(revised.topic, before.topic);
    assert.equal(revised.edits, 1);
    assert.equal(new Set(revised.ids).size, 2);
    const first = await advance(low);
    const [review] =
      await sql`select input->'input' as prompt from agent_runs where stage=3 order by created desc limit 1`;
    assert.equal(review.prompt.topic.evaluation, null);
    assert.equal(review.prompt.topic.question, "Sharper?");
    assert.ok(!JSON.stringify(review.prompt).includes("74.5"));
    assert.equal(first.attempts[0].score, 74.5);
    assert.equal(first.ids, undefined);
    await advance({ ...single, ids, question: "Sharper?" });
    const repeated = await advance(ratings);
    assert.equal(repeated.attempts.length, 2);
    await advance({ ...single, ids, question: "Different?" });
    await advance(ratings);
    await advance({ analysis: "A", limitations: "L", sufficient: false, selected: [] });
    await advance({ ...single, ids, question: "Fourth?" });
    await advance(low);
    const invalid = await advance({
      diagnosis: "unverified source",
      revision: {
        ...revision,
        question: "Invalid?",
        evidence: [
          { passage: "P1", supports: "first" },
          { passage: "P999", supports: "missing" },
        ],
      },
    });
    assert.equal(invalid.attempts.length, 4);
    assert.equal(invalid.edits, 2);
    assert.equal(
      (await sql`select 1 from topics where question='Invalid?'`).length,
      0,
    );
    await advance({ ...single, ids, question: "Fifth?" });
    await advance(low);
    const [last] =
      await sql`select status,context from pipeline_jobs order by created desc limit 1`;
    assert.equal(last.status, "선정 제외");
    assert.equal(last.context.attempts.length, 5);
    assert.equal(last.context.article, undefined);
    assert.equal(external, 0);
  } finally {
    global.fetch = original;
  }
});
test("body extraction includes captions, tables and standalone paragraphs", async () => {
  const body =
    "<body><p>Before</p><sec><title>Study</title><p>Main</p><fig><caption><p>Caption</p></caption></fig><table-wrap><table><tr><td>N</td><td>12</td></tr></table></table-wrap></sec></body>";
  const text = (await extract(strToU8(body), "xml"))
    .map((p) => p.text)
    .join("\n");
  for (const s of ["Before", "Main", "Caption", "N | 12"])
    assert.ok(text.includes(s));
});

test("scheduled collection releases unique queue slot on both success and failure", async () => {
  try {
    for (const success of [false, true]) {
      ok = success;
      await enqueue(0, 1, { draftAfterCollection: true });
      await step();
      if (success) await step();
      else { await step(); await step(); }
      const pending =
        await sql`select stage,until_stage,context from pipeline_jobs where status='대기'`;
      assert.equal(pending.length, 1);
      assert.equal(pending[0].stage, 2);
      assert.equal(pending[0].until_stage, 8);
      assert.equal(pending[0].context.library, true);
      await sql`update pipeline_jobs set status='테스트 종료' where status='대기'`;
    }
  } finally {
    ok = true;
  }
});
test("dispatch accepts a fresh ticket only once and ignores request targets", async () => {
  const { POST } = await import("../app/api/internal/dispatch/route");
  const [a, b] =
    await sql`insert into editorial_private.dispatch_tickets(kind,created_at)
    values('probe',now()),('probe',now()-interval '2 minutes') returning ticket`;
  const use = (ticket: string) =>
    POST(
      new Request("https://example.org/api/internal/dispatch", {
        method: "POST",
        headers: { authorization: "Bearer " + ticket },
        body: '{"kind":"post"}',
      }),
    );
  assert.equal((await use("invalid")).status, 401);
  assert.equal((await use(b.ticket)).status, 401);
  const results = await Promise.all([use(a.ticket), use(a.ticket)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 401]);
  assert.equal((await results.find((r) => r.ok)!.json()).clock, true);
});
test("production X opt-in is scoped and respects explicit disable", async () => {
  const { xEnabled } = await import("../lib/x-oauth");
  const env = {
    ...process.env,
    X_ENABLED: undefined,
    VERCEL_ENV: "production",
    SITE_URL: "https://yuutsu.vercel.app",
    X_CLIENT_ID: "test",
    X_CLIENT_SECRET: "test",
  };
  assert.equal(xEnabled(env), true);
  assert.equal(xEnabled({ ...env, X_ENABLED: "0" }), false);
  assert.equal(xEnabled({ ...env, VERCEL_ENV: "preview" }), false);
  assert.equal(xEnabled({ ...env, SITE_URL: "https://example.org" }), false);
  assert.equal(xEnabled({ ...env, X_CLIENT_SECRET: "" }), false);
});

test("X response requires three choices before filtering", async () => {
  const { outputFormat } = await import("../lib/output-format");
  const schema = outputFormat(13) as any;
  assert.equal(schema.schema.properties.choices.minItems, 3);
  assert.equal(schema.schema.properties.choices.maxItems, 3);
});


test("worker interruption and malformed X responses recover without posting or recycling old choices", async () => {
  await sql`update settings set data='{"enabled":true}'`;
  const [job] = await sql`insert into pipeline_jobs(stage,until_stage,context,status) values(13,13,'{"kind":"공감형","topic":"x:test"}','실행 중') returning id`;
  await recoverInterrupted();
  ai = { choices: [] };
  const failures: number[] = [];
  await step(n=>failures.push(n),job.id);
  const [pending] = await sql`select * from pipeline_jobs where id=${job.id}`;
  assert.equal(pending.status,"대기");
  assert.equal(pending.context.retries[13],2);
  const lines = ["마음 한켠에 남은 낯섦이 자리한다.", "페이지를 넘길 때 장면의 시간은 얼마나 흘렀을까?", "답장을 미루다 보니 이제는 늦은 이유부터 써야 한다.", "모처럼 일찍 퇴근해 놓고 집 앞 벤치에 한참 앉아 있었다."];
  ai = {choices:lines.map(text=>({text,claim:false,safe:true,novel:true,reason:"test",link:"none"}))};
  await step(n=>failures.push(n),job.id);
  const [done] = await sql`select j.status,j.error,r.output from pipeline_jobs j join agent_runs r on j.id=r.job_id where j.id=${job.id} and r.status='완료'`;
  const recorded=await sql`select input->'openai' metric from agent_runs where job_id=${job.id} and input ? 'openai'`;
  assert.equal(recorded.length,2);
  assert.equal(recorded.reduce((n,r)=>n+r.metric.usage.total_tokens,0),140);
  assert.ok(recorded.every(r=>r.metric.model==="gpt-4.1-mini-snapshot"&&r.metric.usage.input_tokens_details.cached_tokens===15));
  const {TokenUsage}=await import("../app/token-usage");
  const {renderToStaticMarkup}=await import("react-dom/server");
  const html=renderToStaticMarkup(await TokenUsage());
  assert.ok(html.includes(job.id)&&html.includes("gpt-4.1-mini-snapshot"));
  assert.doesNotMatch(html,/OPENAI_API_KEY|Evidence fixture/);
  assert.deepEqual(failures,[]);
  assert.equal(done.status,"완료");
  assert.equal(done.error,null);
  assert.deepEqual(done.output.choices.map((c:{text:string})=>c.text),lines.slice(2));
  assert.equal((await sql`select 1 from x_posts where body=${lines[2]}`).length,0);
});

import { insertVisual } from "../lib/pipeline";
test("visuals are optional, placed in the draft once and reject unsupported numbers and sources", () => {
  const draft = {
    title: "순서",
    category: "산업",
    blocks: [
      { type: "문단" as const, text: "설문" },
      { type: "문단" as const, text: "결론" },
    ],
    refs: [{ id: free, location: "Results" }],
  };
  const visual = {
    after: 1,
    type: "과정도",
    sources: [free],
    rows: [
      { label: "설문", detail: "묻기" },
      { label: "응답", detail: "기록" },
    ],
  };
  assert.equal(insertVisual(draft, {reason:"서술만으로 충분함", visual:null}), null);
  const result = insertVisual(draft, { reason: "order", visual });
  assert.equal(draft.blocks.length, 2);
  assert.equal(insertVisual(result!, {reason:"retry", visual}), null);
  const compared = insertVisual(draft, {reason:"두 기준", visual:{...visual,type:"비교"}});
  assert.equal(compared?.blocks[1].type, "비교");
  assert.equal(compared?.blocks[1].source, "참고문헌 1");
  assert.equal(result?.blocks[1].type, "과정도");
  assert.equal(result?.blocks[2].text, "결론");
  assert.throws(
    () =>
      insertVisual(draft, {
        reason: "order",
        visual: { ...visual, sources: [paid] },
      }),
    /출처/,
  );
  visual.rows[0].detail = "효과 85%";
  assert.throws(() => insertVisual(draft, { reason: "order", visual }), /수치/);
});


test("one study can reach review, but a tangential ending returns to editing", async () => {
  await sql`update settings set data='{"enabled":true,"daily":100,"budget":10}'`;
  const {libraryIds}=await import("../lib/pipeline");
  const ids=await libraryIds(2);
  const id=ids[0];
  const {outputFormat}=await import("../lib/output-format");
  const schema=outputFormat(2,{sources:[id],sentences:[],passages:[]}) as any;
  assert.match(JSON.stringify(schema.schema.properties.ids), /"minItems":1/);
  await enqueue(2,8,{library:true});
  const pitch={question:"How was it measured?",knowledge:"method",difference:"design",value:"insight",search:"method",ids:[id]};
  await advance(pitch);
  await advance({...ratings,ratings:[0.7,0.9,0.6,0.8,0.65]});
  const improved = await advance({diagnosis:"focus",revision:{
    ...pitch,question:"What did the measurement capture?",knowledge:"measurement", opening:"opening",
    takeaway:"answer",limitation:"limits",evidence:[{passage:"P1",supports:"method"}]
  }});
  assert.deepEqual(improved.ids,[id]);
  await advance(ratings);
  await advance({analysis:"design",limitations:"sample",sufficient:true,selected:[{id,contribution:"method"}]});
  const article={title:"What did the measurement capture?",category:"산업",blocks:[{type:"문단",text:"Answer."}],refs:[{id,location:"Methods"}]};
  const draft=await advance({...article,comparison});
  const feedback={comparison,pass:true,focused:true,answersTitle:true,issues:[],readability:"ok",reason:"ok",
      sensitive:false,help:false,checks,claims:[titleClaim,{sentence:"S1",quote:"P1",supported:true,kind:"관찰"}]};
  for(const valid of [false,true]){
    await advance({article,review:"focus"});
    if (!valid) await advance({reason:"text alone",visual:null});
    const state=await advance({...feedback,focused:valid,answersTitle:valid});
    if(!valid){
      assert.equal(state.factRepair,true);
      assert.match(state.feedback,/무관한 연구/);
      assert.match(state.feedback,/제목에 직접/);
    }
  }
  const [item]=await sql`select status from articles where id=${draft.article}`;
  assert.equal(item.status,"검토 대기");
  assert.equal((await sql`select 1 from published where id=${draft.article}`).length,0);
});

test("protected editing preserves ranges, instrument names, units and references", async () => {
  const {applyProtectedEdit} = await import("../lib/pipeline");
  const original = {title:"면담",category:"산업",blocks:[
    {type:"문단" as const,text:"18-35세 45명(80% 여성), HRSD-17"},
    {type:"문단" as const,text:"표본(N=45)"},
    {type:"문단" as const,text:"말의 양을 보았다."}
  ],refs:[{id:"6ae744bf-ce42-4a89-93ab-3ff03463e217",location:"Methods"}]};
  const result = applyProtectedEdit(original,{review:"검토",edits:[
    {target:"B0",text:"성인 대상"}, {target:"B1",text:"표본"},
    {target:"B2",text:"말한 시간을 쟀다."},{target:"title",text:"99명"},
    {target:"refs",text:"삭제"}
  ]});
  assert.deepEqual(result.blocks.slice(0,2),original.blocks.slice(0,2));
  assert.equal(result.title,original.title);
  assert.deepEqual(result.refs,original.refs);
  assert.equal(result.blocks[2].text,"말한 시간을 쟀다.");
});

test("an overlapping draft is discarded before save even after a perfect topic score", async () => {
  const {libraryIds}=await import("../lib/pipeline");
  const id=(await libraryIds(2))[0];
  await enqueue(2,8,{library:true});
  const pitch={question:"다른 질문처럼 보이나?",knowledge:"knowledge",difference:"design",value:"insight",search:"method",ids:[id]};
  await advance(pitch);
  const first=await advance({...ratings,comparison:{...comparison,repeatsCore:true}});
  assert.equal(first.attempts.length,1);
  await advance({...pitch,question:"실제로 다른 질문인가?"});
  await advance(ratings);
  await advance({analysis:"method",limitations:"sample",sufficient:true,selected:[{id,contribution:"method"}]});
  const state=await advance({title:"말의 양과 억양",category:"산업",blocks:[{type:"문단",text:"같은 발견"}],refs:[{id,location:"Methods"}],comparison:{...comparison,newFinding:""}});
  assert.equal(state.attempts.length,2);
  assert.equal(state.article,undefined);
  assert.match(state.attempts[1].reason,/중복/);
  const [job]=await sql`select stage,status from pipeline_jobs order by created desc limit 1`;
  assert.equal(job.stage,2);
  assert.equal(job.status,"대기");
});

test("statistical audit requires cited checks, title and signed evidence", () => {
  const evidence = new Map([["P1",{id:"a",location:"Table 2",quote:"Indirect effect = −.25, 95% CI [−.35, −.15]"}]]);
  const sentences={T:"차이가 있었을까?",S1:"간접효과는 -0.25였다."};
  const report={checks:items.map(item=>({item,verdict:"확인",finding:"Table 2 대조",passages:["P1"]})),
    claims:[titleClaim,{sentence:"S1",quote:"P1",supported:true,kind:"관찰"}]};
  assert.deepEqual(auditArticle(report,sentences,evidence).problems,[]);
  assert.match(auditArticle(report,{...sentences,S1:"간접효과는 0.25였다."},evidence).problems.join(),/부호/);
  assert.match(auditArticle({...report,claims:report.claims.slice(1)},sentences,evidence).problems.join(),/T 근거/);
  assert.match(auditArticle({...report,checks},{...sentences,S1:"척도 점수가 높을수록 건강하다."},evidence).problems.join(),/척도 방향/);
  assert.match(auditArticle({...report,checks:report.checks.slice(1)},sentences,evidence).problems.join(),/척도 방향/);
  assert.match(auditArticle(report,{...sentences,S1:"유의하지 않아 효과가 없다."},evidence).problems.join(),/비유의/);
  assert.ok(auditArticle(report,sentences,new Map()).problems.length);
});

test("research plots reject invented statistics and inverted confidence limits",async()=>{
  const {insertVisual}=await import("../lib/pipeline");
  const id=crypto.randomUUID();
  const article={title:"질문",category:"산업",blocks:[{type:"문단" as const,text:"차이가 있었다."}],refs:[{id,location:"Table 1"}]};
  const source=[{id,sections:[{text:"95% CI, −.25 (−.35 to −.15), .12"}]}];
  const visual={type:"막대그래프",after:1,sources:[id],unit:"계수",direction:"높을수록 증가",rows:[
    {label:"가",value:-.25,low:-.35,high:-.15},{label:"나",value:.12,low:null,high:null}]};
  const plan={reason:"집단 비교",visual};
  assert.match(insertVisual(article,plan,source)!.blocks[1].text,/가\|-0.25\|-0.35 ~ -0.15/);
  visual.rows[0].low=-.15;
  assert.equal(insertVisual(article,plan,source),null);
  visual.rows[0].low=-.35;
  visual.rows[1].value=1;
  assert.equal(insertVisual(article,plan,source),null);
});

test("reverse-coded moderator translates score direction into concept direction",()=>{
  const evidence=new Map([
    ["P1",{id:"a",location:"Methods",quote:"Higher scores mean poorer family functioning."}],
    ["P2",{id:"a",location:"Results",quote:"The indirect effect was larger at low scores."}]
  ]);
  const report={checks:items.map(item=>({item,verdict:"확인",finding:"확인",passages:["P1","P2"]})),
   contrasts:[{sentence:"S1",scale:"가족 건강",scalePassage:"P1",resultPassage:"P2",highScoreMeans:"낮음",largerAtScore:"낮음",describedAt:"높음"}],
   claims:[{sentence:"S1",quote:"P2",kind:"관찰",supported:true}]};
  const line={S1:"가족이 건강할수록 간접효과가 컸다."};
  assert.deepEqual(auditArticle(report,line,evidence).problems,[]);
  report.contrasts[0].describedAt="낮음";
  assert.match(auditArticle(report,{S1:"가족이 건강하지 않을수록 간접효과가 컸다."},evidence).problems.join(),/척도 방향/);
});

test("standalone recovery checks other manuscripts and blocks a repeated finding even with valid evidence", async () => {
  const [source] = await sql`select source_id id from source_documents where jsonb_array_length(sections)>0 limit 1`;
  const article = {title:"같은 설명을 새 제목으로", category:"창작",
    blocks:[{type:"문단",text:"같은 결론."}], refs:[{id:source.id,location:"자료"}]};
  const first = await sql.begin(t=>save(t,{...article,title:"이전 원고의 질문"},undefined,undefined,undefined,"검토 대기"));
  const copy = await sql.begin(t=>save(t,article));
  await enqueue(8,8,{...copy,attempts:[]});
  const [job]=await sql`select id from pipeline_jobs where context->>'article'=${copy.article}`;
  ai = {comparison:{...comparison,repeatsCore:true,overlap:"동일한 설명"},pass:true,
    focused:true,answersTitle:true,issues:[],readability:"ok",reason:"ok",sensitive:false,help:false,
    checks,claims:[titleClaim,{sentence:"S1",quote:"P1",supported:true,kind:"관찰"}]};
  assert.ok(await step(undefined,job.id));
  const [checked]=await sql`select a.status,f.result,r.input->'input'->'archive' archive
    from articles a join fact_checks f on f.article_id=a.id join agent_runs r on r.job_id=${job.id} where a.id=${copy.article}`;
  assert.ok(checked.archive.some((x:{title:string})=>x.title==="이전 원고의 질문"));
  assert.ok(!checked.archive.some((x:{title:string})=>x.title===article.title));
  assert.equal(checked.status,"수정 요청");
  assert.equal(checked.result.pass,false);
  assert.match(checked.result.reason,/핵심 발견 중복/);
  await assert.rejects(command(copy.article,1,"approve","editor"));
  await assert.rejects(command(copy.article,2,"rejectDelete","editor"),/최신 버전/);
  await assert.rejects(command(copy.article,1,"reject","editor"),/지원하지 않는/);
  const [before]=await sql`select id,cost from agent_runs where job_id=${job.id}`;
  await command(copy.article,1,"rejectDelete","editor");
  await assert.rejects(command(copy.article,1,"rejectDelete","editor"),/최신 버전/);
  for(const table of ["article_versions","article_blocks","article_citations","article_claims","fact_checks","readability_reviews","editorial_feedback"])
    assert.equal((await sql`select 1 from ${sql(table)} where article_id=${copy.article}`).length,0);
  assert.equal((await sql`select 1 from articles where id=${copy.article}`).length,0);
  assert.equal((await sql`select 1 from sources where id=${source.id}`).length,1);
  const [run]=await sql`select * from agent_runs where id=${before.id}`;
  assert.equal(run.cost,before.cost);
  assert.equal(run.output,null);
  assert.equal(run.input.discarded,true);
  await assert.rejects(rerun(run.id),/삭제된/);
  await sql`insert into published(id,data) values(${first.article},'{}')`;
  await assert.rejects(command(first.article,1,"rejectDelete","editor"),/발행/);
  assert.equal((await sql`select * from published where id=${first.article}`).length,1);
  await sql`delete from published where id=${first.article}`;
  await command(first.article,1,"rejectDelete","editor");
});
