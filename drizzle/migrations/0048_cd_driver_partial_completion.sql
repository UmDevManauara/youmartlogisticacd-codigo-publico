-- Driver-only completion with missing boxes is an operational result, not an occurrence.
alter table public.cd_motorista_cargas add column if not exists descarga_finalizada_em timestamptz;
alter table public.cd_motorista_cargas add column if not exists descarga_faltantes text[] not null default '{}';
create table if not exists public.cd_motorista_finalizacoes (
 id uuid primary key,operacao_id uuid not null references public.cd_operacoes(id),sessao_id uuid not null references public.cd_motorista_testes(id),ator uuid not null,faltantes text[] not null,position jsonb,criado_em timestamptz not null default now()
);
alter table public.cd_motorista_finalizacoes enable row level security;
revoke all on public.cd_motorista_finalizacoes from public,anon,authenticated;
grant all on public.cd_motorista_finalizacoes to service_role;
create index if not exists cd_motorista_finalizacoes_operacao on public.cd_motorista_finalizacoes(operacao_id);
create or replace function public.cd_motorista_finalizar_descarga(p_id uuid,p_sessao uuid,p_op uuid,p_ator uuid,p_position jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;c cd_motorista_cargas;e cd_motorista_finalizacoes;missing text[];begin
 perform 1 from cd_motorista_testes where id=p_sessao and ativo and expira_em>now() for update;
 if not found then raise exception 'Rota indisponível';end if;
 select * into e from cd_motorista_finalizacoes where id=p_id;
 if found then
  if e.operacao_id is distinct from p_op or e.ator is distinct from p_ator or e.sessao_id is distinct from p_sessao then raise exception 'Identificador já utilizado';end if;
  return jsonb_build_object('load',(select to_jsonb(l) from cd_motorista_cargas l where operacao_id=p_op));
 end if;
 if exists(select 1 from cd_rotas_encerramentos where sessao_id=p_sessao) then raise exception 'Rota já finalizada';end if;
 select * into o from cd_operacoes where id=p_op for update;
 if not found or coalesce(o.rota_local_sessao,o.teste_sessao) is distinct from p_sessao then raise exception 'Mercadoria de outra rota';end if;
 select * into c from cd_motorista_cargas where operacao_id=p_op for update;
 if not found or c.teste_sessao is distinct from p_sessao or c.chegou_em is null or c.saiu_em is null then raise exception 'Registre a chegada à loja antes de finalizar';end if;
 if c.entregue_em is not null or c.descarga_finalizada_em is not null then raise exception 'Descarga já finalizada. Atualize a rota';end if;
 select coalesce(array_agg(code),'{}'::text[]) into missing from unnest(c.coletadas) code where not(code=any(c.entregues));
 if cardinality(missing)=0 then raise exception 'Todas as caixas foram lidas. Finalize a entrega completa';end if;
 update cd_motorista_cargas set descarga_finalizada_em=now(),descarga_faltantes=missing,
 pendencia='Descarga finalizada com falta: '||array_to_string(missing,', '),atualizado_em=now() where operacao_id=p_op returning * into c;
 -- Only genuinely unloaded volumes become available to supply; no fabricated deliveries.
 update cd_operacoes set etapa=case when cardinality(c.entregues)>0 then 'entregue' else etapa end,revisao=revisao+1,atualizado_em=now() where id=p_op;
 if not exists(select 1 from cd_motorista_cargas l where l.teste_sessao=p_sessao and l.parada_id=c.parada_id and l.entregue_em is null and l.descarga_finalizada_em is null) then
  update cd_route_stops set status='concluida',hora_checkin=coalesce(hora_checkin,c.chegou_em),hora_checkout=now(),updated_at=now() where id=c.parada_id;
  update cd_motorista_testes t set rota=jsonb_set(rota,'{stops}',(select jsonb_agg(case when st->>'id'=c.parada_id::text then st||jsonb_build_object('status','concluida','checkin',c.chegou_em,'checkout',now()) else st end order by n) from jsonb_array_elements(t.rota->'stops')with ordinality a(st,n))) where t.id=p_sessao;
 end if;
 insert into cd_motorista_finalizacoes(id,operacao_id,sessao_id,ator,faltantes,position)values(p_id,p_op,p_sessao,p_ator,missing,p_position);
 insert into cd_eventos(operacao_id,ator,acao,detalhes)values(p_op,p_ator,'motorista-descarga-finalizada-com-falta',jsonb_build_object('comando',p_id,'sessao',p_sessao,'coletadas',c.coletadas,'entregues',c.entregues,'faltantes',missing,'position',p_position,'origem','App Motorista','simulation',o.simulacao));
 return jsonb_build_object('load',to_jsonb(c));
end $$;
revoke all on function public.cd_motorista_finalizar_descarga(uuid,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.cd_motorista_finalizar_descarga(uuid,uuid,uuid,uuid,jsonb) to service_role;
-- Keep existing pending-store rules, adding the separately recorded partial completion.
do $patch$ declare definition text;begin
 select pg_get_functiondef('public.cd_rota_lojas_pendentes(uuid)'::regprocedure) into definition;
 if position('c.descarga_finalizada_em' in definition)=0 then
  definition:=replace(definition,'where c.entregue_em is null','where c.entregue_em is null and c.descarga_finalizada_em is null');
  execute definition;
 end if;
 select pg_get_functiondef('public.cd_rota_encerrar(uuid,uuid,text)'::regprocedure) into definition;
 definition:=replace(definition,'Finalize todas as lojas antes de encerrar a rota (entrega ou ocorrência de entrega sem sucesso)','Finalize todas as lojas antes de finalizar a rota');
 execute definition;
end $patch$;

-- Older clients cannot add scans after the driver's explicit store completion.
create or replace function public.cd_motorista_proteger_descarga_finalizada()
returns trigger language plpgsql set search_path=public as $$begin
 if old.descarga_finalizada_em is not null and (new.saiu_em is null or new.chegou_em is null or new.entregue_em is not null) then
  new.descarga_finalizada_em:=null;new.descarga_faltantes:='{}';return new;
 end if;
 if old.descarga_finalizada_em is not null and new.descarga_finalizada_em is not distinct from old.descarga_finalizada_em and new.entregues is distinct from old.entregues then
 raise exception 'Descarga já finalizada. Solicite uma revisão à gestão';end if;return new;
end $$;
revoke all on function public.cd_motorista_proteger_descarga_finalizada() from public,anon,authenticated;
drop trigger if exists cd_motorista_proteger_descarga on public.cd_motorista_cargas;
create trigger cd_motorista_proteger_descarga before update on public.cd_motorista_cargas for each row execute function public.cd_motorista_proteger_descarga_finalizada();
