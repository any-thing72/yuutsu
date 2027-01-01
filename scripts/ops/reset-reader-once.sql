-- Operator-only maintenance after production deployment. Never imported at runtime.
do $reset$
declare
  saved jsonb;
  hints jsonb;
  updated_rows integer;
begin
  perform pg_advisory_xact_lock(28172309);
  if (select count(*) from public.settings) <> 1 then raise exception 'missing settings'; end if;
  if exists (select from public.settings where traffic_since is not null for update)
    or exists (select from reader_archive.before_operator_filter) then
    raise notice 'Reader cutover already completed';
    return;
  end if;
  lock table public.audience_daily, public.member_analytics, public.agent_runs in share row exclusive mode;
  insert into reader_archive.before_operator_filter(daily,member_totals,topic_hints)
    select coalesce((select jsonb_agg(a order by day,target) from public.audience_daily a),'[]'),
           coalesce((select jsonb_agg(jsonb_build_object('user_id',user_id,'views',views,'clicks',clicks))
                     from public.member_analytics where views<>0 or clicks<>0),'[]'),
           coalesce((select jsonb_agg(jsonb_build_object('id',id,'hints',input #> '{input,performanceHints}'))
                     from public.agent_runs where stage in (2,3) and jsonb_typeof(input #> '{input,performanceHints}')='array'
                     and input #> '{input,performanceHints}' <> '[]'::jsonb),'[]')
    returning daily,topic_hints into saved,hints;
  if saved is distinct from coalesce((select jsonb_agg(a order by day,target) from public.audience_daily a),'[]') then
    raise exception 'backup mismatch';
  end if;
  update public.agent_runs r set input=r.input #- '{input,performanceHints}'
    from jsonb_to_recordset(hints) as b(id uuid,hints jsonb)
    where r.id=b.id and r.input #> '{input,performanceHints}'=b.hints;
  get diagnostics updated_rows = row_count;
  if updated_rows <> jsonb_array_length(hints) then raise exception 'topic backup mismatch'; end if;
  update public.audience_daily as live set views=0, clicks=0, outbound=0, active_seconds=0,
    timed=0,read30=0,measured=0,reach25=0,reach50=0,reach75=0,reach90=0,origins='{}'
    from jsonb_to_recordset(saved) as backup(target uuid,day date)
    where live.target=backup.target and live.day=backup.day;
  update public.member_analytics set views=0,clicks=0 where views<>0 or clicks<>0;
  update public.settings set traffic_since=clock_timestamp() where traffic_since is null;
  if exists(select from public.audience_daily where views+clicks+outbound+active_seconds+timed+read30+measured+reach25+reach50+reach75+reach90<>0 or origins<>'{}'::jsonb) or exists(select from public.member_analytics where views<>0 or clicks<>0) then
    raise exception 'reader reset failed';
  end if;
end
$reset$;
