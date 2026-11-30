-- Após a partida, a entrega é cobrada somente das lojas efetivamente embarcadas.
CREATE OR REPLACE FUNCTION public.cd_rota_lojas_pendentes(p_sessao uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 select count(distinct o.local_id)::integer
 from cd_motorista_operacoes_da_carga(p_sessao) o
 left join cd_motorista_cargas c on c.operacao_id=o.id
 where (
 not exists(select 1 from cd_motorista_cargas departed where departed.teste_sessao=p_sessao and departed.saiu_em is not null)
 or (c.teste_sessao=p_sessao and cardinality(c.coletadas)>0)
 )
 and c.entregue_em is null and c.descarga_finalizada_em is null and o.etapa<>'retornado_cd'
 and not exists(select 1 from cd_ocorrencias r where r.sessao_id=p_sessao and r.operacao_id=o.id
   and r.tipo='entrega_frustrada' and r.status<>'recusada')
$function$;
