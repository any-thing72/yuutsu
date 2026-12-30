// Local mode uses only the disposable development database. The deployment
// check changes only the test browser's own cookie, never a production account.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import postgres from "postgres";
import { load } from "cheerio";
import { randomUUID } from "node:crypto";

const live = process.argv.includes("--live");
const base = live ? "https://yuutsu.vercel.app" : "http://127.0.0.1:3598";
if (!live)
  assert.match(
    process.env.DATABASE_URL,
    /^postgres:\/\/[^@]+@127\.0\.0\.1:55432\//,
  );
const db = live ? null : postgres(process.env.DATABASE_URL);
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const context = await browser.newContext({
    permissions: ["clipboard-read", "clipboard-write"],
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const open = async (path) => {
    const response = await page.goto(base + path);
    assert.equal(response.status(), 200, path);
    await page.locator("footer.reader-footer").waitFor();
    return response;
  };
  const footer = page.locator("footer.reader-footer");
  const rss = await context.request.get(base + "/rss.xml");
  assert.equal(rss.status(), 200);
  assert.match(rss.headers()["content-type"], /application\/rss\+xml/);
  const first = load(await rss.text(), { xml: true })("item link")
    .first()
    .text();
  const path = new URL(first).pathname;
  assert.match(path, /^\/article\/[a-f0-9-]+$/);
  const id = path.split("/").at(-1);
  const map = await context.request.get(base + "/sitemap.xml");
  assert.equal(map.status(), 200);
  assert.ok((await map.text()).includes(first));
  const verifyFooter = async () => {
    assert.equal(await page.locator('header a[href^="/about"]').count(), 0);
    for (const href of [
      "/about#intro",
      "/about#principles",
      "/privacy",
      "/privacy#settings",
      "/rss.xml",
    ])
      assert.equal(
        await footer.locator('a[href="' + href + '"]').count(),
        1,
        href,
      );
    for (const href of [
      "/features",
      "/books",
      "/concepts",
      "/account",
      "/search",
    ])
      assert.equal(
        await page.locator('header a[href="' + href + '"]').count(),
        1,
        href,
      );
    assert.equal(
      await page
        .locator('link[rel=alternate][type="application/rss+xml"]')
        .getAttribute("href"),
      first.split("/article/")[0] + "/rss.xml",
    );
    const fit = await footer.evaluate((el) => {
      const boxes = [...el.querySelectorAll("a,button")].map((a) =>
        a.getBoundingClientRect(),
      );
      return boxes.every(
        (a, i) =>
          a.left >= 0 &&
          a.right <= innerWidth + 1 &&
          a.height >= 43.9 &&
          boxes
            .slice(i + 1)
            .every(
              (b) =>
                a.right <= b.left ||
                b.right <= a.left ||
                a.bottom <= b.top ||
                b.bottom <= a.top,
            ),
      );
    });
    assert.ok(fit, "footer size and overlap");
  };
  await open("/");
  await verifyFooter();
  await footer.getByRole("button", { name: "RSS 주소 복사" }).click();
  await footer.getByText("복사됨").waitFor();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    first.split("/article/")[0] + "/rss.xml",
  );
  for (const anchor of ["intro", "principles"]) {
    await footer.locator('a[href="/about#' + anchor + '"]').click();
    await page.waitForURL("**/about#" + anchor);
    await page.locator("#" + anchor).waitFor();
  }
  console.log(
    "PASS header, about, principles, RSS, copy, discovery and sitemap",
  );
  await footer.locator('a[href="/privacy"]').click();
  await page.waitForURL("**/privacy");
  await page.getByRole("heading", { name: "개인정보처리방침" }).waitFor();
  console.log(
    "Contact configured:",
    !!(await page.locator('a[href^="mailto:"]').count()) ||
      !(await page.getByText(/아직 등록된 문의처/).count()),
  );
  await footer.locator('a[href="/privacy#settings"]').click();
  await page.waitForURL("**/privacy#settings");
  const op = async (name) => {
    await Promise.all([
      page.waitForURL("**/privacy?result=" + name + "#settings"),
      page.locator('button[value="' + name + '"]').click(),
    ]);
    await page.locator("#settings [role=status]").waitFor();
  };
  await op("deny");
  const attempts = [];
  page.on("request", (r) => {
    if (
      /\/api\/audience\/|google-analytics\.com|googletagmanager\.com/.test(
        r.url(),
      )
    )
      attempts.push(r.url());
  });
  for (const w of [1280, 390, 320]) {
    await page.setViewportSize({ width: w, height: 850 });
    const article = await open(path);
    assert.match(
      article.headers()["content-security-policy"] ?? "",
      /connect-src 'self'/,
    );
    await verifyFooter();
    assert.ok(await page.locator("article h1").count());
  }
  for (const route of [
    "/",
    "/articles?category=" + encodeURIComponent("심리학"),
    "/features",
    "/books",
    "/concepts",
    "/privacy",
  ]) {
    await open(route);
    await verifyFooter();
  }
  assert.equal(attempts.length, 0);
  console.log(
    "PASS public pages and article at 1280, 390, 320; opted-out requests:",
    attempts.length,
  );
  const counts = async () =>
    Number(
      (
        await db`select coalesce(sum(views),0) n from audience_daily where target=${id}`
      )[0].n,
    );
  if (db) {
    const before = await counts();
    assert.equal(
      await page.evaluate(
        async (id) =>
          (await fetch("/api/audience/" + id, { method: "POST" })).status,
        id,
      ),
      204,
    );
    assert.equal(await counts(), before);
  }
  await op("allow");
  assert.equal(
    (await context.cookies()).find((x) => x.name === "yuutsu_analytics")?.value,
    "on",
  );
  console.log("PASS anonymous settings and opt-in restoration");
  if (db) {
    const email = randomUUID() + "@example.org";
    await open("/account");
    await page.fill("[name=email]", email);
    await page.fill("[name=password]", randomUUID());
    await page.locator("button[value=join]").click();
    await page.locator("button[value=logout]").waitFor();
    const stats = async () =>
      (
        await db`select m.* from member_analytics m join profiles p on m.user_id=p.id where p.email=${email}`
      )[0];
    const visit = async () => {
      const before = await counts();
      await Promise.all([
        page.waitForResponse(
          (r) => r.url().includes("/api/audience/") && r.status() === 204,
        ),
        open(path),
      ]);
      assert.equal(await counts(), before + 1);
    };
    await visit();
    assert.equal(await stats(), undefined);
    await open("/privacy");
    await page.check("[name=agree]");
    await op("consent");
    await visit();
    assert.equal(Number((await stats()).views), 1);
    await open("/privacy");
    await op("deny");
    await open(path);
    await open("/privacy");
    assert.equal(Number((await stats()).views), 1);
    await op("erase");
    assert.equal(Number((await stats()).views), 0);
    await op("withdraw");
    assert.equal(await stats(), undefined);
    console.log(
      "PASS local member opt-in, counting, opt-out, erasure, withdrawal",
    );
  }
} finally {
  await browser.close();
  await db?.end();
}
