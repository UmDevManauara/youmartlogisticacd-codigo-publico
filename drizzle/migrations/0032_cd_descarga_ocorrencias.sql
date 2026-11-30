-- Durable partial unloading: record missing codes, never invent delivered volumes.
create or replace function public.cd_motorista_relatar_descarga(
 p_id uuid,p_sessao uuid,p_op uuid,p_ator uuid,p_motivo text
) returns jsonb language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;c cd_motorista_cargas;r cd_ocorrencias;d jsonb; missing text[];
begin
 perform 1 from cd_motorista_testes where id=p_sessao for update;
 if not found then raise exception 'Rota indisponível';end if;
 select * into r from cd_ocorrencias where id=p_id;
 if found then
  if r.sessao_id is distinct from p_sessao or r.operacao_id is distinct from p_op or r.registrado_por<>p_ator or r.motivo<>p_motivo then raise exception 'Identificador já utilizado';end if;
  return to_jsonb(r);
 end if;
 if length(trim(p_motivo)) not between 5 and 1000 then raise exception 'Informe o que aconteceu';end if;
 if p_op is not null then
  select * into o from cd_operacoes where id=p_op for update;
  if not found or coalesce(o.rota_local_sessao,o.teste_sessao) is distinct from p_sessao then raise exception 'Mercadoria de outra rota';end if;
  select * into c from cd_motorista_cargas where operacao_id=p_op for update;
  if not found or c.teste_sessao is distinct from p_sessao or c.chegou_em is null or c.entregue_em is not null then raise exception 'Registre a chegada antes de finalizar a descarga';end if;
  select coalesce(array_agg(code),'{}'::text[]) into missing from unnest(c.coletadas) code where not(code=any(c.entregues));
  if cardinality(missing)=0 then raise exception 'Todas as caixas foram descarregadas. Finalize a entrega';end if;
  d:=jsonb_build_object('origem','App Motorista','coletadas',c.coletadas,'entregues',c.entregues,'faltantes',missing,'encerramento_parcial',true);
  update cd_motorista_cargas set pendencia='Descarga incompleta: '||array_to_string(missing,', '),atualizado_em=now() where operacao_id=p_op;
  -- Release only the actually unloaded boxes to replenishment. Missing cargo stays
  -- under the driver's custody and the delivery timestamp remains unconfirmed.
  update cd_operacoes set etapa=case when cardinality(c.entregues)>0 then 'entregue' else etapa end,
   revisao=revisao+1,atualizado_em=now() where id=p_op;
 else
  if not exists(select 1 from cd_motorista_cargas where teste_sessao=p_sessao and saiu_em is not null) then raise exception 'Inicie o trajeto antes de registrar o problema';end if;
  d:=jsonb_build_object('origem','App Motorista','problema_rota',true);
 end if;
 insert into cd_ocorrencias(id,sessao_id,operacao_id,tipo,motivo,registrado_por,dados)
 values(p_id,p_sessao,p_op,case when p_op is null then 'outro' else 'entrega_frustrada' end,p_motivo,p_ator,d) returning * into r;
 insert into cd_ocorrencias_eventos values(gen_random_uuid(),p_id,p_ator,'aberta',d||jsonb_build_object('motivo',p_motivo),now());
 if p_op is not null then
  insert into cd_eventos(operacao_id,ator,acao,detalhes) values(p_op,p_ator,'descarga-incompleta',d||jsonb_build_object('ocorrencia',p_id,'motivo',p_motivo));
 end if;
 return to_jsonb(r);
end $$;
revoke all on function public.cd_motorista_relatar_descarga(uuid,uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.cd_motorista_relatar_descarga(uuid,uuid,uuid,uuid,text) to service_role;
