create table public.cd_abastecimento_caixas(
 operacao_id uuid not null references cd_operacoes(id),codigo text not null,
 usuario_id uuid not null,contagens jsonb not null,diferencas jsonb not null,
 manifesto jsonb not null,revisao integer not null default 1,confirmado_em timestamptz not null default now(),
 primary key(operacao_id,codigo)
);
create table public.cd_abastecimento_eventos(
 id uuid primary key default gen_random_uuid(),operacao_id uuid not null references cd_operacoes(id),
 usuario_id uuid not null,acao text not null,dados jsonb not null,criado_em timestamptz not null default now()
);
create table public.cd_abastecimento_vm(
 operacao_id uuid primary key references cd_operacoes(id),usuario_id uuid not null,estado text not null
 check(estado in ('preparado','enviando','confirmado','incerto','bloqueado')),
 contagens jsonb not null,manifesto jsonb not null,escopo text,erro text,
 iniciado_em timestamptz not null default now(),atualizado_em timestamptz not null default now()
);
create unique index cd_abastecimento_vm_escopo on public.cd_abastecimento_vm(escopo) where estado='enviando';
alter table cd_abastecimento_caixas enable row level security;
alter table cd_abastecimento_eventos enable row level security;
alter table cd_abastecimento_vm enable row level security;
revoke all on cd_abastecimento_caixas,cd_abastecimento_eventos,cd_abastecimento_vm from public,anon,authenticated;
grant all on cd_abastecimento_caixas,cd_abastecimento_eventos,cd_abastecimento_vm to service_role;

create function public.cd_abastecimento_autorizado(p_user uuid,p_local uuid) returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from equipe_operacao_cd e join cd_weekly_routes w on w.responsavel_id=e.user_id
 join cd_route_stops s on s.route_id=w.id
 where e.user_id=p_user and e.ativo and e.perfil='repositor' and w.tipo='repositor'
 and s.store_id=p_local and s.tipo_servico='abastecimento'
 and w.semana_inicio=date_trunc('week',now() at time zone 'America/Manaus')::date
 and s.dia_semana=extract(dow from now() at time zone 'America/Manaus'))
$$;
create function public.cd_abastecimento_manifesto(p_op uuid) returns jsonb
language sql stable security definer set search_path=public as $$
 select coalesce(jsonb_agg(b order by b->>'code'),'[]') from cd_operacoes o
 cross join lateral jsonb_array_elements(coalesce(o.dados->'boxes','[]')) b
 left join cd_motorista_cargas c on c.operacao_id=o.id
 where o.id=p_op and b->>'status'='closed' and coalesce((b->>'provisional')::boolean,false)=false
 and (c.operacao_id is null or (b->>'code')=any(coalesce(c.entregues,'{}'::text[])))
$$;

create function public.cd_abastecimento_conferir(p_user uuid,p_op uuid,p_codigo text,p_contagens jsonb,p_aceitar boolean,p_revisao integer)
returns jsonb language plpgsql security definer set search_path=public as $$
declare o cd_operacoes; l uuid;b jsonb;m jsonb;diff jsonb:='{}';pair record;oldcheck cd_abastecimento_caixas;
begin
 select * into o from cd_operacoes where id=p_op for update;
 if not found or o.teste then raise exception 'Operação real não encontrada';end if;
 select id into l from cd_locais where vm_location_id::text=o.local_id;
 if not found or not cd_abastecimento_autorizado(p_user,l) then raise exception 'Loja fora da sua rota de abastecimento de hoje';end if;
 if o.etapa not in ('entregue','conferindo') then raise exception 'Aguarde a chegada da mercadoria';end if;
 if exists(select 1 from cd_vm_estados where operacao_id=p_op and status in ('applied','cancelled','missing')) then raise exception 'Pedido aplicado ou indisponível no VM. Solicite revisão à gestão';end if;
 if exists(select 1 from cd_abastecimento_vm where operacao_id=p_op and estado in ('preparado','enviando','incerto','confirmado')) then raise exception 'Finalização já iniciada; não altere a conferência';end if;
 m:=cd_abastecimento_manifesto(p_op);
 select value into b from jsonb_array_elements(m) where value->>'code'=p_codigo;
 if b is null then raise exception 'Esta caixa não pertence à mercadoria entregue nesta loja';end if;
 if jsonb_typeof(p_contagens)<>'object' or (select count(*) from jsonb_object_keys(p_contagens))<>(select count(*) from jsonb_object_keys(b->'items')) then raise exception 'Informe a quantidade de todos os produtos da caixa';end if;
 for pair in select key,value from jsonb_each(p_contagens) loop
  if not (b->'items' ? pair.key) or jsonb_typeof(pair.value)<>'number' or pair.value::text !~ '^\d+$' or (pair.value::text)::numeric>1000000 then raise exception 'Contagem inválida';end if;
  if pair.value<>(b->'items'->pair.key) then diff:=diff||jsonb_build_object(pair.key,jsonb_build_object('enviado',b->'items'->pair.key,'conferido',pair.value));end if;
 end loop;
 select * into oldcheck from cd_abastecimento_caixas where operacao_id=p_op and codigo=p_codigo;
 if coalesce(oldcheck.revisao,0)<>p_revisao then raise exception 'Conferência alterada em outro aparelho. Atualize antes de continuar';end if;
 if diff<>'{}' and not p_aceitar then return jsonb_build_object('saved',false,'differences',diff);end if;
 insert into cd_abastecimento_caixas values(p_op,p_codigo,p_user,p_contagens,diff,b,1,now())
 on conflict(operacao_id,codigo) do update set usuario_id=p_user,contagens=p_contagens,diferencas=diff,manifesto=b,revisao=oldcheck.revisao+1,confirmado_em=now();
 insert into cd_abastecimento_eventos(operacao_id,usuario_id,acao,dados) values(p_op,p_user,'conferir-caixa',jsonb_build_object('codigo',p_codigo,'antes',oldcheck.contagens,'contagens',p_contagens,'diferencas',diff));
 update cd_operacoes set etapa='conferindo',revisao=revisao+1,atualizado_em=now() where id=p_op;
 update cd_route_stops s set status='em_progresso',hora_checkin=coalesce(hora_checkin,now()),updated_at=now() from cd_weekly_routes w where w.id=s.route_id and w.tipo='repositor' and w.responsavel_id=p_user and s.store_id=l and s.tipo_servico='abastecimento' and w.semana_inicio=date_trunc('week',now() at time zone 'America/Manaus')::date and s.dia_semana=extract(dow from now() at time zone 'America/Manaus');
 return jsonb_build_object('saved',true,'differences',diff);
