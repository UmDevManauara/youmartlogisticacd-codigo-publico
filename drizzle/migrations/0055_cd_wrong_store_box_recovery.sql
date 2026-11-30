-- Recovery remains inside the current simulation workflow; it never writes VM stock.
create table public.cd_caixas_recuperacoes (
 ocorrencia_id uuid primary key references public.cd_ocorrencias(id) on delete cascade,
 origem_id uuid not null references public.cd_operacoes(id) on delete cascade,
 operacao_id uuid not null references public.cd_operacoes(id) on delete cascade,
 codigo text not null, local_encontrado uuid references public.cd_locais(id),
 aguardando_rota boolean not null default true,
 snapshot_origem jsonb not null, snapshot_cargas jsonb not null,
 criado_em timestamptz not null default now(), reprogramada_em timestamptz
);
alter table public.cd_caixas_recuperacoes enable row level security;
revoke all on public.cd_caixas_recuperacoes from public,anon,authenticated;
grant all on public.cd_caixas_recuperacoes to service_role;

create or replace function public.cd_isolar_caixa_abastecimento(p_ocorrencia uuid)
returns uuid language plpgsql security definer set search_path=public as $$
declare r cd_ocorrencias; o cd_operacoes; target uuid; b jsonb; remaining jsonb; child jsonb;
 child_products jsonb; child_entries jsonb; parent_products jsonb; parent_entries jsonb;
 vid bigint; loads jsonb; previous_setting text; found_local uuid;
begin
 select * into r from cd_ocorrencias where id=p_ocorrencia for update;
 if not found or r.tipo<>'fora_rota' or r.dados->>'origem'<>'App Abastecimento' or r.status in ('resolvida','recusada') then return null;end if;
 select operacao_id into target from cd_caixas_recuperacoes where ocorrencia_id=r.id;
 if found then return target;end if;
 select * into o from cd_operacoes where id=r.operacao_id for update;
 -- Real operations retain the incident for management; no fake VM order is manufactured.
 if not found or not o.simulacao or o.etapa='abastecido' then return null;end if;
 select operacao_id into target from cd_caixas_recuperacoes
  where codigo=r.caixa and aguardando_rota and (origem_id=o.id or operacao_id=o.id) order by criado_em desc limit 1;
 if found then
  update cd_ocorrencias set operacao_id=target where id=r.id;
  update cd_caixas_pendencias set operacao_id=target where ocorrencia_id=r.id;
  return target;
 end if;
 select value into b from jsonb_array_elements(o.dados->'boxes') where value->>'code'=r.caixa;
 if b is null or b->>'status'<>'closed' then return null;end if;
 if exists(select 1 from cd_abastecimento_caixas where operacao_id=o.id and codigo=r.caixa)
   or exists(select 1 from cd_abastecimento_itens where operacao_id=o.id and codigo=r.caixa)
   or exists(select 1 from cd_abastecimento_vm where operacao_id=o.id and estado in ('preparado','enviando','incerto','confirmado')) then return null;end if;
 select id into found_local from cd_locais where id::text=r.dados->>'local_encontrado_id';
 select coalesce(jsonb_agg(to_jsonb(c)),'[]') into loads from cd_motorista_cargas c where c.operacao_id=o.id;
 select coalesce(jsonb_agg(x),'[]') into remaining from jsonb_array_elements(o.dados->'boxes') x where x->>'code'<>r.caixa;
 previous_setting:=coalesce(current_setting('youmart.gestao_etapa',true),'');
 perform set_config('youmart.gestao_etapa',o.id::text,true);
 if jsonb_array_length(remaining)=0 and jsonb_array_length(coalesce(o.dados->'packs','[]'))=0 then
  target:=o.id;
  delete from cd_motorista_cargas where operacao_id=o.id;
  update cd_operacoes set etapa='estoque_pronto',rota='',rota_local_sessao=null,teste_sessao=null,
    revisao=revisao+1,atualizado_em=now(),posse_ate=null where id=o.id;
 else
  target:=gen_random_uuid();vid:=nextval('cd_simulacao_vm_seq');
  select coalesce(jsonb_agg(jsonb_set(p,'{requested}',to_jsonb((b->'items'->>(p->>'id'))::integer))),'[]') into child_products
    from jsonb_array_elements(o.dados->'products') p where coalesce((b->'items'->>(p->>'id'))::integer,0)>0;
  select coalesce(jsonb_object_agg(e.key,jsonb_set(e.value,'{quantity}',b->'items'->e.key)),'{}') into child_entries
    from jsonb_each(coalesce(o.dados->'entries','{}')) e where coalesce((b->'items'->>e.key)::integer,0)>0;
  child:=o.dados||jsonb_build_object('id',vid::text,'operationId',target,'products',child_products,'entries',child_entries,
    'boxes',jsonb_build_array(b),'packs','[]'::jsonb,'route','','status','separated','recoveryOrigin',o.id);
  insert into cd_operacoes(id,vm_id,local_id,local_nome,data_rota,rota,liberada,responsavel,etapa,dados,original,sync,criado_por,simulacao,simulacao_request,pronto_em)
    values(target,vid,o.local_id,o.local_nome,o.data_rota,'',true,o.responsavel,'estoque_pronto',child,o.original,o.sync,r.registrado_por,true,r.id,o.pronto_em);
  select coalesce(jsonb_agg(jsonb_set(p,'{requested}',to_jsonb(greatest(0,(p->>'requested')::integer-coalesce((b->'items'->>(p->>'id'))::integer,0))))),'[]') into parent_products
    from jsonb_array_elements(o.dados->'products') p;
  select coalesce(jsonb_object_agg(e.key,jsonb_set(e.value,'{quantity}',to_jsonb(greatest(0,(e.value->>'quantity')::integer-coalesce((b->'items'->>e.key)::integer,0))))),'{}') into parent_entries
    from jsonb_each(coalesce(o.dados->'entries','{}')) e;
  update cd_operacoes set dados=dados||jsonb_build_object('boxes',remaining,'products',parent_products,'entries',parent_entries),revisao=revisao+1,atualizado_em=now() where id=o.id;
  update cd_motorista_cargas set previstas=array_remove(previstas,r.caixa),coletadas=array_remove(coletadas,r.caixa),entregues=array_remove(entregues,r.caixa),atualizado_em=now() where operacao_id=o.id;
 end if;
 insert into cd_caixas_recuperacoes(ocorrencia_id,origem_id,operacao_id,codigo,local_encontrado,snapshot_origem,snapshot_cargas)
  values(r.id,o.id,target,r.caixa,found_local,to_jsonb(o),loads);
 update cd_ocorrencias set operacao_id=target,dados=dados||jsonb_build_object('operacao_origem',o.id,'operacao_recuperacao',target) where id=r.id;
 update cd_caixas_pendencias set operacao_id=target,estado='aguardando_gestao',rota_id=null,atualizado_em=now() where ocorrencia_id=r.id and codigo=r.caixa;
 insert into cd_eventos(operacao_id,ator,acao,detalhes) values(target,r.registrado_por,'caixa-isolada',jsonb_build_object('origem',o.id,'caixa',r.caixa,'ocorrencia',r.id,'local_encontrado',found_local,'aguardando_rota',true));
 if target<>o.id then insert into cd_eventos(operacao_id,ator,acao,detalhes) values(o.id,r.registrado_por,'caixa-retirada-para-recuperacao',jsonb_build_object('destino',target,'caixa',r.caixa,'ocorrencia',r.id));end if;
 perform set_config('youmart.gestao_etapa',previous_setting,true);
 return target;
