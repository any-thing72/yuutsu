-- Preserve existing daily totals. No dimension below identifies a reader.
alter table public.audience_daily
 add column if not exists outbound bigint not null default 0,
 add column if not exists active_seconds bigint not null default 0,
 add column if not exists timed bigint not null default 0,
 add column if not exists read30 bigint not null default 0,
 add column if not exists measured bigint not null default 0,
 add column if not exists reach25 bigint not null default 0,
 add column if not exists reach50 bigint not null default 0,
 add column if not exists reach75 bigint not null default 0,
 add column if not exists reach90 bigint not null default 0,
 add column if not exists origins jsonb not null default '{}';
alter table public.audience_daily enable row level security;
revoke all on public.audience_daily,public.member_analytics,public.request_counts from public,anon,authenticated;
create index if not exists audience_by_day on public.audience_daily(day);
create index if not exists request_expiry on public.request_counts(expires);
-- A request nonce is independent of all other events. No analytics payload here.
do $$
begin
 if exists(select 1 from pg_extension where extname='pg_cron') then
  perform cron.schedule('yuutsu-expired-requests','* * * * *',
   'delete from public.request_counts where expires<=now(); delete from public.reader_sessions where expires<=now();');
 end if;
end $$;
