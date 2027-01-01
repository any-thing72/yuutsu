-- Schema only. Never perform a statistics reset during deployment or startup.
alter table public.settings add column if not exists traffic_since timestamptz;
create schema if not exists reader_archive;
revoke all on schema reader_archive from public, anon, authenticated;
create table if not exists reader_archive.before_operator_filter (
  singleton boolean primary key default true check(singleton),
  taken_at timestamptz not null default clock_timestamp(),
  daily jsonb not null,
  member_totals jsonb not null
);
alter table reader_archive.before_operator_filter enable row level security;
revoke all on reader_archive.before_operator_filter from public, anon, authenticated;
do $$ begin
  if exists (select from pg_roles where rolname='service_role') then
    revoke all on schema reader_archive from service_role;
    revoke all on reader_archive.before_operator_filter from service_role;
  end if;
end $$;
