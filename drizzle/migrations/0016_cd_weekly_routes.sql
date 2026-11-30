-- Mirrors Geral's weekly_routes / route_stops contract, using only local identities.
create table if not exists public.cd_weekly_routes(
 id uuid primary key default gen_random_uuid(),tipo text not null check(tipo in ('caminhao','repositor')),
 responsavel_id uuid not null references public.equipe_operacao_cd(user_id),semana_inicio date not null check(extract(isodow from semana_inicio)=1),
 revisao integer not null default 0,created_by uuid not null,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 geral_id uuid unique,unique(tipo,responsavel_id,semana_inicio)
);
create table if not exists public.cd_route_stops(
 id uuid primary key default gen_random_uuid(),route_id uuid not null references public.cd_weekly_routes(id),store_id uuid not null references public.cd_locais(id),
 dia_semana integer not null check(dia_semana between 0 and 6),ordem integer not null check(ordem>0),
 status text not null default 'pendente' check(status in ('pendente','em_progresso','concluida')),
 hora_checkin timestamptz,hora_checkout timestamptz,tipo_servico text not null default 'abastecimento' check(tipo_servico in ('abastecimento','visita')),
 is_urgent boolean not null default false,observacoes text,data_original date,alerta_desabastecida boolean not null default false,duracao_minutos integer,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),geral_id uuid unique,unique(route_id,dia_semana,store_id)
);
create table if not exists public.cd_weekly_route_days(route_id uuid not null references public.cd_weekly_routes(id),dia_semana integer not null check(dia_semana between 0 and 6),sessao_id uuid not null unique references public.cd_motorista_testes(id),primary key(route_id,dia_semana));
create table if not exists public.cd_weekly_routes_audit(id uuid primary key default gen_random_uuid(),route_id uuid not null references public.cd_weekly_routes(id),ator uuid not null,acao text not null,dados jsonb not null,created_at timestamptz not null default now());
alter table public.cd_weekly_routes enable row level security;alter table public.cd_route_stops enable row level security;alter table public.cd_weekly_route_days enable row level security;alter table public.cd_weekly_routes_audit enable row level security;
revoke all on public.cd_weekly_routes,public.cd_route_stops,public.cd_weekly_route_days,public.cd_weekly_routes_audit from public,anon,authenticated;
grant all on public.cd_weekly_routes,public.cd_route_stops,public.cd_weekly_route_days,public.cd_weekly_routes_audit to service_role;

