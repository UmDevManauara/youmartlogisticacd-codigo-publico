create table cd_abastecimento_extras(
 operacao_id uuid not null references cd_operacoes(id),codigo text not null,produto_id bigint not null,nome text not null,barcode text not null,
 usuario_id uuid not null,quantidade integer,aceito boolean not null default false,aplicado_em timestamptz,criado_em timestamptz not null default now(),
 primary key(operacao_id,codigo,produto_id)
);
create table cd_abastecimento_validacoes(
 id uuid primary key,operacao_id uuid not null references cd_operacoes(id),codigo text not null,linha_id text not null,
 usuario_id uuid not null,barcode text not null,manifesto jsonb not null,quantidade_tentada integer,
 criado_em timestamptz not null default now()
);
create table cd_abastecimento_itens(
 operacao_id uuid not null references cd_operacoes(id),codigo text not null,linha_id text not null,
 quantidade integer not null,usuario_id uuid not null,confirmado_em timestamptz not null default now(),primary key(operacao_id,codigo,linha_id)
);
alter table cd_abastecimento_extras enable row level security;
alter table cd_abastecimento_validacoes enable row level security;
alter table cd_abastecimento_itens enable row level security;
revoke all on cd_abastecimento_extras,cd_abastecimento_validacoes,cd_abastecimento_itens from public,anon,authenticated;
grant all on cd_abastecimento_extras,cd_abastecimento_validacoes,cd_abastecimento_itens to service_role;

create function cd_abastecimento_validar_produto(p_id uuid,p_user uuid,p_op uuid,p_codigo text,p_produto bigint,p_nome text,p_barcode text,p_adicionar boolean)
returns jsonb language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;b jsonb;l uuid;line text;v cd_abastecimento_validacoes;
begin
 select * into o from cd_operacoes where id=p_op for update;
 select id into l from cd_locais where vm_location_id::text=o.local_id;
 if not cd_abastecimento_autorizado(p_user,l) then raise exception 'Loja fora da sua rota';end if;
 if o.etapa='abastecido' or exists(select 1 from cd_abastecimento_vm where operacao_id=p_op and estado in ('preparado','enviando','incerto','confirmado')) then raise exception 'Conferência encerrada ou em finalização';end if;
 select value into b from jsonb_array_elements(cd_abastecimento_manifesto(p_op)) where value->>'code'=p_codigo;
 if b is null or not exists(select 1 from cd_abastecimento_recebimentos where operacao_id=p_op and codigo=p_codigo and manifesto=b) then raise exception 'Valide a etiqueta desta caixa na loja primeiro';end if;
 select p->>'id' into line from jsonb_array_elements(o.dados->'products') p where (p->>'vmProductId')::bigint=p_produto and b->'items' ? (p->>'id') limit 1;
 if line is null then
  line:='extra:'||p_produto;
  if not exists(select 1 from cd_abastecimento_extras where operacao_id=p_op and codigo=p_codigo and produto_id=p_produto) and not p_adicionar then return jsonb_build_object('needsAddition',true);end if;
  if p_adicionar then
   insert into cd_abastecimento_extras(operacao_id,codigo,produto_id,nome,barcode,usuario_id)values(p_op,p_codigo,p_produto,p_nome,p_barcode,p_user) on conflict do nothing;
  end if;
 end if;
 select * into v from cd_abastecimento_validacoes where id=p_id;
 if found then
  if (v.operacao_id,v.codigo,v.linha_id,v.usuario_id,v.barcode) is distinct from (p_op,p_codigo,line,p_user,p_barcode) then raise exception 'Validação de outro produto';end if;
 else insert into cd_abastecimento_validacoes(id,operacao_id,codigo,linha_id,usuario_id,barcode,manifesto) values(p_id,p_op,p_codigo,line,p_user,p_barcode,b);end if;
 return jsonb_build_object('ticket',p_id,'lineId',line,'extra',line like 'extra:%');
end $$;

