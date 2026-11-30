-- Reversible integration checks: all fixture rows roll back.
begin;
do $$
declare op uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); driver uuid:=gen_random_uuid();
 stop uuid:=gen_random_uuid(); route uuid:=gen_random_uuid(); ev uuid:=gen_random_uuid(); t timestamptz:=now(); r jsonb; rev integer;
begin
 insert into cd_motorista_testes(id,token_hash,gestor_id,ator_id,rota)
 values(route,route::text,actor,actor,jsonb_build_object('date',current_date,'driver',jsonb_build_object('id',driver),'stops',jsonb_build_array(jsonb_build_object('id',stop,'vmLocationIds',jsonb_build_array('test-driver')))));
 if has_table_privilege('authenticated','public.cd_motorista_cargas','SELECT') then raise exception 'RLS ACL failure'; end if;
 if has_function_privilege('authenticated','public.cd_motorista_registrar(uuid,uuid,uuid,uuid,uuid,uuid,date,text,text,timestamptz,jsonb)','EXECUTE') then raise exception 'RPC ACL failure'; end if;
 insert into cd_operacoes(id,vm_id,local_id,local_nome,data_rota,etapa,dados,original,criado_por)
 values(op,-floor(random()*1000000000)::bigint,'test-driver','TEST FIXTURE',current_date,'estoque_pronto',
 '{"status":"separated","boxes":[{"code":"TEST-A","status":"closed"},{"code":"TEST-B","status":"closed"}]}','{}',actor);
 update cd_operacoes set teste=true,teste_sessao=route where id=op;
 r:=cd_motorista_registrar(op,ev,actor,driver,stop,route,current_date,'load','TEST-A',t,'{}');
 r:=cd_motorista_registrar(op,ev,actor,driver,stop,route,current_date,'load','TEST-A',t,'{}');
 select revisao into rev from cd_operacoes where id=op;
 if rev<>1 or jsonb_array_length(r->'coletadas')<>1 then raise exception 'Replay duplicated a box'; end if;
 begin
   perform cd_motorista_registrar(op,gen_random_uuid(),actor,gen_random_uuid(),stop,route,current_date,'load','TEST-B',t,'{}');
   raise exception 'MISSING WRONG DRIVER REJECTION';
 exception when others then if SQLERRM='MISSING WRONG DRIVER REJECTION' then raise; end if; end;
 begin
   perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,route,current_date,'load','WRONG',t,'{}');
   raise exception 'MISSING WRONG QR REJECTION';
 exception when others then if SQLERRM='MISSING WRONG QR REJECTION' then raise; end if; end;
 begin
   perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,route,current_date,'depart','',t,'{}');
   raise exception 'MISSING SHORTAGE REASON REJECTION';
 exception when others then if SQLERRM='MISSING SHORTAGE REASON REJECTION' then raise; end if; end;
 perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,route,current_date,'load','TEST-B',t,'{}');
 perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,route,current_date,'depart','',t,'{}');
 perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,route,current_date,'arrival','',t,'{}');
 perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,route,current_date,'unload','TEST-A',t,'{}');
 begin
   perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,route,current_date,'deliver','',t,'{}');
   raise exception 'MISSING UNLOAD REJECTION';
 exception when others then if SQLERRM='MISSING UNLOAD REJECTION' then raise; end if; end;
 perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,route,current_date,'unload','TEST-B',t,'{}');
 r:=cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,route,current_date,'deliver','',t,'{"distance":50,"exception":false}');
 if r->>'entregue_em' is null or (select etapa from cd_operacoes where id=op)<>'entregue' then raise exception 'Delivery failed'; end if;
end $$;
rollback;
select 'PASS: replay, driver ownership, QR, shortage, unload, delivery and ACL checks' as result;
