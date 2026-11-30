-- Physical QR receipts are evidence from the replenisher, never fabricated driver scans.
create table cd_abastecimento_recebimentos (
 operacao_id uuid not null references cd_operacoes(id),codigo text not null,
 local_id uuid not null references cd_locais(id),usuario_id uuid not null,
 manifesto jsonb not null,position jsonb,criado_em timestamptz not null default now(),
 primary key(operacao_id,codigo)
);
create table cd_caixas_pendencias (
 id uuid primary key default gen_random_uuid(),ocorrencia_id uuid not null references cd_ocorrencias(id),
 operacao_id uuid references cd_operacoes(id),codigo text not null,
 local_encontrado uuid references cd_locais(id),local_destino uuid references cd_locais(id),
 estado text not null default 'aguardando_gestao' check(estado in ('aguardando_gestao','recoleta','nova_rota','resolvida')),
 rota_id uuid references cd_motorista_testes(id),motivo text,atualizado_por uuid,
 criado_em timestamptz not null default now(),atualizado_em timestamptz not null default now(),
 unique(ocorrencia_id,codigo)
);
alter table cd_abastecimento_recebimentos enable row level security;
alter table cd_caixas_pendencias enable row level security;
revoke all on cd_abastecimento_recebimentos,cd_caixas_pendencias from public,anon,authenticated;
grant all on cd_abastecimento_recebimentos,cd_caixas_pendencias to service_role;

create function cd_caixa_pendencia_registrar() returns trigger language plpgsql security definer set search_path=public as $$
declare code text;op uuid;destination uuid;found_local uuid;
begin
 if tg_op='UPDATE' then
  if new.status in ('resolvida','recusada') then update cd_caixas_pendencias set estado='resolvida',atualizado_em=now() where ocorrencia_id=new.id;end if;
  return new;
 end if;
 if new.tipo not in ('fora_rota','retorno','transferencia','entrega_frustrada','avaria') and not coalesce((new.dados->>'pendencia_caixa')::boolean,false) then return new;end if;
 for code in select distinct value from (select new.caixa as value where new.caixa<>'' union all select jsonb_array_elements_text(coalesce(new.dados->'faltantes','[]'))) codes loop
  op:=new.operacao_id;destination:=null;found_local:=null;
  if op is null then
   select min(id::text)::uuid into op from cd_operacoes o where exists(select 1 from jsonb_array_elements(o.dados->'boxes') b where b->>'code'=code) having count(*)=1;
  end if;
  select l.id into destination from cd_locais l join cd_operacoes o on l.vm_location_id::text=o.local_id where o.id=op;
  if new.dados->>'local_encontrado_id' is not null then select id into found_local from cd_locais where id::text=new.dados->>'local_encontrado_id';end if;
  insert into cd_caixas_pendencias(ocorrencia_id,operacao_id,codigo,local_encontrado,local_destino,criado_em)
  values(new.id,op,code,found_local,destination,new.criado_em) on conflict do nothing;
 end loop;
 return new;
end $$;
create trigger cd_caixa_pendencia_registrar after insert or update of status on cd_ocorrencias for each row execute function cd_caixa_pendencia_registrar();
revoke all on function cd_caixa_pendencia_registrar() from public,anon,authenticated;
insert into cd_caixas_pendencias(ocorrencia_id,operacao_id,codigo,local_encontrado,local_destino,criado_em)
 select r.id,r.operacao_id,code,l.id,d.id,r.criado_em from cd_ocorrencias r
 cross join lateral (select r.caixa code where r.caixa<>'' union select jsonb_array_elements_text(coalesce(r.dados->'faltantes','[]'))) codes
 left join cd_operacoes o on o.id=r.operacao_id left join cd_locais d on d.vm_location_id::text=o.local_id
 left join cd_locais l on l.id::text=r.dados->>'local_encontrado_id'
 where r.status not in ('resolvida','recusada') and r.tipo in ('fora_rota','retorno','transferencia','entrega_frustrada','avaria') on conflict do nothing;

