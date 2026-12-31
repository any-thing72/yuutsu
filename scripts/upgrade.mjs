import postgres from "postgres";
import { readFileSync } from "node:fs";
const db = postgres(process.env.DATABASE_URL);
try {
  if (new URL(process.env.DATABASE_URL).hostname !== "127.0.0.1")
    throw Error("local only");
  await db.begin(async (t) => {
    if (!(await t`select to_regclass('public.profiles') ready`)[0].ready)
      await t
        .unsafe(
          readFileSync(
            "supabase/migrations/202609020001_membership.sql",
            "utf8",
          ),
        )
        .simple();
    if (
      !(
        await t`select 1 from information_schema.columns where table_schema='public' and table_name='orders' and column_name='provider'`
      ).length
    )
      await t
        .unsafe(
          readFileSync("supabase/migrations/202609030001_kakaopay.sql", "utf8"),
        )
        .simple();
    if (!(await t`select to_regclass('public.audience_daily') ready`)[0].ready)
      await t
        .unsafe(
          readFileSync("supabase/migrations/202609040001_naver.sql", "utf8"),
        )
        .simple();
    if (!(await t`select to_regclass('public.naver_packages') ready`)[0].ready)
      await t
        .unsafe(
          readFileSync("supabase/migrations/202609050001_packages.sql", "utf8"),
        )
        .simple();
    if (!(await t`select to_regclass('public.x_settings') ready`)[0].ready)
      await t
        .unsafe(readFileSync("supabase/migrations/202609060001_x.sql", "utf8"))
        .simple();
    if (!(await t`select to_regclass('public.x_oauth_tokens') ready`)[0].ready)
      await t
        .unsafe(
          readFileSync("supabase/migrations/202609070001_x_oauth.sql", "utf8"),
        )
        .simple();
    if (!(await t`select to_regclass('public.trend_settings') ready`)[0].ready)
      await t.unsafe(readFileSync("supabase/migrations/202609090001_search_trends.sql","utf8")).simple();
    if (!(await t`select to_regclass('public.member_analytics') ready`)[0].ready)
      await t.unsafe(readFileSync("supabase/migrations/202609100001_reader_privacy.sql","utf8")).simple();
    if (!(await t`select to_regclass('public.comments') ready`)[0].ready) await t.unsafe(readFileSync("supabase/migrations/202612310001_manazashi.sql","utf8")).simple();
    for(const name of ["202609110001_content_metrics","202609120001_daily_edition"])
      await t.unsafe(readFileSync("supabase/migrations/"+name+".sql","utf8")).simple();
  });
  console.log((await db`select count(*) from articles`)[0]);
} finally {
  await db.end();
}
