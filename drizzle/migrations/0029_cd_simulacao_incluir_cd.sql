-- Full simulation mode: include Youmart CD; preserve all real records.
create or replace function cd_simulacao_identidade() returns trigger language plpgsql as $$
begin
 if tg_op='UPDATE' and (new.simulacao,new.simulacao_request,new.vm_id,new.local_id) is distinct from (old.simulacao,old.simulacao_request,old.vm_id,old.local_id) then
   raise exception 'Identidade real/simulada imutável';end if;
 if new.simulacao and (new.vm_id<8000000000000 or new.simulacao_request is null) then
   raise exception 'Identidade da simulação inválida';end if;
 return new;
end $$;

create or replace function cd_simulacao_criar(p_request uuid,p_actor uuid,p_nome text,p_data date,p_detail jsonb,p_lines jsonb,p_dados jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;v bigint;ls jsonb;b record;
begin
 perform pg_advisory_xact_lock(hashtext(p_request::text));
 select * into o from cd_operacoes where simulacao_request=p_request;
 if found then
   if o.criado_por<>p_actor then raise exception 'Pedido pertence a outro usuário';end if;
   return jsonb_build_object('id',o.vm_id,'operationId',o.id,'recovered',true,'simulation',true);
 end if;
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

