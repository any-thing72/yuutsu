import { test, after } from "node:test";
import assert from "node:assert/strict";
import { sql } from "../lib/db";
import { authorizes, mutate, cleanup } from "../lib/comments";
import { register } from "../lib/sources";
import { libraryIds } from "../lib/pipeline";
import { minute, writers } from "../lib/magazine";
assert.match(process.env.DATABASE_URL!, /55432\/test_\d+$/);
process.env.COMMENT_SECRET = crypto.randomUUID();
after(() => sql.end());
test("private proposals, five distinct editorial instructions, rights and deduplication", async () => {
  assert.equal(
    (
      await sql`select id from editorial_collections where kind='시리즈' and not approved`
    ).length,
    10,
  );
  assert.equal(new Set(Object.values(writers)).size, 5);
  assert.equal(Object.keys(writers).filter(minute).length, 2);
  const data = {
    title: "fixture",
    date: "",
    authors: "",
    sourceUrl: "https://example.org/fixture",
    provider: "공식 발표",
    rights: "metadata",
    note: "",
  };
  const id = await register(data);
  assert.ok(id);
  assert.equal(await register(data), undefined);
  assert.ok(!(await libraryIds(200)).includes(id));
  await assert.rejects(register({ ...data, sourceUrl: "javascript:alert(1)" }));
});
test("comments, permissions, one level, reports, deduplication, rate limit and retention", async () => {
  const [p] =
    await sql`insert into articles(title,category,status) values('fixture','뉴스','발행') returning id`;
  const [user] =
    await sql`insert into profiles(email,nickname) values('test-reader@example.org','독자A') returning id`;
  const post = (
    values: Record<string, string>,
    uid: string | null = null,
    ip = crypto.randomUUID() as string,
  ) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({
      article: p.id,
      op: "작성",
      password: "uncommon-pass",
      body: "<img onerror=alert(1)>",
      ...values,
    }))
      f.set(k, String(v));
    return mutate(f, uid, ip);
  };
  await assert.rejects(post({}));
  await sql`insert into published(id,data) values(${p.id},'{}')`;
  await post({ spoiler: "on" }, null, "first");
  await assert.rejects(post({}, null, "first"));
  const [c] = await sql`select * from comments where article=${p.id}`;
  assert.equal(c.nickname, "ㅇㅇ");
  assert.equal(c.spoiler, true);
  assert.ok(!c.secret.includes("uncommon-pass"));
  assert.ok(
    await authorizes({ author: null, secret: c.secret }, null, "uncommon-pass"),
  );
  await assert.rejects(
    post({ op: "삭제", id: c.id, password: "wrong-password" }),
  );
  await post({ op: "수정", id: c.id, body: "수정한 글" });
  await post({ parent: c.id, nickname: "위조", body: "질문?" }, user.id);
  const [reply] = await sql`select * from comments where parent=${c.id}`;
  assert.equal(reply.nickname, "독자A");
  assert.equal(reply.secret, null);
  await assert.rejects(post({ parent: reply.id }));
  await assert.rejects(post({ op: "삭제", id: reply.id }, crypto.randomUUID()));
  for (const op of ["공감", "공감", "신고"])
    await post({ op, id: c.id }, null, "visitor");
  assert.equal(
    (await sql`select * from comment_votes where comment=${c.id}`).length,
    2,
  );
  await assert.rejects(post({ body: "https://example.org/spam" }));
  for (let i = 0; i < 5; i++)
    await post({ op: "신고", id: c.id }, null, "batch");
  await assert.rejects(post({ op: "신고", id: c.id }, null, "batch"));
  await sql`update articles set comments_paused=true where id=${p.id}`;
  await assert.rejects(post({ body: "blocked" }));
  await post({ op: "삭제", id: reply.id }, user.id);
  await post({ op: "삭제", id: c.id });
  assert.equal(
    (
      await sql`select * from comments where article=${p.id} and (secret is not null or body<>'')`
    ).length,
    0,
  );
  await cleanup();
  await sql`delete from published where id=${p.id}`;
  await sql`delete from articles where id=${p.id}`;
  await sql`delete from profiles where id=${user.id}`;
  for (const role of ["anon", "authenticated"])
    for (const table of [
      "comments",
      "comment_votes",
      "comment_blocks",
      "press_images",
      "manga_entities",
      "source_health",
    ])
      await assert.rejects(
        sql.begin(async (t) => {
          await t.unsafe("set local role " + role);
          await t.unsafe("select * from " + table);
        }),
        /permission denied/,
      );
});

