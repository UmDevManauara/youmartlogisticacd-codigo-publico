-- Detect misplaced physical cargo without changing its route, custody or delivery.
create or replace function public.cd_motorista_alertar_rota_errada(p_id uuid,p_sessao uuid,p_stop uuid,p_ator uuid,p_codigo text,p_position jsonb,p_teste boolean)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s cd_motorista_testes;o cd_operacoes;r cd_ocorrencias;matches integer;found_store text;details jsonb;begin
 select * into s from cd_motorista_testes where id=p_sessao and ativo and expira_em>now() for update;
 if not found then raise exception 'Rota indisponível';end if;
 select st->>'name' into found_store from jsonb_array_elements(s.rota->'stops') st where st->>'id'=p_stop::text;
 if found_store is null then raise exception 'Loja fora da rota selecionada';end if;
 if not exists(select 1 from cd_motorista_cargas where teste_sessao=p_sessao and saiu_em is not null) then raise exception 'Inicie o trajeto antes de registrar uma caixa em rota errada';end if;
 select count(*) into matches from cd_operacoes where teste=p_teste and dados @> jsonb_build_object('boxes',jsonb_build_array(jsonb_build_object('code',p_codigo)));
 if matches<>1 then return jsonb_build_object('classification','unknown');end if;
 select * into o from cd_operacoes where teste=p_teste and dados @> jsonb_build_object('boxes',jsonb_build_array(jsonb_build_object('code',p_codigo))) for update;
 if coalesce(o.rota_local_sessao,o.teste_sessao) is not distinct from p_sessao then
  return jsonb_build_object('classification','same-route','destination',jsonb_build_object('store',o.local_nome));
 end if;
 select * into r from cd_ocorrencias where id=p_id;
 if found and (r.sessao_id is distinct from p_sessao or r.caixa<>p_codigo or r.registrado_por is distinct from p_ator) then raise exception 'Identificador já utilizado';end if;
 if not found then
  select * into r from cd_ocorrencias where sessao_id=p_sessao and operacao_id=o.id and tipo='fora_rota' and caixa=p_codigo and dados->>'rota_errada'='true' and status not in ('resolvida','recusada') order by criado_em desc limit 1;
 end if;
 if not found then
  details:=jsonb_build_object('rota_errada',true,'origem','App Motorista','position',p_position,'local_encontrado_nome',found_store,'parada_encontrada',p_stop,'rota_encontrada_nome',s.rota->>'title','rota_destino',coalesce(o.rota_local_sessao,o.teste_sessao),'rota_destino_nome',o.rota,'simulation',o.simulacao,'automatico',true);
  insert into cd_ocorrencias(id,sessao_id,operacao_id,tipo,caixa,motivo,registrado_por,dados)
  values(p_id,p_sessao,o.id,'fora_rota',p_codigo,'Caixa identificada em rota errada durante o desembarque',p_ator,details) returning * into r;
  insert into cd_ocorrencias_eventos(id,ocorrencia_id,ator,acao,detalhes)values(gen_random_uuid(),r.id,p_ator,'aberta',details);
  insert into cd_eventos(operacao_id,ator,acao,detalhes)values(o.id,p_ator,'motorista-caixa-em-rota-errada',details||jsonb_build_object('ocorrencia',r.id,'caixa',p_codigo));
 end if;
 return jsonb_build_object('classification','wrong-route','occurrenceId',r.id,'destination',jsonb_build_object('store',o.local_nome,'route',o.rota));
end $$;
revoke all on function public.cd_motorista_alertar_rota_errada(uuid,uuid,uuid,uuid,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.cd_motorista_alertar_rota_errada(uuid,uuid,uuid,uuid,text,jsonb,boolean) to service_role;
