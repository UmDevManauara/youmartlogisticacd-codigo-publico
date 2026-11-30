-- Saving truck planning also prepares its operational route, in the same transaction.
-- Keep the legacy publication RPC for older clients; the UI no longer needs a second action.
do $migration$
declare definition text; changed text;
begin
 select pg_get_functiondef('public.cd_salvar_dia_semana(text,uuid,date,integer,integer,jsonb,uuid)'::regprocedure) into definition;
 if position('AUTOMATIC_TRUCK_ROUTE' in definition)=0 then
  changed:=regexp_replace(definition,'if sid is not null then\s+if jsonb_array_length\(p_stops\)=0 then',
   E'if p_tipo=''caminhao'' then -- AUTOMATIC_TRUCK_ROUTE\n  if jsonb_array_length(p_stops)=0 then');
  if changed=definition then raise exception 'Automatic planning anchor not found'; end if;
  definition:=replace(changed,'else perform cd_publicar_dia_semana(w.id,p_day,p_actor,null);end if;',
   'else perform cd_publicar_dia_semana(w.id,p_day,p_actor,encode(sha256((gen_random_uuid()::text||gen_random_uuid()::text)::bytea),''hex''));end if;');
  if definition=changed then raise exception 'Automatic route preparation anchor not found'; end if;
  execute definition;
 end if;
end $migration$;

-- Activate already-saved current/future days, without changing cargo assignments or old history.
do $backfill$
declare item record; target_day date;
begin
 for item in
  select w.id,w.created_by,p.dia_semana,w.semana_inicio+((p.dia_semana+6)%7) as operation_day
  from cd_weekly_routes w join equipe_operacao_cd m on m.user_id=w.responsavel_id and m.ativo and m.perfil='motorista'
  join (select distinct route_id,dia_semana from cd_route_stops) p on p.route_id=w.id
  where w.tipo='caminhao' and w.semana_inicio+((p.dia_semana+6)%7) between (now() at time zone 'America/Manaus')::date and (now() at time zone 'America/Manaus')::date+90
  and not exists(select 1 from cd_weekly_route_days d where d.route_id=w.id and d.dia_semana=p.dia_semana)
 loop
  perform cd_publicar_dia_semana(item.id,item.dia_semana,item.created_by,encode(sha256((gen_random_uuid()::text||gen_random_uuid()::text)::bytea),'hex'));
  insert into cd_weekly_routes_audit(route_id,ator,acao,dados) values(item.id,item.created_by,'disponibilidade-automatica',jsonb_build_object('dia',item.dia_semana,'data',item.operation_day));
 end loop;
end $backfill$;
