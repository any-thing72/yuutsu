create table profiles(id uuid primary key default gen_random_uuid(),email text unique not null,local_hash text,created timestamptz default now());
create table reader_sessions(token text primary key,user_id uuid references profiles,expires timestamptz not null);
create table reading_history(user_id uuid references profiles,article text,position int default 0,visited timestamptz default now(),primary key(user_id,article));
create table bookmarks(user_id uuid references profiles,article text,saved timestamptz default now(),primary key(user_id,article));
create table concepts(id uuid primary key default gen_random_uuid(),name text unique not null,english text not null,definition text not null,field text,refs text,approved boolean default false);
create table concept_aliases(term text primary key,concept uuid references concepts on delete cascade,display text not null);
create table concept_relations(origin uuid references concepts on delete cascade,target uuid references concepts on delete cascade,relation text,primary key(origin,target),check(origin<>target));
create table article_concepts(article uuid references articles,concept uuid references concepts on delete cascade,primary key(article,concept));
create table editorial_collections(id uuid primary key default gen_random_uuid(),title text not null,intro text,kind text not null,paid boolean default false,approved boolean default false,notes text,updated timestamptz default now());
create table collection_articles(collection uuid references editorial_collections,article uuid references articles,position int,primary key(collection,article));
create table collection_concepts(collection uuid references editorial_collections,concept uuid references concepts,primary key(collection,concept));
create table collection_proposals(id uuid primary key default gen_random_uuid(),kind text not null,content jsonb,status text default '검토 대기',created timestamptz default now());
create table schedules(kind text primary key,next_at timestamptz,subject text,enabled boolean default false);
create table content_access_policies(article uuid primary key references articles,paid boolean not null default false,preview int not null default 0 check(preview>=0),risk text not null default '일반',check(not paid or risk<>'위기·도움'));
create table expert_reviews(article uuid references articles,version int,reviewer text not null,details text not null,created timestamptz default now(),primary key(article,version));
create table analysis_records(article uuid references articles,version int,source text,method text,code text,result text,limits text,verified boolean default false,created timestamptz default now());
create table correction_records(article uuid references articles,version int,notice text,created timestamptz default now());
create table editorial_ratings(article uuid references articles,version int,ratings jsonb,created timestamptz default now());
create table editorial_log(id bigint generated always as identity primary key,actor text,action text,target text,detail jsonb,created timestamptz default now());
create table products(id uuid primary key default gen_random_uuid(),name text not null,kind text not null,active boolean default false,scope text not null);
create unique index single_membership on products(kind) where kind='구독';
create table prices(id uuid primary key default gen_random_uuid(),product uuid references products,amount int not null check(amount>=100 and amount<=10000000),created timestamptz default now());
with p as(insert into products(name,kind,scope) values('월간 멤버십','구독','구독 기간 동안 모든 유료 글 열람') returning id)
insert into prices(product,amount) select id,2900 from p;
create table product_contents(product uuid references products,article uuid references articles,primary key(product,article));
create table orders(id uuid primary key default gen_random_uuid(),user_id uuid references profiles,product uuid references products,price uuid references prices,name text not null,amount int not null,mode text not null,status text default '대기',articles uuid[] not null,recurring boolean not null,cycle timestamptz,created timestamptz default now(),error text);
create unique index one_pending on orders(user_id,product,mode) where status in ('대기','처리 중');
create unique index one_cycle on orders(user_id,product,cycle,mode);
create table payments(order_id uuid primary key references orders,transaction_id text unique not null,amount int not null,created timestamptz default now());
create table refunds(order_id uuid primary key references payments,amount int,reason text,created timestamptz default now());
create table subscriptions(user_id uuid references profiles,mode text,billing_key text,price uuid references prices,status text,expires timestamptz,latest uuid references orders,primary key(user_id,mode));
create table entitlements(order_id uuid references payments,user_id uuid references profiles,article uuid references articles,expires timestamptz,revoked timestamptz,primary key(order_id,article));
create index grants_by_user on entitlements(user_id,article);
create table payment_events(id text primary key,order_id uuid references orders,status text,created timestamptz default now());
create table site_options(id boolean primary key default true check(id),sales boolean default false,crawl boolean default true,ai_crawl boolean default false,monthly numeric default 30 check(monthly>=0));
insert into site_options default values;
create table request_counts(bucket text primary key,hits int,expires timestamptz);
do $$
declare t text;
begin
foreach t in array string_to_array('profiles reader_sessions reading_history bookmarks concepts concept_aliases concept_relations article_concepts editorial_collections collection_articles collection_concepts collection_proposals schedules content_access_policies expert_reviews analysis_records correction_records editorial_ratings editorial_log products prices product_contents orders payments refunds subscriptions entitlements payment_events site_options request_counts',' ') loop
execute format('alter table public.%I enable row level security',t);
execute format('revoke all on public.%I from anon,authenticated,public',t);
end loop;
end $$;

-- Direct REST clients may only read free releases. Server access checks run under the trusted application role.
alter table published add column paid boolean not null default false;
alter policy released on published using(published_at<=now() and not paid);
create function can_read_article(reader uuid, item uuid, environment text) returns boolean language sql stable set search_path=public as $$
 select exists(select from published p where p.id=item and p.published_at<=now() and (
 not p.paid or exists(select from subscriptions s where s.user_id=reader and s.mode=environment and s.status in ('구독 중','해지 예정') and s.expires>now())
 or exists(select from entitlements e join orders o on o.id=e.order_id where e.article=item and e.user_id=reader and e.revoked is null and o.mode=environment and o.status='결제 완료' and (e.expires is null or e.expires>now()))))
$$;
revoke all on function can_read_article(uuid,uuid,text) from public,anon,authenticated;
create function guard_release() returns trigger language plpgsql set search_path=public as $$
declare safety text;
begin
 select paid,risk into new.paid,safety from content_access_policies where article=new.id;
 new.paid:=coalesce(new.paid,false);
 if (safety='전문가 검토' or ((new.data->>'title')||(new.data->>'blocks')) ~ '(복용량|치료 효과|약물 치료|부작용|항우울제|투약|약물 변경)') and not exists(select from expert_reviews e join articles a on e.article=a.id and e.version=a.version where a.id=new.id) then raise exception '전문가 검토 필요'; end if;
 if new.paid and ((new.data->>'title')||(new.data->>'blocks')) ~ '(위기 상담|응급 도움|긴급 지원|의료기관 찾기|자살 예방 상담)' then raise exception '위기 정보 무료 공개 필요';end if;
 return new;
end $$;
create trigger release_policy before insert or update on published for each row execute function guard_release();
create function hide_collection() returns trigger language plpgsql set search_path=public as $$
begin
update editorial_collections set approved=false where id in (select collection from collection_articles where article=old.id);
return old;
end $$;
create trigger hide_incomplete after delete on published for each row execute function hide_collection();
alter table orders add column billing_key text;
