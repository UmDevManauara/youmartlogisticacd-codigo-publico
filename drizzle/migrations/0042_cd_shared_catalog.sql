create table cd_catalog_products(id bigint primary key,nome text not null,barcodes jsonb not null default '[]',ativo boolean not null default true,foto_origem text,foto_url text,foto_baixada text,atualizado_em timestamptz not null default now());
create table cd_catalog_installations(id bigint primary key,machine_id bigint not null,local_id uuid not null references cd_locais(id),ativo boolean not null default true,visto_run uuid,produtos bigint[] not null default '{}',sincronizado_em timestamptz);
create table cd_catalog_runs(id uuid primary key default gen_random_uuid(),inicio timestamptz not null default now(),fim timestamptz,status text not null default 'running',erro text);
create table cd_catalog_tasks(id bigint generated always as identity primary key,run_id uuid not null references cd_catalog_runs(id),tipo text not null,chave text not null,dados jsonb not null,status text not null default 'pending',tentativas int not null default 0,disponivel_em timestamptz not null default now(),lease uuid,lease_ate timestamptz,erro text,unique(run_id,tipo,chave));
create index on cd_catalog_tasks(status,disponivel_em);
create table cd_catalog_state(id boolean primary key default true check(id),produtos_ate timestamptz,ultima_tentativa timestamptz,ultimo_sucesso timestamptz);
insert into cd_catalog_state(id)values(true);
alter table cd_catalog_products enable row level security;
alter table cd_catalog_installations enable row level security;
alter table cd_catalog_runs enable row level security;
alter table cd_catalog_tasks enable row level security;
alter table cd_catalog_state enable row level security;
revoke all on cd_catalog_products,cd_catalog_installations,cd_catalog_runs,cd_catalog_tasks,cd_catalog_state from public,anon,authenticated;
grant all on cd_catalog_products,cd_catalog_installations,cd_catalog_runs,cd_catalog_tasks,cd_catalog_state to service_role;
grant usage,select on sequence cd_catalog_tasks_id_seq to service_role;

create function cd_catalog_start() returns uuid language plpgsql security definer set search_path=public as $$
declare r uuid;s timestamptz;begin
 perform 1 from cd_catalog_state where id for update;
 select id into r from cd_catalog_runs where status='running' order by inicio desc limit 1;
 if r is not null then return r;end if;
 select produtos_ate into s from cd_catalog_state where id;
 insert into cd_catalog_runs default values returning id into r;
 insert into cd_catalog_tasks(run_id,tipo,chave,dados) values(r,'products','1',jsonb_build_object('page',1,'since',s)),(r,'installations','1','{"page":1}');
 insert into cd_catalog_tasks(run_id,tipo,chave,dados) select r,'photo',id::text,jsonb_build_object('productId',id,'url',foto_origem) from cd_catalog_products where foto_origem is not null and (foto_url is null or foto_baixada is distinct from foto_origem);
 update cd_catalog_state set ultima_tentativa=now() where id;
 return r;
end $$;
create function cd_catalog_claim() returns jsonb language plpgsql security definer set search_path=public as $$
declare t cd_catalog_tasks;begin
 select * into t from cd_catalog_tasks where (status='pending' and disponivel_em<=now()) or(status='leased' and lease_ate<now()) order by case when tipo='photo' then 1 else 0 end,id for update skip locked limit 1;
 if not found then return null;end if;
 update cd_catalog_tasks set status='leased',lease=gen_random_uuid(),lease_ate=now()+interval '3 minutes',tentativas=tentativas+1 where id=t.id returning * into t;
 return to_jsonb(t);
end $$;
create function cd_catalog_finish_task(p_id bigint,p_lease uuid,p_erro text default null) returns void language plpgsql security definer set search_path=public as $$
declare t cd_catalog_tasks;begin
 select * into t from cd_catalog_tasks where id=p_id for update;
 if t.lease is distinct from p_lease or t.status<>'leased' then raise exception 'Lease expired';end if;
 update cd_catalog_tasks set status=case when p_erro is null then 'done' when t.tipo='photo' then 'done' when t.tentativas>=8 then 'failed' else 'pending' end,erro=left(p_erro,500),disponivel_em=now()+interval '1 minute'*least(t.tentativas,5),lease=null,lease_ate=null where id=t.id;
 if exists(select 1 from cd_catalog_runs where id=t.run_id and status='running') and not exists(select 1 from cd_catalog_tasks where run_id=t.run_id and tipo<>'photo' and status in ('pending','leased')) then
  if exists(select 1 from cd_catalog_tasks where run_id=t.run_id and status='failed') then update cd_catalog_runs set status='failed',fim=now(),erro='Falha na atualização; dados anteriores preservados' where id=t.run_id;
  else
   update cd_catalog_runs set status='done',fim=now() where id=t.run_id;
   update cd_catalog_installations set ativo=false where visto_run is distinct from t.run_id;
   update cd_catalog_state set produtos_ate=(select inicio from cd_catalog_runs where id=t.run_id),ultimo_sucesso=now() where id;
  end if;
 end if;
end $$;
revoke all on function cd_catalog_start(),cd_catalog_claim(),cd_catalog_finish_task(bigint,uuid,text) from public,anon,authenticated;
grant execute on function cd_catalog_start(),cd_catalog_claim(),cd_catalog_finish_task(bigint,uuid,text) to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('cd-product-images','cd-product-images',true,5242880,array['image/jpeg','image/png','image/webp','image/gif']) on conflict(id)do nothing;
-- Reuse already verified metadata and image references; never copy quantities.
insert into cd_catalog_products(id,nome,barcodes,foto_origem)
select distinct on ((p->>'vmProductId')::bigint) (p->>'vmProductId')::bigint,p->>'name',case when jsonb_typeof(p->'barcodes')='array' then p->'barcodes' else '[]'::jsonb end,case when p->>'imageUrl' like 'https://%' then p->>'imageUrl' else null end
from cd_operacoes o cross join lateral jsonb_array_elements(o.dados->'products') p where p->>'vmProductId' ~ '^\d+$' and p->>'name' is not null order by (p->>'vmProductId')::bigint,o.atualizado_em desc on conflict do nothing;
