-- External VM state never completes the local physical journey or changes inventory.
create table if not exists public.cd_vm_estados(
 operacao_id uuid primary key references public.cd_operacoes(id),vm_id bigint not null,
 status text not null check(status in ('open','applied','cancelled','missing')),verificado_em timestamptz not null
);
create table if not exists public.cd_vm_estados_eventos(
 id uuid primary key default gen_random_uuid(),operacao_id uuid not null references public.cd_operacoes(id),
 status_anterior text,status text not null,verificado_em timestamptz not null,fonte text not null default 'consulta_vm'
);
alter table public.cd_vm_estados enable row level security;
alter table public.cd_vm_estados_eventos enable row level security;
revoke all on public.cd_vm_estados,public.cd_vm_estados_eventos from public,anon,authenticated;
grant all on public.cd_vm_estados,public.cd_vm_estados_eventos to service_role;
create or replace function public.cd_registrar_estado_vm(p_op uuid,p_vm bigint,p_status text,p_em timestamptz)
returns jsonb language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;previous cd_vm_estados;result cd_vm_estados;
begin
 select * into o from cd_operacoes where id=p_op for update;
 if not found or o.teste or o.vm_id<>p_vm or p_vm<=0 then raise exception 'Operação VM inválida';end if;
 if p_status not in ('open','applied','cancelled','missing') or p_em is null or p_em>now()+interval '1 minute' then raise exception 'Estado VM inválido';end if;
 select * into previous from cd_vm_estados where operacao_id=p_op for update;
 if previous.verificado_em>=p_em then return to_jsonb(previous);end if;
 insert into cd_vm_estados values(p_op,p_vm,p_status,p_em) on conflict(operacao_id) do update set status=excluded.status,verificado_em=excluded.verificado_em returning * into result;
 if previous.status is distinct from p_status then insert into cd_vm_estados_eventos(operacao_id,status_anterior,status,verificado_em) values(p_op,previous.status,p_status,p_em);end if;
 return to_jsonb(result);
end $$;
revoke all on function public.cd_registrar_estado_vm(uuid,bigint,text,timestamptz) from public,anon,authenticated;
grant execute on function public.cd_registrar_estado_vm(uuid,bigint,text,timestamptz) to service_role;
create or replace function public.cd_vm_bloquear_operacao()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if old.etapa<>'abastecido' and (new.dados,new.etapa,new.rota_local_sessao,new.liberada,new.responsavel) is distinct from (old.dados,old.etapa,old.rota_local_sessao,old.liberada,old.responsavel)
 and exists(select 1 from cd_vm_estados where operacao_id=old.id and status in ('applied','cancelled','missing')) then
  raise exception 'Picklist aplicada ou indisponível no VM. Operação local preservada para consulta; não registre nova movimentação.';
 end if;
 return new;
end $$;
drop trigger if exists cd_vm_bloquear_operacao on public.cd_operacoes;
create trigger cd_vm_bloquear_operacao before update on public.cd_operacoes for each row execute function public.cd_vm_bloquear_operacao();
create or replace function public.cd_vm_bloquear_carga()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 perform 1 from cd_operacoes where id=new.operacao_id for update;
 if exists(select 1 from cd_vm_estados s join cd_operacoes o on o.id=s.operacao_id where s.operacao_id=new.operacao_id and o.etapa<>'abastecido' and s.status in ('applied','cancelled','missing')) then
  raise exception 'Picklist aplicada ou indisponível no VM. Confira a divergência com a gestão antes de movimentar caixas.';
 end if;
 return new;
end $$;
drop trigger if exists cd_vm_bloquear_carga on public.cd_motorista_cargas;
create trigger cd_vm_bloquear_carga before insert or update on public.cd_motorista_cargas for each row execute function public.cd_vm_bloquear_carga();
