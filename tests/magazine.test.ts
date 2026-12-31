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
  const diagram = block.parse({type:"이미지",text:"/panel-paths.png"});
  assert.ok((await illustration(diagram.text)).length);
  assert.equal(block.safeParse({...diagram,text:"/unregistered.png"}).success,false);
  await sql.begin(async t => {
    const [row] = await t`insert into articles(title,category,status,version) values('수정본','뉴스','검토 대기',2) returning id`;
    await t`insert into article_blocks values(${row.id},0,${t.json(diagram)})`;
    await t`insert into published(id,data) values(${row.id},'{"title":"공개본"}')`;
    await assert.rejects(release(t,row.id,2));
    assert.equal((await t`select data from published where id=${row.id}`)[0].data.title,"공개본");
    await t`update articles set status='승인' where id=${row.id}`;
    await t`insert into editorial_approvals(article_id,version,channel,actor) values(${row.id},2,'web','tester')`;
    await t`insert into fact_checks(article_id,version,result) values(${row.id},2,'{"pass":true}')`;
    await release(t,row.id,2);
    assert.equal((await t`select data from published where id=${row.id}`)[0].data.title,"수정본");
    throw Error("rollback fixture");
  }).catch(e => {assert.equal(e.message,"rollback fixture")});
});
