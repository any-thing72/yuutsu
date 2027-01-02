import test, { after } from "node:test";
import assert from "node:assert/strict";
import { sql } from "../lib/db";
import { analyse, dayAt, koreaDay } from "../lib/trend-metrics";
import { refreshTrends } from "../lib/naver-trends";
import { dashboardData, trendInput } from "../lib/trend-evidence";
import { discover } from "../lib/trend-candidates";
import { score } from "../lib/pipeline";
import { defaults } from "../lib/model";
import { manage } from "../lib/manage";

assert.match(process.env.DATABASE_URL!, /55432\/test_\d+$/);
after(() => sql.end());
await sql`update settings set magazine_since=now()-interval '200 days'`
const day = koreaDay(),
  end = dayAt(day, -1);
const series = (value: number, n = 762) =>
  Array.from({ length: n }, (_, i) => ({
    period: dayAt(end, -i),
    ratio: value,
  }));
test("same-window normalization, missing days, seasonal repetition and spikes", () => {
  const points = series(20),
    ref = series(40);
  const m = analyse(points, ref, end);
  assert.equal(m.month.relative, 0.5);
  assert.equal(
    analyse(series(10), series(20), end).quarter.relative,
    m.quarter.relative,
  );
  assert.equal(analyse(points, [], end).month.relative, null);
  assert.equal(analyse(points, series(0), end).week.relative, null);
  assert.equal(analyse(points.slice(1), ref, end).week.index, null);
  const delayed=analyse(points.slice(1),ref.slice(1),end)
  assert.equal(delayed.asOf,dayAt(end,-1))
  assert.equal(delayed.month.relative,0.5)
  const sparse=analyse(points.slice(2),ref.slice(1),end)
  assert.equal(sparse.asOf,dayAt(end,-1))
  assert.equal(sparse.month.relative,null)
  assert.equal(sparse.month.observed,29)
  assert.equal(m.sustained, 1);
  points[0].ratio = 100;
  assert.equal(analyse(points, ref, end).spike, true);
  assert.equal(analyse(points, ref, end).week.change, 57.143);
  const winter = series(10).map((x) => ({
    ...x,
    ratio: x.period.slice(5, 7) === "01" ? 50 : 10,
  }));
  assert.deepEqual(analyse(winter, ref, end).seasonal, [1]);
  assert.ok(
    discover("manga", "논문").some((x) =>
      x.terms.includes("일본 만화"),
    ),
  );
  assert.ok(discover("만화 속 기호학", "기사").some((x) => x.name === "기호학"));
});
test("Hub contract, server credentials, retry budget, cache and evidence", async () => {
  delete process.env.NAVER_API_CLIENT_ID;
  await refreshTrends(true);
  assert.equal(
    (await sql`select state from trend_settings`)[0].state,
    "인증정보 없음",
  );
  process.env.NAVER_API_CLIENT_ID = "fixture-id";
  process.env.NAVER_API_CLIENT_SECRET = "fixture-secret";
  const calls: Request[] = [];
  const original = global.fetch;
  global.fetch = async (url, init) => {
    const req = new Request(url, init);
    calls.push(req);
    if (calls.length === 1) return new Response("", { status: 503 });
    const b = await req.clone().json();
    return Response.json({
      ...b,
      results: b.keywordGroups.map((g: { groupName: string }, i: number) => ({
        title: g.groupName,
        data: series(i ? 20 : 40),
      })),
    });
  };
  try {
    await sql`update trend_settings set budget=2`;
    await Promise.all([refreshTrends(), refreshTrends()]);
    assert.equal(calls.length, 2);
    const req = calls[1];
    assert.equal(
      req.url,
      "https://naverapihub.apigw.ntruss.com/search-trend/v1/search",
    );
    assert.equal(req.method, "POST");
    assert.equal(req.headers.get("x-ncp-apigw-api-key-id"), "fixture-id");
    assert.equal(req.headers.get("x-ncp-apigw-api-key"), "fixture-secret");
    assert.equal(req.headers.get("content-type"), "application/json");
    const body = await req.json();
    assert.equal(body.timeUnit, "date");
    assert.equal(body.endDate, end);
    assert.equal(body.keywordGroups.length, 5);
    assert.deepEqual(body.keywordGroups[0].keywords, ["만화"]);
    assert.equal((await sql`select * from trend_series`).length, 4);
    await refreshTrends();
    assert.equal(calls.length, 2);
    await sql`update trend_settings set budget=30`;
    await refreshTrends();
    await refreshTrends();
    assert.equal(calls.length, 3);
    assert.ok(
      !JSON.stringify(await sql`select * from trend_calls`).includes(
        "fixture-secret",
      ),
    );
    const panel = await dashboardData();
    assert.equal(panel.groups.filter((g) => g.metrics).length, 5);
    const t = await trendInput(
      3,
      "서사학은 왜 생길까?",
      ["서사이론"],
      crypto.randomUUID(),
    );
    assert.ok(t?.entries[0].research);
    // Simulate stored rows from before asOf existed, with no data on the requested last day.
    const late=dayAt(end,-1)
    const {interest}=await import("../lib/interest")
    await sql`update trend_calls set reference_points=reference_points - (jsonb_array_length(reference_points)-1) where state='완료'`
    await sql`update trend_series set metrics=metrics-'asOf', points=points - (jsonb_array_length(points)-1)`
    const shifted=await dashboardData()
    for(const period of [7,30,90] as const){
      const board=interest(shifted.groups,period,day,shifted.readerDay)
      assert.equal(board.latest,end)
      assert.equal(board.naver.length,5)
    }
    assert.equal(shifted.groups.find(g=>g.metrics)!.points.length,90)
    const delayed=await trendInput(3,"서사학은 왜 생길까?",["서사이론"],crypto.randomUUID())
    assert.equal(delayed?.entries[0].asOf,late)
    assert.equal(calls.length,3)
    await sql`update trend_calls set reference_points=${sql.json(series(40).reverse())} where state='완료'`
    await sql`update trend_series set points=${sql.json(series(20).reverse())}`

    const raw = {
      ratings: [1, 1, 1, 1, 1],
      reason: "검증",
      fatal: false,
      duplicate: false,
    };
    const applied = score(raw, defaults, 0, t);
    assert.equal(applied.naver?.name, "서사학");
    assert.ok(applied.total < 100);
    assert.equal(
      score({ ...raw, fatal: true }, defaults, 0, t).accepted,
      false,
    );
    assert.equal(
      score({ ...raw, duplicate: true }, defaults, 0, t).accepted,
      false,
    );
    assert.equal(score(raw, defaults).total, 100);
    await sql`update trend_settings set exploration=100`;
    assert.equal(
      await trendInput(3, "서사학", [], crypto.randomUUID()),
      undefined,
    );
    const g = panel.groups[0];
    const f = new FormData();
    for (const [k, v] of Object.entries({
      op: "trendGroup",
      id: g.id,
      name: g.name,
      terms: "새 용어, 다른 표현",
    }))
      f.set(k, v);
    await manage("test", f);
    const [edited] = await sql`select * from trend_groups where id=${g.id}`;
    assert.equal(edited.enabled, false);
    assert.notEqual(edited.revision, g.revision);
  } finally {
    global.fetch = original;
  }
});

