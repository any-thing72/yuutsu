insert into storage.buckets(id,name,public) values('research','research',false)
on conflict(id) do update set public=false;
create policy private_research on storage.objects as restrictive for all to anon,authenticated
using(bucket_id <> 'research') with check(bucket_id <> 'research');
