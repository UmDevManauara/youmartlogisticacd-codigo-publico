-- Ignore terminal VM orders with no physical collection. Preserve cargo that
-- was actually collected so a remote cancellation/application cannot hide it.
create function cd_motorista_operacoes_da_carga(p_sessao uuid)
returns setof cd_operacoes language sql stable security definer set search_path=public as $$
 select o.* from cd_operacoes o
 where (o.rota_local_sessao=p_sessao or (o.teste and o.teste_sessao=p_sessao))
 and (not exists(select 1 from cd_vm_estados v where v.operacao_id=o.id and v.status in ('applied','cancelled','missing'))
      or exists(select 1 from cd_motorista_cargas c where c.operacao_id=o.id and cardinality(c.coletadas)>0))
$$;
revoke all on function cd_motorista_operacoes_da_carga(uuid) from public,anon,authenticated;
grant execute on function cd_motorista_operacoes_da_carga(uuid) to service_role;

create or replace function cd_motorista_manifesto(p_sessao uuid)
returns jsonb language sql stable security definer set search_path=public as $$
 with eligible as (select * from cd_motorista_operacoes_da_carga(p_sessao)),
 items as (select jsonb_build_object(
   'id',o.id,'loja',o.local_nome,
   'pronta',o.etapa in ('estoque_pronto','coletado','transito','entregue','conferindo','abastecido'),
   'packs',coalesce(o.dados->'packs','[]'),
   'previstas',coalesce((select jsonb_agg(b->>'code' order by b->>'code') from jsonb_array_elements(coalesce(o.dados->'boxes','[]')) b where b->>'status'='closed'),'[]'),
   'coletadas',to_jsonb(coalesce(c.coletadas,'{}'::text[]))
 ) item from eligible o left join cd_motorista_cargas c on c.operacao_id=o.id
 union all
 select jsonb_build_object('id',st->>'id','loja',st->>'name','pronta',false,'packs','[]'::jsonb,'previstas','[]'::jsonb,'coletadas','[]'::jsonb)
 from cd_motorista_testes s cross join lateral jsonb_array_elements(s.rota->'stops') st
 where s.id=p_sessao and not exists(select 1 from eligible o
   where exists(select 1 from jsonb_array_elements_text(coalesce(st->'vmLocationIds','[]')) v where v=o.local_id)))
 select coalesce(jsonb_agg(item order by item->>'id'),'[]') from items
$$;

-- The final store/route gate must use the same population as collection.
create or replace function cd_rota_lojas_pendentes(p_sessao uuid)
returns integer language sql stable security definer set search_path=public as $$
 with eligible as (select * from cd_motorista_operacoes_da_carga(p_sessao))
 select count(*)::integer from cd_motorista_testes t,
 lateral jsonb_array_elements(coalesce(t.rota->'stops','[]')) st
 where t.id=p_sessao and (
   not exists(select 1 from eligible o
     where exists(select 1 from jsonb_array_elements_text(st->'vmLocationIds') loc where loc=o.local_id))
   or exists(select 1 from eligible o left join cd_motorista_cargas c on c.operacao_id=o.id
     where exists(select 1 from jsonb_array_elements_text(st->'vmLocationIds') loc where loc=o.local_id)
     and c.entregue_em is null and o.etapa<>'retornado_cd'
     and not exists(select 1 from cd_ocorrencias r where r.sessao_id=p_sessao and r.operacao_id=o.id
       and r.tipo='entrega_frustrada' and r.status<>'recusada'))
 )
$$;