create function cd_abastecimento_contar_produto(p_user uuid,p_ticket uuid,p_quantidade integer,p_aceitar boolean)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v cd_abastecimento_validacoes;o cd_operacoes;l uuid;b jsonb;expected integer;diff boolean;
begin
 select operacao_id into v.operacao_id from cd_abastecimento_validacoes where id=p_ticket;
 select * into o from cd_operacoes where id=v.operacao_id for update;
 select * into v from cd_abastecimento_validacoes where id=p_ticket for update;
 if not found then raise exception 'Leia o produto novamente';end if;
 select id into l from cd_locais where vm_location_id::text=o.local_id;
 if v.usuario_id is distinct from p_user or not cd_abastecimento_autorizado(p_user,l) or v.criado_em<now()-interval '30 minutes' then raise exception 'Leia o código do produto novamente';end if;
 if o.etapa='abastecido' or exists(select 1 from cd_abastecimento_vm where operacao_id=o.id and estado in ('preparado','enviando','incerto','confirmado')) then raise exception 'Conferência encerrada ou em finalização';end if;
 select value into b from jsonb_array_elements(cd_abastecimento_manifesto(o.id)) where value->>'code'=v.codigo;
 if b is distinct from v.manifesto then raise exception 'A caixa foi alterada. Leia novamente';end if;
 if p_quantidade is null or p_quantidade<0 or p_quantidade>1000000 then raise exception 'Quantidade inválida';end if;
 if v.quantidade_tentada is not null and v.quantidade_tentada<>p_quantidade then raise exception 'Para recontar, leia o produto novamente';end if;
 expected:=case when v.linha_id like 'extra:%' then 0 else (b->'items'->>v.linha_id)::integer end;
 if expected is null then raise exception 'Produto fora desta caixa';end if;
 diff:=expected<>p_quantidade;
 if v.quantidade_tentada is null then
  update cd_abastecimento_validacoes set quantidade_tentada=p_quantidade where id=p_ticket;
  insert into cd_abastecimento_eventos(operacao_id,usuario_id,acao,dados) values(o.id,p_user,'contar-produto',jsonb_build_object('codigo',v.codigo,'linha',v.linha_id,'conferido',p_quantidade,'divergente',diff,'ticket',p_ticket));
 end if;
 if diff and not p_aceitar then return jsonb_build_object('saved',false,'mismatch',true);end if;
 insert into cd_abastecimento_itens values(o.id,v.codigo,v.linha_id,p_quantidade,p_user,now()) on conflict(operacao_id,codigo,linha_id) do update set quantidade=excluded.quantidade,usuario_id=p_user,confirmado_em=now();
 if v.linha_id like 'extra:%' then
  update cd_abastecimento_extras set quantidade=p_quantidade,aceito=true where operacao_id=o.id and codigo=v.codigo and produto_id=substring(v.linha_id from 7)::bigint;
  if diff then insert into cd_ocorrencias(id,operacao_id,tipo,caixa,motivo,registrado_por,dados)values(p_ticket,o.id,'divergencia',v.codigo,'Produto extra encontrado na conferência',p_user,jsonb_build_object('origem','App Abastecimento','produto_id',substring(v.linha_id from 7),'quantity',p_quantidade,'product',(select nome from cd_abastecimento_extras where operacao_id=o.id and codigo=v.codigo and produto_id=substring(v.linha_id from 7)::bigint))) on conflict do nothing;end if;
 end if;
 return jsonb_build_object('saved',true,'mismatch',diff);
end $$;

