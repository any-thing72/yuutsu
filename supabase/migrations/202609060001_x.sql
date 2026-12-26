create table x_settings(singleton boolean primary key default true check(singleton),
 empathy int default 50 not null check(empathy between 0 and 100),
 question int default 30 not null check(question between 0 and 100),
 knowledge int default 20 not null check(knowledge between 0 and 100),
 hours int default 24 not null check(hours between 1 and 720),
 automatic boolean default false not null, last_run timestamptz,
 check(empathy+question+knowledge=100));
insert into x_settings default values;
create table x_posts(id uuid primary key default gen_random_uuid(), kind text not null check(kind in ('공감형','질문형','전문지식형')),
 subject text not null default '', body text not null, source uuid references articles, version int, link text,
 candidate uuid references agent_runs, revision int default 1 not null,
 state text default '검토 대기' not null, needs_check boolean not null default false, evidence jsonb,
 approval jsonb, due timestamptz, posted timestamptz, url text, failure text, metrics jsonb not null default '{}',
 legacy uuid unique references publication_jobs,updated timestamptz not null default now());
create unique index x_remote on x_posts((split_part(url,'/',6))) where url is not null;
create index x_queue on x_posts(state,due);
create table x_events(post uuid references x_posts, actor text, action text, snapshot jsonb,created timestamptz default now());
alter table x_settings enable row level security;
alter table x_posts enable row level security;
alter table x_events enable row level security;
revoke all on x_settings,x_posts,x_events from public,anon,authenticated;
create function x_stale() returns trigger language plpgsql set search_path=public as $$
begin
if exists(select from x_posts where source=old.id and state='발행 중') then raise exception 'X 발행 중입니다'; end if;
update x_posts set state='재검토',approval=null,due=null,evidence=null,revision=revision+1,updated=now(),failure='연결한 기사 또는 발행 링크 변경'
where source=old.id and state not in ('발행','확인 필요','반려');
return old;
end $$;
create trigger x_unpublish after delete on published for each row execute function x_stale();
create function x_article_record() returns trigger language plpgsql set search_path=public as $$
begin
if new.channel='x' and new.status='발행' and jsonb_array_length(new.result)>0 then
insert into x_posts(kind,body,source,version,state,posted,url,legacy)
select '전문지식형',array_to_string(array(select jsonb_array_elements_text(p.posts)),E'\n'),new.article_id,new.version,'발행',
case when tg_op='INSERT' then new.due else coalesce(p.posted_at,now()) end,new.result->>0,new.id from channel_posts p where p.channel='x' and p.article_id=new.article_id
on conflict(legacy) do nothing;
end if;
return new;
end $$;
create trigger x_capture after insert or update of status on publication_jobs for each row execute function x_article_record();
insert into x_posts(kind,body,source,version,state,posted,url,legacy)
select distinct on (j.result->>0) '전문지식형',array_to_string(array(select jsonb_array_elements_text(e.snapshot)),E'\n'),j.article_id,j.version,'발행',coalesce(p.posted_at,j.due),j.result->>0,j.id
from publication_jobs j join editorial_approvals e using(article_id,version,channel) left join channel_posts p using(article_id,version,channel)
where j.channel='x' and j.status='발행' and j.result->>0 is not null and e.created<=j.created order by j.result->>0,e.created desc;
