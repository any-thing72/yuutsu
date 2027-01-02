import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import postgres from "postgres";
const server = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-p", "3117", "-H", "127.0.0.1"],
  {
    stdio: "inherit",
    env: { ...process.env, LOCAL_PREVIEW: "0", PAYMENT_MODE: "mock" },
  },
);
const sql = postgres(process.env.DATABASE_URL);
const base = "http://127.0.0.1:3117";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  for (let i = 0; i < 30; i++) {
    try {
      await fetch(base);
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  const [a] = await sql`select * from articles where title='Revised' limit 1`;
  // The pipeline suite already published this fixture twice. Keep those
  // releases on a separate day from the browser's two publication checks.
  assert.match(process.env.DATABASE_URL, /127\.0\.0\.1:55432\/test_\d+$/);
  await sql`update publication_jobs set due=now()-interval '2 days',result=result-'releasedAt'
    where channel='web' and status='발행' and article_id=${a.id}`;
  const url = base + "/admin/edit/" + a.id;
  await sql`update articles set status='검토 대기',updated=now() where id=${a.id}`;
  await sql`insert into fact_checks(article_id,version,result) values(${a.id},${a.version},'{"pass":true,"reason":"UI fixture"}')`;
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => console.error(e.message));
  await page.setViewportSize({width:390,height:844});
  const historyUrl = base+"/api/editor-detail?kind=history&id="+a.id;
  assert.equal((await page.request.get(historyUrl)).status(),401);
  await page.goto(base+"/admin?review="+a.id);
  await page.getByRole("heading",{name:"편집국 로그인"}).waitFor();
  await page.goto(url);
  assert.equal(await page.locator("aside").count(), 0);
  await page.fill("[name=password]", process.env.LOCAL_PASSWORD);
  await page.click("button");
  await page.getByText("웹 승인", { exact: true }).waitFor();
  assert.equal(page.url(),url);
  await page.goto(base+"/admin?review="+a.id);
  await page.getByText("웹 승인", { exact: true }).waitFor();
  await page.getByText("수정 및 승인 이력",{exact:true}).click();
  await page.getByText("원고 버전 보기",{exact:true}).click();
  await page.locator("summary").filter({hasText:new RegExp("^버전 "+a.version+"$")}).first().waitFor();
  await page.goto(base+"/admin");
  await page.getByRole("heading", { name: "검토 대기함" }).waitFor();
  await page.waitForLoadState("networkidle");
  await page.context().setOffline(true);
  await page.locator("summary.row").filter({ hasText: "Revised" }).click();
  await page.getByText("웹 승인", { exact: true }).waitFor();
  assert.equal(page.url(),base+"/admin");
  await page.context().setOffline(false);
  await page.getByText("웹 승인", { exact: true }).waitFor();
  // Rejection requires an explicit destructive action, including on mobile.
  const [candidateDraft] = await sql`insert into articles(title,category,status)
    values('모바일 반려 확인','창작','검토 대기') returning id`;
  await sql`insert into article_versions(article_id,version,data)
    select ${candidateDraft.id},1,jsonb_set(data,'{title}','"모바일 반려 확인"')
    from article_versions where article_id=${a.id} and version=${a.version}`;
  await page.reload();
  const entry = page.locator(".review-entry").filter({hasText:"모바일 반려 확인"});
  const reject = entry.locator(".reject-draft summary");
  await reject.click();
  await reject.click();
  assert.equal(await entry.getByText("반려하고 삭제").isVisible(),false);
  await reject.click();
  await entry.getByText("반려하고 삭제").click();
  await entry.waitFor({state:"detached"});
  assert.equal((await sql`select 1 from articles where id=${candidateDraft.id}`).length,0);
  assert.equal((await sql`select 1 from article_versions where article_id=${candidateDraft.id}`).length,0);
  await page.locator("summary.row").filter({ hasText: "Revised" }).click();
  await page.getByText("웹 승인", { exact: true }).waitFor();
  const titleField = page.getByLabel("제목", { exact: true });
  const originalTitle = await titleField.inputValue();
  const save = page.getByText("저장 후 재검증", { exact: true });
  assert.ok(await save.isDisabled());
  await titleField.fill("수정 중");
  await page.locator(".unsaved").waitFor();
  assert.ok(await page.locator(".review-entry:has(.unsaved) .reject-draft").isHidden());
  assert.ok(await page.getByText("웹 승인", { exact: true }).isHidden());
  await titleField.fill(originalTitle);
  await page.getByText("웹 승인", { exact: true }).waitFor();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 930 });
    await page.evaluate(() => document.fonts.ready);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    await page.screenshot({ path: ".local/review" + width + ".png" });
  }
  const reader = await browser.newPage();
  const article = base + "/article/" + a.id;
  await reader.goto(article);
  assert.equal(await reader.locator("article").count(), 0);
  // Both the evidence and the web approval form must work without hydration.
  const plain = await browser.newPage({
    storageState: await page.context().storageState(),
    javaScriptEnabled:false, isMobile:true, hasTouch:true, viewport:{width:390,height:844},
  });
  plain.setDefaultTimeout(10000);
  await plain.goto(base+"/admin");
  await plain.locator("summary.row").filter({hasText:"Revised"}).tap();
  await plain.getByText("AI 팩트체크",{exact:true}).waitFor();
  await plain.getByText("웹 승인", { exact: true }).tap();
  await plain.getByText("발행 요청", {exact:true}).waitFor({state:"attached"});
  await plain.locator("summary.row").filter({hasText:"Revised"}).tap();
  await plain.getByText("발행 요청", {exact:true}).waitFor();
  assert.equal((await sql`select status from articles where id=${a.id}`)[0].status,"승인");
  assert.equal((await sql`select 1 from published where id=${a.id}`).length,0);
  await plain.close();
  await page.reload();
  await page.locator("details.inbox-review:not([open]) > summary.row").filter({hasText:"Revised"}).click();
  await page.getByText("발행 요청", { exact: true }).click();
  await page.locator("summary.row").filter({hasText:"Revised"}).waitFor({state:"detached"});
  await page.goto(url);
  await page.getByText("웹 발행·승인 취소").waitFor();
  await page
    .getByText(/버전 .*발행$/)
    .first()
    .waitFor();
  await reader.goto(article);
  assert.equal(await reader.locator("article h1").textContent(), "Revised");
  const panel = page
    .locator("details")
    .filter({
      has: page.locator("summary").filter({ hasText: "네이버 프리미엄콘텐츠" }),
    })
    .first();
  async function expand() {
    if (!(await panel.evaluate((el) => el.open)))
      await panel.locator("summary").first().click();
  }
  await expand();
  await page.getByText("원문 서식 변환").click();
  await page
    .locator("button[value=naverApprove]")
    .waitFor({ state: "attached" });
  await expand();
  const file = base + "/api/naver/" + a.id + "?file=zip";
  assert.equal((await page.request.get(file)).status(), 404);
  await page.getByText("저장된 네이버 원고 승인").click();
  await page
    .locator("button[value=naverRecord]")
    .waitFor({ state: "attached" });
  await expand();
  assert.equal((await reader.request.get(file)).status(), 404);
  assert.equal(
    (await (await page.request.get(file)).body()).subarray(0, 2).toString(),
    "PK",
  );
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({ path: ".local/nv-editor.png" });
  await panel
    .locator("[name=url]")
    .fill("https://contents.premium.naver.com/test/channel/contents/12345");
  await panel.locator("[name=posted]").fill("2025-01-01T09:00");
  await panel.locator("[name=confirmed]").check();
  await page.getByText("발행 완료 기록").click();
  await page
    .locator("summary")
    .filter({ hasText: "발행 확인" })
    .first()
    .waitFor();
  await reader.reload();
  await reader.getByText("네이버 프리미엄콘텐츠에서 읽기").waitFor();
  const clicked = await reader.request.get(base + "/api/audience/" + a.id, {
    maxRedirects: 0,
  });
  assert.equal(clicked.status(), 302);
  const [counts] = await sql`select * from audience_daily where target=${a.id}`;
  assert.equal(counts, undefined, "local review does not create reader traffic");
  await page
    .context()
    .grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  const [edition] =
    await sql`select article_id,revision from channel_posts where channel='naver' and posts->>'title'='수정본'`;
  const packageUrl = base + "/api/naver/" + edition.article_id + "?file=zip";
  const zip = unzipSync(await (await page.request.get(packageUrl)).body());
  await page.goto(base + "/admin/edit/" + edition.article_id);
  await expand();
  for (const [label, name] of [
    ["제목", "제목.txt"],
    ["본문", "본문.txt"],
    ["참고문헌", "참고문헌.txt"],
  ]) {
    await panel
      .getByRole("button", { name: label + " 복사", exact: true })
      .click();
    await page.waitForFunction(
      async (text) => (await navigator.clipboard.readText()) === text,
      strFromU8(zip[name]),
    );
  }
  await panel.getByText(/네이버 원고 미리보기/).click();
  await panel.getByLabel("복사할 문단").selectOption("1");
  await panel.getByText("선택 문단 복사").click();
  await page.waitForFunction(
    async () =>
      (await navigator.clipboard.readText()) ===
      "원문 그대로 12.50%와 25.00%를 비교합니다.",
  );
  await panel.locator("img").nth(1).scrollIntoViewIfNeeded();
  await panel
    .locator("img")
    .nth(1)
    .evaluate((el) => el.decode());
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await panel
    .locator(".package-download")
    .evaluate((el) => el.scrollIntoView({ block: "start" }));
  await page.waitForTimeout(2600);
  await page.screenshot({ path: ".local/package-mobile.png" });
  await page.goto(base + "/admin/channels");
  await page.getByText("네이버 패키지 일괄 다운로드").click();
  const batch = page.locator('form[action="/api/naver/batch"]');
  await batch.locator("input").first().check();
  await batch.locator("input").nth(1).check();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    batch.locator("button").click(),
  ]);
  assert.equal(await download.failure(), null);
  console.log(
    "Korean clipboard, references, paragraph, mobile PNG and batch ZIP passed",
  );
  const reports = await page.goto(base + "/admin/sales");
  assert.equal(reports.status(), 200);
  await page.getByText("Revised").first().waitFor();
  await page.goto(url);
  await page.getByLabel("제목", { exact: true }).fill("수정 테스트");
  await page.getByText("저장 후 재검증").click();
  await page
    .getByText(/버전 .*팩트체크 대기/)
    .first()
    .waitFor();
  await page.getByText(/네이버 패키지 버전/).waitFor();
  assert.equal((await page.request.get(file)).status(), 404);
  await reader.reload();
  assert.equal(await reader.locator("article").count(), 0);
  const skip = page.getByText("AI 재검증 없이 웹 승인", { exact: true });
  await skip.click();
  await page.getByText("발행 요청", { exact: true }).waitFor();
  assert.equal(
    (
      await sql`select status from pipeline_jobs where context->>'article'=${a.id} order by created desc limit 1`
    )[0].status,
    "취소",
  );
  await page
    .getByLabel("제목", { exact: true })
    .fill("하루를 돌아보면 어떤 순간이 먼저 떠오를까?");
  await page.getByText("AI 재검증 없이 저장", { exact: true }).click();
  await skip.click();
  await page.getByText("발행 요청", { exact: true }).click();
  await page
    .getByText(/버전 .*발행$/)
    .first()
    .waitFor();
  assert.equal(
    (await sql`select data->>'title' title from published where id=${a.id}`)[0]
      .title,
    "하루를 돌아보면 어떤 순간이 먼저 떠오를까?",
  );
  assert.equal(
    (
      await sql`select 1 from fact_checks f join articles a on a.id=f.article_id and a.version=f.version where a.id=${a.id}`
    ).length,
    0,
  );
  assert.equal(
    (
      await sql`select 1 from pipeline_jobs where context->>'article'=${a.id} and status in ('대기','실행 중')`
    ).length,
    0,
  );
  const [linked] =
    await sql`select * from x_posts where source=${a.id} and version=(select version from articles where id=${a.id})`;
  assert.equal(linked.state, "검토 대기");
  assert.equal(linked.approval, null);
  assert.equal(linked.due, null);
  await page.locator('a[href="/admin/x/' + linked.id + '"]').click();
  await page.getByText("참고 기사와 근거 확인 ↗").waitFor();
  assert.equal(
    await page
      .locator('select[name=source] option[value="' + a.id + '"]')
      .count(),
    1,
  );
  console.log("Editor browser workflow passed");
  const [locked] = await sql`select id from published where paid`;
  const [open] = await sql`select id from published where not paid`;
  await reader.setViewportSize({ width: 390, height: 844 });
  reader.setDefaultTimeout(8000);
  const paidUrl = base + "/article/" + locked.id;
  for (const url of [
    paidUrl,
    base + "/",
    base + "/search?q=secret-content",
    base + "/features",
    base + "/articles",
  ]) {
    const res = await reader.goto(url);
    assert.equal(res.status(), url===paidUrl || url===base+"/features" ? 404 : 200);
    assert.ok(!(await res.text()).includes("secret-content-4829"));
  }
  await reader.goto(base + "/account");
  await reader.fill("input[name=email]", "mobile@example.org");
  await reader.fill("input[name=password]", "only-for-tests-12345");
  await reader.getByText("무료 회원가입").click();
  await reader.getByRole("heading", { name: "내 서재" }).waitFor();
  await reader.goto(base + "/search");
  await reader.fill("[name=q]", "검증용 무료");
  await reader.locator("main .search button").click();
  await reader.locator(".stories a").first().click();
  await reader.getByText("읽기 테스트").waitFor();
  await reader.waitForTimeout(800);
  await reader.getByRole("button", { name: "북마크", exact: true }).click();
  await reader.getByText("북마크 해제").waitFor();
  await reader.goto(base + "/account");
  assert.equal(await reader.getByText("검증용 무료 기사").count(), 2);
  await reader.screenshot({ path: ".local/mobile-shelf.png" });
  assert.equal(
    await reader.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await reader.goto(paidUrl);
  assert.equal(await reader.locator("article").count(),0);
  assert.equal(
    await reader.getByText(/결제|구매하기|구독|secret-content-4829/).count(),
    0,
  );
  assert.equal(await reader.locator('a[href*="audience"]').count(), 0);
  assert.equal(
    (await reader.request.post(base + "/api/portone")).status(),
    410,
  );
  const visitor = await browser.newPage();
  assert.ok(
    !(await (await visitor.goto(paidUrl)).text()).includes(
      "secret-content-4829",
    ),
  );
  assert.ok(
    !(await (await visitor.goto(base + "/account")).text()).includes(
      "mobile@example.org",
    ),
  );
  console.log(
    "Mobile signup, search, history, bookmark, billing pause and anonymous isolation passed",
  );
  await page.goto(base + "/admin/x?view=write");
  await page.selectOption("select[name=kind]", "공감형");
  await page.fill("textarea[name=body]", "이 만화는 반드시 사야 한다.");
  await page.getByText("검토용 원고 저장").click();
  await page.getByRole("alert").waitFor();
  assert.match(await page.inputValue("textarea[name=body]"), /반드시/);
  await page.fill(
    "textarea[name=body]",
    "책갈피를 꽂으려다 다음 장 첫 대사를 읽고 다시 자리에 앉는다.",
  );
  await page.getByText("검토용 원고 저장").click();
  await page.getByText("X 발행 승인", { exact: true }).waitFor();
  const xPlain = await browser.newPage({
    storageState: await page.context().storageState(),
    javaScriptEnabled:false, isMobile:true, hasTouch:true, viewport:{width:390,height:844},
  });
  xPlain.setDefaultTimeout(8000);
  await xPlain.goto(page.url());
  for (const k of ["original", "safe", "verified"])
    await xPlain.check("input[name=" + k + "]");
  await xPlain.getByText("X 발행 승인", {exact:true}).tap();
  await xPlain.locator("button[value=schedule]").waitFor();
  await xPlain.close();
  await page.reload();
  await page.locator("button[value=schedule]").waitFor();
  await page.locator("button[value=schedule]").click();
  await page.getByText(/발행 예정/).waitFor();
  await page.getByText("예약·승인 취소").click();
  await page.getByText("X 발행 승인", { exact: true }).waitFor();
  await page.goto(base + "/admin/x?view=candidates");
  await page.getByText("이 후보로 편집", { exact: false }).first().waitFor();
  const candidate = page.getByText("이 후보로 편집", { exact: false }).first();
  const selectedText = await candidate.evaluate(el => el.firstChild.textContent.trim());
  assert.ok(selectedText);
  await candidate.click();
  await page.waitForURL(/view=write&run=/);
  assert.equal(await page.inputValue("textarea[name=body]"), selectedText);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 960 });
    for (const view of ["list", "candidates", "stats", "settings", "history"]) {
      await page.goto(base + "/admin/x?view=" + view);
      await page.evaluate(() => document.fonts.ready);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
      await page.screenshot({
        path: ".local/x-" + view + width + ".png",
        fullPage: true,
      });
    }
  }
  console.log(
    "X manual writing, safety, approval, schedule, cancellation, candidate selection, responsive views passed",
  );
} finally {
  await sql.end();
  await browser.close();
  server.kill();
}
