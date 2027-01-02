import { chromium } from "playwright-core";
import postgres from "postgres";
import assert from "node:assert/strict";
assert.match(process.env.DATABASE_URL, /127\.0\.0\.1:55432\//);
const db = postgres(process.env.DATABASE_URL);
const base = process.env.SITE_URL;
assert.equal(new URL(base).hostname, "localhost");
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const context = await browser.newContext({ baseURL: base });
await context.addCookies([
  { name: "yuutsu_analytics", value: "off", url: base },
]);
const p = await context.newPage();
p.setDefaultTimeout(6500);
const errors = [];
p.on("response", (r) => {
  if (r.request().method() === "POST")
    console.log("post", r.status(), r.headers()["x-action-redirect"]);
});
p.on("pageerror", (e) => errors.push(p.url() + " " + e.message));
p.on("request", (r) => {
  if (/google-analytics|googletagmanager|api\/audience/.test(r.url()))
    errors.push("consent");
});
const ids = [crypto.randomUUID(), crypto.randomUUID()],
  series = crypto.randomUUID();
async function view(url, width, name) {
  await p.setViewportSize({ width, height: 880 });
  const res = await p.goto(url);
  assert.equal(res.status(), 200, url);
  await p.waitForLoadState("load");
  await p.evaluate(() => document.fonts.ready);
  assert.ok(
    !(await p
      .locator("body")
      .innerText()
      .then((s) => s.includes("Application error"))),
    url,
  );
  if (url === "/") {
    assert.equal(
      await p.locator("footer").getByText("편집 원칙 읽기").count(),
      1,
    );
    assert.equal(
      await p.locator("main").getByText("편집 원칙 읽기").count(),
      0,
    );
    assert.ok(
      await p
        .locator('img[src="/neighborhood.webp"]')
        .evaluate((el) => el.naturalWidth > 0),
    );
  }
  if (!url.startsWith("/admin")) {
    const top = p.locator("header nav");
    assert.equal(await top.locator("a").count(), 4);
    assert.ok(
      await top.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth + 1 &&
          new Set([...el.children].map((a) => a.offsetTop)).size === 1,
      ),
    );
  }
  const overflow = await p.evaluate(
    () => document.documentElement.scrollWidth - innerWidth,
  );
  if (overflow > 1) errors.push(url + " " + width + " +" + overflow);
  if (name) await p.screenshot({ path: "/tmp/" + name + ".png" });
}
try {
  for (const w of [1280, 360]) await view("/", w, "home" + w);
  await db.begin(async (t) => {
    await t`insert into editorial_collections(id,title,intro,kind,approved,serial_state,planned) values(${series},'연속 읽기 검사용','로컬 검사용','시리즈',true,'연재',2)`;
    for (const [i, id] of ids.entries()) {
      const data = {
        id,
        title: ["칸과 칸 사이를 읽는 시간", "한 페이지의 리듬"][i],
        category: "창작",
        blocks: [{ type: "문단", text: "로컬 화면 검사용입니다. ".repeat(25) }],
        refs: [],
      };
      await t`insert into articles(id,title,category,status) values(${id},${data.title},'창작','발행')`;
      await t`insert into published(id,data) values(${id},${t.json(data)})`;
      await t`insert into collection_articles values(${series},${id},${i + 1})`;
    }
  });
  for (const w of process.env.FAST ? [] : [1280, 320]) {
    for (const path of [
      "/",
      "/about",
      "/privacy",
      "/policy",
      "/account",
      "/search?q=리듬",
      "/series",
      "/series/" + series,
      ...["뉴스", "1분 만화학", "비평 이론", "창작", "산업", "작품 발견"].map(
        (c) => "/articles?category=" + encodeURIComponent(c),
      ),
      "/article/" + ids[0],
    ]) {
      await view(
        path,
        w,
        path.startsWith("/article/") ? "article" + w : undefined,
      );
      if (path.startsWith("/search"))
        assert.match(await p.locator("main").innerText(), /리듬/);
    }
    assert.ok(await p.getByText("다음 편 →").count());
    assert.ok(await p.getByText("관련 기사").count());
  }
  if (process.env.FAST) await view("/article/" + ids[0], 360);
  const input = p.locator("#comments > form");
  await input.locator("textarea").fill("<script>alert(1)</script>");
  await input.locator("[name=password]").fill("testing-secret");
  await input.locator("[name=spoiler]").check();
  await input.locator("button").click();
  await p
    .getByText("스포일러 펼치기")
    .waitFor()
    .catch(async (e) => {
      console.log(
        p.url(),
        await p.locator("#comments").innerText(),
        await db`select count(*) from comments`,
      );
      throw e;
    });
  assert.equal(await p.locator(".comment p").isVisible(), false);
  await p.getByText("스포일러 펼치기").click();
  assert.equal(
    await p.locator(".comment p").innerText(),
    "<script>alert(1)</script>",
  );
  assert.ok(!(await p.content()).includes("testing-secret"));
  for (const route of ["/rss.xml", "/sitemap.xml"]) {
    const res = await p.request.get(route);
    assert.ok((await res.text()).includes(ids[0]));
  }
  for (const url of [
    "/article/" + crypto.randomUUID(),
    "/concepts",
    "/concepts/" + crypto.randomUUID(),
  ])
    assert.equal((await p.request.get(url)).status(), 404);
  await view("/articles?category=" + encodeURIComponent("1분 만화학"), 320);
  await p.locator(".tabs").getByText("시리즈").click();
  await p.getByText("연속 읽기 검사용", { exact: true }).waitFor();
  await view("/admin", 1280);
  await p.locator("input[type=password]").fill(process.env.LOCAL_PASSWORD);
  await p.getByRole("button", { name: "로그인" }).click();
  await p.locator(".desk-menu").waitFor();
  for (const w of [1280, 360])
    for (const tab of [
      "",
      "overview",
      "comments",
      "series",
      "entities",
      "sources",
      "topics",
      "rejected",
      "analytics",
      "edit/new",
      "runs",
      "settings",
      "x",
      "published",
      "channels",
      "concepts",
      "collections",
      "sales",
    ]) {
      await view(
        "/admin/" + tab,
        w,
        tab === "comments" ? "admin" + w : !tab ? "desk" + w : undefined,
      );
    }
  await p.setViewportSize({width:320,height:880});
  await p.locator(".newsroom>button").click();
  await p.locator('.newsroom a[href="/admin/comments"]').click();
  await p.getByRole("heading",{name:"댓글 관리"}).waitFor();
  await p.getByRole("button",{name:"숨김",exact:true}).first().click();
  await p.getByRole("button",{name:"복원",exact:true}).first().click();
  await p.getByRole("button",{name:"숨김",exact:true}).first().waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS reader, series, guest spoiler, escaped HTML, privacy, RSS, sitemap, 404 and admin routes",
  );
} finally {
  console.log("layout/errors", errors);
  await browser.close();
  await db`delete from collection_articles where collection=${series}`;
  await db`delete from editorial_collections where id=${series}`;
  await db`delete from published where id in ${db(ids)}`;
  await db`delete from articles where id in ${db(ids)}`;
  await db.end();
}
