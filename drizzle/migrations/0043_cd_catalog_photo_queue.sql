create function cd_catalog_claim_photo() returns jsonb language plpgsql security definer set search_path=public as $$
declare t cd_catalog_tasks;begin
 select * into t from cd_catalog_tasks where tipo='photo' and ((status='pending' and disponivel_em<=now()) or(status='leased' and lease_ate<now())) order by id for update skip locked limit 1;
 if not found then return null;end if;
 update cd_catalog_tasks set status='leased',lease=gen_random_uuid(),lease_ate=now()+interval '3 minutes',tentativas=tentativas+1 where id=t.id returning * into t;
 return to_jsonb(t);
end $$;
revoke all on function cd_catalog_claim_photo() from public,anon,authenticated;
grant execute on function cd_catalog_claim_photo() to service_role;
