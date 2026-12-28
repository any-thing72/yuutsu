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
