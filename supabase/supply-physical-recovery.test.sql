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
 r:=cd_abastecimento_ler_caixa(incident,u,l,'FOREIGN-A','{"latitude":-3,"longitude":-60}');
 if r->>'wrongStore'<>'true' or r::text like '%CONTEUDO PRIVADO%' then raise exception 'Wrong store content leaked';end if;
 if not exists(select 1 from cd_ocorrencias where id=incident) or not exists(select 1 from cd_caixas_pendencias where ocorrencia_id=incident and local_encontrado=l and local_destino=other_local) then raise exception 'Automatic box incident not durable';end if;
 perform cd_abastecimento_ler_caixa(incident,u,l,'FOREIGN-A',null);
 if (select count(*) from cd_caixas_pendencias where ocorrencia_id=incident)<>1 then raise exception 'Scan retry duplicated pending box';end if;
 perform cd_abastecimento_ocorrencia(incident,u,l,'Caixa encontrada junto à porta',null);
 if (select dados->>'relato' from cd_ocorrencias where id=incident)<>'Caixa encontrada junto à porta' then raise exception 'Required incident detail lost';end if;
 perform cd_caixa_pendencia_decidir((select id from cd_caixas_pendencias where ocorrencia_id=incident),u,'recoleta','Programar recoleta nesta loja',sid);
 if (select estado from cd_caixas_pendencias where ocorrencia_id=incident)<>'recoleta' then raise exception 'Pickup instruction not saved';end if;
 blocked:=false;begin perform cd_caixa_pendencia_decidir((select id from cd_caixas_pendencias where ocorrencia_id=incident),u,'nova_rota','Rota não atende ao destino',sid);exception when others then blocked:=true;end;
 if not blocked then raise exception 'Route without the correct destination was accepted';end if;
 r:=cd_abastecimento_ler_caixa(gen_random_uuid(),u,l,'REC-A',null);
 if (r->>'plannedDate')::date<>day-1 then raise exception 'Original date lost';end if;
 perform cd_abastecimento_conferir(u,op,'REC-A','{"123":2}',false,0);
 if (select etapa from cd_operacoes where id=op)<>'transito' then raise exception 'First box fabricated complete delivery';end if;
 blocked:=false;begin perform cd_abastecimento_preparar(u,op);exception when others then blocked:=true;end;
 if not blocked then raise exception 'A single physical box released a multi-box store';end if;
 perform cd_abastecimento_ler_caixa(gen_random_uuid(),u,l,'REC-B',null);
 perform cd_abastecimento_conferir(u,op,'REC-B','{"123":2}',false,0);
 if not cd_abastecimento_recebimento_completo(op) then raise exception 'All physical receipts not recognized';end if;
 perform cd_simulacao_abastecer(op,u,'Fixture repositor');
 if (select etapa from cd_operacoes where id=op)<>'abastecido' then raise exception 'Physical receipt could not finish supply';end if;
 if (select cardinality(entregues) from cd_motorista_cargas where operacao_id=op)<>0 or (select entregue_em is not null from cd_motorista_cargas where operacao_id=op) then raise exception 'Supply invented driver scans';end if;
 select quantidade into before_stock from cd_simulacao_estoque where local_id='899999998' and produto_id=999999991;
 perform cd_motorista_registrar(op,gen_random_uuid(),driver_actor,driver,stop,sid,day,'arrival','',now(),'{}');
 perform cd_motorista_registrar(op,gen_random_uuid(),driver_actor,driver,stop,sid,day,'unload','REC-A',now(),'{}');
 perform cd_motorista_registrar(op,gen_random_uuid(),driver_actor,driver,stop,sid,day,'unload','REC-B',now(),'{}');
 perform cd_motorista_registrar(op,gen_random_uuid(),driver_actor,driver,stop,sid,day,'deliver','',now(),'{}');
 if (select etapa from cd_operacoes where id=op)<>'abastecido' or (select quantidade from cd_simulacao_estoque where local_id='899999998' and produto_id=999999991)<>before_stock then raise exception 'Late driver replay reopened supply or duplicated stock';end if;
 r:=cd_abastecimento_ler_caixa(gen_random_uuid(),u,l,'REC-A',null);
 if r->>'readOnly'<>'true' then raise exception 'Already supplied box can be applied again';end if;
 insert into cd_operacoes(id,vm_id,local_id,local_nome,data_rota,etapa,dados,original,criado_por,simulacao,simulacao_request,sync)
 values(next_order,nextval('cd_simulacao_vm_seq'),'899999998','Fixture local físico',day,'estoque_pronto','{"status":"separated","products":[{"id":"123","name":"Produto","requested":1}],"boxes":[{"id":"n","code":"REC-NEW","status":"closed","items":{"123":1}}],"packs":[]}','{"lines":[{"id":123,"good":{"id":999999991}}]}',u,true,gen_random_uuid(),'{"vmState":"separated"}');
 perform cd_abastecimento_ler_caixa(gen_random_uuid(),u,l,'REC-NEW',null);
 perform cd_abastecimento_conferir(u,next_order,'REC-NEW','{"123":1}',false,0);
 perform cd_simulacao_abastecer(next_order,u,'Fixture repositor');
 if (select quantidade from cd_simulacao_estoque where local_id='899999998' and produto_id=999999991)<>before_stock+1 or (select contagens->>'123' from cd_abastecimento_vm where operacao_id=op)<>'4' then raise exception 'A new order reopened or reapplied the previous supply';end if;
 if not exists(select 1 from cd_abastecimento_eventos where operacao_id=op and acao='recebimento-sem-entrega-sincronizada') then raise exception 'Missing recovery history';end if;
 if has_table_privilege('authenticated','cd_caixas_pendencias','SELECT') or has_function_privilege('authenticated','cd_abastecimento_ler_caixa(uuid,uuid,uuid,text,jsonb)','EXECUTE') then raise exception 'Private physical receipt data exposed';end if;
end $$;
rollback;
