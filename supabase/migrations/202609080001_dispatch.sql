alter table public.publication_jobs add column started_at timestamptz;
create schema if not exists editorial_private;
revoke all on schema editorial_private from public, anon, authenticated;
create table editorial_private.dispatch_tickets (
  ticket uuid primary key default gen_random_uuid(),
  kind text not null check(kind in ('probe','post','publication')),
  target uuid,
  created_at timestamptz not null default now(),
  request_id bigint,
  consumed_at timestamptz,
  check ((kind='probe') = (target is null))
);
alter table editorial_private.dispatch_tickets enable row level security;
revoke all on editorial_private.dispatch_tickets from public, anon, authenticated;
create index dispatch_created on editorial_private.dispatch_tickets(created_at);