test("panel diagram is registered and a revision replaces a snapshot only after approval", async () => {
  const { release } = await import("../lib/editor");
  const { block } = await import("../lib/model");
  const { illustration } = await import("../lib/visual");
  const diagram = block.parse({ type: "이미지", text: "/panel-paths.png" });
  assert.ok((await illustration(diagram.text)).length);
  assert.equal(
    block.safeParse({ ...diagram, text: "/unregistered.png" }).success,
    false,
  );
  await sql
    .begin(async (t) => {
      const [row] =
        await t`insert into articles(title,category,status,version) values('수정본','뉴스','검토 대기',2) returning id`;
      await t`insert into article_blocks values(${row.id},0,${t.json(diagram)})`;
      await t`insert into published(id,data) values(${row.id},'{"title":"공개본"}')`;
      await assert.rejects(release(t, row.id, 2));
      assert.equal(
        (await t`select data from published where id=${row.id}`)[0].data.title,
        "공개본",
      );
      await t`update articles set status='승인' where id=${row.id}`;
      await t`insert into editorial_approvals(article_id,version,channel,actor) values(${row.id},2,'web','tester')`;
      await t`insert into fact_checks(article_id,version,result) values(${row.id},2,'{"pass":true}')`;
      await release(t, row.id, 2);
      assert.equal(
        (await t`select data from published where id=${row.id}`)[0].data.title,
        "수정본",
      );
      throw Error("rollback fixture");
    })
    .catch((e) => {
      assert.equal(e.message, "rollback fixture");
    });
});

test("daily drafts preserve selected categories and restrict references at generation", async () => {
  const {writingRetry}=await import("../lib/pipeline")
  assert.match(writingRetry("선정 분류와 집필 분류 불일치"),/지정된 분류/)
  assert.match(writingRetry("참고문헌 중복 또는 미확인 출처"),/UUID/)
  const { editionCategories } = await import("../lib/daily-edition");
  const { outputFormat } = await import("../lib/output-format");
  const categories = Object.keys(writers);
  const id = crypto.randomUUID();
  const schema = (stage: number, allowed: string[]) =>
    (
      outputFormat(stage, {
        categories: allowed,
        sources: [id],
        sentences: [],
        passages: [],
      }) as any
    ).schema.properties;
  for (const [edition, expected] of [
    ["뉴스", ["뉴스"]],
    ["1분 만화학", ["비평 이론", "창작"]],
    ["자유", categories],
  ] as const) {
    const allowed = editionCategories(edition, categories);
    assert.deepEqual(schema(2, allowed).category.enum, expected);
    for (const selected of allowed) {
      for (const draft of [
        schema(5, [selected]),
        schema(6, [selected]).article.properties,
      ]) {
        assert.deepEqual(draft.category.enum, [selected]);
        assert.deepEqual(draft.refs.items.properties.id.enum, [id]);
      }
    }
  }
});

test("metadata-only collection stops before spending; old citations remain available for manual editing", async () => {
  const { step } = await import("../lib/pipeline");
  const s = {
    id: (await register({
      title: "서지",
      date: "",
      authors: "",
      provider: "서지",
      sourceUrl: "https://example.org/meta",
      rights: "test",
      note: "",
    })) as string,
  };
  const [job] = await sql`insert into pipeline_jobs(stage,until_stage,context)
    values(1,8,${sql.json({ ids: [s.id] })}) returning id`;
  let failed = false;
  await step(() => {
    failed = true;
  }, job.id);
  assert.equal(failed, false);
  assert.equal(
    (await sql`select status from pipeline_jobs where id=${job.id}`)[0].status,
    "근거 부족",
  );
  const id = await register({
    title: "지난 수상 발표",
    date: "2026-03-26",
    authors: "fixture",
    provider: "공식 발표",
    sourceUrl: "https://example.org/past",
    rights: "test",
    note: "테스트용 수상 발표 기록",
  });
  assert.ok(id && (await libraryIds(200, true)).includes(id));
  const [article] =
    await sql`insert into articles(title,category,status) values('이전 버전','작품 발견','검토 대기') returning id`;
  await sql`insert into article_versions(article_id,version,data) values(${article.id},1,${sql.json({ refs: [{ id }] })})`;
  assert.ok(!(await libraryIds(200, true)).includes(id));
  assert.ok((await libraryIds(200)).includes(id));
});

