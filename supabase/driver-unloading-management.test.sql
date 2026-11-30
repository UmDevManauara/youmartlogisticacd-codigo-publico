begin;
do $$
declare manager uuid:=gen_random_uuid();driver uuid:=gen_random_uuid();op uuid:=gen_random_uuid();realop uuid:=gen_random_uuid();
 r jsonb;sid uuid;cmd uuid:=gen_random_uuid();incident uuid:=gen_random_uuid();problem uuid:=gen_random_uuid();e jsonb;rev integer;amount bigint;blocked boolean;
begin
 r:=cd_motorista_criar_rota_local(manager,encode(sha256(gen_random_bytes(32)),'hex'),'Fixture descarga', (now() at time zone 'America/Manaus')::date,
 jsonb_build_object('userId',driver,'name','Fixture motorista','plate','TESTE'),
 '{"id":"c2deb727-6a55-45f5-a295-30099bb82c1a","storeId":"Youmart CD","name":"Youmart CD","vmLocationIds":[182548]}');
 sid:=(r->>'sessionId')::uuid;
 insert into cd_operacoes(id,vm_id,local_id,local_nome,data_rota,etapa,dados,original,criado_por,rota_local_sessao,simulacao,sync,simulacao_request)
 values(op,nextval('cd_simulacao_vm_seq'),'182548','Fixture CD',(now() at time zone 'America/Manaus')::date,'estoque_pronto',
 '{"status":"separated","boxes":[{"id":"b1","code":"FIX-A","status":"closed","items":{"123":2}},{"id":"b2","code":"FIX-B","status":"closed","items":{"123":3}}],"packs":[]}',
 '{"lines":[{"id":123,"good":{"id":999999999}}]}',manager,sid,true,'{"vmState":"separated"}',gen_random_uuid());
 perform cd_gestao_etapa(op,cmd,'one',0,manager,'transito','Teste de avanço manual');
 if (select etapa from cd_operacoes where id=op)<>'transito' or (select cardinality(coletadas) from cd_motorista_cargas where operacao_id=op)<>2 then raise exception 'Management stage and cargo differ';end if;
 perform cd_gestao_etapa(op,cmd,'one',0,manager,'transito','Teste de avanço manual');
 if (select revisao from cd_operacoes where id=op)<>1 then raise exception 'Stage retry duplicated';end if;
 update cd_motorista_cargas set chegou_em=now(),entregues=array['FIX-A'] where operacao_id=op;
 e:=cd_motorista_relatar_descarga(incident,sid,op,manager,'Faltou a segunda caixa');
 if e#>>'{dados,faltantes,0}'<>'FIX-B' then raise exception 'Missing code not preserved';end if;
 if cd_rota_lojas_pendentes(sid)<>0 then raise exception 'Partial stop did not release next store';end if;
 if (select entregue_em is not null from cd_motorista_cargas where operacao_id=op) then raise exception 'Partial report fabricated delivery';end if;
 if (select cardinality(entregues) from cd_motorista_cargas where operacao_id=op)<>1 then raise exception 'Partial report fabricated box scan';end if;
 if (select etapa from cd_operacoes where id=op)<>'entregue' or jsonb_array_length(cd_abastecimento_manifesto(op))<>1 then raise exception 'Actually unloaded boxes unavailable for replenishment';end if;
 perform cd_motorista_relatar_descarga(incident,sid,op,manager,'Faltou a segunda caixa');
 if (select count(*) from cd_ocorrencias where id=incident)<>1 then raise exception 'Incident retry duplicated';end if;
 perform cd_motorista_relatar_descarga(problem,sid,null,manager,'Uma caixa sem etiqueta no caminhão');
 if (select tipo from cd_ocorrencias where id=problem)<>'outro' then raise exception 'Free route problem lost';end if;
 blocked:=false;
 begin perform cd_gestao_abastecer_simulacao(op,gen_random_uuid(),'blocked',2,manager,'Gestor','Teste de bloqueio físico');exception when others then blocked:=true;end;
 if not blocked then raise exception 'Unresolved physical cargo was supplied';end if;
 update cd_ocorrencias set status='resolvida' where id=incident;
 select revisao into rev from cd_operacoes where id=op;
 perform cd_gestao_etapa(op,gen_random_uuid(),'back',rev,manager,'estoque_pronto','Caixas devolvidas para o CD');
 if (select cardinality(coletadas) from cd_motorista_cargas where operacao_id=op)<>0 then raise exception 'Rewind retained boarding';end if;
 select revisao into rev from cd_operacoes where id=op;
 select coalesce(quantidade,0) into amount from cd_simulacao_estoque where local_id='182548' and produto_id=999999999;
 amount:=coalesce(amount,0);cmd:=gen_random_uuid();
 perform cd_gestao_abastecer_simulacao(op,cmd,'apply',rev,manager,'Gestor','Aplicação manual de teste');
 perform cd_gestao_abastecer_simulacao(op,cmd,'apply',rev,manager,'Gestor','Aplicação manual de teste');
 if (select quantidade from cd_simulacao_estoque where local_id='182548' and produto_id=999999999)<>amount+5 then raise exception 'Stock application lost or duplicated quantities';end if;
 if (select origem from cd_abastecimento_vm where operacao_id=op)<>'gestao' then raise exception 'Management provenance lost';end if;
 if exists(select 1 from cd_abastecimento_caixas where operacao_id=op) then raise exception 'Management pretended blind PWA counting';end if;
 if (select etapa from cd_operacoes where id=op)<>'abastecido' then raise exception 'Supply stage not finished';end if;
 insert into cd_operacoes(id,vm_id,local_id,local_nome,data_rota,etapa,dados,original,criado_por)
 values(realop,9000000000000+nextval('cd_motorista_test_vm_seq'),'182548','Real fixture',current_date,'estoque_pronto','{}','{}',manager);
 blocked:=false;
 begin perform cd_gestao_abastecer_simulacao(realop,gen_random_uuid(),'real',0,manager,'Gestor','Não pode escrever no VM');exception when others then blocked:=true;end;
 if not blocked then raise exception 'Real VM write guard bypassed';end if;
 if has_function_privilege('authenticated','cd_gestao_etapa(uuid,uuid,text,integer,uuid,text,text,uuid)','EXECUTE') or has_function_privilege('authenticated','cd_motorista_relatar_descarga(uuid,uuid,uuid,uuid,text)','EXECUTE') then raise exception 'Private RPC exposed';end if;
end $$;
rollback;
