-- Global manager notifications and automatic invalidation of obsolete permissions.
alter table public.cd_motorista_saidas drop constraint if exists cd_motorista_saidas_status_check;
alter table public.cd_motorista_saidas add constraint cd_motorista_saidas_status_check
 check(status in ('pendente','aprovado','recusado','cancelado'));
alter table public.cd_motorista_saidas add column if not exists notificado_em timestamptz;
update public.cd_motorista_saidas set notificado_em=solicitado_em where notificado_em is null;
alter table public.cd_motorista_saidas alter column notificado_em set default now();
alter table public.cd_motorista_saidas alter column notificado_em set not null;
alter table public.cd_motorista_saidas add column if not exists tentativas integer not null default 1;
alter table public.cd_motorista_saidas add column if not exists reenvios jsonb not null default '[]';
alter table public.cd_motorista_saidas add column if not exists cancelado_em timestamptz;
alter table public.cd_motorista_saidas add column if not exists cancelamento text;

create or replace function public.cd_motorista_reconciliar_saida(p_sessao uuid)
returns void language plpgsql security definer set search_path=public as $$
declare s cd_motorista_testes; e jsonb; motivo_cancelamento text;
begin
 select * into s from cd_motorista_testes where id=p_sessao for update;
 if not found then return; end if;
 e:=cd_motorista_saida_estado(p_sessao);
 motivo_cancelamento:=case
   when (e->>'complete')::boolean then 'Embarque completo: liberação especial não é mais necessária.'
   when not s.ativo or s.expira_em<=now() then 'Rota encerrada ou indisponível.'
   when exists(select 1 from cd_motorista_cargas where teste_sessao=p_sessao and saiu_em is not null) then 'Trajeto já iniciado.'
   else 'A carga mudou. Solicite nova liberação para a carga atual.' end;
 update cd_motorista_saidas r set status='cancelado',cancelado_em=clock_timestamp(),cancelamento=motivo_cancelamento
 where r.sessao_id=p_sessao and
 (r.status='pendente' or (r.status='aprovado' and not exists(select 1 from cd_motorista_cargas where teste_sessao=p_sessao and saiu_em is not null))) and
 ((e->>'complete')::boolean or not s.ativo or s.expira_em<=now()
  or r.manifesto<>e->'manifest'
  or exists(select 1 from cd_motorista_cargas where teste_sessao=p_sessao and saiu_em is not null));
end $$;

create or replace function public.cd_motorista_solicitar_saida(p_sessao uuid,p_ator uuid,p_motivo text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s cd_motorista_testes; e jsonb;
begin
 select * into s from cd_motorista_testes where id=p_sessao for update;
 if not found or not s.ativo or s.expira_em<=now() or s.ator_id<>p_ator then raise exception 'Rota indisponível'; end if;
 if length(trim(coalesce(p_motivo,''))) not between 5 and 1000 then raise exception 'Informe o motivo da saída incompleta'; end if;
 perform cd_motorista_reconciliar_saida(p_sessao);
 e:=cd_motorista_saida_estado(p_sessao);
 if (e->>'complete')::boolean then return e; end if;
 if not exists(select 1 from jsonb_array_elements(e->'manifest') x where jsonb_array_length(x->'coletadas')>0) then raise exception 'Colete pelo menos uma caixa'; end if;
 if exists(select 1 from cd_motorista_cargas where teste_sessao=p_sessao and saiu_em is not null) then raise exception 'Trajeto já iniciado'; end if;
 if e#>>'{request,status}'='aprovado' then return e; end if;
 if e#>>'{request,status}'='pendente' then
   update cd_motorista_saidas set notificado_em=clock_timestamp(),tentativas=tentativas+1,
     reenvios=reenvios||jsonb_build_array(jsonb_build_object('em',clock_timestamp(),'motivo',trim(p_motivo),'ator',p_ator))
   where id=(e#>>'{request,id}')::uuid;
 else
   insert into cd_motorista_saidas(sessao_id,solicitado_por,motivo,manifesto)
   values(p_sessao,p_ator,trim(p_motivo),e->'manifest');
 end if;
 return cd_motorista_saida_estado(p_sessao);
end $$;

-- AFTER trigger sees the whole shipment after each boarding confirmation.
-- Departure changes are deliberately excluded: they still require the exact approved manifest.
create or replace function public.cd_motorista_reconciliar_embarque()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.teste_sessao is not null and
   (tg_op='INSERT' or new.coletadas is distinct from old.coletadas) then
   perform cd_motorista_reconciliar_saida(new.teste_sessao);
 end if;
 return new;
end $$;
drop trigger if exists cd_motorista_reconciliar_embarque on public.cd_motorista_cargas;
create trigger cd_motorista_reconciliar_embarque after insert or update of coletadas
 on public.cd_motorista_cargas for each row execute function public.cd_motorista_reconciliar_embarque();

create or replace function public.cd_motorista_saidas_pendentes()
returns jsonb language plpgsql security definer set search_path=public as $$
declare sid uuid; result jsonb;
begin
 for sid in select distinct sessao_id from cd_motorista_saidas where status='pendente' order by sessao_id loop
   perform cd_motorista_reconciliar_saida(sid);
 end loop;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',r.id,'sessionId',r.sessao_id,'route',s.rota->>'title','date',s.rota->>'date',
   'driver',s.rota#>>'{driver,name}','requestedAt',r.solicitado_em,'notifiedAt',r.notificado_em,
   'attempts',r.tentativas,'reason',coalesce(r.reenvios->-1->>'motivo',r.motivo),'manifest',r.manifesto)
   order by r.notificado_em,r.ordem),'[]') into result
 from cd_motorista_saidas r join cd_motorista_testes s on s.id=r.sessao_id
 where r.status='pendente' and s.ativo and s.expira_em>now();
 return result;
end $$;
revoke all on function public.cd_motorista_reconciliar_saida(uuid),public.cd_motorista_reconciliar_embarque(),
 public.cd_motorista_saidas_pendentes(),public.cd_motorista_solicitar_saida(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.cd_motorista_reconciliar_saida(uuid),public.cd_motorista_saidas_pendentes(),
 public.cd_motorista_solicitar_saida(uuid,uuid,text) to service_role;
