begin;
do $$
declare old_route jsonb; current_route jsonb; manager uuid:=gen_random_uuid(); driver_user uuid:=gen_random_uuid();
 old_session uuid; current_session uuid; old_op uuid:=gen_random_uuid(); active_op uuid:=gen_random_uuid();
 d date:=(now() at time zone 'America/Manaus')::date; e jsonb;
begin
 old_route:=cd_motorista_criar_rota_local(manager,encode(sha256(gen_random_bytes(32)),'hex'),'Fixture viagem antiga',d-2,
  jsonb_build_object('userId',driver_user,'name','Mesmo motorista fixture','plate','TESTE'),
  '{"id":"c2deb727-6a55-45f5-a295-30099bb82c1a","storeId":"Youmart CD","name":"Youmart CD","vmLocationIds":[182548]}');
 current_route:=cd_motorista_criar_rota_local(manager,encode(sha256(gen_random_bytes(32)),'hex'),'Fixture viagem atual',d,
  jsonb_build_object('userId',driver_user,'name','Mesmo motorista fixture','plate','TESTE'),
  '{"id":"c2deb727-6a55-45f5-a295-30099bb82c1a","storeId":"Youmart CD","name":"Youmart CD","vmLocationIds":[182548]}');
 old_session:=(old_route->>'sessionId')::uuid;current_session:=(current_route->>'sessionId')::uuid;
 insert into cd_operacoes(id,vm_id,local_id,local_nome,data_rota,etapa,dados,original,criado_por,rota_local_sessao)
 values(old_op,9000000000000+nextval('cd_motorista_test_vm_seq'),'182548','CD atrasado',d-2,'estoque_pronto','{"status":"separated","boxes":[{"code":"OLD-ROUTE-ONLY","status":"closed"}]}','{}',manager,old_session);
 e:=cd_motorista_saida_estado(current_session);
 if jsonb_array_length(e->'manifest')<>0 or (e->>'expected')::int<>0 or (e->>'complete')::boolean then raise exception 'Planning or same driver imported an old order';end if;
 if cd_rota_lojas_pendentes(current_session)<>0 then raise exception 'Unassigned planning stop counted as pending cargo';end if;
 insert into cd_operacoes(id,vm_id,local_id,local_nome,data_rota,etapa,dados,original,criado_por,rota_local_sessao)
 values(active_op,9000000000000+nextval('cd_motorista_test_vm_seq'),'182548','CD pedido atual',d,'separacao','{"status":"pending","boxes":[]}','{}',manager,current_session);
 e:=cd_motorista_saida_estado(current_session);
 if jsonb_array_length(e->'manifest')<>1 or (e#>>'{manifest,0,id}')::uuid<>active_op or (e->>'complete')::boolean then raise exception 'An explicitly linked unready order was lost';end if;
 if cd_rota_lojas_pendentes(current_session)<>1 then raise exception 'Pending store count differs from the linked manifest';end if;
 -- The overdue order moves only through explicit reprogramming.
 perform cd_motorista_vincular_rota_local(old_op,current_session,manager,0);
 if (select rota_local_sessao from cd_operacoes where id=old_op)<>current_session or (select data_rota from cd_operacoes where id=old_op)<>d-2 then raise exception 'Explicit reprogramming failed or erased the original operation date';end if;
 if jsonb_array_length(cd_motorista_manifesto(old_session))<>0 or jsonb_array_length(cd_motorista_manifesto(current_session))<>2 then raise exception 'A moved order appears in both trips';end if;
 perform cd_registrar_estado_vm(old_op,(select vm_id from cd_operacoes where id=old_op),'applied',clock_timestamp());
 if jsonb_array_length(cd_motorista_manifesto(current_session))<>1 then raise exception 'VM-applied uncollected order remained in cargo';end if;
 if has_function_privilege('authenticated','cd_motorista_manifesto(uuid)','EXECUTE') then raise exception 'Manifest RPC exposed';end if;
end $$;
rollback;
