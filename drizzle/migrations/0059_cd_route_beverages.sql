-- Additive: apply in the Logística database. The PWA feature remains hidden
-- until cd_bebidas_lotes exists. No VM write policy or operational rows change.
begin;
create table public.cd_bebidas_lotes(id uuid primary key,rota_id uuid not null references cd_motorista_testes(id),ator uuid not null,aparelho uuid not null,hash text not null,operacoes uuid[] not null,criado_em timestamptz not null default now());
alter table cd_bebidas_lotes enable row level security;
revoke all on cd_bebidas_lotes from public,anon,authenticated;
grant select,insert on cd_bebidas_lotes to service_role;
create function cd_bebidas_confirmar(p_id uuid,p_rota uuid,p_ator uuid,p_aparelho uuid,p_hash text,p_itens jsonb) returns jsonb language plpgsql security definer set search_path=public as $$
declare item jsonb; o cd_operacoes; previous cd_bebidas_lotes; result jsonb:='[]'; ids uuid[]:='{}';
begin
 perform 1 from cd_motorista_testes where id=p_rota and ativo and expira_em>now() and rota->>'routeOnly'='true' for update;
 if not found then raise exception 'Rota indisponível';end if;
 select * into previous from cd_bebidas_lotes where id=p_id;
 if found then
  if previous.ator<>p_ator or previous.aparelho<>p_aparelho or previous.hash<>p_hash or previous.rota_id<>p_rota then raise exception 'Comando já utilizado';end if;
  return (select coalesce(jsonb_agg(to_jsonb(x)),'[]') from cd_operacoes x where id=any(previous.operacoes));
 end if;
 if exists(select 1 from cd_motorista_cargas where teste_sessao=p_rota and saiu_em is not null) then raise exception 'O caminhão já saiu. Vincule o pedido a outra rota';end if;
 if not exists(select 1 from equipe_operacao_cd where user_id=p_ator and ativo and perfil='separador') then raise exception 'Acesso de separador inativo';end if;
 if not exists(select 1 from cd_dispositivos where id=p_aparelho and ativo) then raise exception 'Aparelho inativo';end if;
 if jsonb_array_length(p_itens)<1 or jsonb_array_length(p_itens)>200 then raise exception 'Lote inválido';end if;
 perform 1 from cd_operacoes where rota_local_sessao=p_rota and etapa='separacao' order by id for update;
 if exists(select 1 from cd_operacoes a where a.rota_local_sessao=p_rota and a.liberada and a.etapa='separacao' and a.dados->>'status'<>'separated'
   and not exists(select 1 from cd_vm_estados v where v.operacao_id=a.id and v.status in ('applied','cancelled','missing'))
   and exists(select 1 from jsonb_array_elements(coalesce(a.dados->'products','[]')||coalesce(a.dados->'packs','[]')) p
     where p->>'category' ~* '^bebidas?([[:space:]]|$)' and coalesce((p->>'ready')::boolean,false)=false
     and coalesce((p->>'requested')::numeric,0)>0
     and (a.dados#>array['entries',coalesce(p->>'id',p->>'lineId')] is null or a.dados#>>array['entries',coalesce(p->>'id',p->>'lineId'),'confirmed']='false'))
   and not exists(select 1 from jsonb_array_elements(p_itens) i where i->>'operationId'=a.id::text)) then
   raise exception 'Um pedido foi adicionado à rota. Atualize e confira o novo total';
 end if;
 for item in select value from jsonb_array_elements(p_itens) order by value->>'operationId' loop
  select * into o from cd_operacoes where id=(item->>'operationId')::uuid for update;
  if not found or o.rota_local_sessao is distinct from p_rota or o.etapa<>'separacao' or not o.liberada or o.teste or o.revisao<>(item->>'revision')::int then raise exception 'A rota ou um pedido foi alterado. Atualize antes de confirmar';end if;
  if o.id=any(ids) then raise exception 'Pedido repetido';end if;
  if o.dados->>'status'='separated' or exists(select 1 from jsonb_array_elements(coalesce(o.dados->'boxes','[]')) b where b->>'status'='open') then raise exception 'Conclua a caixa aberta antes de separar bebidas por rota';end if;
  result:=result||jsonb_build_array(cd_gravar(o.id,md5(p_id::text||o.id::text)::uuid,p_hash,o.revisao,p_ator,p_aparelho,false,'start',item->'pick',null,null,null));
  ids:=array_append(ids,o.id);
  insert into cd_eventos(operacao_id,ator,acao,detalhes) values(o.id,p_ator,'bebidas-rota',jsonb_build_object('rota',p_rota,'lote',p_id,'origem','App Separação','contagens',item#>'{pick,entries}'));
 end loop;
 insert into cd_bebidas_lotes(id,rota_id,ator,aparelho,hash,operacoes) values(p_id,p_rota,p_ator,p_aparelho,p_hash,ids);
 return result;
end $$;
revoke all on function cd_bebidas_confirmar(uuid,uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function cd_bebidas_confirmar(uuid,uuid,uuid,uuid,text,jsonb) to service_role;
create function cd_bebidas_embarcar(p_sessao uuid,p_actor uuid,p_driver uuid,p_date date,p_comando uuid,p_em timestamptz,p_manifesto jsonb) returns void language plpgsql security definer set search_path=public as $$
declare s cd_motorista_testes;o cd_operacoes;st jsonb;parcel jsonb;actual jsonb;provided jsonb;
begin
 select * into s from cd_motorista_testes where id=p_sessao for update;
 if not found or not s.ativo or s.rota->>'date'<>p_date::text or s.rota#>>'{driver,id}'<>p_driver::text or s.rota#>>'{driver,userId}'<>p_actor::text or p_date<>(now() at time zone 'America/Manaus')::date then raise exception 'Rota indisponível para este motorista';end if;
 if exists(select 1 from cd_motorista_cargas where teste_sessao=p_sessao and saiu_em is not null) or exists(select 1 from cd_rotas_encerramentos where sessao_id=p_sessao) then raise exception 'Embarque encerrado';end if;
 perform 1 from cd_operacoes where rota_local_sessao=p_sessao order by id for update;
 select jsonb_agg(jsonb_build_object('id',a.id,'codes',(select jsonb_agg(b->>'code' order by b->>'code') from jsonb_array_elements(a.dados->'boxes') b where b->>'kind'='beverage' and b->>'status'='closed')) order by a.id)
 into actual from cd_motorista_operacoes_da_carga(p_sessao) a where exists(select 1 from jsonb_array_elements(a.dados->'boxes') b where b->>'kind'='beverage');
 select jsonb_agg(jsonb_build_object('id',x->>'id','codes',(select jsonb_agg(c order by c) from jsonb_array_elements_text(x->'codes') c)) order by x->>'id') into provided from jsonb_array_elements(p_manifesto) x;
 if actual is null or actual is distinct from provided then raise exception 'As bebidas mudaram. Atualize e confira o novo total';end if;
 for o in select a.* from cd_motorista_operacoes_da_carga(p_sessao) a where exists(select 1 from jsonb_array_elements(a.dados->'boxes') b where b->>'kind'='beverage') order by a.id loop
  if o.etapa not in ('estoque_pronto','coletado') or exists(select 1 from cd_vm_estados where operacao_id=o.id and status in ('applied','cancelled','missing')) then raise exception 'Aguarde a separação ou solicite revisão à gestão';end if;
  select value into st from jsonb_array_elements(s.rota->'stops') where exists(select 1 from jsonb_array_elements_text(value->'vmLocationIds') v where v=o.local_id);
  if st is null then raise exception 'Loja fora da rota';end if;
  for parcel in select value from jsonb_array_elements(o.dados->'boxes') where value->>'kind'='beverage' and value->>'status'='closed' loop
   if not exists(select 1 from cd_motorista_cargas c where c.operacao_id=o.id and parcel->>'code'=any(c.coletadas)) then
    perform cd_motorista_registrar(o.id,md5(p_comando::text||o.id::text||(parcel->>'code'))::uuid,p_actor,p_driver,(st->>'id')::uuid,(st->>'routeId')::uuid,p_date,'load',parcel->>'code',p_em,jsonb_build_object('origem','Bebidas por rota'));
   end if;
  end loop;
 end loop;
end $$;
revoke all on function cd_bebidas_embarcar(uuid,uuid,uuid,date,uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function cd_bebidas_embarcar(uuid,uuid,uuid,date,uuid,timestamptz,jsonb) to service_role;
commit;
