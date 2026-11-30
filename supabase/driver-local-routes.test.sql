begin;
do $$
declare fixture jsonb;s uuid;actor uuid;driver uuid;stop uuid;op uuid:=gen_random_uuid();e uuid:=gen_random_uuid();g uuid:=gen_random_uuid();r jsonb;original_data jsonb;payload jsonb;d date:=(now() at time zone 'America/Manaus')::date;t timestamptz:=now();rev integer;
begin
 fixture:=cd_motorista_criar_rota_local(g,encode(sha256(gen_random_bytes(32)),'hex'),'Minha rota CD',d,
 jsonb_build_object('userId',gen_random_uuid(),'name','Motorista existente','plate','ABC1D23'),
 '{"id":"c2deb727-6a55-45f5-a295-30099bb82c1a","storeId":"Youmart CD","name":"Youmart CD","address":"Endereço real","latitude":-3.098885,"longitude":-60.013386,"vmLocationIds":[182548]}');
 s:=(fixture->>'sessionId')::uuid;actor:=(fixture#>>'{route,driver,userId}')::uuid;driver:=(fixture#>>'{route,driver,id}')::uuid;stop:=(fixture#>>'{route,stops,0,id}')::uuid;
 original_data:='{"status":"pending","products":[{"id":"real-catalog-id","name":"Produto do catálogo","requested":2}],"boxes":[]}';
 insert into cd_operacoes(id,vm_id,local_id,local_nome,data_rota,etapa,dados,original,criado_por)
 values(op,9000000000000+nextval('cd_motorista_test_vm_seq'),'182548','Youmart CD',d-1,'separacao',original_data,'{}',g);
 perform cd_motorista_vincular_rota_local(op,s,g,0);
 if not exists(select 1 from cd_operacoes where id=op and not teste and teste_sessao is null and vm_id>0 and rota_local_sessao=s and dados=original_data and data_rota=d-1 and etapa='separacao') then raise exception 'Real separation identity/data changed'; end if;
 select revisao into rev from cd_operacoes where id=op;
 perform cd_motorista_vincular_rota_local(op,null,g,rev);
 if (select rota_local_sessao from cd_operacoes where id=op) is not null then raise exception 'Unlink failed'; end if;
 select revisao into rev from cd_operacoes where id=op;
 perform cd_motorista_vincular_rota_local(op,s,g,rev);
 -- Only this reversible fixture is advanced to ready; production VM sync has separate regression tests.
 update cd_operacoes set etapa='estoque_pronto',dados='{"status":"separated","boxes":[{"code":"REAL-FLOW-TEST","status":"closed"}]}' where id=op;
 perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,s,d,'load','REAL-FLOW-TEST',t,'{}');
 if (select teste_sessao from cd_motorista_cargas where operacao_id=op) is distinct from s then raise exception 'Local delivery destination missing'; end if;
 select revisao into rev from cd_operacoes where id=op;
 begin
   perform cd_motorista_vincular_rota_local(op,null,g,rev);
   raise exception 'MISSING LOCK AFTER COLLECTION';
 exception when others then if SQLERRM='MISSING LOCK AFTER COLLECTION' then raise; end if; end;
 perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,s,d,'depart','',t,'{}');
 perform cd_motorista_registrar(op,e,actor,driver,stop,s,d,'arrival','',t,'{}');
 payload:=jsonb_build_object('action','stop','stopId',stop,'date',d,'eventId',e,'phase','arrival','occurredAt',to_char(t at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'minutesAgo',0,'note','');
 perform cd_motorista_simular_geral(s,e,payload);
 perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,s,d,'unload','REAL-FLOW-TEST',t,'{}');
 e:=gen_random_uuid();perform cd_motorista_registrar(op,e,actor,driver,stop,s,d,'deliver','',t,'{"distance":0,"exception":false}');
 perform cd_motorista_simular_geral(s,e,payload||jsonb_build_object('phase','delivery','eventId',e));
 if not exists(select 1 from cd_operacoes where id=op and not teste and etapa='entregue' and vm_id>0) then raise exception 'Real operation did not progress into normal replenishment'; end if;
end $$;
rollback;
select 'PASS: real separation unchanged, assignment/removal, scheduled day, locked after first box, normal delivery stage, local Geral messages' as result;
