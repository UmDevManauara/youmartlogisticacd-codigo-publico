begin;
do $$
declare loc cd_locais;u uuid;w uuid;g uuid:=gen_random_uuid();req uuid:=gen_random_uuid();r jsonb;r2 jsonb;
 op uuid;v bigint;f jsonb;s uuid;a uuid;d uuid;st uuid;day date:=(now() at time zone 'America/Manaus')::date;
 before_stock bigint;box jsonb;manifest jsonb;n integer;
begin
 insert into cd_locais(vm_location_id,nome) values(7999999999999,'Fixture local simulado') returning * into loc;
 select user_id into u from equipe_operacao_cd where perfil='repositor' and ativo limit 1;
 if u is null then raise exception 'Missing local fixture replenisher';end if;
 insert into cd_weekly_routes(tipo,responsavel_id,semana_inicio,created_by)
 values('repositor',u,date_trunc('week',day)::date,g)
 on conflict(tipo,responsavel_id,semana_inicio) do update set updated_at=now() returning id into w;
 insert into cd_route_stops(route_id,store_id,dia_semana,ordem,tipo_servico)
 values(w,loc.id,extract(dow from day)::int,999,'abastecimento')
 on conflict(route_id,dia_semana,store_id) do update set tipo_servico='abastecimento';
 r:=cd_simulacao_criar(req,g,'Fixture',day,
 jsonb_build_object('id',1,'status','confirmed','separate_status','pending','location',jsonb_build_object('id',loc.vm_location_id,'name',loc.nome)),
 '[{"id":101,"pick_list_id":1,"quantity":2,"separated":false,"good":{"id":501,"name":"Fixture"}}]',
 jsonb_build_object('id','1','simulation',true,'status','pending','simulationInitialBalances','{"501":5}'::jsonb,
 'products','[{"id":"101","vmProductId":501,"name":"Fixture","requested":2}]'::jsonb,'entries','{}'::jsonb,'boxes','[]'::jsonb,'packs','[]'::jsonb));
 op:=(r->>'operationId')::uuid;v:=(r->>'id')::bigint;
 r2:=cd_registrar_estado_vm(op,v,'missing',clock_timestamp());
 if r2->>'status'<>'open' then raise exception 'External lookup hid a simulated order';end if;
 r2:=cd_simulacao_criar(req,g,'Fixture',day,'{}','[]','{}');
 if r2->>'operationId'<>op::text or not (r2->>'recovered')::boolean then raise exception 'Creation retry duplicated order';end if;
 begin
   update cd_operacoes set simulacao=false where id=op;
   raise exception 'TEST: simulation converted to real';
 exception when others then if sqlerrm like 'TEST:%' then raise;end if;end;
 r2:=cd_simulacao_criar(gen_random_uuid(),g,'Fixture CD',day,'{"location":{"id":182548,"name":"Youmart CD"}}','[]','{}');
 if not exists(select 1 from cd_operacoes where id=(r2->>'operationId')::uuid and simulacao and local_id='182548') then raise exception 'Youmart CD simulation unavailable';end if;
 perform cd_simulacao_cancelar((r2->>'operationId')::uuid,g,'Fixture CD cancellation');
 r2:=cd_registrar_estado_vm((r2->>'operationId')::uuid,(r2->>'id')::bigint,'open',clock_timestamp());
 if r2->>'status'<>'cancelled' then raise exception 'External lookup reopened cancelled simulation';end if;
 select quantidade into before_stock from cd_simulacao_estoque where local_id=loc.vm_location_id::text and produto_id=501;
 box:=jsonb_build_object('id',gen_random_uuid(),'code','SIM-FIXTURE','status','closed','items','{"101":2}'::jsonb);
 update cd_operacoes set dados=dados||jsonb_build_object('status','separated','boxes',jsonb_build_array(box),'entries','{"101":{"quantity":2,"confirmed":true}}'::jsonb) where id=op;
 perform cd_simulacao_sincronizar(op);
 if (select etapa from cd_operacoes where id=op)<>'estoque_pronto' then raise exception 'Simulated separation not ready';end if;
 f:=cd_motorista_criar_rota_local(g,encode(sha256(gen_random_bytes(32)),'hex'),'Fixture sim route',day,
 jsonb_build_object('userId',gen_random_uuid(),'name','Driver fixture','plate','TESTE'),
 '{"id":"c2deb727-6a55-45f5-a295-30099bb82c1a","storeId":"Fixture","name":"Fixture","vmLocationIds":[182548]}');
 s:=(f->>'sessionId')::uuid;a:=(f#>>'{route,driver,userId}')::uuid;d:=(f#>>'{route,driver,id}')::uuid;st:=(f#>>'{route,stops,0,id}')::uuid;
 update cd_motorista_testes set rota=jsonb_set(rota,'{stops,0,vmLocationIds}',jsonb_build_array(loc.vm_location_id)) where id=s;
 perform cd_motorista_vincular_rota_local(op,s,g,(select revisao from cd_operacoes where id=op));
 manifest:=jsonb_build_array(jsonb_build_object('id',op,'codes',jsonb_build_array('SIM-FIXTURE')));
 perform cd_motorista_embarcar_loja(s,a,d,st,s,day,gen_random_uuid(),clock_timestamp(),manifest);
 perform cd_motorista_iniciar_trajeto(s,a,gen_random_uuid(),clock_timestamp());
 perform cd_motorista_registrar(op,gen_random_uuid(),a,d,st,s,day,'arrival','',clock_timestamp(),'{}');
 perform cd_motorista_registrar(op,gen_random_uuid(),a,d,st,s,day,'unload','SIM-FIXTURE',clock_timestamp(),'{}');
 perform cd_motorista_registrar(op,gen_random_uuid(),a,d,st,s,day,'deliver','',clock_timestamp(),'{}');
 r:=cd_abastecimento_conferir(u,op,'SIM-FIXTURE','{"101":1}',true,0);
 perform cd_simulacao_abastecer(op,u,'Fixture');
 if (select quantidade from cd_simulacao_estoque where local_id=loc.vm_location_id::text and produto_id=501)<>before_stock+1 then raise exception 'Actual counted quantity not applied locally';end if;
 perform cd_simulacao_abastecer(op,u,'Fixture');
 if (select quantidade from cd_simulacao_estoque where local_id=loc.vm_location_id::text and produto_id=501)<>before_stock+1 then raise exception 'Retry duplicated simulated stock';end if;
 if not exists(select 1 from cd_erros_operacionais where operacao_id=op) then raise exception 'Count discrepancy was lost';end if;
 if (select etapa from cd_operacoes where id=op)<>'abastecido' then raise exception 'Simulated operation did not finish';end if;
 if exists(select 1 from cd_abastecimento_eventos where operacao_id=op and acao='vm-aplicado') then raise exception 'Simulation falsely attributed to VM';end if;
 if has_function_privilege('authenticated','cd_simulacao_abastecer(uuid,uuid,text)','EXECUTE') then raise exception 'Private simulation RPC exposed';end if;
end $$;
rollback;