test("Google sources stay separate, agent terms join discovered groups and an auth error does not block scoring", async () => {
  const { importAudience } = await import("../lib/google-audience");
  const { generateKeyPairSync } = await import("node:crypto");
  const { discoverGroups, context } = await import("../lib/trend-candidates");
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const id = crypto.randomUUID();
  process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({
    client_email: "fixture@example.com",
    private_key: privateKey.export({ format: "pem", type: "pkcs8" }),
  });
  process.env.GA4_PROPERTY_ID = "123";
  process.env.GSC_SITE_URL = "https://example.com/";
  const original = global.fetch;
  await sql`insert into articles(id,title,category,status) values(${id},'기호학 연구','산업','발행')`;
  await sql`insert into published(id,data) values(${id},'{"title":"기호학 연구","blocks":[]}')`;
  let calls = 0;
  global.fetch = async (url, init) => {
    calls++;
    if (String(url).includes("oauth2.googleapis"))
      return Response.json({ access_token: "test" });
    if (String(url).includes("analyticsdata"))
      return Response.json({
        rows: [
          {
            dimensionValues: [
              { value: "/article/" + id },
              { value: end.replaceAll("-", "") },
            ],
            metricValues: [{ value: "44" }, { value: "100" }],
          },
        ],
      });
    if (String(url).includes("searchAnalytics")) {
      const { dimensions } = JSON.parse(String(init?.body));
      const date = dayAt(koreaDay(), -3);
      if (dimensions.length === 1)
        return Response.json({ rows: [{ keys: [date] }] });
      if (dimensions.includes("page"))
        return Response.json({
          rows: [
            {
              keys: [
                date,
                ...(dimensions.includes("query") ? ["만화 속 기호학"] : []),
                "https://example.com/article/" + id + "?key=secret",
              ],
              impressions: 22,
              clicks: 3,
              position: 5,
            },
          ],
        });
      return Response.json({
        rows: [
          {
            keys: [date, "만화 속 기호학"],
            impressions: 22,
            clicks: 3,
            position: 5,
          },
          {
            keys: [date, "personal@example.com"],
            impressions: 40,
            clicks: 8,
            position: 1,
          },
        ],
      });
    }
    return new Response("fixture-secret", { status: 401 });
  };
  try {
    await importAudience();
    assert.equal(calls, 6);
    await importAudience();
    assert.equal(calls, 6);
    const data = await context();
    assert.equal(data.snapshots.length, 2);
    assert.equal(data.queries.length, 1);
    const { SearchBoard } = await import("../app/search-board");
    const { renderToStaticMarkup } = await import("react-dom/server");
    for (const n of [7, 30, 90] as const) {
      const html = renderToStaticMarkup(await SearchBoard({ n }));
      assert.match(html, /만화 속 기호학/);
      assert.ok(html.includes("/article/" + id));
      assert.match(html, /13.64/);
      assert.match(html, />44</);
      assert.doesNotMatch(html, /personal@|secret/);
    }
    await sql`insert into topics(question,data) values('감정둔화란 무엇일까?', '{"readerTerms":["감정둔화","감정이 잘 느껴지지 않음"]}')`;
    await discoverGroups();
    assert.equal(
      (
        await sql`select name from trend_groups where name in ('기호학','감정둔화')`
      ).length,
      2,
    );
    await sql`update trend_settings set exploration=0`;
    const input = await trendInput(
      3,
      "기호학을 꾸는 이유",
      [],
      crypto.randomUUID(),
    );
    const search = input?.searchConsole.find((g) => g.name === "기호학");
    assert.equal(search?.impressions, 22);
    assert.equal(search?.clicks, 3);
    assert.equal(search?.articles, 1);
    assert.equal(search?.gaViews, 44);
    await refreshTrends();
    assert.equal(
      (await sql`select state from trend_settings`)[0].state,
      "HTTP 401",
    );
    assert.equal(
      await trendInput(3, "어떤 주제일까?", [], crypto.randomUUID()),
      undefined,
    );
    assert.ok(
      !JSON.stringify(await sql`select * from trend_calls`).includes(
        "fixture-secret",
      ),
    );
  } finally {
    global.fetch = original;
  }
});