import { publishOfficial, covered } from "../lib/official-news";
import { parseJump, parseFeed, kodansha } from "../lib/manga-feeds";
import { storeRecord } from "../lib/sources";
import { dayAt, koreaDay } from "../lib/trend-metrics";
test("calendar web-only issue is atomic, gated, and idempotent", async () => {
  const date = dayAt(koreaDay(), 3);
  const [y, m, d] = date.split("-");
  const label =
    y +
    "年" +
    m +
    "月" +
    d +
    "日(" +
    "日月火水木金土"[new Date(date).getUTCDay()] +
    ")発売";
  const [lead] = parseJump(
    "<p>" +
      label +
      '</p><ul><li><article class="c-newInfoCard"><a class="c-newInfoCard__link" href="/j/rensai/_list/example/"><h3 class="c-newInfoCard__title">鵺の陰陽師【18】</h3><p class="c-newInfoCard__text">例作者</p></a></article></li></ul>',
  );
  assert.ok(covered(lead, "『누에의 음양사』 18권"));
  const html =
    '<article class="c-comicsCard">' +
    lead.title +
    " " +
    label +
    '予定 <a href="https://www.shueisha.co.jp/books/items/contents.html?isbn=978-4-08-885318-5">紙版</a></article>';
  const [{ data }] = await sql`select data from settings`;
  try {
    await storeRecord(lead, {
      kind: "공식 일정",
      seriesUrl: lead.release!.seriesUrl,
    });
    await sql`update settings set data=data||'{"enabled":false}'::jsonb`;
    assert.equal(await publishOfficial(lead, html), false);
    await sql`update settings set data=data||'{"enabled":true,"autoReleases":true}'::jsonb`;
    assert.equal(
      await publishOfficial(lead, html.replace("予定", "延期")),
      false,
    );
    assert.equal(
      (
        await Promise.all([
          publishOfficial(lead, html),
          publishOfficial(lead, html),
        ])
      ).filter(Boolean).length,
      1,
    );
    const rows =
      await sql`select j.channel from published p join publication_jobs j on j.article_id=p.id where p.data->>'title' like '%누에의 음양사%'`;
    assert.deepEqual([...rows], [{ channel: "web" }]);
    const {storeCalendar}=await import("../lib/sources")
    const {daewonList}=await import("../lib/korean-schedules")
    const domestic='<div class="view-tit">'+m+'월 발행예정 작품목록 '+date+'</div><div class="view-contents">누에의 음양사 18<br>미확인 4</div>'
    const books=daewonList("https://www.dwci.co.kr/front/event/noticeView?iIdx=1234",domestic)
    assert.equal(await storeCalendar(books),2)
    assert.equal(await storeCalendar(books),0)
    assert.equal(await publishOfficial(books[1],domestic),false)
    assert.equal(await publishOfficial(books[0],domestic.replace("18","19")),false)
    assert.equal(await publishOfficial(books[0],domestic),true)
    assert.equal(await publishOfficial(books[0],domestic),false)
    const markets=await sql`select data->>'releaseMarket' as market from published where data->>'title' like '%누에의 음양사%' order by market`
    assert.deepEqual(markets.map(row=>row.market),["jp","kr"])
    const listing =
      '<main><div class="term-set">' +
      date.replaceAll("-", "/") +
      '発売 <div class="comic"><div class="title">作例（３）</div> <div class="creator">作者</div></div></div></main>';
    const [item] = parseFeed(kodansha, listing);
    await storeRecord({ ...item, authors: "" }, { kind: "취재 후보" });
    assert.equal(await publishOfficial(item, listing), true);
    assert.equal(await publishOfficial(item, listing), false);
    const [notice] =
      await sql`select data from published where data->>'title' like '%作例%'`;
    assert.doesNotMatch(JSON.stringify(notice.data), /ISBN|null권|종이책/);
    assert.equal(notice.data.refs.length, 1);
    const { recentArticles } = await import("../lib/public-articles");
    const { workNotes } = await import("../lib/releases");
    const readNote = async () =>
      workNotes(
        (await recentArticles()).find((r) => r.id === notice.data.id)!.data,
      );
    const [entity] =
      await sql`insert into manga_entities(kind,name,official,facts) values ('작품','作例','https://example.org/book','{"공개용 작품 소개":"편집국 확인 소개","비고":"내부"}') returning id`;
    assert.equal((await readNote()).length, 0);
    await sql`update manga_entities set checked=current_date where id=${entity.id}`;
    assert.deepEqual(await readNote(), [
      {
        name: "作例",
        url: "https://example.org/book",
        text: "편집국 확인 소개",
      },
    ]);
    await sql`delete from manga_entities where id=${entity.id}`;
  } finally {
    await sql`delete from published where id in (select article_id from publication_jobs where result->>'mode'='official_calendar')`;
    await sql`delete from editorial_approvals where actor='system:official_calendar'`;
    await sql`update settings set data=${sql.json(data)}`;
  }
});

test("a Japanese original needs no Korean edition, but the summary needs editorial confirmation", async () => {
  const { reviewStory } = await import("../lib/story-review");
  const work = "作例未刊";
  const url = "https://www.shonenjump.com/j/rensai/_list/example/";
  const [run] =
    await sql`insert into agent_runs(stage,input,output,status) values(5,${sql.json({ kind: "jp_story", work, name: work })},${sql.json({ url, summary: "아직 승인하지 않은 소개입니다." })},'검토 대기') returning id`;
  const read = () =>
    sql`select facts from manga_entities where original=${work}`;
  assert.equal((await read()).length, 0);
  const edited = "한 소년이 길에서 만난 고양이와 모험을 떠난다.";
  await sql.begin((t) => reviewStory(t, run.id, true, edited));
  assert.deepEqual((await read())[0].facts, { "공개용 작품 소개": edited });
  await assert.rejects(sql.begin((t) => reviewStory(t, run.id, true, edited)));
});
