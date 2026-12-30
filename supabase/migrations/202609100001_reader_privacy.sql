-- Row existence means explicit opt-in. No page identifiers or per-event history.
create table member_analytics (
  user_id uuid primary key references profiles(id) on delete cascade,
  consented_at timestamptz not null default now(),
  views bigint not null default 0,
  clicks bigint not null default 0
);
alter table member_analytics enable row level security;
revoke all on member_analytics from public,anon,authenticated;