test("selection job stores matching demand in the topic evaluation and agent input", async () => {
  const { step, libraryIds } = await import("../lib/pipeline");
  const [source] = await libraryIds(2);
  const [job] =
    await sql`insert into pipeline_jobs(stage,until_stage,context) values(2,3,'{"library":true}') returning id`;
  await sql`update settings set data=data||'{"enabled":true,"budget":100}'::jsonb`;
  await sql`update trend_settings set budget=0,exploration=0`;
  const [g] =
    await sql`select name from trend_groups join trend_series using(revision) where enabled and name<>'만화잡지' limit 1`;
  const original = global.fetch;
  let stage = 2;
  const [{ id: articleId }] =
    await sql`insert into articles(title,category,status) values('수면','산업','발행') returning id`;
  await sql`insert into published(id,data) values(${articleId},${JSON.stringify({ title: g.name, blocks: [] })}::text::jsonb)`;
  const { aggregateDays } = await import("../lib/interest");
  const ga = aggregateDays(
    [{ id: articleId, date: end, views: 55, seconds: 240 }],
    day,
  );
  await sql`update analytics_snapshots set payload=${JSON.stringify(ga)}::text::jsonb where provider='ga4'`;
  await sql`insert into audience_daily(target,day,views,active_seconds,timed) values(${articleId},${end},45,450,40)`;
  const proposal = {
    interestPlans: [
      {
        days: 30,
        analysis: "두 독자층의 관심",
        acquisition: "첫 질문",
        retention: "심화 질문",
      },
    ],
    question: g.name + "은 언제 달라질까?",
    readerTerms: [g.name, "기분 변화"],
    knowledge: "발견",
    value: "가치",
    difference: "차이",
    search: "research",
    ids: [source],
  };
  const review = {
    comparison: {
      closest: "A1",
      overlap: "주제만 동일",
      newFinding: "새 측정",
      repeatsCore: false,
    },
    ratings: [1, 1, 1, 1, 1],
    fatal: false,
    duplicate: false,
    reason: "확인",
  };
  global.fetch = async () =>
    Response.json({
      object: "response",
      status: "completed",
      output: [
        {
          type: "message",
          content: [
            {
              type: "output_text",
              text: JSON.stringify(stage === 2 ? proposal : review),
            },
          ],
        },
      ],
      usage: { input_tokens: 50, output_tokens: 20 },
    });
  try {
    await step(undefined, job.id);
    stage = 3;
    await step(undefined, job.id);
    const [record] =
      await sql`select evaluation,data from topics where question=${proposal.question}`;
    assert.equal(record.evaluation?.naver?.name, g.name);
    assert.deepEqual(record.data.readerTerms, proposal.readerTerms);
    assert.equal(record.data.interestPlans[0].end, end);
    const [agent] =
      await sql`select input->'input'->'audienceComparison' comparison from agent_runs where job_id=${job.id} and stage=2`;
    assert.deepEqual(
      agent.comparison.map((x: { days: number }) => x.days),
      [7, 30, 90],
    );
    const inputs =
      await sql`select input->'input'->'naverDemand' d from agent_runs where job_id=${job.id}`;
    assert.equal(inputs.length, 2);
    assert.ok(inputs.every((x) => x.d?.length));
  } finally {
    global.fetch = original;
  }
});

