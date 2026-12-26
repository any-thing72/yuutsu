update site_options set sales=false;
alter table site_options add constraint billing_paused check(sales is false);
alter function can_read_article(uuid,uuid,text) rename to archived_can_read_article;
create function can_read_article(reader uuid,item uuid,environment text) returns boolean language sql stable set search_path=public as $$
select exists(select from published where id=item and published_at<=now() and not paid)
$$;
revoke all on function can_read_article(uuid,uuid,text) from public,anon,authenticated;
alter table editorial_collections add column naver_url text, add column teaser text, add column cover text;
alter table channel_posts add column planned_at timestamptz,add column posted_at timestamptz,add column external_url text,add column failure text,add column revision uuid default gen_random_uuid();
alter table agent_runs add column usage_cost numeric;
create table audience_daily(target uuid, day date default (now() at time zone 'Asia/Seoul')::date, views bigint default 0, clicks bigint default 0, primary key(target,day));
create table studio_reports(period date, target text, subscribers integer, units integer, renewals integer, cancellations integer, fees bigint, settlement bigint,updated timestamptz default now(),primary key(period,target));
alter table audience_daily enable row level security;
alter table studio_reports enable row level security;
revoke all on audience_daily,studio_reports from public,anon,authenticated;
create view confirmed_naver as select n.article_id,n.external_url from channel_posts n join editorial_approvals e using(article_id,channel,version) join articles a on a.id=n.article_id and a.version=n.version where n.channel='naver' and e.revoked is null and e.snapshot=n.posts and n.posted_at<=now() and n.external_url is not null;
revoke all on confirmed_naver from public,anon,authenticated;
