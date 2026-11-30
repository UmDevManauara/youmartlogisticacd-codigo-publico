-- Operational accounts, trucks and locations are owned only by Logistica during testing.
alter table public.equipe_operacao_cd add column if not exists telefone text not null default '';
alter table public.equipe_operacao_cd add column if not exists placa text not null default '';
alter table public.equipe_operacao_cd add column if not exists modelo text not null default '';
create unique index if not exists equipe_motorista_placa_local on public.equipe_operacao_cd(upper(placa)) where perfil='motorista' and placa<>'';
create table if not exists public.cd_locais (
 id uuid primary key default gen_random_uuid(),vm_location_id bigint not null unique,nome text not null,
 endereco_completo text not null default '',latitude double precision,longitude double precision,
 atualizado_em timestamptz not null default now(),atualizado_por uuid
);
create table if not exists public.cd_locais_eventos (
 id uuid primary key default gen_random_uuid(),local_id uuid not null references public.cd_locais(id),ator uuid not null,
 antes jsonb not null,depois jsonb not null,criado_em timestamptz not null default now()
);
alter table public.cd_locais enable row level security;
alter table public.cd_locais_eventos enable row level security;
revoke all on public.cd_locais,public.cd_locais_eventos from public,anon,authenticated;
grant all on public.cd_locais,public.cd_locais_eventos to service_role;
-- Previously observed CD coordinates, no live Geral request is needed.
insert into cd_locais(id,vm_location_id,nome,endereco_completo,latitude,longitude)
values('c2deb727-6a55-45f5-a295-30099bb82c1a',182548,'Youmart CD','Avenida Mário Ypiranga Monteiro, 1345, Adrianópolis, Manaus, Amazonas',-3.0988853631974917,-60.013386011123664)
on conflict(vm_location_id) do nothing;
create or replace function public.cd_locais_sincronizar_operacoes()
returns void language sql security definer set search_path=public as $$
 insert into cd_locais(vm_location_id,nome)
 select distinct on(local_id) local_id::bigint,local_nome from cd_operacoes where not teste and local_id~'^[0-9]+$' order by local_id,criado_em desc
 on conflict(vm_location_id) do nothing;
$$;
revoke all on function public.cd_locais_sincronizar_operacoes() from public,anon,authenticated;
grant execute on function public.cd_locais_sincronizar_operacoes() to service_role;
insert into cd_locais(vm_location_id,nome)
select distinct on(local_id) local_id::bigint,local_nome from cd_operacoes where not teste and local_id~'^[0-9]+$' order by local_id,criado_em desc
on conflict(vm_location_id) do nothing;
create or replace function public.cd_salvar_local(p_id uuid,p_endereco text,p_lat double precision,p_lng double precision,p_ator uuid)
returns void language plpgsql security definer set search_path=public as $$
declare old cd_locais; newer cd_locais;
begin
 if length(trim(p_endereco))<5 or length(p_endereco)>1000 or not(p_lat between -90 and 90) or not(p_lng between -180 and 180) then raise exception 'Localização inválida'; end if;
 select * into old from cd_locais where id=p_id for update;if not found then raise exception 'Local inexistente'; end if;
 update cd_locais set endereco_completo=trim(p_endereco),latitude=p_lat,longitude=p_lng,atualizado_por=p_ator,atualizado_em=now() where id=p_id returning * into newer;
 insert into cd_locais_eventos(local_id,ator,antes,depois) values(p_id,p_ator,to_jsonb(old),to_jsonb(newer));
end $$;
create or replace function public.equipe_criar_perfil_com_dados(p_user_id uuid,p_nome text,p_email text,p_perfil text,p_gestor uuid,p_gestor_email text,p_telefone text,p_placa text,p_modelo text)
returns void language plpgsql security definer set search_path=public as $$
begin
 if p_perfil='motorista' and length(trim(p_placa))<5 then raise exception 'Informe a placa'; end if;
 perform equipe_criar_perfil(p_user_id,p_nome,p_email,p_perfil,p_gestor,p_gestor_email);
 update equipe_operacao_cd set telefone=p_telefone,placa=upper(trim(p_placa)),modelo=p_modelo where user_id=p_user_id;
end $$;
create or replace function public.equipe_editar_perfil_com_dados(p_user_id uuid,p_nome text,p_perfil text,p_gestor uuid,p_gestor_email text,p_telefone text,p_placa text,p_modelo text)
returns void language plpgsql security definer set search_path=public as $$
declare old equipe_operacao_cd;
begin
 select * into old from equipe_operacao_cd where user_id=p_user_id for update;
 if not found or old.perfil<>p_perfil then raise exception 'Acesso não encontrado ou perfil alterado'; end if;
 if p_perfil='motorista' and length(trim(p_placa))<5 then raise exception 'Informe a placa'; end if;
 perform equipe_editar_perfil(p_user_id,p_nome,p_perfil,p_gestor,p_gestor_email);
 update equipe_operacao_cd set telefone=p_telefone,placa=upper(trim(p_placa)),modelo=p_modelo where user_id=p_user_id;
end $$;
revoke all on function public.cd_salvar_local(uuid,text,double precision,double precision,uuid) from public,anon,authenticated;
revoke all on function public.equipe_criar_perfil_com_dados(uuid,text,text,text,uuid,text,text,text,text) from public,anon,authenticated;
revoke all on function public.equipe_editar_perfil_com_dados(uuid,text,text,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.cd_salvar_local(uuid,text,double precision,double precision,uuid) to service_role;
grant execute on function public.equipe_criar_perfil_com_dados(uuid,text,text,text,uuid,text,text,text,text) to service_role;
grant execute on function public.equipe_editar_perfil_com_dados(uuid,text,text,uuid,text,text,text,text) to service_role;
