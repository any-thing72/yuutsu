-- Historical transactions must stay with their original processor.
alter table orders add column provider text not null default 'portone'
  check(provider in ('portone','kakaopay','mock'));
update orders set provider='mock' where mode='mock';
alter table orders alter column provider drop default;
alter table orders add column kakao_tid text unique;
alter table orders add column kakao_cid text;
alter table orders add column kakao_state uuid;
