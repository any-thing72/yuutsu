// Run against a local Next server and the same local-only PostgreSQL fixture.
import { chromium } from "playwright-core";
import postgres from "postgres";
import assert from "node:assert/strict";
const base = "http://localhost:" + Number(process.env.PORT || 3000);
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.port, "55432");
const db = postgres(url.href);
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 840 },
    hasTouch: true,
    isMobile: true,
  });
  await page.goto(base + "/admin");
  await page.fill("[name=password]", process.env.LOCAL_PASSWORD);
  await page.locator("form:has([name=password]) button").tap();
  await page.getByRole("heading", { name: "검토 대기함" }).waitFor();
  const [source] =
    await db`insert into sources(title,metadata) values('승인 테스트 자료','{}') returning id`;
  const [item] =
    await db`insert into articles(title,category,status) values('테스트 기사','심리학','검토 대기') returning id`;
  const id = item.id;
  try {
    const data = {
      title: "테스트 기사",
      category: "심리학",
      blocks: [{ type: "문단", text: "테스트 본문" }],
      refs: [{ id: source.id, location: "결과" }],
    };
    await db`insert into source_documents(source_id,access,sections,rights) values(${source.id},'전문 확보',jsonb_build_array(jsonb_build_object('text',repeat('evidence ',10000))),'test')`;
    await db`insert into article_versions(article_id,version,data) values(${id},1,${db.json(data)})`;
    await db`insert into article_blocks values(${id},0,${db.json(data.blocks[0])})`;
    await db`insert into article_citations values(${id},${source.id},0,'결과')`;
    await db`insert into fact_checks(article_id,version,result) values(${id},1,'{"pass":true}')`;
    const response = await page.goto(base + "/admin/edit/" + id);
    console.log("editor HTML bytes", (await response.body()).length);
    assert.ok(!(await response.text()).includes("evidence evidence"));
    await page.locator("summary").filter({ hasText: "승인 테스트 자료" }).tap();
    await page
      .getByText("evidence evidence", { exact: false })
      .first()
      .waitFor({ timeout: 8000 });
    for (const manual of [false, true]) {
      if (manual) {
        await page.getByRole("button", { name: "웹 발행·승인 취소" }).tap();
        await page
          .getByRole("button", { name: "웹 승인", exact: true })
          .waitFor();
        await page.getByLabel("제목", { exact: true }).fill("직접 수정한 제목");
        await page.getByRole("button", { name: "AI 재검증 없이 저장" }).tap();
      }
      const btn = page.getByRole("button", {
        name: manual ? "AI 재검증 없이 웹 승인" : "웹 승인",
        exact: true,
      });
      await btn.waitFor({ timeout: 8000 });
      if (manual) {
        await page.route(
          base + "/api/approval?id=" + id + "&version=2&channel=web",
          async (route) => {
            if (route.request().method() === "POST") {
              assert.equal((await route.fetch()).status(), 200);
              return route.abort("failed");
            }
            await route.continue();
          },
        );
      }
      const start = Date.now();
      await btn.tap();
      await page
        .getByRole("button", { name: "발행 요청", exact: true })
        .waitFor({ timeout: 8000 });
      const [record] =
        await db`select status,version from articles where id=${id}`;
      assert.equal(record.status, "승인");
      assert.equal(record.version, manual ? 2 : 1);
      assert.equal(
        (await db`select 1 from published where id=${id}`).length,
        0,
      );
      console.log("web approved", record.version, Date.now() - start, "ms");
    }
  } finally {
    for (const table of [
      "editorial_approvals",
      "fact_checks",
      "article_blocks",
      "article_citations",
      "article_versions",
    ])
      await db`delete from ${db(table)} where article_id=${id}`;
    await db`delete from articles where id=${id}`;
    await db`delete from source_documents where source_id=${source.id}`;
    await db`delete from sources where id=${source.id}`;
  }
  for (const name of ["자료 라이브러리", "실행 기록", "검토 대기함"]) {
    if (await page.locator(".newsroom>button[aria-expanded=false]").isVisible()) await page.locator(".newsroom>button").tap();
    await page
      .getByRole("navigation", { name: "편집국" })
      .getByRole("link", { name })
      .tap();
    await page
      .getByRole("heading", { name, exact: true })
      .waitFor({ timeout: 8000 });
  }
  for (const lostResponse of [false, true]) {
    const [post] =
      await db`insert into x_posts(kind,body) values('공감형',${crypto.randomUUID()}) returning id`;
    try {
      const endpoint =
        base + "/api/approval?id=" + post.id + "&version=1&channel=post";
      const headers = { "X-Editorial-Request": "approval" };
      assert.equal(
        (
          await page.request.post(endpoint, { form: { op: "approve" } })
        ).status(),
        403,
      );
      assert.equal(
        (
          await page.request.post(endpoint, {
            headers,
            form: { op: "approve" },
          })
        ).status(),
        409,
      );
      assert.equal(
        (await page.request.get(endpoint, { headers })).status(),
        409,
      );
      assert.equal(
        (
          await page.request.post(endpoint, {
            headers,
            form: { op: "schedule" },
          })
        ).status(),
        400,
      );
      let writes = 0,
        reads = 0;
      await page.route(endpoint, async (route) => {
        if (route.request().method() === "POST") {
          writes++;
          if (lostResponse) {
            const result = await route.fetch();
            assert.equal(result.status(), 200);
            return route.abort("failed");
          }
        } else reads++;
        await route.continue();
      });
      await page.goto(base + "/admin/x/" + post.id);
      for (const name of ["safe", "original", "verified"])
        await page.check("[name=" + name + "]");
      await page.getByRole("button", { name: "X 발행 승인" }).tap();
      await page.locator("[name=due]").waitFor({ timeout: 10000 });
      assert.equal(writes, 1);
      assert.equal(reads, Number(lostResponse));
      const [result] =
        await db`select state,due,(select count(*) from x_events where post=x_posts.id) n from x_posts where id=${post.id}`;
      assert.equal(result.state, "승인");
      assert.equal(result.due, null);
      assert.equal(Number(result.n), 1);
      console.log(lostResponse ? "lost response recovered" : "approval saved");
    } finally {
      await db`delete from x_events where post=${post.id}`;
      await db`delete from x_posts where id=${post.id}`;
    }
  }
} finally {
  await browser.close();
  await db.end();
}
