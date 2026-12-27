create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create or replace function editorial_private.wake_dispatch() returns void
language plpgsql security invoker set search_path = '' as $$
declare item record; secret uuid; request bigint;
begin
  delete from editorial_private.dispatch_tickets where created_at < now()-interval '1 day';
  update public.x_posts set state='확인 필요',failure='전송 결과 확인 필요'
    where state='발행 중' and updated < now()-interval '10 minutes';
  update public.publication_jobs set status='확인 필요',error='전송 결과 확인 필요'
    where status='발행 중' and started_at < now()-interval '10 minutes';
  for item in
    select 'probe' as kind,null::uuid as target, now() as due
      where not exists(select from editorial_private.dispatch_tickets where kind='probe')
    union all
    select 'post',id,due from public.x_posts where state='예약' and due<=now() and approval is not null
    union all
    select 'publication',id,due from public.publication_jobs where status='예약' and channel in ('web','x') and due<=now()
    order by due limit 10
  loop
    insert into editorial_private.dispatch_tickets(kind,target) values(item.kind,item.target) returning ticket into secret;
    select net.http_post(
      url := 'https://yuutsu.vercel.app/api/internal/dispatch',
      headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||secret::text),
      body := '{}'::jsonb, timeout_milliseconds := 65000
    ) into request;
    update editorial_private.dispatch_tickets set request_id=request where ticket=secret;
  end loop;
end;
$$;
revoke all on function editorial_private.wake_dispatch() from public, anon, authenticated;
select cron.schedule('yuutsu-dispatch','* * * * *','select editorial_private.wake_dispatch()');