end $$;

create function public.cd_abastecimento_preparar(p_user uuid,p_op uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;l uuid;m jsonb;b jsonb;c cd_abastecimento_caixas;j cd_abastecimento_vm;totals jsonb:='{}';pair record;diff boolean:=false;
begin
 select * into o from cd_operacoes where id=p_op for update;
 select id into l from cd_locais where vm_location_id::text=o.local_id;
 if not found or not cd_abastecimento_autorizado(p_user,l) then raise exception 'Loja fora da sua rota de hoje';end if;
 select * into j from cd_abastecimento_vm where operacao_id=p_op;
 if found and j.estado in ('enviando','incerto','confirmado') then return jsonb_build_object('fresh',false,'job',to_jsonb(j));end if;
 if o.etapa not in ('entregue','conferindo') then raise exception 'Mercadoria não disponível para abastecimento';end if;
 m:=cd_abastecimento_manifesto(p_op);
 if jsonb_array_length(m)=0 or coalesce(jsonb_array_length(o.dados->'packs'),0)>0 then raise exception 'Volumes sem etiquetas de caixa. Solicite revisão à gestão';end if;
 for b in select value from jsonb_array_elements(m) loop
  select * into c from cd_abastecimento_caixas where operacao_id=p_op and codigo=b->>'code';
  if not found or c.manifesto<>b then raise exception 'Analise todas as caixas entregues antes de finalizar';end if;
  diff:=diff or c.diferencas<>'{}';
  for pair in select key,value from jsonb_each(c.contagens) loop
   totals:=jsonb_set(totals,array[pair.key],to_jsonb(coalesce((totals->>pair.key)::bigint,0)+(pair.value::text)::bigint));
  end loop;
 end loop;
 insert into cd_abastecimento_vm(operacao_id,usuario_id,estado,contagens,manifesto,erro) values(p_op,p_user,case when diff then 'bloqueado' else 'preparado' end,totals,m,case when diff then 'Diferença confirmada nas caixas: gestão precisa revisar antes de aplicar o estoque no VM' end)
 on conflict(operacao_id) do update set usuario_id=p_user,estado=excluded.estado,contagens=totals,manifesto=m,erro=excluded.erro,atualizado_em=now() returning * into j;
 insert into cd_abastecimento_eventos(operacao_id,usuario_id,acao,dados) values(p_op,p_user,'finalizar-conferencia',jsonb_build_object('diferencas',diff,'contagens',totals));
 return jsonb_build_object('fresh',not diff,'job',to_jsonb(j));
end $$;

create function public.cd_abastecimento_enviar(p_user uuid,p_op uuid,p_escopo text) returns boolean
language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;j cd_abastecimento_vm;
begin
 select * into o from cd_operacoes where id=p_op for update;
 select * into j from cd_abastecimento_vm where operacao_id=p_op for update;
 if not found or j.usuario_id<>p_user or j.estado<>'preparado' or j.manifesto<>cd_abastecimento_manifesto(p_op) then return false;end if;
 update cd_abastecimento_vm set estado='enviando',escopo=p_escopo,erro=null,atualizado_em=now() where operacao_id=p_op;
 return true;
end $$;

create function public.cd_abastecimento_confirmar(p_op uuid,p_nome text) returns void
language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;j cd_abastecimento_vm;
begin
 select * into o from cd_operacoes where id=p_op for update;
 select * into j from cd_abastecimento_vm where operacao_id=p_op for update;
 if not found then raise exception 'Aplicação não preparada';end if;
 if j.estado='confirmado' then return;end if;
 if j.estado not in ('enviando','incerto') then raise exception 'Aplicação sem envio confirmado';end if;
 if j.manifesto<>cd_abastecimento_manifesto(p_op) then raise exception 'Manifesto alterado; confirme com a gestão';end if;
 update cd_abastecimento_vm set estado='confirmado',erro=null,atualizado_em=now() where operacao_id=p_op;
 perform set_config('youmart.abastecimento_op',p_op::text,true);
 update cd_operacoes set etapa='abastecido',dados=jsonb_set(dados,'{storeCheck}',jsonb_build_object('entries',j.contagens,'startedAt',j.iniciado_em,'finishedAt',now(),'checkedBy',coalesce((select nome from equipe_operacao_cd where user_id=j.usuario_id),p_nome))),revisao=revisao+1,atualizado_em=now() where id=p_op;
 insert into cd_abastecimento_eventos(operacao_id,usuario_id,acao,dados) values(p_op,j.usuario_id,'vm-aplicado',jsonb_build_object('contagens',j.contagens));
 insert into cd_eventos(operacao_id,ator,acao,detalhes) values(p_op,j.usuario_id,'concluir-abastecimento',jsonb_build_object('origem','App Abastecimento','contagens',j.contagens));
end $$;
create function public.cd_abastecimento_encerrar_local(p_user uuid,p_local uuid) returns boolean
language plpgsql security definer set search_path=public as $$
declare vm text;
begin
 if not cd_abastecimento_autorizado(p_user,p_local) then raise exception 'Loja fora da sua rota de hoje';end if;
 select vm_location_id::text into vm from cd_locais where id=p_local;
 if exists(select 1 from cd_operacoes where local_id=vm and not teste and data_rota<=(now() at time zone 'America/Manaus')::date and etapa in ('estoque_pronto','coletado','transito','entregue','conferindo')) then return false;end if;
 if not exists(select 1 from cd_abastecimento_vm j join cd_operacoes o on o.id=j.operacao_id where o.local_id=vm and j.estado='confirmado' and (j.atualizado_em at time zone 'America/Manaus')::date=(now() at time zone 'America/Manaus')::date) then return false;end if;
 update cd_route_stops s set status='concluida',hora_checkout=now(),updated_at=now() from cd_weekly_routes w where w.id=s.route_id and w.tipo='repositor' and w.responsavel_id=p_user and s.store_id=p_local and s.tipo_servico='abastecimento' and w.semana_inicio=date_trunc('week',now() at time zone 'America/Manaus')::date and s.dia_semana=extract(dow from now() at time zone 'America/Manaus');
 return true;
end $$;
revoke all on function cd_abastecimento_encerrar_local(uuid,uuid) from public,anon,authenticated;
grant execute on function cd_abastecimento_encerrar_local(uuid,uuid) to service_role;

create or replace function public.cd_vm_bloquear_operacao() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if current_setting('youmart.abastecimento_op',true)=old.id::text and new.etapa='abastecido' and exists(select 1 from cd_abastecimento_vm where operacao_id=old.id and estado='confirmado') then return new;end if;
 if old.etapa<>'abastecido' and (new.dados,new.etapa,new.rota_local_sessao,new.liberada,new.responsavel) is distinct from (old.dados,old.etapa,old.rota_local_sessao,old.liberada,old.responsavel)
 and exists(select 1 from cd_vm_estados where operacao_id=old.id and status in ('applied','cancelled','missing')) then raise exception 'Picklist aplicada ou indisponível no VM. Operação local preservada para consulta';end if;
 return new;
end $$;
revoke all on function cd_abastecimento_autorizado(uuid,uuid),cd_abastecimento_manifesto(uuid),cd_abastecimento_conferir(uuid,uuid,text,jsonb,boolean,integer),cd_abastecimento_preparar(uuid,uuid),cd_abastecimento_enviar(uuid,uuid,text),cd_abastecimento_confirmar(uuid,text) from public,anon,authenticated;
grant execute on function cd_abastecimento_autorizado(uuid,uuid),cd_abastecimento_manifesto(uuid),cd_abastecimento_conferir(uuid,uuid,text,jsonb,boolean,integer),cd_abastecimento_preparar(uuid,uuid),cd_abastecimento_enviar(uuid,uuid,text),cd_abastecimento_confirmar(uuid,text) to service_role;
