begin;
do $$
declare member uuid;actor uuid:=gen_random_uuid();w uuid;sid uuid;week date;dt date;location bigint:=900000000+floor(random()*9999999)::bigint;extra bigint:=910000000+floor(random()*9999999)::bigint;s jsonb;f jsonb;op uuid;code text;caught boolean;before_count bigint;
begin
 select count(*) into before_count from cd_operacoes;
 select user_id into member from equipe_operacao_cd where perfil='motorista' and ativo limit 1;
 week:=date_trunc('week',now() at time zone 'America/Manaus')::date+14;dt:=week;
 w:=cd_salvar_dia_semana('caminhao',member,week,1,0,'[{"storeId":"c2deb727-6a55-45f5-a295-30099bb82c1a","service":"abastecimento"}]',actor);
 sid:=cd_incluir_loja_pedido(w,null,dt,location,'Loja adicionada explicitamente no teste',actor,encode(sha256(gen_random_bytes(32)),'hex'));
 select rota into s from cd_motorista_testes where id=sid;
 if jsonb_array_length(s->'stops')<>2 or not exists(select 1 from cd_route_stops p join cd_locais l on l.id=p.store_id where p.route_id=w and l.vm_location_id=location)then raise exception 'Explicit addition did not update both planner and runtime';end if;
 if cd_incluir_loja_pedido(w,sid,dt,location,'Loja adicionada explicitamente no teste',actor,encode(sha256(gen_random_bytes(32)),'hex'))<>sid then raise exception 'Retry duplicated the route';end if;
 if (select count(*) from cd_route_stops where route_id=w)<>2 then raise exception 'Repeated addition duplicated store';end if;
 f:=cd_motorista_preparar_teste(actor,encode(sha256(gen_random_bytes(32)),'hex'),'{"id":"c2deb727-6a55-45f5-a295-30099bb82c1a","storeId":"Youmart CD","name":"Youmart CD"}',(now() at time zone 'America/Manaus')::date);
 op:=(f->>'operationId')::uuid;update cd_operacoes set teste=false,teste_sessao=null,local_id='182548',rota='' where id=op;
 perform cd_motorista_vincular_rota_local(op,sid,actor,(select revisao from cd_operacoes where id=op));
 select rota into s from cd_motorista_testes where id=sid;
 code:=f#>>'{codes,0}';perform cd_motorista_registrar(op,gen_random_uuid(),(s#>>'{driver,userId}')::uuid,(s#>>'{driver,id}')::uuid,(s#>>'{stops,0,id}')::uuid,sid,dt,'load',code,now(),'{}');
 caught:=false;begin perform cd_incluir_loja_pedido(w,sid,dt,extra,'Inclusão após coleta',actor,encode(sha256(gen_random_bytes(32)),'hex'));exception when others then caught:=true;end;
 if not caught then raise exception 'Store added after collection';end if;
 if exists(select 1 from cd_locais where vm_location_id=extra)then raise exception 'Failed addition left a partial location';end if;
 if (select count(*) from cd_operacoes where id<>op)<>before_count then raise exception 'Existing operations changed';end if;
 if has_function_privilege('authenticated','cd_incluir_loja_pedido(uuid,uuid,date,bigint,text,uuid,text)','EXECUTE')then raise exception 'Ungarded planning write exposed';end if;
end $$;
rollback;
select 'PASS: explicit store inclusion, planner/runtime consistency, idempotent addition, collection lock, rollback and manager-only access' as result;
