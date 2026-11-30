-- A stock issue is resolved only when every divergence of that store is treated.
create function public.cd_divergencias_travar_resolucao() returns trigger language plpgsql security definer set search_path=public as $$
declare store text;stage text;simulation boolean;
begin
 if new.status in ('resolvida','recusada') and new.status is distinct from old.status
   and old.tipo='divergencia' and old.dados->>'origem'='App Abastecimento' then
  select local_id,etapa,simulacao into store,stage,simulation from cd_operacoes where id=old.operacao_id;
  if stage<>'abastecido' or exists(select 1 from cd_divergencias_estoque where local_id=store and simulacao=simulation and ajustado_em is null) then
    raise exception 'Trate todas as divergências desta loja em Histórico → Divergências de estoque antes de resolver.';
  end if;
 end if;
 return new;
end $$;
create trigger cd_divergencias_travar_resolucao before update of status on public.cd_ocorrencias for each row execute function public.cd_divergencias_travar_resolucao();
revoke all on function public.cd_divergencias_travar_resolucao() from public,anon,authenticated;

create function public.cd_divergencias_serializar_loja() returns trigger language plpgsql security definer set search_path=public as $$
declare store text;simulation boolean;
begin
 select local_id,simulacao into store,simulation from cd_operacoes where id=new.operacao_id;
 perform pg_advisory_xact_lock(hashtextextended('cd-divergencias-loja:'||store,0));
 return new;
end $$;
create trigger cd_divergencias_serializar_loja before insert on public.cd_simulacao_ajustes_cd for each row execute function public.cd_divergencias_serializar_loja();
revoke all on function public.cd_divergencias_serializar_loja() from public,anon,authenticated;

create function public.cd_divergencias_concluir_loja() returns trigger language plpgsql security definer set search_path=public as $$
declare store text;simulation boolean;r record;
begin
 select local_id,simulacao into store,simulation from cd_operacoes where id=new.operacao_id;
 if exists(select 1 from cd_divergencias_estoque where local_id=store and simulacao=simulation and ajustado_em is null) then return new;end if;
 for r in select c.id from cd_ocorrencias c join cd_operacoes o on o.id=c.operacao_id
  where o.local_id=store and o.simulacao=simulation and o.etapa='abastecido' and c.tipo='divergencia' and c.dados->>'origem'='App Abastecimento'
    and c.status not in ('resolvida','recusada') order by c.id for update of c loop
  update cd_ocorrencias set status='resolvida',responsavel=new.ator,
    decisao='Todas as divergências desta loja foram tratadas no Histórico.',atualizado_em=now() where id=r.id;
  insert into cd_ocorrencias_eventos(id,ocorrencia_id,ator,acao,detalhes,criado_em)
   values(gen_random_uuid(),r.id,new.ator,'divergencias-loja-resolvidas',jsonb_build_object('motivo','Todas as divergências da loja foram tratadas','ajuste_operacao',new.operacao_id,'caixa',new.caixa,'linha',new.linha),now());
 end loop;
 return new;
end $$;
create trigger cd_divergencias_concluir_loja after insert on public.cd_simulacao_ajustes_cd for each row execute function public.cd_divergencias_concluir_loja();
revoke all on function public.cd_divergencias_concluir_loja() from public,anon,authenticated;
