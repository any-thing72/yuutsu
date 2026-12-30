import test, { after } from "node:test";
import assert from "node:assert/strict";
import { sql, json } from "../lib/db";
import {
  formats,
  queueEdition,
  webTime,
  timesSchema,
  guardRelease,
  koreaDate,
} from "../lib/daily-edition";
import { defaults } from "../lib/model";
import { classify, googleAllowed, optedOut } from "../lib/visitor";
import { values, sum, periodFor } from "../lib/content-metrics";
assert.match(process.env.DATABASE_URL!, /55432\/test_\d+$/);
after(async () => {
  await sql.end();
});
test("independent defaults, legacy opt-out and source minimization", () => {
  assert.equal(optedOut("yuutsu_analytics=off"), true);
  assert.equal(googleAllowed("yuutsu_analytics=on"), false);
  assert.equal(googleAllowed("yuutsu_analytics=off; yuutsu_google=on"), true);
  assert.equal(
    classify(
      "https://m.blog.naver.com/private?q=name",
      "https://example.com",
      null,
    ),
    "blog",
  );
  assert.equal(
    classify("https://mygoogle.com/", "https://example.com", "personal-email"),
    "outside",
  );
  const v = values({
    ...sum([]),
    views: 10,
    measured: 5,
    reach90: 3,
    timed: 4,
    active_seconds: 120,
    read30: 2,
  });
  assert.equal(v.avg, 30);
  assert.equal(v.completion, 0.6);
  assert.equal(v.long, 0.5);
  assert.equal(values(sum([])).avg, null);
  assert.equal(
    periodFor({ from: "2025-03-01", to: "2025-03-31" }).previous,
    "2025-01-29",
  );
});
test("three independent editorial turns, one shared collection and bounded failures", async () => {
  const [orig] = await sql`select data from settings`;
  try {
    await sql`update settings set data='{"enabled":true,"daily":3}',last_run=null`;
    assert.equal(
      (await Promise.all([queueEdition(), queueEdition()])).filter(Boolean)
        .length,
      1,
    );
    const [collect] =
      await sql`select stage from pipeline_jobs where status='대기'`;
    assert.equal(collect.stage, 0);
    await sql`update pipeline_jobs set status='실패' where status='대기'`;
    for (const format of formats) {
      assert.equal(await queueEdition(), true);
      const [job] =
        await sql`select stage,context from pipeline_jobs where status='대기'`;
      assert.equal(job.stage, 2);
      assert.equal(job.context.library, true);
      assert.equal(job.context.edition, format);
      assert.equal(await queueEdition(), false);
      await sql`update pipeline_jobs set status='실패' where status='대기'`;
    }
    assert.equal(await queueEdition(), false);
    await sql`delete from pipeline_jobs where context ? 'editionDay'`;
    await sql`update settings set data='{"enabled":true,"daily":1}'`;
    assert.equal(await queueEdition(), true);
    await sql`update pipeline_jobs set status='실패' where status='대기'`;
    assert.equal(await queueEdition(), false);
  } finally {
    await sql`delete from pipeline_jobs where context ? 'editionDay'`;
    await sql`update settings set data=${json(orig.data)}::text::jsonb,last_run=null`;
  }
});
test("Korean slots skip occupied times and enforce the actual publication cap", async () => {
  assert.equal(defaults.daily, 3);
  assert.deepEqual(
    timesSchema.parse("19:00,08:00,13:00"),
    defaults.publishTimes,
  );
  assert.equal(timesSchema.safeParse("25:00").success, false);
  assert.equal(timesSchema.safeParse("08:00,08:00").success, false);
  await assert.rejects(
    sql.begin(async (t) => {
      const first = await webTime(t, "slot");
      assert.ok(first > new Date());
      assert.ok(
        defaults.publishTimes.includes(
          new Date(first.getTime() + 9 * 3600000).toISOString().slice(11, 16),
        ),
      );
      await t`insert into publication_jobs(channel,due) values('web',${first})`;
      assert.ok((await webTime(t, "slot")) > first);
      await t`update settings set data='{"daily":1}'`;
      assert.notEqual(koreaDate(await webTime(t, "slot")), koreaDate(first));
      await t`insert into publication_jobs(channel,due,status) values('web',now(),'발행')`;
      await assert.rejects(guardRelease(t), /한도/);
      throw Error("rollback fixtures");
    }),
    /rollback fixtures/,
  );
});

test("OpenAI usage counts cache once, keeps unknowns and uses distinct articles", async () => {
  const { tokens, tokenReport } = await import("../lib/token-usage");
  const { dayAt } = await import("../lib/trend-metrics");
  const today = "2026-12-30";
  const call = {
    id: "one",
    stage: 5,
    model: "snapshot",
    status: "완료",
    created: new Date(),
    day: today,
    article: "article",
    job: "job",
    usage: {
      input_tokens: 80,
      input_tokens_details: { cached_tokens: 40 },
      output_tokens: 20,
      total_tokens: 100,
    },
  };
  const r = tokenReport(
    [
      call,
      { ...call, id: "retry", status: "실패" },
      {
        ...call,
        id: "2",
        model: "other",
        article: "two",
        day: dayAt(today, -6),
        stage: 8,
      },
      {
        ...call,
        id: "3",
        article: "three",
        day: dayAt(today, -7),
        usage: null,
      },
      { ...call, id: "4", article: null, day: dayAt(today, -29) },
      { ...call, id: "5", day: dayAt(today, -30) },
    ],
    today,
  );
  assert.deepEqual(
    r.periods.map((x) => x.total),
    [200, 300, 400],
  );
  assert.deepEqual(
    r.periods.map((x) => x.calls),
    [2, 3, 5],
  );
  assert.equal(r.periods[2].missing, 1);
  assert.equal(r.periods[2].input, 320);
  assert.equal(r.periods[2].cached, 160);
  assert.equal(r.agents[0].average, 100);
  assert.equal(r.models.length, 2);
  assert.equal(r.articleAverage, 150);
  assert.equal(r.incomplete, 1);
  assert.equal(tokens(null).total, null);
  assert.equal(tokens({ input_tokens: 0 }).cached, null);
  assert.equal(
    tokens({ input_tokens_details: { cached_tokens: 0 } }).cached,
    0,
  );
  assert.equal(
    tokenReport([{ ...call, usage: null }], today).periods[0].total,
    null,
  );
});
