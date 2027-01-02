import { chromium } from "playwright-core";
import assert from "node:assert/strict";

const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  page.setDefaultTimeout(8000);
  await page.goto("http://127.0.0.1:3119/admin");
  await page.fill("[name=password]", process.env.LOCAL_PASSWORD);
  await page.getByRole("button", { name: "로그인" }).tap();
  await page.locator(".desk-menu").waitFor();
  assert.equal(await page.locator('.newsroom #desk-links > div a').count(),8);
  assert.equal(await page.locator('a[href="/admin/topics"],a[href="/admin/rejected"]').count(),0);
  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    for (const selector of [".desk > .desk-menu", ".x-desk > .desk-menu"]) {
      const links = page.locator(selector + " a");
      assert.ok(await links.count());
      for (const link of await links.all()) {
        const href = await link.getAttribute("href");
        if (!(await link.isVisible())) await page.locator(".newsroom>button").tap();
        const box = await link.boundingBox();
        assert.ok(
          box.height >= 48 &&
            box.width >= 48 &&
            box.x >= 0 &&
            box.x + box.width <= width,
          href,
        );
        if (href === "/" || (await link.getAttribute("aria-current"))) continue;
        await link.tap({ position: { x: 5, y: 6 } });
        await page.waitForURL(new URL(href, page.url()).href);
        await page
          .locator(selector + ' a[aria-current=page][href="' + href + '"]')
          .waitFor({state:"attached"});
      }
      if (selector.startsWith(".desk ")) {
        if (!(await page.locator("#desk-links").isVisible())) await page.locator(".newsroom>button").tap();
        await page.locator('.newsroom a[href="/admin/channels"]').tap();
        await page.locator('.desk-related[href="/admin/x"]').tap();
        await page.locator(".x-desk > .desk-menu").waitFor();
      }
    }
    await page.screenshot({ path: ".local/tap-" + width + ".png" });
    console.log(width, "touch navigation passed");
  }
} finally {
  await browser.close();
}
