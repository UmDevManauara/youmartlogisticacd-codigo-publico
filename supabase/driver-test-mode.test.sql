begin;
do $$
declare fixture jsonb; s uuid; actor uuid; driver uuid; stop uuid; route uuid; op uuid; ev uuid:=gen_random_uuid(); r jsonb; payload jsonb;
 t timestamptz:=now(); d date:=(now() at time zone 'America/Manaus')::date; baseline integer; stored jsonb;
begin
 select count(*) into baseline from cd_operacoes where not teste;
 fixture:=cd_motorista_preparar_teste(gen_random_uuid(),encode(sha256(gen_random_bytes(32)),'hex'),
 '{"id":"c2deb727-6a55-45f5-a295-30099bb82c1a","storeId":"Youmart CD","name":"Youmart CD","address":"Avenida Mário Ypiranga Monteiro, 1345","latitude":-3.098885,"longitude":-60.013386}',d);
 s:=(fixture->>'sessionId')::uuid;op:=(fixture->>'operationId')::uuid;
 actor:=(fixture#>>'{route,driver,userId}')::uuid;driver:=(fixture#>>'{route,driver,id}')::uuid;
 stop:=(fixture#>>'{route,stops,0,id}')::uuid;route:=(fixture#>>'{route,stops,0,routeId}')::uuid;
 if (select count(*) from cd_operacoes where not teste)<>baseline then raise exception 'Production operation changed'; end if;
 if not exists(select 1 from cd_operacoes where id=op and teste and teste_sessao=s and vm_id<0) then raise exception 'Test not isolated'; end if;
 perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,route,d,'load',fixture#>>'{codes,0}',t,'{}');
 perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,route,d,'load',fixture#>>'{codes,1}',t,'{}');
 perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,route,d,'depart','',t,'{}');
 perform cd_motorista_registrar(op,ev,actor,driver,stop,route,d,'arrival','',t,'{}');
 if (select teste_sessao from cd_motorista_cargas where operacao_id=op) is distinct from s then raise exception 'Missing immutable test destination'; end if;
 payload:=jsonb_build_object('action','stop','stopId',stop,'date',d,'eventId',ev,'phase','arrival','occurredAt',to_char(t at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'minutesAgo',0,'note','');
 perform cd_motorista_simular_geral(s,ev,payload);perform cd_motorista_simular_geral(s,ev,payload);
 if (select count(*) from cd_motorista_test_outbox where sessao_id=s)<>1 then raise exception 'Outbox replay duplicated'; end if;
 select x.payload into stored from cd_motorista_test_outbox x where evento_id=ev;
 if stored<>payload then raise exception 'Payload changed'; end if;
 perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,route,d,'unload',fixture#>>'{codes,0}',t,'{}');
 perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,route,d,'unload',fixture#>>'{codes,1}',t,'{}');
 ev:=gen_random_uuid();r:=cd_motorista_registrar(op,ev,actor,driver,stop,route,d,'deliver','',t,'{"distance":0,"exception":false}');
 payload:=payload||jsonb_build_object('phase','delivery','eventId',ev);
 perform cd_motorista_simular_geral(s,ev,payload);
 if (select rota#>>'{stops,0,status}' from cd_motorista_testes where id=s)<>'concluida' then raise exception 'Simulation did not complete'; end if;
 if (select count(*) from cd_operacoes where not teste)<>baseline then raise exception 'Production rows changed'; end if;
 if has_table_privilege('authenticated','cd_motorista_testes','SELECT') then raise exception 'Pairing tokens exposed'; end if;
 if has_function_privilege('authenticated','cd_motorista_preparar_teste(uuid,text,jsonb,date)','EXECUTE') then raise exception 'Test provisioning exposed'; end if;
end $$;
rollback;
select 'PASS: isolated fixture, same workflow, identical payload, local replay and no production changes' as result;
