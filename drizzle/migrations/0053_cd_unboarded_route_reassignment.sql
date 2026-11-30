-- Lojas sem embarque autorizado precisam receber uma nova rota, sem mover caixas já embarcadas.
alter table public.cd_motorista_saidas add column if not exists manifesto_original jsonb;
create table if not exists public.cd_motorista_reprogramacoes (
 operacao_id uuid not null references public.cd_operacoes(id) on delete cascade,
 saida_id uuid not null references public.cd_motorista_saidas(id) on delete cascade,
 origem_sessao uuid not null references public.cd_motorista_testes(id),
 criado_em timestamptz not null default now(),
 resolvido_em timestamptz,
 destino_sessao uuid references public.cd_motorista_testes(id),
 primary key(operacao_id,saida_id)
);
alter table public.cd_motorista_reprogramacoes enable row level security;
revoke all on public.cd_motorista_reprogramacoes from public,anon,authenticated;
grant all on public.cd_motorista_reprogramacoes to service_role;

CREATE OR REPLACE FUNCTION public.cd_motorista_decidir_saida(p_id uuid, p_gestor uuid, p_aprovar boolean, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r cd_motorista_saidas; s cd_motorista_testes; sid uuid;
begin
 select sessao_id into sid from cd_motorista_saidas where id=p_id;
 select * into s from cd_motorista_testes where id=sid for update;
 if not found or not s.ativo or s.expira_em<now() then raise exception 'Rota indisponível'; end if;
 select * into r from cd_motorista_saidas where id=p_id for update;
 if not found or r.status<>'pendente' then raise exception 'Solicitação já decidida'; end if;
 if r.manifesto<>cd_motorista_manifesto(r.sessao_id) then raise exception 'A coleta mudou. Solicite uma nova liberação'; end if;
 if length(coalesce(p_motivo,''))>1000 then raise exception 'Observação da decisão muito longa'; end if;
 update cd_motorista_saidas set status=case when p_aprovar then 'aprovado' else 'recusado' end,
 decidido_por=p_gestor,decisao=coalesce(nullif(trim(p_motivo),''),case when p_aprovar then 'Saída autorizada pela gestão.' else 'Saída não autorizada pela gestão.' end),decidido_em=now() where id=p_id;
 if p_aprovar then
  update cd_motorista_saidas set manifesto_original=coalesce(manifesto_original,manifesto) where id=p_id;
  insert into cd_motorista_reprogramacoes(operacao_id,saida_id,origem_sessao)
  select o.id,p_id,sid from jsonb_array_elements(r.manifesto) item
  join cd_operacoes o on o.id::text=item->>'id'
  where jsonb_array_length(item->'coletadas')=0 and o.rota_local_sessao=sid
    and o.etapa in ('separacao','estoque_pronto')
  on conflict do nothing;
 end if;
end $function$;
CREATE OR REPLACE FUNCTION public.cd_motorista_vincular_rota_local(p_op uuid, p_sessao uuid, p_gestor uuid, p_revisao integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o cd_operacoes;s cd_motorista_testes; origem uuid;
begin
 select rota_local_sessao into origem from cd_operacoes where id=p_op;
 perform 1 from cd_motorista_testes where id in (origem,p_sessao) order by id for update;
 select * into o from cd_operacoes where id=p_op for update;
 if not found or o.teste then raise exception 'Selecione uma separação real'; end if;
 if o.rota_local_sessao is distinct from origem then raise exception 'A rota foi alterada. Atualize antes de vincular'; end if;
 if o.revisao<>p_revisao then raise exception 'A separação foi atualizada. Atualize antes de vincular'; end if;
 if o.etapa not in ('separacao','estoque_pronto') or exists(select 1 from cd_motorista_cargas where operacao_id=p_op and (cardinality(coletadas)>0 or cardinality(entregues)>0 or saiu_em is not null or chegou_em is not null or entregue_em is not null)) then raise exception 'Não é possível alterar a rota depois da primeira caixa coletada'; end if;
 delete from cd_motorista_cargas where operacao_id=p_op;
 if p_sessao is null then
   if o.rota_local_sessao is null then raise exception 'Esta separação não possui rota local'; end if;
   update cd_operacoes set rota_local_sessao=null,rota='',revisao=revisao+1,atualizado_em=now() where id=p_op;
 else
   select * into s from cd_motorista_testes where id=p_sessao for update;
   if not found or not s.ativo or s.expira_em<now() or s.rota->>'routeOnly'<>'true' then raise exception 'Rota local indisponível'; end if;
   if (s.rota->>'date')::date<(now() at time zone 'America/Manaus')::date then raise exception 'Selecione uma rota de hoje ou futura';end if;
   if exists(select 1 from cd_motorista_cargas where teste_sessao=p_sessao and saiu_em is not null) then raise exception 'A rota de destino já iniciou o trajeto';end if;
   if not exists(select 1 from jsonb_array_elements(s.rota->'stops') st where st->>'status'<>'concluida') then raise exception 'Esta rota já foi concluída'; end if;
   if not exists(select 1 from jsonb_array_elements(s.rota->'stops') st cross join lateral jsonb_array_elements_text(st->'vmLocationIds') v(value) where v.value=o.local_id) then raise exception 'A loja desta separação não pertence à rota'; end if;
   if trim(o.rota)<>'' and o.rota_local_sessao is null then raise exception 'Esta separação já possui uma rota. Revise o vínculo atual'; end if;
   update cd_operacoes set rota_local_sessao=s.id,rota=s.rota->>'title',revisao=revisao+1,atualizado_em=now() where id=p_op;
 end if;
 if origem is distinct from p_sessao and exists(
  select 1 from cd_motorista_reprogramacoes p join cd_motorista_saidas r on r.id=p.saida_id
  where p.operacao_id=p_op and p.origem_sessao=origem and p.resolvido_em is null and r.status='aprovado'
 ) then
  -- Only an unboarded order can reach this point. Preserve the initial evidence.
  update cd_motorista_saidas r set manifesto_original=coalesce(r.manifesto_original,r.manifesto),
    manifesto=cd_motorista_manifesto(origem)
  where r.sessao_id=origem and r.status='aprovado'
    and not exists(select 1 from cd_motorista_cargas where teste_sessao=origem and saiu_em is not null);
 end if;
 if p_sessao is not null then
  update cd_motorista_reprogramacoes set resolvido_em=now(),destino_sessao=p_sessao
   where operacao_id=p_op and resolvido_em is null;
  perform cd_motorista_reconciliar_saida(p_sessao);
 end if;
 insert into cd_eventos(operacao_id,ator,acao,detalhes) values(p_op,p_gestor,'rota-local',jsonb_build_object('rota',p_sessao,'motivo','Rota local: separação real no VM; chegada e entrega não são enviadas ao Geral'));
end $function$;
CREATE OR REPLACE FUNCTION public.cd_motorista_travar_vinculo()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare source_day date; target_day date;
begin
 if current_setting('youmart.gestao_etapa',true)=new.id::text then return new;end if;
 if new.rota_local_sessao is distinct from old.rota_local_sessao then
  perform 1 from cd_motorista_testes where id in (old.rota_local_sessao,new.rota_local_sessao) order by id for update;
  if exists(select 1 from cd_rotas_encerramentos where sessao_id=new.rota_local_sessao) then raise exception 'Rota encerrada. A gestão precisa reabrir antes de adicionar cargas'; end if;
  if old.etapa in ('separacao','estoque_pronto') and exists(
    select 1 from cd_motorista_reprogramacoes p join cd_motorista_saidas r on r.id=p.saida_id
    where p.operacao_id=old.id and p.origem_sessao=old.rota_local_sessao and p.resolvido_em is null and r.status='aprovado'
  ) and not exists(select 1 from cd_motorista_cargas where operacao_id=old.id and
    (cardinality(coletadas)>0 or cardinality(entregues)>0 or saiu_em is not null or chegou_em is not null or entregue_em is not null))
    and not exists(select 1 from cd_motorista_cargas where teste_sessao=new.rota_local_sessao and saiu_em is not null)
  then return new;end if;
  select (rota->>'date')::date into source_day from cd_motorista_testes where id=old.rota_local_sessao;
  select (rota->>'date')::date into target_day from cd_motorista_testes where id=new.rota_local_sessao;
  if source_day < target_day and source_day < (now() at time zone 'America/Manaus')::date
    and old.etapa in ('separacao','estoque_pronto')
    and not exists(select 1 from cd_motorista_cargas where operacao_id=old.id)
    and not exists(select 1 from cd_motorista_cargas where teste_sessao=new.rota_local_sessao and saiu_em is not null)
    and not exists(select 1 from cd_ocorrencias where sessao_id=new.rota_local_sessao and tipo='transferencia' and status='resolvida') then
   return new;
  end if;
  if exists(select 1 from cd_motorista_cargas where teste_sessao in (old.rota_local_sessao,new.rota_local_sessao) and saiu_em is not null)
   and not exists(select 1 from cd_ocorrencias where operacao_id=new.id and tipo='transferencia' and status='resolvida' and sessao_id=old.rota_local_sessao and destino_sessao=new.rota_local_sessao) then
   raise exception 'Trajeto iniciado. Solicite transferência autorizada';
  end if;
 end if;
 return new;
end $function$;
create or replace function public.cd_motorista_rotas_reprogramar(p_ops uuid[])
returns jsonb language plpgsql security definer set search_path=public as $$
declare sid uuid;result jsonb;
begin
 for sid in select distinct p.origem_sessao from cd_motorista_reprogramacoes p join cd_motorista_saidas r on r.id=p.saida_id
  where p.operacao_id=any(p_ops) and p.resolvido_em is null and r.status='aprovado' order by p.origem_sessao loop
  perform cd_motorista_reconciliar_saida(sid);
 end loop;
 select coalesce(jsonb_agg(distinct p.operacao_id),'[]') into result from cd_motorista_reprogramacoes p
 join cd_motorista_saidas r on r.id=p.saida_id join cd_operacoes o on o.id=p.operacao_id
 where p.operacao_id=any(p_ops) and p.resolvido_em is null and (r.status='aprovado' or o.rota_local_sessao is null)
 and o.etapa in('separacao','estoque_pronto')
 and (o.rota_local_sessao=p.origem_sessao or o.rota_local_sessao is null);
 return result;
end $$;
revoke all on function public.cd_motorista_rotas_reprogramar(uuid[]) from public,anon,authenticated;
grant execute on function public.cd_motorista_rotas_reprogramar(uuid[]) to service_role;

