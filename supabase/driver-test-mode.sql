-- Test fixtures use the production workflow and a local sink for Geral messages.
create table if not exists public.cd_motorista_testes (
 id uuid primary key default gen_random_uuid(),
 token_hash text not null unique,
 gestor_id uuid not null,
 ator_id uuid not null default gen_random_uuid(),
 rota jsonb not null,
 ativo boolean not null default true,
 criado_em timestamptz not null default now(),
 expira_em timestamptz not null default now()+interval '7 days'
);
alter table public.cd_operacoes add column if not exists teste boolean not null default false;
alter table public.cd_operacoes add column if not exists teste_sessao uuid references public.cd_motorista_testes(id);
alter table public.cd_motorista_cargas add column if not exists teste_sessao uuid references public.cd_motorista_testes(id);
create sequence if not exists public.cd_motorista_test_vm_seq start 1;
create table if not exists public.cd_motorista_test_outbox (
 evento_id uuid primary key references public.cd_motorista_eventos(id),
 sessao_id uuid not null references public.cd_motorista_testes(id),
 payload jsonb not null,
 destino text not null default 'simulador_local' check(destino='simulador_local'),
 criado_em timestamptz not null default now()
);
alter table public.cd_motorista_testes enable row level security;
alter table public.cd_motorista_test_outbox enable row level security;
revoke all on public.cd_motorista_testes,public.cd_motorista_test_outbox from public,anon,authenticated;
grant all on public.cd_motorista_testes,public.cd_motorista_test_outbox to service_role;

create or replace function public.cd_motorista_preparar_teste(p_gestor uuid,p_hash text,p_local jsonb,p_data date)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); driver uuid:=gen_random_uuid();
 stop uuid:=gen_random_uuid(); route uuid:=gen_random_uuid(); op uuid:=gen_random_uuid(); codes text[]; r jsonb; nowtext text:=to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
 if p_local->>'id'<>'c2deb727-6a55-45f5-a295-30099bb82c1a' or p_local->>'name'<>'Youmart CD' then raise exception 'O teste só pode usar Youmart CD'; end if;
 if length(p_hash)<>64 then raise exception 'Token inválido'; end if;
 if p_data<>(now() at time zone 'America/Manaus')::date then raise exception 'Prepare o teste para hoje'; end if;
 codes:=array['TESTE-CD-'||upper(left(s::text,8))||'-01','TESTE-CD-'||upper(left(s::text,8))||'-02'];
 r:=jsonb_build_object('date',p_data,'testSessionId',s,'testMode',true,
 'driver',jsonb_build_object('id',driver,'userId',actor,'name','Motorista Teste Youmart CD','plate','TESTE CD'),
 'stops',jsonb_build_array(jsonb_build_object('id',stop,'routeId',route,'storeUuid',p_local->>'id','storeId',p_local->>'storeId','name','Youmart CD','address',p_local->>'address',
 'latitude',p_local->'latitude','longitude',p_local->'longitude','status','pendente','checkin',null,'checkout',null,'vmLocationIds',jsonb_build_array(-1))));
 insert into cd_motorista_testes(id,token_hash,gestor_id,ator_id,rota) values(s,p_hash,p_gestor,actor,r);
 insert into cd_operacoes(id,vm_id,local_id,local_nome,data_rota,rota,liberada,etapa,dados,original,sync,criado_por,pronto_em,teste,teste_sessao)
 values(op,-nextval('cd_motorista_test_vm_seq'),'-1','Youmart CD',p_data,'TESTE ISOLADO — Youmart CD',false,'estoque_pronto',
 jsonb_build_object('id','teste-'||s,'store','Youmart CD','storeId',-1,'machine','Teste sem VM','route','TESTE ISOLADO','category','Teste','createdAt',nowtext,'status','separated',
 'products',jsonb_build_array(jsonb_build_object('id','teste','name','Volume de teste','category','Teste','requested',2,'barcodes',jsonb_build_array())),
 'entries',jsonb_build_object('teste',jsonb_build_object('quantity',2,'by','Teste','at',nowtext,'confirmed',true)),
 'packs',jsonb_build_array(),'boxes',jsonb_build_array(
 jsonb_build_object('id',gen_random_uuid(),'code',codes[1],'number',1,'status','closed','items',jsonb_build_object('teste',1),'openedAt',nowtext,'closedAt',nowtext,'closedBy','Teste'),
 jsonb_build_object('id',gen_random_uuid(),'code',codes[2],'number',2,'status','closed','items',jsonb_build_object('teste',1),'openedAt',nowtext,'closedAt',nowtext,'closedBy','Teste'))),
 jsonb_build_object('teste',true),' {"status":"test","vmState":"separated"}',p_gestor,now(),true,s);
 return jsonb_build_object('sessionId',s,'operationId',op,'codes',codes,'route',r,'expiresAt',now()+interval '7 days');
end $$;
revoke all on function public.cd_motorista_preparar_teste(uuid,text,jsonb,date) from public,anon,authenticated;
grant execute on function public.cd_motorista_preparar_teste(uuid,text,jsonb,date) to service_role;

create or replace function public.cd_motorista_simular_geral(p_sessao uuid,p_evento uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s cd_motorista_testes; e cd_motorista_eventos; c cd_motorista_cargas; prev cd_motorista_test_outbox; r jsonb; phase text; attext text;
begin
 select * into s from cd_motorista_testes where id=p_sessao for update;
 if not found then raise exception 'Sessão de teste inexistente'; end if;
 select * into e from cd_motorista_eventos where id=p_evento;
 if not found then raise exception 'Evento inexistente'; end if;
 select * into c from cd_motorista_cargas where operacao_id=e.operacao_id;
 if c.teste_sessao is distinct from p_sessao or e.ator<>s.ator_id then raise exception 'Evento de outra sessão'; end if;
 if p_payload->>'stopId'<>(s.rota#>>'{stops,0,id}') or p_payload->>'action'<>'stop' or p_payload->>'eventId'<>p_evento::text then raise exception 'Destino de teste inválido'; end if;
 select * into prev from cd_motorista_test_outbox where evento_id=p_evento;
 if found then
   if prev.payload<>p_payload then raise exception 'Conteúdo do evento alterado'; end if;
   return jsonb_build_object('success',true,'effectiveAt',p_payload->>'occurredAt','replayed',true);
 end if;
 phase:=p_payload->>'phase'; attext:=p_payload->>'occurredAt'; r:=s.rota;
 if phase='arrival' then
   if coalesce(r#>>'{stops,0,checkin}','')='' then r:=jsonb_set(r,'{stops,0,checkin}',to_jsonb(attext)); end if;
   if r#>>'{stops,0,status}'<>'concluida' then r:=jsonb_set(r,'{stops,0,status}','"em_progresso"'); end if;
 elsif phase='delivery' then
   if coalesce(r#>>'{stops,0,checkout}','')='' then
     r:=jsonb_set(r,'{stops,0,checkout}',to_jsonb(attext));r:=jsonb_set(r,'{stops,0,status}','"concluida"');
   end if;
 else raise exception 'Fase inválida'; end if;
 insert into cd_motorista_test_outbox(evento_id,sessao_id,payload) values(p_evento,p_sessao,p_payload);
 update cd_motorista_testes set rota=r where id=p_sessao;
 return jsonb_build_object('success',true,'effectiveAt',attext,'replayed',false);
end $$;
revoke all on function public.cd_motorista_simular_geral(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.cd_motorista_simular_geral(uuid,uuid,jsonb) to service_role;
