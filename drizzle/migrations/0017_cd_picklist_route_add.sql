create table if not exists public.cd_rota_pedidos_audit(id uuid primary key default gen_random_uuid(),sessao_id uuid not null references public.cd_motorista_testes(id),ator uuid not null,acao text not null,dados jsonb not null,criado_em timestamptz not null default now());
alter table public.cd_rota_pedidos_audit enable row level security;
revoke all on public.cd_rota_pedidos_audit from public,anon,authenticated;
grant all on public.cd_rota_pedidos_audit to service_role;
create or replace function public.cd_incluir_loja_pedido(p_plan uuid,p_sessao uuid,p_date date,p_location bigint,p_name text,p_actor uuid,p_hash text)
returns uuid language plpgsql security definer set search_path=public as $$
declare w cd_weekly_routes;s cd_motorista_testes;l cd_locais;items jsonb;d integer:=extract(dow from p_date)::int;sid uuid;
begin
 if p_location<1 or length(trim(p_name))<1 then raise exception 'Loja inválida';end if;
 insert into cd_locais(vm_location_id,nome)values(p_location,p_name)on conflict(vm_location_id)do nothing;
 select * into l from cd_locais where vm_location_id=p_location;
 if p_plan is not null then
  select * into w from cd_weekly_routes where id=p_plan for update;
  if not found or w.tipo<>'caminhao' or w.semana_inicio+((d+6)%7)<>p_date then raise exception 'Planejamento não pertence ao dia';end if;
  select coalesce(jsonb_agg(jsonb_build_object('storeId',store_id,'service',tipo_servico)order by ordem),'[]')into items from cd_route_stops where route_id=w.id and dia_semana=d;
  if not exists(select 1 from cd_route_stops where route_id=w.id and dia_semana=d and store_id=l.id)then
   perform cd_salvar_dia_semana('caminhao',w.responsavel_id,w.semana_inicio,d,w.revisao,items||jsonb_build_array(jsonb_build_object('storeId',l.id,'service','abastecimento')),p_actor);
  end if;
  sid:=cd_publicar_dia_semana(w.id,d,p_actor,p_hash);
 else
  select * into s from cd_motorista_testes where id=p_sessao and ativo and expira_em>now() for update;
  if not found or s.rota->>'routeOnly'<>'true' or s.rota->>'date'<>p_date::text then raise exception 'Rota indisponível para este dia';end if;
  if not exists(select 1 from equipe_operacao_cd where user_id=(s.rota->>'sourceDriverUserId')::uuid and perfil='motorista' and ativo)then raise exception 'Motorista inativo';end if;
  if exists(select 1 from cd_motorista_cargas where teste_sessao=s.id) or exists(select 1 from cd_rotas_encerramentos where sessao_id=s.id)then raise exception 'Coleta iniciada. Não é possível incluir outra loja';end if;
  if not exists(select 1 from jsonb_array_elements(s.rota->'stops')x,jsonb_array_elements_text(x->'vmLocationIds')v where v=p_location::text)then
   update cd_motorista_testes set rota=jsonb_set(rota,'{stops}',(rota->'stops')||jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'routeId',s.id,'storeUuid',l.id,'storeId',p_location::text,'name',l.nome,'address',l.endereco_completo,'latitude',l.latitude,'longitude',l.longitude,'status','pendente','checkin',null,'checkout',null,'vmLocationIds',jsonb_build_array(p_location))))where id=s.id;
  end if;
  sid:=s.id;
 end if;
 insert into cd_rota_pedidos_audit(sessao_id,ator,acao,dados)values(sid,p_actor,'incluir-loja',jsonb_build_object('local',l.id,'vmLocationId',p_location,'data',p_date,'motivo','Inclusão explícita ao preparar pedido de picklist'));
 return sid;
end $$;
revoke all on function public.cd_incluir_loja_pedido(uuid,uuid,date,bigint,text,uuid,text)from public,anon,authenticated;
grant execute on function public.cd_incluir_loja_pedido(uuid,uuid,date,bigint,text,uuid,text)to service_role;
