begin;
do $$
declare member uuid;rep_member uuid; actor uuid:=gen_random_uuid();loc1 uuid:=gen_random_uuid();loc2 uuid:=gen_random_uuid();route uuid;rep uuid;sid uuid;rt jsonb;f jsonb;g jsonb;op1 uuid;op2 uuid;dr uuid;ua uuid;st1 uuid;st2 uuid;code text;ev uuid;result jsonb;plan jsonb;week date;day integer;dt date;baseline text;caught boolean;rev integer;
begin
 select md5(coalesce(jsonb_agg(to_jsonb(o) order by id)::text,'')) into baseline from cd_operacoes o;
 select user_id into member from equipe_operacao_cd where perfil='motorista' and ativo limit 1;
 if member is null then raise exception 'Teste requer um motorista local ativo';end if;
 week:=date_trunc('week',(now() at time zone 'America/Manaus'))::date+7;day:=2;dt:=week+1;
 insert into cd_locais(id,vm_location_id,nome) values(loc1,-991919,'Local de teste A'),(loc2,-991920,'Local de teste B');
 plan:=jsonb_build_array(jsonb_build_object('storeId',loc1,'service','abastecimento'),jsonb_build_object('storeId',loc2,'service','abastecimento'));
 route:=cd_salvar_dia_semana('caminhao',member,week,day,0,plan,actor);
 if (select count(*) from cd_route_stops where route_id=route)<>2 then raise exception 'Day plan not persisted';end if;
 select sessao_id into sid from cd_weekly_route_days where route_id=route and dia_semana=day;
 if sid is null then raise exception 'Saving planning did not automatically prepare driver route';end if;
 caught:=false;begin perform cd_salvar_dia_semana('caminhao',member,week,day,0,plan,actor);exception when others then caught:=true;end;if not caught then raise exception 'Stale edit accepted';end if;
 caught:=false;begin perform cd_salvar_dia_semana('caminhao',member,week,day,1,jsonb_build_array(plan->0,plan->0),actor);exception when others then caught:=true;end;if not caught then raise exception 'Duplicate store accepted';end if;
 if cd_publicar_dia_semana(route,day,actor,encode(sha256(gen_random_bytes(32)),'hex'))<>sid then raise exception 'Legacy publication duplicated the automatic route';end if;
 select rota into rt from cd_motorista_testes where id=sid;
 if jsonb_array_length(rt->'stops')<>2 or rt->>'sourceDriverUserId'<>member::text then raise exception 'Published route mismatch';end if;
 dr:=(rt#>>'{driver,id}')::uuid;ua:=(rt#>>'{driver,userId}')::uuid;st1:=(rt#>>'{stops,0,id}')::uuid;st2:=(rt#>>'{stops,1,id}')::uuid;
 -- Two entirely temporary demand fixtures. No VM/Geral requests are performed.
 f:=cd_motorista_preparar_teste(actor,encode(sha256(gen_random_bytes(32)),'hex'),'{"id":"c2deb727-6a55-45f5-a295-30099bb82c1a","storeId":"Youmart CD","name":"Youmart CD"}',(now() at time zone 'America/Manaus')::date);
 g:=cd_motorista_preparar_teste(actor,encode(sha256(gen_random_bytes(32)),'hex'),'{"id":"c2deb727-6a55-45f5-a295-30099bb82c1a","storeId":"Youmart CD","name":"Youmart CD"}',(now() at time zone 'America/Manaus')::date);
 op1:=(f->>'operationId')::uuid;op2:=(g->>'operationId')::uuid;
 update cd_operacoes set teste=false,teste_sessao=null,local_id=case when id=op1 then '-991919' else '-991920' end,rota='' where id in(op1,op2);
 perform cd_motorista_vincular_rota_local(op1,sid,actor,(select revisao from cd_operacoes where id=op1));
 perform cd_motorista_vincular_rota_local(op2,sid,actor,(select revisao from cd_operacoes where id=op2));
 -- Publishing cannot silently drop a store whose separation is already attached.
 caught:=false;begin perform cd_salvar_dia_semana('caminhao',member,week,day,1,jsonb_build_array(plan->0),actor);exception when others then caught:=true;end;if not caught then raise exception 'Bound store removed';end if;
 for code in select jsonb_array_elements_text(f->'codes') loop perform cd_motorista_registrar(op1,gen_random_uuid(),ua,dr,st1,sid,dt,'load',code,now(),'{}');end loop;
 for code in select jsonb_array_elements_text(g->'codes') loop perform cd_motorista_registrar(op2,gen_random_uuid(),ua,dr,st2,sid,dt,'load',code,now(),'{}');end loop;
 caught:=false;begin perform cd_salvar_dia_semana('caminhao',member,week,day,1,plan,actor);exception when others then caught:=true;end;if not caught then raise exception 'Plan changed after collection';end if;
 perform cd_motorista_iniciar_trajeto(sid,ua,gen_random_uuid(),now());
 ev:=gen_random_uuid();perform cd_motorista_registrar(op2,ev,ua,dr,st2,sid,dt,'arrival','',now(),'{}');
 result:=jsonb_build_object('action','stop','stopId',st2,'eventId',ev,'phase','arrival','occurredAt',now());
 perform cd_motorista_simular_geral(sid,ev,result);perform cd_motorista_simular_geral(sid,ev,result);
 if (select rota#>>'{stops,1,status}' from cd_motorista_testes where id=sid)<>'em_progresso' or (select rota#>>'{stops,0,status}' from cd_motorista_testes where id=sid)<>'pendente' then raise exception 'Second stop updated the wrong store';end if;
 if (select status from cd_route_stops where id=st2)<>'em_progresso' then raise exception 'Planner not synchronized with PWA';end if;
 for code in select jsonb_array_elements_text(g->'codes') loop perform cd_motorista_registrar(op2,gen_random_uuid(),ua,dr,st2,sid,dt,'unload',code,now(),'{}');end loop;
 ev:=gen_random_uuid();perform cd_motorista_registrar(op2,ev,ua,dr,st2,sid,dt,'deliver','',now(),'{}');
 perform cd_motorista_simular_geral(sid,ev,jsonb_build_object('action','stop','stopId',st2,'eventId',ev,'phase','delivery','occurredAt',now()));
 if (select status from cd_route_stops where id=st2)<>'concluida' then raise exception 'Delivery not reflected in weekly planner';end if;
 if cd_copiar_semana('caminhao',week+7,actor,member)<>2 then raise exception 'Week copy count mismatch';end if;
 if not exists(select 1 from cd_weekly_route_days d join cd_weekly_routes w on w.id=d.route_id where w.tipo='caminhao' and w.semana_inicio=week+7 and w.responsavel_id=member and d.dia_semana=day) then raise exception 'Copied planning not automatically available';end if;
 if exists(select 1 from cd_route_stops p join cd_weekly_routes r on r.id=p.route_id where r.semana_inicio=week+7 and r.responsavel_id=member and p.status<>'pendente') then raise exception 'Copy leaked completed states';end if;
 -- Repositor service types are persisted separately from truck planning.
 select user_id into rep_member from equipe_operacao_cd where perfil='repositor' and ativo limit 1;
 if rep_member is null then raise exception 'Teste requer um repositor local ativo';end if;
 rep:=cd_salvar_dia_semana('repositor',rep_member,week,1,0,jsonb_build_array(jsonb_build_object('storeId',loc1,'service','visita'),jsonb_build_object('storeId',loc2,'service','abastecimento')),actor);
 if (select count(distinct tipo_servico) from cd_route_stops where route_id=rep)<>2 then raise exception 'Visit/supply service types lost';end if;
 if exists(select 1 from cd_weekly_route_days where route_id=rep) then raise exception 'Repositor planning created a truck route';end if;
 caught:=false;begin perform cd_salvar_dia_semana('caminhao',rep_member,week+14,1,0,plan,actor);exception when others then caught:=true;end;if not caught then raise exception 'Wrong profile accepted';end if;
 if has_table_privilege('authenticated','cd_weekly_routes','SELECT') or has_function_privilege('authenticated','cd_salvar_dia_semana(text,uuid,date,integer,integer,jsonb,uuid)','EXECUTE') then raise exception 'Weekly planning exposed without manager guard';end if;
 if (select md5(coalesce(jsonb_agg(to_jsonb(o) order by id)::text,'')) from cd_operacoes o where id not in(op1,op2))<>baseline then raise exception 'Existing operations changed';end if;
end $$;
rollback;
select 'PASS: local weekly plans, revision protection, service types, copied week, multi-store driver collection and delivery, protected started days and no existing operation changes' as result;
