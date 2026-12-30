-- One-time transition only. Saving a lower target later must remain effective.
update public.settings set data=jsonb_build_object(
 'publishTimes',jsonb_build_array('08:00','13:00','19:00'),
 'naverDaily',0,'xDaily',0
) || data || jsonb_build_object('daily',case when coalesce((data->>'daily')::int,1)=1 then 3 else least(3,(data->>'daily')::int) end)
where not (data ? 'publishTimes');
