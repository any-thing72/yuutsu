import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import postgres from "postgres";
assert.match(process.env.DATABASE_URL, /127\.0\.0\.1:55432\//);
const db = postgres(process.env.DATABASE_URL);
const base = "http://127.0.0.1:3598";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const c = await browser.newContext({
    baseURL: base,
    userAgent: "Mozilla/5.0 Chrome/135.0.0.0 Safari/537.36",
  });
  let tags = 0;
  await c.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.origin === base) return r.continue();
    if (u.hostname === "www.googletagmanager.com") {
      tags++;
      return r.fulfill({ contentType: "application/javascript", body: "" });
    }
    return r.abort();
  });
  await c.addCookies([{ name: "yuutsu_google", value: "on", url: base }]);
  const p = await c.newPage();
  const visit = async (path) => {
    const res = await p.goto(path);
    assert.equal(res.status(), 200);
    await p.waitForTimeout(800);
  };
  const count = async () =>
    Number(
      (await db`select coalesce(sum(views),0) n from audience_daily`)[0].n,
    );
  const n = await count();
  await visit("/");
  await p
    .waitForResponse((r) => r.url().endsWith("/api/measurement"), {
      timeout: 4000,
    })
    .catch(() => {});
  await p.waitForTimeout(800);
  console.log("reader", (await count()) - n, tags);
  assert.equal(await count(), n + 1);
  assert.equal(tags, 1);
  const login = async () => {
    await visit("/admin");
    await p.locator("[name=password]").fill(process.env.LOCAL_PASSWORD);
    await p.locator("button[value=login]").click();
    await p.locator("button[value=logout]").waitFor({ state: "attached" });
  };
  const change = async (on) => {
    await visit("/admin/settings");
    const field = p.locator("input[name=exclude]");
    assert.equal(await field.isChecked(), !on);
    await field.setChecked(on);
    await p.locator("button[value=excludeBrowser]").click();
    await p
      .getByText(
        on ? /로그아웃 후 제외 설정 · 적용 중/ : /로그아웃 후 제외 설정 · 꺼짐/,
      )
      .waitFor();
    await p.locator("button[value=logout]").click();
    await p.locator("[name=password]").waitFor();
  };
  await login();
  await visit("/");
  assert.equal(await count(), n + 1);
  assert.equal(tags, 1);
  await change(true);
  await visit("/");
  assert.equal(await count(), n + 1);
  assert.equal(tags, 1);
  await login();
  await visit("/admin/analytics");
  assert.ok((await p.locator("body").innerText()).includes("자체 방문 통계"));
  await change(false);
  await visit("/");
  assert.equal(await count(), n + 2);
  assert.equal(tags, 2);
  console.log("PASS login, toggle, logout, analytics and re-enable");
} finally {
  await browser.close();
  await db.end();
}
