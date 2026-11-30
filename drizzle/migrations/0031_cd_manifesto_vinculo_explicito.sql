-- Only explicitly linked orders belong to this trip. Planning a store or reusing
-- a driver does not carry older requests forward. Preserve the separation and
-- approval gates for active orders that are not ready yet.
create or replace function cd_motorista_manifesto(p_sessao uuid)
returns jsonb language sql stable security definer set search_path=public as $$
 with eligible as (select * from cd_motorista_operacoes_da_carga(p_sessao)),
 items as (select jsonb_build_object(
   'id',o.id,'loja',o.local_nome,
   'pronta',o.etapa in ('estoque_pronto','coletado','transito','entregue','conferindo','abastecido'),
   'packs',coalesce(o.dados->'packs','[]'),
   'previstas',coalesce((select jsonb_agg(b->>'code' order by b->>'code') from jsonb_array_elements(coalesce(o.dados->'boxes','[]')) b where b->>'status'='closed'),'[]'),
   'coletadas',to_jsonb(coalesce(c.coletadas,'{}'::text[]))
 ) item from eligible o left join cd_motorista_cargas c on c.operacao_id=o.id)
 select coalesce(jsonb_agg(item order by item->>'id'),'[]') from items
$$;

create or replace function cd_rota_lojas_pendentes(p_sessao uuid)
returns integer language sql stable security definer set search_path=public as $$
 select count(distinct o.local_id)::integer
 from cd_motorista_operacoes_da_carga(p_sessao) o
 left join cd_motorista_cargas c on c.operacao_id=o.id
 where c.entregue_em is null and o.etapa<>'retornado_cd'
 and not exists(select 1 from cd_ocorrencias r where r.sessao_id=p_sessao and r.operacao_id=o.id
   and r.tipo='entrega_frustrada' and r.status<>'recusada')
$$;
revoke all on function cd_motorista_manifesto(uuid),cd_rota_lojas_pendentes(uuid) from public,anon,authenticated;
grant execute on function cd_motorista_manifesto(uuid),cd_rota_lojas_pendentes(uuid) to service_role;
