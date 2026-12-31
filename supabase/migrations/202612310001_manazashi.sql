alter table settings add column magazine_since timestamptz not null default now();
update settings set data=data||'{"categories":["뉴스","비평 이론","창작","산업","작품 발견"],"interests":"일본 만화, 만화상, 칸 구성, 서사학, 일본 출판시장","query":"Japanese manga","enabled":false,"daily":3}';
update x_settings set automatic=false;
update schedules set enabled=false;
update trend_groups set enabled=false where origin='기본';
insert into trend_groups(name,terms,origin) values
('일본 만화','{"일본 만화","일본 만화 신간"}','마나자시'),
('만화상','{만화상,만화대상}','마나자시'),
('만화 연출','{"만화 연출","칸 구성"}','마나자시'),
('만화잡지','{만화잡지,만화지}','마나자시'),
('서사학','{서사학,서사이론}','마나자시') on conflict do nothing;
alter table profiles add column nickname text not null default '독자' check(length(nickname) between 1 and 20);
alter table articles add column comments_paused boolean not null default false;
alter table editorial_collections add column category text not null default '비평 이론',
 add column planned int check(planned>0), add column serial_state text not null default '기획' check(serial_state in ('기획','연재','휴재','완결'));
create unique index episode_number on collection_articles(collection,position);
insert into editorial_collections(kind,title,intro,category,planned) values
('시리즈','만화의 시각적 문법','칸의 경계에서 시작해 여백과 페이지 전환을 읽는다.','창작',3),
('시리즈','이야기의 구조와 서사학','사건의 순서와 서술 순서를 나누고 시점을 비교한다.','비평 이론',3),
('시리즈','포스트모더니즘과 만화','인용과 패러디에서 자기 지시적 서사까지 살핀다.','비평 이론',3),
('시리즈','기호학으로 읽는 만화','도상과 상징을 구분하고 감정 기호를 해석한다.','비평 이론',3),
('시리즈','캐릭터와 욕망','인물의 동기와 독자의 동일시를 구분한다.','비평 이론',2),
('시리즈','일본 오타쿠 문화론','독자 공동체의 형성과 데이터베이스 소비론의 한계를 짚는다.','비평 이론',3),
('시리즈','만화의 역사','일본 대본소에서 주간지와 디지털 연재까지 따라간다.','산업',3),
('시리즈','만화와 영화의 표현 방식','칸과 쇼트의 차이에서 출발해 생략과 편집을 비교한다.','창작',3),
('시리즈','웃음의 원리와 개그 만화','기대의 형성, 반복, 타이밍의 효과를 실험한다.','창작',3),
('시리즈','일상계 만화의 미학','사건의 밀도와 계절의 반복이 만드는 리듬을 읽는다.','비평 이론',2);
create table manga_entities(
 id uuid primary key default gen_random_uuid(), kind text not null check(kind in ('작품','작가','출판사','잡지','플랫폼','만화상','장르','주제')),
 name text not null, original text, facts jsonb not null default '{}', official text, checked date, unique(kind,name));
create table manga_links(work uuid references manga_entities on delete cascade, related uuid references manga_entities on delete cascade, primary key(work,related),check(work<>related));
create table article_entities(article uuid references articles on delete cascade,entity uuid references manga_entities on delete cascade,primary key(article,entity));
create table source_health(provider text primary key, last_ok timestamptz, attempted timestamptz default now(), error text, imported int not null default 0);
create unique index source_link on sources((metadata->>'sourceUrl')) where metadata?'provider';
create table press_images(id uuid primary key default gen_random_uuid(),article uuid not null references articles on delete cascade,version int not null,
 kind text not null, original text not null, page text not null, work text not null, credit text not null, terms text not null,
 collected timestamptz default now(), approved boolean not null default false, unique(article,version,original));
create unique index article_press on press_images(article,version) where approved;
create table comments(
 id uuid primary key default gen_random_uuid(), article uuid not null references articles on delete cascade,
 parent uuid, author uuid references profiles on delete set null, nickname text not null check(length(nickname) between 1 and 20),
 secret text, actor text, body text not null check(length(body)<=1200), spoiler boolean default false,
 state text not null default '공개' check(state in ('공개','숨김','삭제')), suspect boolean default false,
 created timestamptz not null default now(), edited timestamptz, unique(article,id),
 foreign key(article,parent) references comments(article,id) on delete cascade,check(parent<>id),check(author is null or secret is null));
create index thread_time on comments(article,created);
create function check_reply() returns trigger language plpgsql set search_path='' as $$
begin
if new.parent is not null and not exists(select from public.comments where id=new.parent and article=new.article and parent is null and state='공개' for update) then raise exception 'invalid reply'; end if;
return new;
end $$;
create trigger one_reply before insert or update of parent,article on comments for each row execute function check_reply();
create table comment_votes(comment uuid references comments on delete cascade,actor text,kind text check(kind in ('공감','신고')),created timestamptz default now(),primary key(comment,actor,kind));
create table comment_blocks(actor text primary key, expires timestamptz not null);
do $$ declare t text; begin
foreach t in array array['manga_entities','manga_links','article_entities','source_health','press_images','comments','comment_votes','comment_blocks'] loop
execute format('alter table public.%I enable row level security',t);
execute format('revoke all on public.%I from anon,authenticated,public',t);
end loop;end $$;

create or replace function public.guard_release() returns trigger language plpgsql set search_path=public as $$
declare review text;
begin
 select paid,risk into new.paid,review from content_access_policies where article=new.id;
 new.paid:=coalesce(new.paid,false);
 if review='전문가 검토' and not exists(select from expert_reviews e join articles a on e.article=a.id and e.version=a.version where a.id=new.id) then raise exception '전문가 검토 필요'; end if;
 return new;
end $$;

-- Keep retention independent of paid automation.
do $$
begin
 if exists(select from pg_extension where extname='pg_cron') then
   perform cron.schedule('manazashi-comment-retention','15 18 * * *',$job$
     update public.comments set actor=null where actor is not null and created<now()-interval '30 days';
     delete from public.comment_votes where created<now()-interval '30 days';
     delete from public.comment_blocks where expires<now();
   $job$);
 end if;
end $$;
