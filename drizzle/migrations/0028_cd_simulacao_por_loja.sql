alter table cd_operacoes add column simulacao boolean not null default false;
alter table cd_operacoes add column simulacao_request uuid unique;
create sequence cd_simulacao_vm_seq start 8000000000000;
create table cd_simulacao_estoque (
 local_id text not null,produto_id bigint not null,quantidade bigint not null default 0,
 atualizado_em timestamptz not null default now(),primary key(local_id,produto_id)
);
alter table cd_simulacao_estoque enable row level security;
revoke all on cd_simulacao_estoque from anon,authenticated;
grant all on cd_simulacao_estoque to service_role;

create function cd_simulacao_identidade() returns trigger language plpgsql as $$
begin
 if tg_op='UPDATE' and (new.simulacao,new.simulacao_request,new.vm_id,new.local_id) is distinct from (old.simulacao,old.simulacao_request,old.vm_id,old.local_id) then
   raise exception 'Identidade real/simulada imutável';end if;
 if new.simulacao and (new.local_id='182548' or new.vm_id<8000000000000 or new.simulacao_request is null) then
   raise exception 'Identidade da simulação inválida';end if;
 return new;
end $$;
create trigger cd_simulacao_identidade before insert or update on cd_operacoes for each row execute function cd_simulacao_identidade();

create function cd_simulacao_criar(p_request uuid,p_actor uuid,p_nome text,p_data date,p_detail jsonb,p_lines jsonb,p_dados jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;v bigint;ls jsonb;b record;
begin
 perform pg_advisory_xact_lock(hashtext(p_request::text));
 select * into o from cd_operacoes where simulacao_request=p_request;
 if found then
   if o.criado_por<>p_actor then raise exception 'Pedido pertence a outro usuário';end if;
   return jsonb_build_object('id',o.vm_id,'operationId',o.id,'recovered',true,'simulation',true);
 end if;
 if p_detail#>>'{location,id}'='182548' then raise exception 'Youmart CD usa operação real';end if;
 v:=nextval('cd_simulacao_vm_seq');
 p_detail:=jsonb_set(p_detail,'{id}',to_jsonb(v));
 select jsonb_agg(jsonb_set(l,'{pick_list_id}',to_jsonb(v))) into ls from jsonb_array_elements(p_lines) l;
 p_dados:=jsonb_set(p_dados,'{id}',to_jsonb(v::text));
 insert into cd_operacoes(vm_id,local_id,local_nome,data_rota,rota,dados,original,criado_por,simulacao,simulacao_request)
 values(v,p_detail#>>'{location,id}',p_detail#>>'{location,name}',p_data,'',p_dados,jsonb_build_object('detail',p_detail,'lines',ls),p_actor,true,p_request) returning * into o;
 insert into cd_picklist_criadores(vm_id,request_id,ator,nome) values(v,p_request,p_actor,p_nome);
 for b in select key,value from jsonb_each_text(p_dados->'simulationInitialBalances') loop
   insert into cd_simulacao_estoque(local_id,produto_id,quantidade) values(o.local_id,b.key::bigint,b.value::bigint) on conflict do nothing;
 end loop;
 insert into cd_eventos(operacao_id,ator,acao,detalhes) values(o.id,p_actor,'simulacao-criada','{"origem":"Logística","simulation":true}');
 return jsonb_build_object('id',v,'operationId',o.id,'recovered',false,'simulation',true);
end $$;

create function cd_simulacao_sincronizar(p_op uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;
begin
 select * into o from cd_operacoes where id=p_op for update;
 if not found or not o.simulacao then raise exception 'Pedido não é simulado';end if;
 if exists(select 1 from cd_vm_estados where operacao_id=o.id and status='cancelled') then raise exception 'Pedido simulado cancelado';end if;
 update cd_operacoes set sync=jsonb_build_object('status','confirmed','vmState',dados->>'status','at',now(),'simulation',true),
 etapa=case when dados->>'status'='separated' and etapa='separacao' then 'estoque_pronto' else etapa end,
 pronto_em=case when dados->>'status'='separated' then coalesce(pronto_em,now()) else pronto_em end,
 atualizado_em=now() where id=p_op returning * into o;
 return to_jsonb(o);
end $$;

create function cd_simulacao_cancelar(p_op uuid,p_actor uuid,p_motivo text) returns void
language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;
begin
 select * into o from cd_operacoes where id=p_op for update;
 if not found or not o.simulacao then raise exception 'Pedido não é simulado';end if;
 if length(trim(p_motivo))<5 then raise exception 'Informe o motivo';end if;
 if o.etapa not in ('separacao','estoque_pronto') or exists(select 1 from cd_motorista_cargas where operacao_id=o.id and cardinality(coletadas)>0) then raise exception 'Pedido já embarcado; registre ocorrência';end if;
 update cd_operacoes set original=jsonb_set(original,'{detail,status}','"cancelled"') where id=o.id;
 perform cd_registrar_estado_vm(o.id,o.vm_id,'cancelled',now());
 insert into cd_eventos(operacao_id,ator,acao,detalhes) values(o.id,p_actor,'simulacao-cancelada',jsonb_build_object('motivo',p_motivo,'simulation',true));
end $$;

create function cd_simulacao_abastecer(p_op uuid,p_user uuid,p_nome text) returns void
language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;j cd_abastecimento_vm;c record;produto bigint;
begin
 select * into o from cd_operacoes where id=p_op for update;
 if not found or not o.simulacao then raise exception 'Pedido não é simulado';end if;
 perform cd_abastecimento_preparar(p_user,p_op);
 select * into j from cd_abastecimento_vm where operacao_id=p_op for update;
 if j.estado='confirmado' then return;end if;
 if j.estado<>'preparado' then raise exception 'Simulação indisponível para finalizar';end if;
 for c in select key,value from jsonb_each_text(j.contagens) loop
   select (l#>>'{good,id}')::bigint into produto from jsonb_array_elements(o.original->'lines') l where l->>'id'=c.key;
   if produto is null then raise exception 'Produto da simulação não identificado';end if;
   insert into cd_simulacao_estoque(local_id,produto_id,quantidade) values(o.local_id,produto,c.value::bigint)
   on conflict(local_id,produto_id) do update set quantidade=cd_simulacao_estoque.quantidade+excluded.quantidade,atualizado_em=now();
 end loop;
 update cd_abastecimento_vm set estado='enviando' where operacao_id=p_op;
 perform cd_abastecimento_confirmar(p_op,p_nome);
 perform cd_registrar_estado_vm(o.id,o.vm_id,'applied',now());
 update cd_abastecimento_eventos set acao='simulacao-aplicada' where operacao_id=p_op and acao='vm-aplicado';
 insert into cd_eventos(operacao_id,ator,acao,detalhes) values(o.id,p_user,'simulacao-abastecida',jsonb_build_object('simulation',true,'contagens',j.contagens));
end $$;
revoke all on function cd_simulacao_identidade(),cd_simulacao_criar(uuid,uuid,text,date,jsonb,jsonb,jsonb),cd_simulacao_sincronizar(uuid),cd_simulacao_cancelar(uuid,uuid,text),cd_simulacao_abastecer(uuid,uuid,text) from public,anon,authenticated;
grant execute on function cd_simulacao_criar(uuid,uuid,text,date,jsonb,jsonb,jsonb),cd_simulacao_sincronizar(uuid),cd_simulacao_cancelar(uuid,uuid,text),cd_simulacao_abastecer(uuid,uuid,text) to service_role;
