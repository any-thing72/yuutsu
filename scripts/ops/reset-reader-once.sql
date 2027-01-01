-- Operator-only maintenance after production deployment. Never imported at runtime.
do $reset$
declare
  saved jsonb;
begin
  perform pg_advisory_xact_lock(28172309);
  if (select count(*) from public.settings) <> 1 then raise exception 'missing settings'; end if;
  if exists (select from public.settings where traffic_since is not null for update)
    or exists (select from reader_archive.before_operator_filter) then
    raise notice 'Reader cutover already completed';
    return;
  end if;
  lock table public.audience_daily, public.member_analytics in share row exclusive mode;
  insert into reader_archive.before_operator_filter(daily,member_totals)
    select coalesce((select jsonb_agg(a order by day,target) from public.audience_daily a),'[]'),
           coalesce((select jsonb_agg(jsonb_build_object('user_id',user_id,'views',views,'clicks',clicks))
                     from public.member_analytics where views<>0 or clicks<>0),'[]')
    returning daily into saved;
  if saved is distinct from coalesce((select jsonb_agg(a order by day,target) from public.audience_daily a),'[]') then
    raise exception 'backup mismatch';
  end if;
  delete from public.audience_daily;
  update public.member_analytics set views=0,clicks=0 where views<>0 or clicks<>0;
  update public.settings set traffic_since=clock_timestamp();
  if exists(select from public.audience_daily) or exists(select from public.member_analytics where views<>0 or clicks<>0) then
    raise exception 'reader reset failed';
  end if;
end
$reset$;
