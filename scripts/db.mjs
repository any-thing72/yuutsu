import EmbeddedPostgres from "embedded-postgres";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
mkdirSync(".local", { recursive: true });
const secret = () => randomBytes(24).toString("hex");
if (!existsSync(".local/key"))
  writeFileSync(".local/key", secret(), { mode: 0o600 });
const password = readFileSync(".local/key", "utf8");
const pg = new EmbeddedPostgres({
  user: "postgres",
  password,
  port: 55432,
  databaseDir: process.cwd() + "/.local/pg",
  persistent: true,
  autoRehydrateSymlinks: true,
  authMethod: "password",
  postgresFlags: ["-h", "127.0.0.1"],
});
if (!existsSync(".local/pg/PG_VERSION")) await pg.initialise();
await pg.start();
const client = pg.getPgClient();
await client.connect();
if (
  !(await client.query("select to_regclass('public.settings') as name")).rows[0]
    .name
) {
  await client.query(
    "create role anon;create role authenticated;" +
      readFileSync("supabase/migrations/202609010001_editorial.sql", "utf8"),
  );
}
if (
  !(await client.query("select to_regclass('public.profiles') ready")).rows[0]
    .ready
)
  await client.query(
    readFileSync("supabase/migrations/202609020001_membership.sql", "utf8"),
  );
if (
  !(
    await client.query(
      "select 1 from information_schema.columns where table_schema='public' and table_name='orders' and column_name='provider'",
    )
  ).rowCount
)
  await client.query(
    readFileSync("supabase/migrations/202609030001_kakaopay.sql", "utf8"),
  );
if (
  !(await client.query("select to_regclass('public.audience_daily') ready"))
    .rows[0].ready
)
  await client.query(
    readFileSync("supabase/migrations/202609040001_naver.sql", "utf8"),
  );
if (
  !(await client.query("select to_regclass('public.naver_packages') ready"))
    .rows[0].ready
)
  await client.query(
    readFileSync("supabase/migrations/202609050001_packages.sql", "utf8"),
  );
if (
  !(await client.query("select to_regclass('public.x_settings') ready")).rows[0]
    .ready
)
  await client.query(
    readFileSync("supabase/migrations/202609060001_x.sql", "utf8"),
  );
if (
  !(await client.query("select to_regclass('public.x_oauth_tokens') ready"))
    .rows[0].ready
)
  await client.query(
    readFileSync("supabase/migrations/202609070001_x_oauth.sql", "utf8"),
  );
if (!(await client.query("select to_regclass('public.trend_settings') ready")).rows[0].ready)
  await client.query(readFileSync("supabase/migrations/202609090001_search_trends.sql", "utf8"));
if (!(await client.query("select to_regclass('public.member_analytics') ready")).rows[0].ready)
  await client.query(readFileSync("supabase/migrations/202609100001_reader_privacy.sql", "utf8"));
await client.query(readFileSync("supabase/migrations/202609110001_content_metrics.sql","utf8"));
await client.query(readFileSync("supabase/migrations/202609120001_daily_edition.sql","utf8"));
if (!(await client.query("select to_regclass('public.comments') ready")).rows[0].ready) await client.query(readFileSync("supabase/migrations/202612310001_manazashi.sql","utf8"));
await client.query(readFileSync("supabase/migrations/20270101194239_reader_cutover.sql","utf8"));
await client.query(readFileSync("supabase/migrations/20270101194501_reader_topic_backup.sql","utf8"));
await client.end();
if (!existsSync(".env.local"))
  writeFileSync(
    ".env.local",
    `DATABASE_URL=postgres://postgres:${password}@127.0.0.1:55432/postgres
LOCAL_PASSWORD=${secret()}
SESSION_SECRET=${secret()}
SITE_URL=http://localhost:3000
`,
    { mode: 0o600 },
  );
console.log("DB ready");
process.on("SIGTERM", async () => {
  await pg.stop();
  process.exit();
});
