import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { sql } from "../lib/db";
import { readerRequest } from "../lib/traffic";
import { siteOrigin } from "../lib/site";
import { GET } from "../app/api/measurement/route";
import { POST } from "../app/api/audience/[id]/route";
import { koreaDay, dayAt } from "../lib/trend-metrics";
import { context } from "../lib/trend-candidates";
import { loadMetrics, contentSignals } from "../lib/content-metrics";
import { googleDayStart } from "../lib/traffic-period";
import { pageId } from "../lib/visitor";

assert.match(process.env.DATABASE_URL!, /127\.0\.0\.1:55432\/test_\d+$/);
after(async () => {
  // Other suites use the same disposable test database.
  await sql`update settings set traffic_since=null`;
  await sql`delete from analytics_snapshots where provider='ga4' and day=(now() at time zone 'Asia/Seoul')::date`;
  await sql.end();
});
const day = koreaDay();
function headers(cookie: string) {
  return {
    "sec-fetch-site": "same-origin",
    "sec-fetch-dest": "iframe",
    cookie,
    "content-type": "application/json",
    "x-reader-event": "1",
  };
}
const ga = (cookie: string) =>
  GET(
    new Request(siteOrigin + "/api/measurement", { headers: headers(cookie) }),
  );
async function visit(cookie = "", id = pageId(0), date = day) {
  const req = new Request(siteOrigin + "/api/audience/event", {
    method: "POST",
    headers: headers(cookie),
    body: JSON.stringify({
      nonce: randomUUID(),
      event: "view",
      source: "unknown",
      id,
      day: date,
    }),
  });
  assert.equal(
    (await POST(req, { params: Promise.resolve({ id: "event" }) })).status,
    204,
  );
}
test("production readers, editor login, persistent opt-out, GA consent and one-off cutover", async () => {
  const reset = readFileSync("scripts/ops/reset-reader-once.sql", "utf8");
  const run = () => sql.unsafe(reset).simple();
  const views = async () =>
    Number(
      (await sql`select coalesce(sum(views),0) n from audience_daily`)[0].n,
    );
  const old = await views();
  Object.assign(process.env, {
    VERCEL_ENV: "preview",
    ADMIN_USER_ID: "owner",
    GA4_MEASUREMENT_ID: "G-TEST1000",
    GA4_TRANSFER_NOTICE: "test",
    GA4_PRIVACY_APPROVED: "yes",
  });
  await visit();
  const consent = "yuutsu_google=on";
  assert.equal((await ga(consent)).status, 204);
  process.env.VERCEL_ENV = "production";
  const req = new Request(siteOrigin, { headers: headers("reader=token") });
  assert.equal(await readerRequest(req, async () => "owner"), false);
  assert.equal(await readerRequest(req, async () => "other"), true);
  for (const cookie of [
    "editor=token",
    "editor=token; manazashi_exclude=1",
    "manazashi_exclude=1",
  ]) {
    await visit(cookie);
    assert.equal((await ga(consent + "; " + cookie)).status, 204);
  }
  assert.equal((await ga("")).status, 204);
  const body = await (await ga(consent)).text();
  assert.match(body, /send_page_view:false/);
  assert.equal(body.match(/"event","page_view"/g)?.length, 1);
  await visit("yuutsu_analytics=off");
  await visit("", randomUUID());
  assert.equal(await views(), old);
  await visit();
  assert.equal(await views(), old + 1);
  assert.ok((await loadMetrics(day, day)).length);
  await sql`insert into analytics_snapshots values('ga4',(now() at time zone 'Asia/Seoul')::date,'[]'::jsonb) on conflict do nothing`;
  assert.ok((await context()).snapshots.some((x) => x.startsWith("ga4")));
  const [job] =
    await sql`insert into agent_runs(stage,status,input) values(2,'완료','{"input":{"performanceHints":[{"views":42}],"other":"keep"}}') returning id`;
  await run();
  const [audit] =
    await sql`select input,status from agent_runs where id=${job.id}`;
  assert.deepEqual(audit.input, { input: { other: "keep" } });
  assert.equal(audit.status, "완료");
  assert.ok(
    (
      await sql`select topic_hints from reader_archive.before_operator_filter`
    )[0].topic_hints.some((x: { id: string }) => x.id === job.id),
  );
  assert.equal(await views(), 0);
  assert.equal((await loadMetrics(day, day)).length, 0);
  assert.deepEqual(await contentSignals(), []);
  assert.equal(
    (await context()).snapshots.some((x) => x.startsWith("ga4")),
    false,
  );
  assert.equal(
    (await sql`select ${googleDayStart}::text d`)[0].d,
    dayAt(day, 1),
  );
  assert.equal(
    Number(
      (
        await sql`select sum((a->>'views')::int) n from reader_archive.before_operator_filter,jsonb_array_elements(daily)a`
      )[0].n,
    ),
    old + 1,
  );
  await visit("", "ffffffff-ffff-4fff-8fff-000000000001", dayAt(day, -1));
  assert.equal(await views(), 0);
  await visit();
  await run();
  assert.equal(await views(), 1);
});
