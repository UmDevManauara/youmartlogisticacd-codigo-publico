begin;
do $$
declare u uuid:=gen_random_uuid();l uuid:=gen_random_uuid();other_local uuid:=gen_random_uuid();w uuid:=gen_random_uuid();op uuid:=gen_random_uuid();wrong_op uuid:=gen_random_uuid();
 sid uuid;driver uuid;driver_actor uuid;stop uuid;r jsonb;incident uuid:=gen_random_uuid();next_order uuid:=gen_random_uuid();blocked boolean;before_stock bigint;day date:=(now() at time zone 'America/Manaus')::date;
begin
 insert into equipe_operacao_cd(user_id,nome,email,perfil,criado_por) values(u,'Fixture repositor',u::text||'@fixture.invalid','repositor',u);
 insert into cd_locais(id,vm_location_id,nome) values(l,899999998,'Fixture local físico'),(other_local,899999997,'Fixture outra loja');
 insert into cd_weekly_routes(id,tipo,responsavel_id,semana_inicio,created_by) values(w,'repositor',u,date_trunc('week',day)::date,u);
 insert into cd_route_stops(route_id,store_id,dia_semana,ordem,status) values(w,l,extract(dow from day),1,'concluida');
 r:=cd_motorista_criar_rota_local(u,encode(sha256(gen_random_bytes(32)),'hex'),'Fixture caminhão',day,jsonb_build_object('userId',gen_random_uuid(),'name','Fixture driver','plate','TESTE'),'{"id":"c2deb727-6a55-45f5-a295-30099bb82c1a","storeId":"Fixture","name":"Fixture","vmLocationIds":[899999998]}');
 sid:=(r->>'sessionId')::uuid;driver:=(r#>>'{route,driver,id}')::uuid;driver_actor:=(r#>>'{route,driver,userId}')::uuid;stop:=(r#>>'{route,stops,0,id}')::uuid;
 insert into cd_operacoes(id,vm_id,local_id,local_nome,data_rota,etapa,dados,original,criado_por,rota_local_sessao,simulacao,simulacao_request,sync)
 values(op,nextval('cd_simulacao_vm_seq'),'899999998','Fixture local físico',day-1,'estoque_pronto','{"status":"separated","products":[{"id":"123","name":"Produto","requested":4}],"boxes":[{"id":"a","code":"REC-A","status":"closed","items":{"123":2}},{"id":"b","code":"REC-B","status":"closed","items":{"123":2}}],"packs":[]}',
 '{"lines":[{"id":123,"good":{"id":999999991}}]}',u,sid,true,gen_random_uuid(),'{"vmState":"separated"}');
 perform cd_gestao_etapa(op,gen_random_uuid(),'fixture',0,u,'transito','Preparar caminhão de fixture');
 insert into cd_operacoes(id,vm_id,local_id,local_nome,data_rota,etapa,dados,original,criado_por,simulacao,simulacao_request)
 values(wrong_op,nextval('cd_simulacao_vm_seq'),'899999997','Fixture outra loja',day,'estoque_pronto','{"status":"separated","products":[{"id":"secret","name":"CONTEUDO PRIVADO"}],"boxes":[{"code":"FOREIGN-A","status":"closed","items":{"secret":1}}]}','{}',u,true,gen_random_uuid());
 update cd_operacoes set dados=jsonb_set(dados,'{products,0,vmProductId}','999999991') where id=op;
 perform cd_abastecimento_ler_caixa(gen_random_uuid(),u,l,'REC-A',null);
 incident:=gen_random_uuid();
 r:=cd_abastecimento_validar_produto(incident,u,op,'REC-A',999999991,'Produto','7891',false);
 if r::text like '%expected%' or r::text like '%items%' then raise exception 'Expected count leaked';end if;
 r:=cd_abastecimento_contar_produto(u,incident,1,false);
 if r <> '{"saved":false,"mismatch":true}'::jsonb then raise exception 'Mismatch leaked or not confirmed';end if;
 blocked:=false;begin perform cd_abastecimento_contar_produto(u,incident,2,false);exception when others then blocked:=true;end;
 if not blocked then raise exception 'A changed count bypassed rescan';end if;
 perform cd_abastecimento_contar_produto(u,incident,1,true);
 perform cd_abastecimento_contar_produto(u,incident,1,true);
 blocked:=false;begin perform cd_abastecimento_fechar_caixa(u,op,'REC-B',0);exception when others then blocked:=true;end;
 if not blocked then raise exception 'Unvalidated box accepted';end if;
 r:=cd_abastecimento_validar_produto(gen_random_uuid(),u,op,'REC-A',999999992,'Extra','7892',false);
 if r->>'needsAddition'<>'true' then raise exception 'No explicit extra consent';end if;
 incident:=gen_random_uuid();
 perform cd_abastecimento_validar_produto(incident,u,op,'REC-A',999999992,'Extra','7892',true);
 r:=cd_abastecimento_contar_produto(u,incident,3,false);
 if r <> '{"saved":false,"mismatch":true}'::jsonb then raise exception 'Extra mismatch leaked count';end if;
 blocked:=false;begin perform cd_abastecimento_fechar_caixa(u,op,'REC-A',0);exception when others then blocked:=true;end;
 if not blocked then raise exception 'Unconfirmed extra accepted';end if;
 perform cd_abastecimento_contar_produto(u,incident,3,true);
 if not exists(select 1 from cd_ocorrencias where id=incident) then raise exception 'Extra missing from management history';end if;
 perform cd_abastecimento_fechar_caixa(u,op,'REC-A',0);
 perform cd_abastecimento_ler_caixa(gen_random_uuid(),u,l,'REC-B',null);
 incident:=gen_random_uuid();
 perform cd_abastecimento_validar_produto(incident,u,op,'REC-B',999999991,'Produto','7891',false);
 perform cd_abastecimento_contar_produto(u,incident,2,false);
 perform cd_abastecimento_fechar_caixa(u,op,'REC-B',0);
 perform cd_simulacao_abastecer(op,u,'Fixture repositor');
 select quantidade into before_stock from cd_simulacao_estoque where local_id='899999998' and produto_id=999999991;
 if before_stock<>3 then raise exception 'Original actual quantity wrong: %',before_stock;end if;
 if (select quantidade from cd_simulacao_estoque where local_id='899999998' and produto_id=999999992)<>3 then raise exception 'Extra stock not applied';end if;
 perform cd_simulacao_abastecer(op,u,'Fixture repositor');
 if (select quantidade from cd_simulacao_estoque where local_id='899999998' and produto_id=999999992)<>3 then raise exception 'Extra retry duplicated stock';end if;
 if (select dados#>>'{boxes,0,items,123}' from cd_operacoes where id=op)<>'2' then raise exception 'Extra altered original box';end if;
 blocked:=false;begin perform cd_abastecimento_contar_produto(u,incident,2,false);exception when others then blocked:=true;end;
 if not blocked then raise exception 'Completed supply accepts new count';end if;
 if has_function_privilege('authenticated','cd_abastecimento_contar_produto(uuid,uuid,integer,boolean)','EXECUTE') or has_table_privilege('authenticated','cd_abastecimento_validacoes','SELECT') then raise exception 'Private validation exposed';end if;
end $$;
rollback;