create function cd_abastecimento_ler_caixa(p_id uuid,p_user uuid,p_local uuid,p_codigo text,p_position jsonb default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;l cd_locais;destination cd_locais;b jsonb;report cd_ocorrencias;matches integer;inserted integer;
begin
 if not cd_abastecimento_autorizado(p_user,p_local) then raise exception 'Loja fora da sua rota de hoje';end if;
 select * into l from cd_locais where id=p_local;
 if l.vm_location_id is null then raise exception 'Loja sem identificação de estoque. Solicite revisão à gestão';end if;
 select count(*),min(id::text)::uuid into matches,o.id from cd_operacoes where exists(select 1 from jsonb_array_elements(dados->'boxes') bx where bx->>'code'=p_codigo);
 if matches<>1 then raise exception 'Etiqueta não identificada de forma única. Solicite revisão à gestão';end if;
 select * into o from cd_operacoes where id=o.id for update;
 select value into b from jsonb_array_elements(o.dados->'boxes') where value->>'code'=p_codigo;
 select * into destination from cd_locais where vm_location_id::text=o.local_id;
 if o.local_id is distinct from l.vm_location_id::text then
  select * into report from cd_ocorrencias where id=p_id;
  if found then
   if report.registrado_por<>p_user or report.caixa<>p_codigo or report.dados->>'local_encontrado_id'<>p_local::text then raise exception 'Identificador já utilizado';end if;
  else
   insert into cd_ocorrencias(id,operacao_id,tipo,caixa,motivo,registrado_por,dados)
   values(p_id,o.id,'fora_rota',p_codigo,'Caixa '||p_codigo||' da loja '||o.local_nome||' encontrada em '||l.nome,p_user,
    jsonb_build_object('origem','App Abastecimento','pendencia_caixa',true,'local_encontrado_id',p_local,'local_encontrado_nome',l.nome,'local_destino_nome',o.local_nome,'position',p_position)) returning * into report;
   insert into cd_ocorrencias_eventos values(gen_random_uuid(),report.id,p_user,'aberta',jsonb_build_object('motivo',report.motivo),now());
  end if;
  return jsonb_build_object('wrongStore',true,'incidentId',report.id,'code',p_codigo,'foundStore',l.nome,'destination',o.local_nome);
 end if;
 if b->>'status'<>'closed' or coalesce((b->>'provisional')::boolean,false) then raise exception 'A caixa ainda não foi fechada com etiqueta definitiva';end if;
 if exists(select 1 from cd_vm_estados where operacao_id=o.id and status in ('cancelled','missing')) then raise exception 'Pedido cancelado ou indisponível. Solicite revisão à gestão';end if;
 if o.etapa='abastecido' or exists(select 1 from cd_abastecimento_vm where operacao_id=o.id and estado='confirmado') or exists(select 1 from cd_vm_estados where operacao_id=o.id and status='applied') then
  return jsonb_build_object('operationId',o.id,'readOnly',true,'plannedDate',o.data_rota);
 end if;
 if o.etapa not in ('estoque_pronto','coletado','transito','entregue','conferindo') then raise exception 'Aguarde finalizar a separação';end if;
 insert into cd_abastecimento_recebimentos(operacao_id,codigo,local_id,usuario_id,manifesto,position)
 values(o.id,p_codigo,p_local,p_user,b,p_position) on conflict(operacao_id,codigo) do nothing;
 get diagnostics inserted=row_count;
 if inserted>0 then insert into cd_abastecimento_eventos(operacao_id,usuario_id,acao,dados) values(o.id,p_user,'receber-caixa-fisica',jsonb_build_object('codigo',p_codigo,'position',p_position,'data_prevista',o.data_rota,'sem_entrega_sincronizada',not exists(select 1 from cd_motorista_cargas where operacao_id=o.id and p_codigo=any(entregues))));end if;
 if not exists(select 1 from cd_abastecimento_recebimentos where operacao_id=o.id and codigo=p_codigo and manifesto=b) then raise exception 'Conteúdo da caixa alterado. Solicite revisão à gestão';end if;
 return jsonb_build_object('operationId',o.id,'readOnly',false,'plannedDate',o.data_rota,'withoutDriver',not exists(select 1 from cd_motorista_cargas where operacao_id=o.id and p_codigo=any(entregues)));
end $$;
revoke all on function cd_abastecimento_ler_caixa(uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function cd_abastecimento_ler_caixa(uuid,uuid,uuid,text,jsonb) to service_role;

create function cd_abastecimento_ocorrencia(p_id uuid,p_user uuid,p_local uuid,p_motivo text,p_position jsonb default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare l cd_locais;r cd_ocorrencias;
begin
 if length(trim(p_motivo)) not between 5 and 1000 then raise exception 'Descreva a ocorrência';end if;
 select * into r from cd_ocorrencias where id=p_id for update;
 if found then
  if r.registrado_por<>p_user then raise exception 'Ocorrência de outro usuário';end if;
  if r.motivo=p_motivo or r.dados->>'relato'=p_motivo then return p_id;end if;
  update cd_ocorrencias set dados=jsonb_set(dados,'{relato}',to_jsonb(p_motivo)),atualizado_em=now() where id=p_id;
  insert into cd_ocorrencias_eventos values(gen_random_uuid(),p_id,p_user,'relato-repositor',jsonb_build_object('motivo',p_motivo),now());
  return p_id;
 end if;
 if not cd_abastecimento_autorizado(p_user,p_local) then raise exception 'Loja fora da sua rota de hoje';end if;
 select * into l from cd_locais where id=p_local;
 insert into cd_ocorrencias(id,tipo,motivo,registrado_por,dados) values(p_id,'outro',p_motivo,p_user,jsonb_build_object('origem','App Abastecimento','local_encontrado_id',p_local,'local_encontrado_nome',l.nome,'position',p_position));
 insert into cd_ocorrencias_eventos values(gen_random_uuid(),p_id,p_user,'aberta',jsonb_build_object('motivo',p_motivo),now());
 return p_id;
end $$;
revoke all on function cd_abastecimento_ocorrencia(uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function cd_abastecimento_ocorrencia(uuid,uuid,uuid,text,jsonb) to service_role;

create or replace function cd_abastecimento_manifesto(p_op uuid) returns jsonb
language sql stable security definer set search_path=public as $$
 select coalesce(jsonb_agg(b order by b->>'code'),'[]') from cd_operacoes o
 cross join lateral jsonb_array_elements(coalesce(o.dados->'boxes','[]')) b
 left join cd_motorista_cargas c on c.operacao_id=o.id
 where o.id=p_op and b->>'status'='closed' and not coalesce((b->>'provisional')::boolean,false)
 and (c.operacao_id is null and o.etapa in ('entregue','conferindo','abastecido') or b->>'code'=any(c.entregues)
 or exists(select 1 from cd_abastecimento_recebimentos r where r.operacao_id=o.id and r.codigo=b->>'code' and r.manifesto=b))
$$;
create function cd_abastecimento_recebimento_completo(p_op uuid) returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from cd_operacoes o where o.id=p_op and jsonb_array_length(coalesce(o.dados->'boxes','[]'))>0)
 and not exists(select 1 from cd_operacoes o cross join lateral jsonb_array_elements(coalesce(o.dados->'boxes','[]')) b
 left join cd_motorista_cargas c on c.operacao_id=o.id where o.id=p_op and
 (b->>'status'<>'closed' or coalesce((b->>'provisional')::boolean,false) or not (coalesce(b->>'code'=any(c.entregues),false)
 or exists(select 1 from cd_abastecimento_recebimentos r where r.operacao_id=o.id and r.codigo=b->>'code' and r.manifesto=b))))
$$;
revoke all on function cd_abastecimento_recebimento_completo(uuid) from public,anon,authenticated;
grant execute on function cd_abastecimento_recebimento_completo(uuid) to service_role;

-- Keep blind counts and stock intent logic intact; extend only the receipt gate.
do $$ declare f text; previous text;begin
 select pg_get_functiondef('cd_abastecimento_conferir(uuid,uuid,text,jsonb,boolean,integer)'::regprocedure) into f;
 previous:=f;
 f:=replace(f,$old$if o.etapa not in ('entregue','conferindo') then$old$,
 $new$if o.etapa not in ('estoque_pronto','coletado','transito','entregue','conferindo') then$new$);
 f:=replace(f,$old$set etapa='conferindo',revisao=$old$, $new$set etapa=case when etapa in ('entregue','conferindo') then 'conferindo' else etapa end,revisao=$new$);
 if f=previous then raise exception 'Receipt gate source changed; inspect before installing';end if;
 execute f;
 select pg_get_functiondef('cd_abastecimento_preparar(uuid,uuid)'::regprocedure) into f;
 previous:=f;
 f:=replace(f,$old$if o.etapa not in ('entregue','conferindo') then$old$,
 $new$if o.etapa not in ('entregue','conferindo') and not cd_abastecimento_recebimento_completo(p_op) then$new$);
 f:=replace(f,'m:=cd_abastecimento_manifesto(p_op);',
 $new$if exists(select 1 from cd_abastecimento_recebimentos where operacao_id=p_op) and not exists(select 1 from cd_motorista_cargas where operacao_id=p_op and entregue_em is not null) and not cd_abastecimento_recebimento_completo(p_op) then raise exception 'Ainda faltam caixas desta loja para validar';end if; m:=cd_abastecimento_manifesto(p_op);$new$);
 if f=previous then raise exception 'Preparation gate source changed; inspect before installing';end if;
 f:=replace(f,'insert into cd_abastecimento_vm(',
 $new$if cd_abastecimento_recebimento_completo(p_op) and exists(select 1 from cd_abastecimento_recebimentos where operacao_id=p_op) and not exists(select 1 from cd_motorista_cargas where operacao_id=p_op and entregue_em is not null) then
 insert into cd_abastecimento_eventos(operacao_id,usuario_id,acao,dados) select p_op,p_user,'recebimento-sem-entrega-sincronizada',jsonb_build_object('origem','App Abastecimento','caixas',m) where not exists(select 1 from cd_abastecimento_eventos where operacao_id=p_op and acao='recebimento-sem-entrega-sincronizada');end if;
 insert into cd_abastecimento_vm($new$);
 execute f;
end $$;

create function cd_caixa_pendencia_decidir(p_id uuid,p_ator uuid,p_acao text,p_motivo text,p_rota uuid default null)
returns void language plpgsql security definer set search_path=public as $$
declare p cd_caixas_pendencias;s cd_motorista_testes;expected text;
begin
 if length(trim(p_motivo)) not between 5 and 1000 then raise exception 'Informe o encaminhamento';end if;
 select * into p from cd_caixas_pendencias where id=p_id for update;
 if not found then raise exception 'Pendência indisponível';end if;
 if p_acao not in ('recoleta','nova_rota','resolvida') then raise exception 'Encaminhamento inválido';end if;
 if p_acao='resolvida' then p_rota:=null;end if;
 if p_acao='nova_rota' and p_rota is null then raise exception 'Selecione uma rota';end if;
 if p_rota is not null then
  select * into s from cd_motorista_testes where id=p_rota and ativo and expira_em>now();
  if not found or (s.rota->>'date')::date<(now() at time zone 'America/Manaus')::date or exists(select 1 from cd_rotas_encerramentos where sessao_id=p_rota) then raise exception 'Rota indisponível';end if;
  select vm_location_id::text into expected from cd_locais where id=case when p_acao='recoleta' then p.local_encontrado else p.local_destino end;
  if expected is not null and not exists(select 1 from jsonb_array_elements(s.rota->'stops') st where exists(select 1 from jsonb_array_elements_text(st->'vmLocationIds') v where v=expected)) then raise exception 'A rota não atende o local deste encaminhamento';end if;
 end if;
 update cd_caixas_pendencias set estado=p_acao,rota_id=p_rota,motivo=p_motivo,atualizado_por=p_ator,atualizado_em=now() where id=p_id;
 insert into cd_ocorrencias_eventos values(gen_random_uuid(),p.ocorrencia_id,p_ator,'caixa-'||p_acao,jsonb_build_object('motivo',p_motivo,'caixa',p.codigo,'rota',p_rota),now());
 if p_acao='resolvida' and not exists(select 1 from cd_caixas_pendencias where ocorrencia_id=p.ocorrencia_id and estado<>'resolvida') then
  update cd_ocorrencias set status='resolvida',decisao=p_motivo,responsavel=p_ator,atualizado_em=now() where id=p.ocorrencia_id;
 end if;
end $$;
revoke all on function cd_caixa_pendencia_decidir(uuid,uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function cd_caixa_pendencia_decidir(uuid,uuid,text,text,uuid) to service_role;
