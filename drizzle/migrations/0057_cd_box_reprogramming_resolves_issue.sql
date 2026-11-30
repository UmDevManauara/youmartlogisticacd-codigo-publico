-- A new route is the manager's disposition of a misplaced box.
-- Do not infer a physical collection scan or add another approval step.
create function public.cd_recuperacao_resolver_ao_reprogramar() returns trigger
language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;r record;message text;
begin
 select * into o from cd_operacoes where id=new.operacao_id;
 if not found or o.rota_local_sessao is null or new.ator is null
   or new.detalhes->>'rota' is distinct from o.rota_local_sessao::text then return new;end if;
 message:='Caixa reprogramada pela gestão para '||coalesce(nullif(o.rota,''),'nova rota')||'.';
 for r in select c.ocorrencia_id,c.codigo from cd_caixas_recuperacoes c
  join cd_ocorrencias issue on issue.id=c.ocorrencia_id
  where c.operacao_id=o.id and not c.aguardando_rota and c.reprogramada_em is not null
    and issue.tipo='fora_rota' and issue.status not in ('resolvida','recusada')
  order by c.ocorrencia_id for update of issue loop
  update cd_ocorrencias set status='resolvida',decisao=message,responsavel=new.ator,atualizado_em=now() where id=r.ocorrencia_id;
  update cd_caixas_pendencias set estado='resolvida',rota_id=o.rota_local_sessao,
    motivo=message,atualizado_por=new.ator,atualizado_em=now() where ocorrencia_id=r.ocorrencia_id and codigo=r.codigo;
  insert into cd_ocorrencias_eventos(id,ocorrencia_id,ator,acao,detalhes,criado_em)
   values(gen_random_uuid(),r.ocorrencia_id,new.ator,'resolvida-por-reprogramacao',jsonb_build_object('caixa',r.codigo,'rota',o.rota_local_sessao,'motivo',message,'evento_rota',new.id),now());
 end loop;
 return new;
end $$;
create trigger cd_recuperacao_resolver_ao_reprogramar after insert on public.cd_eventos
 for each row when(new.acao='rota-local') execute function public.cd_recuperacao_resolver_ao_reprogramar();
revoke all on function public.cd_recuperacao_resolver_ao_reprogramar() from public,anon,authenticated;
