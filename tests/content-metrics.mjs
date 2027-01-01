import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import postgres from "postgres";
import { randomUUID } from "node:crypto";
const base = "http://127.0.0.1:3598";
assert.match(process.env.DATABASE_URL, /@127\.0\.0\.1:55432\//);
const db = postgres(process.env.DATABASE_URL),
  id = randomUUID(),
  title = "검증용 특집 " + id.slice(0, 8);
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  await db`insert into editorial_collections(id,title,intro,kind,approved,naver_url) values(${id},${title},'짧은 글','특집',true,'https://contents.premium.naver.com/test/test/contents/test')`;
  const page = await browser.newPage({
    viewport: { width: 1280, height: 1200 },
  });
  const requests = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/audience/event"))
      requests.push([r.postDataJSON(), r.headers().referer]);
  });
  const row = async () =>
    (await db`select * from audience_daily where target=${id}`)[0];
  const waitFor = async (test) => {
    for (let i = 0; i < 60; i++) {
      if (test(await row())) return;
      await page.waitForTimeout(100);
    }
    throw Error("Missing aggregate");
  };
  await page.addInitScript(() => {
    const now = performance.now.bind(performance);
    window.offset = 0;
    performance.now = () => now() + window.offset;
  });
  await page.goto(base + "/features/" + id + "?utm_source=blog&q=private", {
    referer: "https://blog.naver.com/example?q=secret",
  });
  await waitFor((r) => Number(r?.views) === 1);
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    window.offset += 31000;
    window.dispatchEvent(new Event("blur"));
    window.offset += 95000;
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("blur"));
  });
  await waitFor((r) => +r?.read30 === 1);
  const data = await row();
  assert.equal(+data.measured, 1);
  assert.equal(+data.timed, 1);
  for (const n of [25, 50, 75, 90]) assert.equal(+data["reach" + n], 1);
  assert.ok(+data.active_seconds >= 30 && +data.active_seconds < 70);
  assert.deepEqual(data.origins, { blog: 1 });
  await page.evaluate(() => {
    const a = document.createElement("a");
    a.href = "https://example.org/path?secret=1";
    a.textContent = "fixture link";
    document.querySelector("article").append(a);
    document.addEventListener("click", (e) => e.preventDefault());
  });
  await page.getByText("fixture link").click();
  await page.waitForTimeout(600);
  await page.locator('a[href^="/api/audience/"]').click();
  await waitFor((r) => +r?.outbound === 2 && +r.clicks === 1);
  assert.doesNotMatch(
    JSON.stringify(requests),
    /secret|private|example.org|blog.naver.com/,
  );
  assert.ok(requests.every((x) => !x[1]));
  const payload = requests.find((x) => x[0].event === "view")[0];
  await page.evaluate(async (body) => {
    const send = (b) =>
      fetch("/api/audience/event", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Reader-Event": "1" },
        body: JSON.stringify(b),
      });
    await Promise.all([
      send(body),
      send(body),
      ...Array.from({ length: 5 }, () =>
        send({ ...body, nonce: crypto.randomUUID() }),
      ),
    ]);
  }, payload);
  assert.equal(+(await row()).views, 6);
  console.log(
    "PASS collection, active time excluding blur, scroll, external and Naver clicks, referrer minimization, duplicate and concurrent POST",
  );
  await page.goto(base + "/admin");
  await page.fill("[name=password]", process.env.LOCAL_PASSWORD);
  await page.click("button[value=login]");
  await page.waitForSelector("button[value=logout]");
  await page.goto(
    base + "/admin/analytics?period=7&term=" + encodeURIComponent(title),
  );
  const cells = await page
    .locator(".metric-table tr")
    .filter({ hasText: title })
    .locator("th,td")
    .allTextContents();
  assert.equal(cells[3], "6");
  assert.equal(cells[10], "100.0%");
  assert.equal(cells[11], "1");
  assert.equal(cells[13], "2");
  await page.goto(base + "/features/" + id);
  await page.waitForTimeout(500);
  assert.equal(+(await row()).views, 6);
  console.log("PASS admin dashboard vs database and editor exclusion");
} finally {
  await browser.close();
  await db`delete from audience_daily where target=${id}`;
  await db`delete from editorial_collections where id=${id}`;
  await db.end();
}