test("TOP 10 uses the same groups, separates periods and withholds incomparable changes", async () => {
  const { aggregateDays, interest, periods } = await import("../lib/interest");
  const [timing] = aggregateDays(
    [1, 7, 8, 14, 30, 31, 60, 90, 91, 180].map((age) => ({
      id: "a",
      date: dayAt(day, -age),
      views: 1,
      seconds: 60,
    })),
    day,
  );
  assert.deepEqual(
    periods.map((n) => [
      timing.windows[n].current.views,
      timing.windows[n].previous.views,
    ]),
    [
      [2, 2],
      [5, 2],
      [8, 2],
    ],
  );
  const groups = Array.from({ length: 12 }, (_, i) => {
    const [a] = aggregateDays(
      [
        { id: "a", date: end, views: i + 1, seconds: 60 },
        { id: "a", date: dayAt(day, -8), views: 12 - i, seconds: 60 },
      ],
      day,
    );
    const metrics = analyse(
      series(12 - i).map((p, j) => ({ ...p, ratio: j >= 7 ? i + 1 : p.ratio })),
      series(20),
      end,
    );
    return {
      name: "주제" + i,
      day: new Date(day),
      metrics,
      enabled: true,
      actual: { windows: a.windows, articles: i ? 1 : 0 },
    };
  });
  const board = interest(groups, 7, day, day);
  assert.equal(board.naver.length, 10);
  assert.equal(board.readers.length, 10);
  assert.equal(board.naver[0].change, 11);
  assert.equal(board.naver[0].label, "네이버 상위");
  assert.equal(board.readers[0].label, "자체 독자 상위");
  assert.equal(board.naver[3].label, "공통 관심");
  assert.equal(board.acquisition[0].articles, 0);
  assert.equal(board.retention[0].name, "주제11");
  assert.equal(interest(groups, 7, day, dayAt(day, -1)).comparable, false);
  groups[0].enabled = false;
  groups[1].metrics.week.previousRelative = null;
  const missing = interest(groups, 7, day, day);
  assert.equal(missing.naver[0].change, null);
  assert.equal(missing.naver[0].name, "주제1");
  assert.equal(interest(groups, 30, day, undefined).readers.length, 0);
});

test("Search Console aggregates observed pairs only, without parameters or visitor identifiers", async () => {
  const { aggregateSearch, ranked } = await import("../lib/search-console");
  const id = crypto.randomUUID(),
    site = "https://example.com/";
  const row = (
    age: number,
    impressions: number,
    clicks: number,
    position: number,
    query = "수면",
  ) => ({
    keys: [
      dayAt(end, -age),
      query,
      site + "article/" + id + "?q=private-input#secret",
    ],
    impressions,
    clicks,
    position,
  });
  const rows = [
    row(0, 10, 1, 1),
    row(6, 30, 3, 5),
    row(7, 10, 2, 6),
    row(88, 10, 0, 7),
    row(179, 10, 0, 8),
    row(1, 4, 1, 2, "제외"),
    row(1, 30, 4, 5, "private@example.org"),
  ];
  const out = aggregateSearch(
    rows,
    end,
    ["query", "page"],
    site,
    new Set([id]),
  );
  assert.equal(out.length, 1);
  const windows = out[0].windows;
  assert.deepEqual(windows[7].current, {
    impressions: 40,
    clicks: 4,
    ctr: 0.1,
    position: 4,
  });
  assert.equal(windows[7].previous?.clicks, 2);
  assert.equal(windows[30].previous, undefined);
  assert.equal(windows[90].current?.impressions, 60);
  assert.equal(windows[90].previous?.impressions, 10);
  assert.equal(ranked(out, 30)[0].id, id);
  assert.equal(
    aggregateSearch(rows, end, ["query", "page"], site, new Set()).length,
    0,
  );
  assert.doesNotMatch(JSON.stringify(out), /secret|private|example/);
});