create function cd_abastecimento_fechar_caixa(p_user uuid,p_op uuid,p_codigo text,p_revisao integer)
returns jsonb language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;b jsonb;k text;counts jsonb:='{}';r cd_abastecimento_itens;result jsonb;
begin
 select * into o from cd_operacoes where id=p_op for update;
 select value into b from jsonb_array_elements(cd_abastecimento_manifesto(p_op)) where value->>'code'=p_codigo;
 if b is null then raise exception 'Caixa indisponível';end if;
 for k in select jsonb_object_keys(b->'items') loop
  select * into r from cd_abastecimento_itens where operacao_id=p_op and codigo=p_codigo and linha_id=k;
  if not found then raise exception 'Leia e confira todos os produtos desta caixa';end if;
  counts:=jsonb_set(counts,array[k],to_jsonb(r.quantidade));
 end loop;
 if exists(select 1 from cd_abastecimento_extras where operacao_id=p_op and codigo=p_codigo and not aceito) then raise exception 'Confira os produtos extras antes de fechar a caixa';end if;
 result:=cd_abastecimento_conferir(p_user,p_op,p_codigo,counts,true,p_revisao);
 return jsonb_build_object('saved',result->'saved','mismatch',coalesce(result->'differences','{}')<>'{}'::jsonb);
end $$;
revoke all on function cd_abastecimento_validar_produto(uuid,uuid,uuid,text,bigint,text,text,boolean),cd_abastecimento_contar_produto(uuid,uuid,integer,boolean),cd_abastecimento_fechar_caixa(uuid,uuid,text,integer) from public,anon,authenticated;
grant execute on function cd_abastecimento_validar_produto(uuid,uuid,uuid,text,bigint,text,text,boolean),cd_abastecimento_contar_produto(uuid,uuid,integer,boolean),cd_abastecimento_fechar_caixa(uuid,uuid,text,integer) to service_role;

-- Retain the original local stock adapter and add unexpected units only once.
alter function cd_simulacao_abastecer(uuid,uuid,text) rename to cd_simulacao_abastecer_sem_extras;
revoke all on function cd_simulacao_abastecer_sem_extras(uuid,uuid,text) from public,anon,authenticated;
create function cd_simulacao_abastecer(p_op uuid,p_user uuid,p_nome text) returns void language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;e cd_abastecimento_extras;
begin
 select * into o from cd_operacoes where id=p_op for update;
 if not o.simulacao then raise exception 'Pedido não é simulado';end if;
 if exists(select 1 from cd_abastecimento_extras where operacao_id=p_op and not aceito) then raise exception 'Confira os produtos extras';end if;
 perform cd_simulacao_abastecer_sem_extras(p_op,p_user,p_nome);
 for e in select * from cd_abastecimento_extras where operacao_id=p_op and aplicado_em is null loop
  insert into cd_simulacao_estoque(local_id,produto_id,quantidade)values(o.local_id,e.produto_id,e.quantidade) on conflict(local_id,produto_id)do update set quantidade=cd_simulacao_estoque.quantidade+excluded.quantidade,atualizado_em=now();
  update cd_abastecimento_extras set aplicado_em=now() where operacao_id=p_op and codigo=e.codigo and produto_id=e.produto_id;
 end loop;
end $$;
revoke all on function cd_simulacao_abastecer(uuid,uuid,text) from public,anon,authenticated;
grant execute on function cd_simulacao_abastecer(uuid,uuid,text) to service_role;

-- Never finalize against an older whole-box check after a new product count.
do $$ declare f text;begin
 select pg_get_functiondef('cd_abastecimento_preparar(uuid,uuid)'::regprocedure) into f;
 if position('m:=cd_abastecimento_manifesto(p_op);' in f)=0 then raise exception 'Preparation function changed; review migration';end if;
 f:=replace(f,'m:=cd_abastecimento_manifesto(p_op);',$new$if exists(select 1 from cd_abastecimento_itens i left join cd_abastecimento_caixas box_check on box_check.operacao_id=i.operacao_id and box_check.codigo=i.codigo where i.operacao_id=p_op and (box_check.operacao_id is null or i.confirmado_em>box_check.confirmado_em)) then raise exception 'Conclua a conferência atualizada das caixas';end if;
 if exists(select 1 from cd_abastecimento_extras where operacao_id=p_op and not aceito) then raise exception 'Confira os produtos extras';end if;
 m:=cd_abastecimento_manifesto(p_op);$new$);
 execute f;
end $$;
