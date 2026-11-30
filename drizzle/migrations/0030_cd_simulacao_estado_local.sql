-- Protect simulated orders from external lifecycle reconciliation, including older clients.
create or replace function cd_registrar_estado_vm(p_op uuid,p_vm bigint,p_status text,p_em timestamptz)
returns jsonb language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;previous cd_vm_estados;result cd_vm_estados;
begin
 select * into o from cd_operacoes where id=p_op for update;
 if not found or o.teste or o.vm_id<>p_vm or p_vm<=0 then raise exception 'Operação VM inválida';end if;
 if p_status not in ('open','applied','cancelled','missing') or p_em is null or p_em>now()+interval '1 minute' then raise exception 'Estado VM inválido';end if;
 -- Simulation lifecycle comes only from local evidence, never a VM lookup.
 if o.simulacao then
   p_status:=case
     when exists(select 1 from cd_abastecimento_vm where operacao_id=o.id and estado='confirmado') then 'applied'
     when o.original#>>'{detail,status}'='cancelled' then 'cancelled'
     else 'open' end;
 end if;
 if p_status in ('missing','open') and exists(select 1 from cd_picklist_cancelamentos where operacao_id=p_op and estado='confirmado') then p_status:='cancelled';end if;
 select * into previous from cd_vm_estados where operacao_id=p_op for update;
 if previous.verificado_em>=p_em then return to_jsonb(previous);end if;
 insert into cd_vm_estados values(p_op,p_vm,p_status,p_em) on conflict(operacao_id) do update set status=excluded.status,verificado_em=excluded.verificado_em returning * into result;
 if previous.status is distinct from p_status then insert into cd_vm_estados_eventos(operacao_id,status_anterior,status,verificado_em)values(p_op,previous.status,p_status,p_em);end if;
 return to_jsonb(result);
end $$;

-- Retain the observation history and append a correction for spurious VM states.
select cd_registrar_estado_vm(o.id,o.vm_id,'open',clock_timestamp())
from cd_operacoes o join cd_vm_estados v on v.operacao_id=o.id
where o.simulacao and v.status is distinct from (case
 when exists(select 1 from cd_abastecimento_vm j where j.operacao_id=o.id and j.estado='confirmado') then 'applied'
 when o.original#>>'{detail,status}'='cancelled' then 'cancelled'
 else 'open' end);
