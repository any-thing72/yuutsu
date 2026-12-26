import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 920 });
    for (const route of [
      "/",
      "/article/reading-0",
      "/articles",
      "/search?q=우울",
      "/about",
      "/admin",
      "/admin/settings",
      "/account",
      "/features",
      "/books",
      "/concepts",
      "/admin/concepts",
      "/admin/collections",
      "/admin/sales",
      "/admin/channels",
      "/admin/x",
      "/admin/x?view=write",
      "/admin/x?view=candidates",
      "/admin/x?view=settings",
      "/admin/x?view=stats",
      "/admin/x?view=history",
      "/admin/edit/new",
      "/admin/sources",
      "/admin/runs",
    ]) {
      const res = await page.goto("http://127.0.0.1:3000" + route);
      assert.equal(res.status(), 200, route);
      if (
        route === "/admin" &&
        (await page.locator("[name=password]").count())
      ) {
        await page.fill("[name=password]", process.env.LOCAL_PASSWORD);
        await page.click("button");
        await page
          .getByRole("heading", { name: "검토 대기함" })
          .waitFor({ timeout: 6000 });
      }
      await page.evaluate(() => document.fonts.ready);
      const size = await page.evaluate(
        () => document.documentElement.scrollWidth,
      );
      assert.equal(size, width, route + " overflow " + size);
      await page.screenshot({
        path: ".local/" + width + route.replaceAll("/", "_") + ".png",
      });
    }
    console.log(width, "passed");
  }
} finally {
  await browser.close();
}
