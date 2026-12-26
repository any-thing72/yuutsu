create table naver_packages(
 article uuid primary key references articles on delete cascade,
 version integer not null, revision uuid not null, format integer not null,
 manifest jsonb not null, generated timestamptz not null default now()
);
create table naver_images(
 fingerprint text, page integer, png bytea not null,
 created timestamptz default now(), primary key(fingerprint,page)
);
alter table naver_packages enable row level security;
alter table naver_images enable row level security;
create view exportable_naver as
select p.article_id,p.version,p.revision,p.posts from channel_posts p
join editorial_approvals e using(article_id,channel,version)
join articles a on a.id=p.article_id and a.version=p.version
where p.channel='naver' and e.revoked is null and e.snapshot=p.posts
and a.status in ('검토 대기','승인','발행');
revoke all on naver_packages,naver_images,exportable_naver from public,anon,authenticated;
