import { spawnSync } from "node:child_process";
import postgres from "postgres";
import { readFileSync } from "node:fs";
const url = new URL(process.env.DATABASE_URL);
if (url.hostname !== "127.0.0.1" || url.port !== "55432")
  throw Error("Local only");
const db = postgres(url.href);
const name = "test_" + Date.now();
await db.unsafe("create database " + name);
url.pathname = "/" + name;
const test = postgres(url.href);
try {
  await test
    .unsafe(
      readFileSync("supabase/migrations/202609010001_editorial.sql", "utf8"),
    )
    .simple();
  await test
    .unsafe(
      readFileSync("supabase/migrations/202609020001_membership.sql", "utf8"),
    )
    .simple();
  await test
    .unsafe(
      readFileSync("supabase/migrations/202609030001_kakaopay.sql", "utf8"),
    )
    .simple();
  await test
    .unsafe(readFileSync("supabase/migrations/202609040001_naver.sql", "utf8"))
    .simple();
  await test
    .unsafe(
      readFileSync("supabase/migrations/202609050001_packages.sql", "utf8"),
    )
    .simple();
  await test
    .unsafe(readFileSync("supabase/migrations/202609060001_x.sql", "utf8"))
    .simple();
  await test
    .unsafe(
      readFileSync("supabase/migrations/202609070001_x_oauth.sql", "utf8"),
    )
    .simple();
  await test
    .unsafe(
      readFileSync("supabase/migrations/202609080001_dispatch.sql", "utf8"),
    )
    .simple();
  await test.unsafe(readFileSync("supabase/migrations/202609090001_search_trends.sql", "utf8")).simple();
  await test.unsafe(readFileSync("supabase/migrations/202609100001_reader_privacy.sql", "utf8")).simple();
  await test.unsafe(readFileSync("supabase/migrations/202609110001_content_metrics.sql","utf8")).simple();
  await test.unsafe(readFileSync("supabase/migrations/202609120001_daily_edition.sql","utf8")).simple();
  await test.unsafe(readFileSync("supabase/migrations/202612310001_manazashi.sql","utf8")).simple();
await test.unsafe(readFileSync("supabase/migrations/20270101194239_reader_cutover.sql","utf8")).simple();
await test.unsafe(readFileSync("supabase/migrations/20270101194501_reader_topic_backup.sql","utf8")).simple();
  await test.end();
  const r = spawnSync(
    process.execPath,
    ["--import", "tsx", "--test", "--test-concurrency=1", "tests/daily.test.ts", "tests/pipeline.test.ts", "tests/trends.test.ts","tests/magazine.test.ts","tests/feeds.test.ts","tests/traffic.test.ts"],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        DATABASE_URL: url.href,
        MODEL_RATES: '{"gpt-4.1-mini":[0.4,1.6]}',
        OPENAI_API_KEY: "test",
        NAVER_API_CLIENT_ID: "",
        NAVER_API_CLIENT_SECRET: "",
        X_ENABLED: "1",
        X_USER_TOKEN: "test",
        X_CLIENT_ID: "",
        X_CLIENT_SECRET: "",
        UNPAYWALL_EMAIL: "",
      },
    },
  );
  process.exitCode = r.status ?? 1;
  if (!process.exitCode && process.argv.includes("--browser")) {
    const ui = spawnSync(process.execPath, ["tests/editor.mjs"], {
      stdio: "inherit",
      env: { ...process.env, DATABASE_URL: url.href },
    });
    process.exitCode = ui.status ?? 1;
  }
} finally {
  await db.unsafe("drop database " + name + " with (force)");
  await db.end();
}
