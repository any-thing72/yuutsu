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
  const base = "http://127.0.0.1:3119/admin/";
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    for (const [path, field, bad, good] of [
      ["settings", "weights", "50,40", "30,30,20,10,10"],
      ["x?view=settings", "empathy", "75", "50"],
    ]) {
      await page.goto(base + path);
      const form = page.locator("form.settings-form");
      const button = form.locator("button");
      const input = form.locator('[name="' + field + '"]');
      const toggle = form.locator("input[type=checkbox]");
      const initial = await toggle.isChecked();
      await toggle.locator("..").tap();
      assert.notEqual(await toggle.isChecked(), initial);
      await input.fill(bad);
      await button.tap({ position: { x: 8, y: 8 } });
      await form.locator("[role=alert]").waitFor();
      assert.equal(await input.inputValue(), bad);
      await input.fill(good);
      await button.tap({ position: { x: 8, y: 8 } });
      await form.getByText("설정을 저장했습니다.").waitFor();
      await page.screenshot({ path: ".local/save-" + field + width + ".png" });
      await page.reload();
      assert.equal(await toggle.isChecked(), !initial);
      console.log(width, path, "touch, validation, save, reload passed");
    }
  }
} finally {
  await browser.close();
}