create or replace function public.cd_publicar_dia_semana(p_route uuid,p_day integer,p_actor uuid,p_hash text default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare w cd_weekly_routes;m equipe_operacao_cd;s cd_motorista_testes;sid uuid;dt date;stops jsonb;stop_data jsonb;dr uuid;actor uuid;old_session boolean:=false;
begin
 select * into w from cd_weekly_routes where id=p_route for update;
 if not found or w.tipo<>'caminhao' then raise exception 'Selecione uma rota de caminhão';end if;
 dt:=w.semana_inicio+((p_day+6)%7);
 if p_day not between 0 and 6 or dt<(now() at time zone 'America/Manaus')::date-14 or dt>(now() at time zone 'America/Manaus')::date+90 then raise exception 'Dia fora do período de operação';end if;
 select * into m from equipe_operacao_cd where user_id=w.responsavel_id and perfil='motorista' and ativo;
 if not found then raise exception 'Motorista local inativo';end if;
 perform pg_advisory_xact_lock(hashtext('local-route-'||dt::text||'-'||w.responsavel_id::text));
 select sessao_id into sid from cd_weekly_route_days where route_id=w.id and dia_semana=p_day;
 if sid is null then
  select id into sid from cd_motorista_testes where ativo and rota->>'routeOnly'='true' and rota->>'date'=dt::text and rota->>'sourceDriverUserId'=w.responsavel_id::text order by criado_em desc limit 1;
 end if;
 if sid is not null then
  select * into s from cd_motorista_testes where id=sid for update;old_session:=true;
  if exists(select 1 from cd_motorista_cargas where teste_sessao=sid) or exists(select 1 from cd_rotas_encerramentos where sessao_id=sid) then raise exception 'Coleta já iniciada. O planejamento deste dia está bloqueado';end if;
  if exists(select 1 from cd_weekly_route_days where sessao_id=sid and route_id<>w.id) then raise exception 'Rota diária vinculada a outro planejamento';end if;
  if exists(select 1 from cd_operacoes o where o.rota_local_sessao=sid and not exists(select 1 from cd_route_stops p join cd_locais l on l.id=p.store_id where p.route_id=w.id and p.dia_semana=p_day and l.vm_location_id::text=o.local_id)) then raise exception 'Retire o vínculo da separação antes de remover a loja do dia';end if;
 else
  if p_hash is null or length(p_hash)<>64 then raise exception 'Token de acesso inválido';end if;
  sid:=gen_random_uuid();s.ator_id:=gen_random_uuid();
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',coalesce((select x->>'id' from jsonb_array_elements(coalesce(s.rota->'stops','[]'))x where x->>'storeUuid'=l.id::text limit 1),p.id::text),
  'routeId',sid,'storeUuid',l.id,'storeId',l.vm_location_id::text,'name',l.nome,'address',l.endereco_completo,
  'latitude',l.latitude,'longitude',l.longitude,'status','pendente','checkin',null,'checkout',null,'vmLocationIds',jsonb_build_array(l.vm_location_id)) order by p.ordem),'[]') into stops
 from cd_route_stops p join cd_locais l on l.id=p.store_id where p.route_id=w.id and p.dia_semana=p_day;
 if jsonb_array_length(stops)=0 then raise exception 'Adicione ao menos uma loja';end if;
 dr:=coalesce((s.rota#>>'{driver,id}')::uuid,gen_random_uuid());actor:=s.ator_id;
 stop_data:=jsonb_build_object('date',dt,'testSessionId',sid,'testMode',true,'routeOnly',true,'weeklyRouteId',w.id,'title','Rota '||m.nome||' · '||to_char(dt,'DD/MM'),'sourceDriverUserId',w.responsavel_id,
  'driver',jsonb_build_object('id',dr,'userId',actor,'name',m.nome,'plate',m.placa),'stops',stops);
 if old_session then update cd_motorista_testes set rota=stop_data,ativo=true,expira_em=greatest(expira_em,(dt+7)::timestamptz) where id=sid;
 else insert into cd_motorista_testes(id,token_hash,gestor_id,ator_id,rota,expira_em) values(sid,p_hash,p_actor,actor,stop_data,greatest(now()+interval '7 days',(dt+7)::timestamptz));end if;
 insert into cd_weekly_route_days values(w.id,p_day,sid) on conflict(route_id,dia_semana) do nothing;
 with changed as(update cd_operacoes set rota=stop_data->>'title',revisao=revisao+1,atualizado_em=now() where rota_local_sessao=sid and rota is distinct from stop_data->>'title' returning id,revisao)
 insert into cd_eventos(operacao_id,ator,acao,detalhes) select id,p_actor,'rota-local',jsonb_build_object('rota',sid,'revisao',revisao,'motivo','Nome da rota atualizado pelo planejamento semanal local') from changed;
 insert into cd_weekly_routes_audit(route_id,ator,acao,dados) values(w.id,p_actor,'publicar-dia',jsonb_build_object('dia',p_day,'sessao',sid,'rota',stop_data));
 return sid;
end $$;

create or replace function public.cd_salvar_dia_semana(p_tipo text,p_member uuid,p_week date,p_day integer,p_revision integer,p_stops jsonb,p_actor uuid)
returns uuid language plpgsql security definer set search_path=public as $$
declare w cd_weekly_routes;sid uuid;before_data jsonb;st jsonb;idx integer:=0;
begin
 if p_tipo not in ('caminhao','repositor') or p_day not between 0 and 6 or extract(isodow from p_week)<>1 or jsonb_typeof(p_stops)<>'array' or jsonb_array_length(p_stops)>100 then raise exception 'Programação inválida';end if;
 if not exists(select 1 from equipe_operacao_cd where user_id=p_member and ativo and perfil=case when p_tipo='caminhao' then 'motorista' else 'repositor' end) then raise exception 'Responsável não está ativo nesta equipe';end if;
 perform pg_advisory_xact_lock(hashtext('weekly-'||p_tipo||'-'||p_member::text||'-'||p_week::text));
 select * into w from cd_weekly_routes where tipo=p_tipo and responsavel_id=p_member and semana_inicio=p_week for update;
 if not found then
  if p_revision<>0 then raise exception 'O planejamento mudou. Atualize a tela';end if;
  insert into cd_weekly_routes(tipo,responsavel_id,semana_inicio,created_by) values(p_tipo,p_member,p_week,p_actor) returning * into w;
 end if;
 if w.revisao<>p_revision then raise exception 'O planejamento mudou. Atualize antes de salvar';end if;
 select sessao_id into sid from cd_weekly_route_days where route_id=w.id and dia_semana=p_day;
 if sid is not null then
  perform 1 from cd_motorista_testes where id=sid for update;
  if exists(select 1 from cd_motorista_cargas where teste_sessao=sid) or exists(select 1 from cd_rotas_encerramentos where sessao_id=sid) then raise exception 'Coleta iniciada; dia bloqueado para edição';end if;
 end if;
 if exists(select 1 from cd_route_stops where route_id=w.id and dia_semana=p_day and (status<>'pendente' or hora_checkin is not null or hora_checkout is not null)) then raise exception 'Dia já iniciado. Preserve os atendimentos registrados';end if;
 if (select count(distinct x->>'storeId') from jsonb_array_elements(p_stops)x)<>jsonb_array_length(p_stops) then raise exception 'Loja repetida no dia';end if;
 if exists(select 1 from jsonb_array_elements(p_stops)x where not exists(select 1 from cd_locais l where l.id=(x->>'storeId')::uuid) or x->>'service' not in ('abastecimento','visita') or (p_tipo='caminhao' and x->>'service'='visita')) then raise exception 'Loja ou serviço inválido';end if;
 select coalesce(jsonb_agg(to_jsonb(p) order by ordem),'[]') into before_data from cd_route_stops p where route_id=w.id and dia_semana=p_day;
 delete from cd_route_stops where route_id=w.id and dia_semana=p_day and not exists(select 1 from jsonb_array_elements(p_stops)x where (x->>'storeId')::uuid=store_id);
 for st in select value from jsonb_array_elements(p_stops)loop
  idx:=idx+1;
  insert into cd_route_stops(route_id,store_id,dia_semana,ordem,tipo_servico) values(w.id,(st->>'storeId')::uuid,p_day,idx,st->>'service') on conflict(route_id,dia_semana,store_id) do update set ordem=excluded.ordem,tipo_servico=excluded.tipo_servico;
 end loop;
 if sid is not null then
  if jsonb_array_length(p_stops)=0 then
   if exists(select 1 from cd_operacoes where rota_local_sessao=sid) then raise exception 'Há separações vinculadas ao dia';end if;
   update cd_motorista_testes set ativo=false where id=sid;delete from cd_weekly_route_days where route_id=w.id and dia_semana=p_day;
  else perform cd_publicar_dia_semana(w.id,p_day,p_actor,null);end if;
 end if;
 update cd_weekly_routes set revisao=revisao+1,updated_at=now() where id=w.id;
 insert into cd_weekly_routes_audit(route_id,ator,acao,dados) values(w.id,p_actor,'salvar-dia',jsonb_build_object('dia',p_day,'antes',before_data,'depois',p_stops));
 return w.id;
end $$;

create or replace function public.cd_copiar_semana(p_tipo text,p_week date,p_actor uuid,p_member uuid default null)
returns integer language plpgsql security definer set search_path=public as $$
declare src cd_weekly_routes;target cd_weekly_routes;d integer;items jsonb;total integer:=0;
begin
 if extract(isodow from p_week)<>1 or p_tipo not in ('caminhao','repositor') then raise exception 'Semana inválida';end if;
 for src in select r.* from cd_weekly_routes r join equipe_operacao_cd m on m.user_id=r.responsavel_id and m.ativo where r.tipo=p_tipo and r.semana_inicio=p_week-7 and (p_member is null or r.responsavel_id=p_member) and exists(select 1 from cd_route_stops p where p.route_id=r.id) order by r.responsavel_id loop
  for d in 0..6 loop
   select coalesce(jsonb_agg(jsonb_build_object('storeId',store_id,'service',tipo_servico) order by ordem),'[]') into items from cd_route_stops where route_id=src.id and dia_semana=d;
   select * into target from cd_weekly_routes where tipo=p_tipo and responsavel_id=src.responsavel_id and semana_inicio=p_week;
   perform cd_salvar_dia_semana(p_tipo,src.responsavel_id,p_week,d,coalesce(target.revisao,0),items,p_actor);
   total:=total+jsonb_array_length(items);
  end loop;
 end loop;
 if total=0 then raise exception 'Nenhuma programação na semana anterior';end if;
 return total;
end $$;
revoke all on function public.cd_publicar_dia_semana(uuid,integer,uuid,text),public.cd_salvar_dia_semana(text,uuid,date,integer,integer,jsonb,uuid),public.cd_copiar_semana(text,date,uuid,uuid) from public,anon,authenticated;
grant execute on function public.cd_publicar_dia_semana(uuid,integer,uuid,text),public.cd_salvar_dia_semana(text,uuid,date,integer,integer,jsonb,uuid),public.cd_copiar_semana(text,date,uuid,uuid) to service_role;

-- Expand the existing driver checks to all stops, preserving previous safety guards.
do $$
declare f text;
begin
 select pg_get_functiondef('public.cd_motorista_registrar(uuid,uuid,uuid,uuid,uuid,uuid,date,text,text,timestamptz,jsonb)'::regprocedure) into f;
 if position('s.rota#>>''{stops,0,id}''=p_stop::text' in f)>0 then execute replace(f,'s.rota#>>''{stops,0,id}''=p_stop::text','exists(select 1 from jsonb_array_elements(s.rota->''stops'') st where st->>''id''=p_stop::text and exists(select 1 from jsonb_array_elements_text(st->''vmLocationIds'') v where v=o.local_id))');end if;
 select pg_get_functiondef('public.cd_motorista_vincular_rota_local(uuid,uuid,uuid,integer)'::regprocedure) into f;
 f:=replace(f,'s.rota#>>''{stops,0,status}''=''concluida''','not exists(select 1 from jsonb_array_elements(s.rota->''stops'') st where st->>''status''<>''concluida'')');
 f:=replace(f,'jsonb_array_elements_text(s.rota#>''{stops,0,vmLocationIds}'') v(value)','jsonb_array_elements(s.rota->''stops'') st cross join lateral jsonb_array_elements_text(st->''vmLocationIds'') v(value)');
 execute f;
 select pg_get_functiondef('public.cd_motorista_criar_rota_local(uuid,text,text,date,jsonb,jsonb)'::regprocedure) into f;
 f:=replace(f,'rota#>>''{stops,0,status}''<>''concluida''','exists(select 1 from jsonb_array_elements(rota->''stops'') st where st->>''status''<>''concluida'')');
 execute f;
end $$;

create or replace function public.cd_motorista_simular_geral(p_sessao uuid,p_evento uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s cd_motorista_testes;e cd_motorista_eventos;c cd_motorista_cargas;prev cd_motorista_test_outbox;r jsonb;phase text;attext text;idx integer;st jsonb;
begin
 select * into s from cd_motorista_testes where id=p_sessao for update;
 if not found then raise exception 'Sessão de teste inexistente';end if;
 select * into e from cd_motorista_eventos where id=p_evento;if not found then raise exception 'Evento inexistente';end if;
 select * into c from cd_motorista_cargas where operacao_id=e.operacao_id;
 if c.teste_sessao is distinct from p_sessao or e.ator<>s.ator_id then raise exception 'Evento de outra sessão';end if;
 select (ordinality-1)::integer,value into idx,st from jsonb_array_elements(s.rota->'stops') with ordinality where value->>'id'=p_payload->>'stopId';
 if idx is null or p_payload->>'stopId'<>c.parada_id::text or p_payload->>'action'<>'stop' or p_payload->>'eventId'<>p_evento::text then raise exception 'Destino de teste inválido';end if;
 select * into prev from cd_motorista_test_outbox where evento_id=p_evento;
 if found then if prev.payload<>p_payload then raise exception 'Conteúdo do evento alterado';end if;return jsonb_build_object('success',true,'replayed',true);end if;
 phase:=p_payload->>'phase';attext:=p_payload->>'occurredAt';r:=s.rota;
 if phase='arrival' then
  if coalesce(st->>'checkin','')='' then st:=st||jsonb_build_object('checkin',attext);end if;
  if st->>'status'<>'concluida' then st:=st||'{"status":"em_progresso"}';end if;
 elsif phase='delivery' then
  if coalesce(st->>'checkout','')='' then st:=st||jsonb_build_object('checkout',attext,'status','concluida');end if;
 else raise exception 'Fase inválida';end if;
 r:=jsonb_set(r,array['stops',idx::text],st);
 insert into cd_motorista_test_outbox(evento_id,sessao_id,payload) values(p_evento,p_sessao,p_payload);
 update cd_motorista_testes set rota=r where id=p_sessao;
 update cd_route_stops set status=st->>'status',hora_checkin=nullif(st->>'checkin','')::timestamptz,hora_checkout=nullif(st->>'checkout','')::timestamptz,
 duracao_minutos=case when nullif(st->>'checkin','') is not null and nullif(st->>'checkout','') is not null then greatest(0,round(extract(epoch from ((st->>'checkout')::timestamptz-(st->>'checkin')::timestamptz))/60)::int) else null end,updated_at=now()
 where store_id=(st->>'storeUuid')::uuid and dia_semana=extract(dow from (s.rota->>'date')::date)::int and route_id in(select route_id from cd_weekly_route_days where sessao_id=p_sessao);
 return jsonb_build_object('success',true,'effectiveAt',attext,'replayed',false);
end $$;
revoke all on function public.cd_motorista_simular_geral(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.cd_motorista_simular_geral(uuid,uuid,jsonb) to service_role;
