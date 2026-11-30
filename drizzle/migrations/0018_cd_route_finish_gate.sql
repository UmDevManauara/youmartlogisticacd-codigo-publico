-- Delivery failure closes the driver's visit, while management keeps cargo responsibility.
create or replace function public.cd_rota_lojas_pendentes(p_sessao uuid)
returns integer language sql stable security definer set search_path=public as $$
 select count(*)::integer from cd_motorista_testes t,
 lateral jsonb_array_elements(coalesce(t.rota->'stops','[]')) st
 where t.id=p_sessao and (
  not exists(select 1 from cd_operacoes o where coalesce(o.rota_local_sessao,o.teste_sessao)=p_sessao
    and exists(select 1 from jsonb_array_elements_text(st->'vmLocationIds') loc where loc=o.local_id))
  or exists(select 1 from cd_operacoes o left join cd_motorista_cargas c on c.operacao_id=o.id
    where coalesce(o.rota_local_sessao,o.teste_sessao)=p_sessao
    and exists(select 1 from jsonb_array_elements_text(st->'vmLocationIds') loc where loc=o.local_id)
    and c.entregue_em is null and o.etapa<>'retornado_cd'
    and not exists(select 1 from cd_ocorrencias r where r.sessao_id=p_sessao and r.operacao_id=o.id
      and r.tipo='entrega_frustrada' and r.status<>'recusada'))
 );
$$;
revoke all on function public.cd_rota_lojas_pendentes(uuid) from public,anon,authenticated;
grant execute on function public.cd_rota_lojas_pendentes(uuid) to service_role;

-- Keep existing summary and closure behavior, adding the same authoritative gate to both.
do $migration$
declare definition text;
begin
 select pg_get_functiondef('public.cd_rota_resumo(uuid)'::regprocedure) into definition;
 definition:=replace(definition,'''ocorrencias_abertas'',', '''lojas_pendentes'',public.cd_rota_lojas_pendentes(p_sessao),''ocorrencias_abertas'',');
 execute definition;
 select pg_get_functiondef('public.cd_rota_encerrar(uuid,uuid,text)'::regprocedure) into definition;
 definition:=replace(definition,'r:=cd_rota_resumo(p_sessao);',
  'if public.cd_rota_lojas_pendentes(p_sessao)>0 then raise exception ''Finalize todas as lojas antes de encerrar a rota (entrega ou ocorrência de entrega sem sucesso)''; end if; r:=cd_rota_resumo(p_sessao);');
 execute definition;
end $migration$;
