-- Make the first available photo ready during bootstrap even when a worker
-- started before the metadata/photo fairness update was deployed.
create or replace function cd_catalog_claim() returns jsonb language plpgsql security definer set search_path=public as $$
declare t cd_catalog_tasks;begin
 select task.* into t from cd_catalog_tasks task where (status='pending' and disponivel_em<=now()) or(status='leased' and lease_ate<now())
 order by case when tipo='photo' and not exists(select 1 from cd_catalog_tasks done where done.run_id=task.run_id and done.tipo='photo' and done.status='done') then -1 when tipo='photo' then 1 else 0 end,id for update skip locked limit 1;
 if not found then return null;end if;
 update cd_catalog_tasks set status='leased',lease=gen_random_uuid(),lease_ate=now()+interval '3 minutes',tentativas=tentativas+1 where id=t.id returning * into t;
 return to_jsonb(t);
end $$;
