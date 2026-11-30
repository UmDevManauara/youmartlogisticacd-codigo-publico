-- Cancellation is a manager action against a pending VM picklist, never a stock adjustment.
create table cd_picklist_cancelamentos(
 vm_id bigint primary key,operacao_id uuid not null unique references cd_operacoes(id),
 estado text not null check(estado in ('enviando','incerto','recusado','confirmado')),
 gestor_id uuid not null,gestor_nome text not null,motivo text not null,
 referencia jsonb not null,tentativas integer not null default 1,erro text,
 criado_em timestamptz not null default now(),atualizado_em timestamptz not null default now(),confirmado_em timestamptz
);
alter table cd_picklist_cancelamentos enable row level security;
revoke all on cd_picklist_cancelamentos from public,anon,authenticated;
grant all on cd_picklist_cancelamentos to service_role;

create function cd_cancelamento_iniciar(p_vm bigint,p_gestor uuid,p_nome text,p_motivo text,p_referencia jsonb,p_dados jsonb,p_original jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;j cd_picklist_cancelamentos;
begin
 if p_vm<=0 or length(trim(p_motivo))<5 or length(p_motivo)>1000 or p_dados->>'id' is distinct from p_vm::text or p_dados->>'storeId' is null then raise exception 'Cancelamento inválido';end if;
 perform pg_advisory_xact_lock(hashtextextended('cd_cancelar:'||p_vm::text,0));
 select * into o from cd_operacoes where vm_id=p_vm for update;
 select * into j from cd_picklist_cancelamentos where vm_id=p_vm for update;
 if found and (j.estado='confirmado' or (j.estado='enviando' and j.atualizado_em>now()-interval '90 seconds')) then return jsonb_build_object('fresh',false,'job',to_jsonb(j));end if;
 if o.id is null then
  insert into cd_operacoes(vm_id,local_id,local_nome,data_rota,dados,original,criado_por)
  values(p_vm,p_dados->>'storeId',p_dados->>'store',(now() at time zone 'America/Manaus')::date,p_dados,p_original,p_gestor) returning * into o;
 end if;
 if o.local_id is distinct from p_dados->>'storeId' then raise exception 'A loja da picklist foi alterada. Confira o pedido antes de cancelar';end if;
 if o.teste or o.etapa not in ('separacao','estoque_pronto') or exists(select 1 from cd_motorista_cargas where operacao_id=o.id) then raise exception 'Mercadoria já coletada ou fora da separação. Registre o retorno ou a ocorrência antes de cancelar';end if;
 if o.sync_ate>now() or o.sync->>'status' in ('sending','uncertain') then raise exception 'Há uma sincronização em andamento ou incerta. Confira o resultado antes de cancelar';end if;
 if exists(select 1 from cd_vm_estados where operacao_id=o.id and status in ('applied','cancelled','missing')) then raise exception 'A picklist já foi encerrada ou está indisponível no VM';end if;
 insert into cd_picklist_cancelamentos(vm_id,operacao_id,estado,gestor_id,gestor_nome,motivo,referencia)
 values(p_vm,o.id,'enviando',p_gestor,p_nome,trim(p_motivo),p_referencia)
 on conflict(vm_id) do update set estado='enviando',gestor_id=p_gestor,gestor_nome=p_nome,motivo=trim(p_motivo),referencia=p_referencia,tentativas=cd_picklist_cancelamentos.tentativas+1,erro=null,atualizado_em=now() returning * into j;
 insert into cd_eventos(operacao_id,ator,acao,detalhes)values(o.id,p_gestor,'cancelamento-solicitado',jsonb_build_object('motivo',trim(p_motivo),'gestor',p_nome,'tentativa',j.tentativas));
 return jsonb_build_object('fresh',true,'job',to_jsonb(j));
end $$;

create function cd_cancelamento_resultado(p_vm bigint,p_estado text,p_tentativa integer,p_erro text default null)
returns void language plpgsql security definer set search_path=public as $$
declare j cd_picklist_cancelamentos;
begin
 -- Same lock order as operational commands: operation, then cancellation record.
 perform 1 from cd_operacoes where vm_id=p_vm for update;
 select * into j from cd_picklist_cancelamentos where vm_id=p_vm for update;
 if not found or p_estado not in ('incerto','recusado','confirmado') then raise exception 'Resultado de cancelamento inválido';end if;
 if j.estado='confirmado' then return;end if;
 if p_estado<>'confirmado' and p_tentativa<>j.tentativas then return;end if;
 update cd_picklist_cancelamentos set estado=p_estado,erro=left(p_erro,1000),atualizado_em=now(),confirmado_em=case when p_estado='confirmado' then now() end where vm_id=p_vm;
 if p_estado='confirmado' then perform cd_registrar_estado_vm(j.operacao_id,p_vm,'cancelled',now());end if;
 insert into cd_eventos(operacao_id,ator,acao,detalhes)values(j.operacao_id,j.gestor_id,'cancelamento-'||p_estado,jsonb_build_object('motivo',j.motivo,'gestor',j.gestor_nome,'erro',left(p_erro,1000)));
end $$;
revoke all on function cd_cancelamento_iniciar(bigint,uuid,text,text,jsonb,jsonb,jsonb),cd_cancelamento_resultado(bigint,text,integer,text) from public,anon,authenticated;
grant execute on function cd_cancelamento_iniciar(bigint,uuid,text,text,jsonb,jsonb,jsonb),cd_cancelamento_resultado(bigint,text,integer,text) to service_role;

create function cd_cancelamento_bloquear() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if exists(select 1 from cd_picklist_cancelamentos where operacao_id=old.id and estado in ('enviando','incerto','confirmado'))
 and ((new.dados,new.etapa,new.liberada,new.responsavel,new.rota_local_sessao) is distinct from (old.dados,old.etapa,old.liberada,old.responsavel,old.rota_local_sessao)
 or (new.sync_lock is not null and new.sync_lock is distinct from old.sync_lock)) then raise exception 'Cancelamento solicitado ou confirmado. Atualize e confira com a gestão antes de continuar';end if;
 return new;
end $$;
create trigger cd_cancelamento_bloquear before update on cd_operacoes for each row execute function cd_cancelamento_bloquear();
create function cd_cancelamento_bloquear_carga() returns trigger language plpgsql security definer set search_path=public as $$
begin
 perform 1 from cd_operacoes where id=new.operacao_id for update;
 if exists(select 1 from cd_picklist_cancelamentos where operacao_id=new.operacao_id and estado in ('enviando','incerto','confirmado')) then raise exception 'Esta picklist possui cancelamento solicitado ou confirmado';end if;
 return new;
end $$;
create trigger cd_cancelamento_bloquear_carga before insert or update on cd_motorista_cargas for each row execute function cd_cancelamento_bloquear_carga();
revoke all on function cd_cancelamento_bloquear(),cd_cancelamento_bloquear_carga() from public,anon,authenticated;

-- DELETE removes the resource. Later HTTP 404 must preserve the known cancellation.
create or replace function cd_registrar_estado_vm(p_op uuid,p_vm bigint,p_status text,p_em timestamptz)
returns jsonb language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;previous cd_vm_estados;result cd_vm_estados;
begin
 select * into o from cd_operacoes where id=p_op for update;
 if not found or o.teste or o.vm_id<>p_vm or p_vm<=0 then raise exception 'Operação VM inválida';end if;
 if p_status not in ('open','applied','cancelled','missing') or p_em is null or p_em>now()+interval '1 minute' then raise exception 'Estado VM inválido';end if;
 if p_status in ('missing','open') and exists(select 1 from cd_picklist_cancelamentos where operacao_id=p_op and estado='confirmado') then p_status:='cancelled';end if;
 select * into previous from cd_vm_estados where operacao_id=p_op for update;
 if previous.verificado_em>=p_em then return to_jsonb(previous);end if;
 insert into cd_vm_estados values(p_op,p_vm,p_status,p_em) on conflict(operacao_id) do update set status=excluded.status,verificado_em=excluded.verificado_em returning * into result;
 if previous.status is distinct from p_status then insert into cd_vm_estados_eventos(operacao_id,status_anterior,status,verificado_em)values(p_op,previous.status,p_status,p_em);end if;
 return to_jsonb(result);
end $$;
