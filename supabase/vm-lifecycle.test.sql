begin;
do $$
declare manager uuid:=gen_random_uuid();f jsonb;sid uuid;op uuid:=gen_random_uuid();vid bigint:=9000000000000+nextval('cd_motorista_test_vm_seq');
 actor uuid;driver uuid;stop uuid;blocked boolean;state jsonb;original_state jsonb;stamp timestamptz:=now();
begin
 f:=cd_motorista_criar_rota_local(manager,encode(sha256(gen_random_bytes(32)),'hex'),'Lifecycle fixture',(now() at time zone 'America/Manaus')::date,
 jsonb_build_object('userId',gen_random_uuid(),'name','Fixture','plate','TEST'),'{"id":"c2deb727-6a55-45f5-a295-30099bb82c1a","storeId":"Youmart CD","name":"Youmart CD","vmLocationIds":[182548]}');
 sid:=(f->>'sessionId')::uuid;actor:=(f#>>'{route,driver,userId}')::uuid;driver:=(f#>>'{route,driver,id}')::uuid;stop:=(f#>>'{route,stops,0,id}')::uuid;
 insert into cd_operacoes(id,vm_id,local_id,local_nome,data_rota,etapa,dados,original,criado_por) values(op,vid,'182548','Youmart CD',(now() at time zone 'America/Manaus')::date,'estoque_pronto','{"status":"separated","boxes":[{"code":"LIFECYCLE-TEST","status":"closed"}]}','{}',manager);
 perform cd_motorista_vincular_rota_local(op,sid,manager,0);
 select to_jsonb(o) into original_state from cd_operacoes o where id=op;
 perform cd_registrar_estado_vm(op,vid,'applied',stamp);
 state:=cd_registrar_estado_vm(op,vid,'open',stamp-interval '1 second');
 if state->>'status'<>'applied' then raise exception 'Stale read overwrote newer state';end if;
 perform cd_registrar_estado_vm(op,vid,'applied',stamp+interval '1 second');
 if (select count(*) from cd_vm_estados_eventos where operacao_id=op)<>1 then raise exception 'Duplicate lifecycle event';end if;
 if (select to_jsonb(o) from cd_operacoes o where id=op)<>original_state then raise exception 'Lifecycle observation changed physical operation';end if;
 blocked:=false;begin update cd_operacoes set etapa='transito' where id=op;exception when others then blocked:=position('Picklist aplicada' in SQLERRM)>0;end;
 if not blocked then raise exception 'External application allowed local advancement';end if;
 blocked:=false;begin perform cd_motorista_vincular_rota_local(op,null,manager,(select revisao from cd_operacoes where id=op));exception when others then blocked:=position('Picklist aplicada' in SQLERRM)>0;end;
 if not blocked then raise exception 'External application allowed reprogramming';end if;
 blocked:=false;begin perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,sid,(now() at time zone 'America/Manaus')::date,'load','LIFECYCLE-TEST',now(),'{}');exception when others then blocked:=position('Picklist aplicada' in SQLERRM)>0;end;
 if not blocked then raise exception 'External application allowed driver collection';end if;
 if has_table_privilege('authenticated','cd_vm_estados','SELECT') or has_function_privilege('authenticated','cd_registrar_estado_vm(uuid,bigint,text,timestamptz)','EXECUTE') then raise exception 'Private lifecycle state exposed';end if;
end $$;
rollback;