end $$;
revoke all on function public.cd_isolar_caixa_abastecimento(uuid) from public,anon,authenticated;
grant execute on function public.cd_isolar_caixa_abastecimento(uuid) to service_role;

create function public.cd_isolar_caixa_ocorrencia() returns trigger language plpgsql security definer set search_path=public as $$
begin perform cd_isolar_caixa_abastecimento(new.id);return new;end $$;
create trigger cd_isolar_caixa_ocorrencia after insert on public.cd_ocorrencias for each row
 when(new.tipo='fora_rota' and new.dados->>'origem'='App Abastecimento') execute function public.cd_isolar_caixa_ocorrencia();
revoke all on function public.cd_isolar_caixa_ocorrencia() from public,anon,authenticated;

create function public.cd_recuperacao_rota_designada() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.rota_local_sessao is not null and new.rota_local_sessao is distinct from old.rota_local_sessao then
  update cd_caixas_recuperacoes set aguardando_rota=false,reprogramada_em=now() where operacao_id=new.id and aguardando_rota;
  update cd_caixas_pendencias set estado='nova_rota',rota_id=new.rota_local_sessao,atualizado_em=now()
    where ocorrencia_id in(select ocorrencia_id from cd_caixas_recuperacoes where operacao_id=new.id);
 end if;
 return new;
end $$;
create trigger cd_recuperacao_rota_designada after update of rota_local_sessao on public.cd_operacoes for each row execute function public.cd_recuperacao_rota_designada();
revoke all on function public.cd_recuperacao_rota_designada() from public,anon,authenticated;
