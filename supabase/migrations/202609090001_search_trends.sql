create table trend_settings (
  id boolean primary key default true check(id),
  budget int not null default 30 check(budget between 0 and 500),
  weight int not null default 10 check(weight between 0 and 100),
  exploration int not null default 0 check(exploration between 0 and 100),
  checked_at timestamptz, state text
);
insert into trend_settings default values;
create table trend_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null unique, terms text[] not null check(cardinality(terms) between 1 and 20),
  enabled boolean not null default true, origin text not null default '관리자',
  revision uuid not null default gen_random_uuid(), created timestamptz not null default now()
);
insert into trend_groups(name,terms,origin) values
 ('우울증','{우울증,"우울증 증상",우울감}','기본'),
 ('과다수면','{"우울증 잠","우울증 과다수면","계속 자고 싶음"}','기본'),
 ('무쾌감','{무쾌감,"아무것도 재미없음","즐거움을 못 느낌"}','기본'),
 ('무기력','{무기력증,"아무것도 하기 싫음","의욕 없음"}','기본'),
 ('항우울제','{"항우울제 효과","항우울제 부작용","우울증 약"}','기본');
create table trend_calls (
  id bigint generated always as identity primary key,
  day date not null, requested timestamptz not null default now(),
  revisions uuid[] not null, request jsonb not null check(jsonb_typeof(request)='object'), reference_points jsonb, state text not null default '진행 중',
  finished timestamptz
);
create index trend_calls_day on trend_calls(day);
create table trend_series (
  revision uuid not null, day date not null, call_id bigint not null references trend_calls,
  points jsonb not null check(jsonb_typeof(points)='array'), metrics jsonb not null check(jsonb_typeof(metrics)='object'), primary key(revision,day)
);
create table analytics_snapshots (
  provider text not null check(provider in ('ga4','gsc')), day date not null,
  payload jsonb not null check(jsonb_typeof(payload)='array'), primary key(provider,day)
);
do $$
declare t text;
begin
 foreach t in array array['trend_settings','trend_groups','trend_calls','trend_series','analytics_snapshots'] loop
   execute format('alter table %I enable row level security',t);
   execute format('revoke all on %I from public,anon,authenticated',t);
 end loop;
end $$;
