create table settings(id boolean primary key default true check(id), data jsonb not null default '{}', last_run timestamptz);
insert into settings default values;
create table sources(id uuid primary key default gen_random_uuid(), doi text unique,pmid text unique,pmcid text unique, title text not null, metadata jsonb not null, acquired timestamptz default now());
create table source_documents(source_id uuid primary key references sources, access text check(access in ('전문 확보','일부 본문 확보','초록만 확보','원문 접근 불가')), path text, sections jsonb not null, rights text not null, acquired timestamptz default now());
create table topics(id uuid primary key default gen_random_uuid(), question text not null, data jsonb not null, evaluation jsonb, created timestamptz default now());
create table topic_sources(topic_id uuid references topics, source_id uuid references sources, primary key(topic_id,source_id));
create table articles(id uuid primary key default gen_random_uuid(),topic_id uuid unique references topics, title text not null,category text not null, cover text, status text not null, version int not null default 1, updated timestamptz default now());
create table article_versions(article_id uuid references articles,version int,data jsonb not null,created timestamptz default now(),primary key(article_id,version));
create table article_blocks(article_id uuid references articles,position int,block jsonb not null,primary key(article_id,position));
create table article_citations(article_id uuid references articles,source_id uuid references sources,position int,location text,primary key(article_id,source_id));
create table article_claims(article_id uuid references articles,version int,claim jsonb);
create table fact_checks(article_id uuid references articles,version int,result jsonb,created timestamptz default now());
create table readability_reviews(article_id uuid references articles,version int,result jsonb,created timestamptz default now());
create table editorial_feedback(article_id uuid references articles,version int,body text,created timestamptz default now());
create table editorial_approvals(article_id uuid references articles,version int,channel text,actor text, snapshot jsonb,created timestamptz default now(),revoked timestamptz);
create unique index valid_approval on editorial_approvals(article_id,channel) where revoked is null;
create table channel_posts(article_id uuid references articles,channel text,version int,posts jsonb,results jsonb default '[]',primary key(article_id,channel));
create table publication_jobs(id uuid primary key default gen_random_uuid(),article_id uuid references articles,version int,channel text,status text default '예약',due timestamptz not null,result jsonb,error text,created timestamptz default now());
create unique index one_dispatch on publication_jobs(article_id,channel) where status in ('예약','발행 중','확인 필요');
create table pipeline_jobs(id uuid primary key default gen_random_uuid(),stage int not null,until_stage int not null,context jsonb not null,status text default '대기',error text, created timestamptz default now(),updated timestamptz default now());
create unique index active_work on pipeline_jobs((coalesce(context->>'article',context->>'topic','collection'))) where status in ('대기','실행 중');
create table agent_runs(id uuid primary key default gen_random_uuid(),job_id uuid references pipeline_jobs,stage int,input jsonb,output jsonb,status text,error text,cost numeric default 0,created timestamptz default now());
create index runs_date on agent_runs(created);
create table published(id uuid primary key references articles, data jsonb not null, published_at timestamptz default now());
create index publication_date on published(published_at desc);
do $$
declare t text;
begin
foreach t in array array['settings','sources','source_documents','topics','topic_sources','articles','article_versions','article_blocks','article_citations','article_claims','fact_checks','readability_reviews','editorial_feedback','editorial_approvals','channel_posts','publication_jobs','pipeline_jobs','agent_runs','published'] loop
execute format('alter table public.%I enable row level security',t);
execute format('revoke all on public.%I from anon,authenticated,public',t);
end loop;
end $$;
grant select on published to anon,authenticated;
create policy released on published for select to anon,authenticated using(published_at<=now());
