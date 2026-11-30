alter table cd_abastecimento_vm add column fase text not null default 'aplicacao' check(fase in ('ajuste','aplicacao')),
 add column vm_antes jsonb,add column referencia_vm jsonb,add column ajuste_confirmado_em timestamptz;

create table cd_erros_operacionais(
 id uuid primary key default gen_random_uuid(),operacao_id uuid not null references cd_operacoes(id),codigo text not null,linha_id text not null,
 origem text not null default 'abastecimento_visita' check(origem in ('separacao','abastecimento_visita')),
 vm_id bigint not null,local_id text not null,local_nome text not null,produto_id bigint,produto_nome text not null,
 enviado integer not null,conferido_inicial integer not null,conferido_atual integer not null,
 detectado_por uuid,ultima_contagem_por uuid,separador_id uuid,
 estado text not null default 'pendente' check(estado in ('pendente','em_analise','resolvido')),
 causa text not null default 'nao_apurada' check(causa in ('nao_apurada','separacao','transporte','conferencia','cadastro','falta_estoque','outro')),
 responsavel_id uuid,motivo text,gestor_id uuid,gestor_email text,
 criado_em timestamptz not null default now(),atualizado_em timestamptz not null default now(),
 unique(origem,operacao_id,codigo,linha_id)
);
create table cd_erros_operacionais_eventos(
 id uuid primary key default gen_random_uuid(),erro_id uuid not null references cd_erros_operacionais(id),ator uuid,
 nome_ator text not null,acao text not null,dados jsonb not null,criado_em timestamptz not null default now()
);
create index cd_erros_operacionais_data on cd_erros_operacionais(criado_em desc,id);
alter table cd_erros_operacionais enable row level security;
alter table cd_erros_operacionais_eventos enable row level security;
revoke all on cd_erros_operacionais,cd_erros_operacionais_eventos from public,anon,authenticated;
grant all on cd_erros_operacionais,cd_erros_operacionais_eventos to service_role;

create function cd_registrar_erro_conferencia() returns trigger language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;p record;expected integer;received integer;e cd_erros_operacionais;name text;product jsonb;
begin
 select * into o from cd_operacoes where id=new.operacao_id;
 select nome into name from equipe_operacao_cd where user_id=new.usuario_id;
 for p in select key,value from jsonb_each(new.manifesto->'items') loop
  expected:=(p.value::text)::integer;received:=(new.contagens->>p.key)::integer;
  select * into e from cd_erros_operacionais where origem='abastecimento_visita' and operacao_id=new.operacao_id and codigo=new.codigo and linha_id=p.key for update;
  if received=expected and not found then continue;end if;
  if e.id is not null and e.conferido_atual=received then continue;end if;
  if e.id is null then
   select value into product from jsonb_array_elements(coalesce(o.dados->'products','[]')) where value->>'id'=p.key;
   if product is null then select value into product from jsonb_array_elements(coalesce(o.dados->'packs','[]')) where value->>'lineId'=p.key;end if;
   insert into cd_erros_operacionais(operacao_id,codigo,linha_id,vm_id,local_id,local_nome,produto_id,produto_nome,enviado,conferido_inicial,conferido_atual,detectado_por,ultima_contagem_por,separador_id)
   values(new.operacao_id,new.codigo,p.key,o.vm_id,o.local_id,o.local_nome,coalesce(product->>'vmProductId',product->>'productId')::bigint,coalesce(product->>'name','Produto '||p.key),expected,received,received,new.usuario_id,new.usuario_id,o.responsavel) returning * into e;
  else
   update cd_erros_operacionais set conferido_atual=received,ultima_contagem_por=new.usuario_id,
    estado=case when received<>expected then 'pendente' else estado end,atualizado_em=now() where id=e.id;
  end if;
  insert into cd_erros_operacionais_eventos(erro_id,ator,nome_ator,acao,dados)values(e.id,new.usuario_id,coalesce(name,'Repositor'),case when received=expected then 'corrigido_na_recontagem' else 'diferenca_confirmada' end,jsonb_build_object('enviado',expected,'conferido',received,'revisao',new.revisao));
 end loop;
 return new;
end $$;
create trigger cd_erro_conferencia after insert or update on cd_abastecimento_caixas for each row execute function cd_registrar_erro_conferencia();
revoke all on function cd_registrar_erro_conferencia() from public,anon,authenticated;

create function cd_abastecimento_ajuste_iniciar(p_user uuid,p_op uuid,p_escopo text,p_antes jsonb,p_referencia jsonb) returns boolean
language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;j cd_abastecimento_vm;
begin
 select * into o from cd_operacoes where id=p_op for update;
 select * into j from cd_abastecimento_vm where operacao_id=p_op for update;
 if not found or j.usuario_id<>p_user or j.estado<>'preparado' or j.manifesto<>cd_abastecimento_manifesto(p_op) then return false;end if;
 update cd_abastecimento_vm set fase='ajuste',estado='enviando',vm_antes=p_antes,referencia_vm=p_referencia,escopo=p_escopo,erro=null,atualizado_em=now() where operacao_id=p_op;
 insert into cd_abastecimento_eventos(operacao_id,usuario_id,acao,dados)values(p_op,p_user,'ajuste-vm-iniciado',jsonb_build_object('antes',p_antes,'conferido',j.contagens));
 return true;
end $$;
create function cd_abastecimento_ajuste_confirmar(p_op uuid) returns void
language plpgsql security definer set search_path=public as $$
declare j cd_abastecimento_vm;
begin
 perform 1 from cd_operacoes where id=p_op for update;
 select * into j from cd_abastecimento_vm where operacao_id=p_op for update;
 if not found or j.fase<>'ajuste' or j.estado not in ('enviando','incerto') then raise exception 'Ajuste VM não preparado';end if;
 update cd_abastecimento_vm set fase='aplicacao',estado='preparado',ajuste_confirmado_em=now(),erro=null,atualizado_em=now() where operacao_id=p_op;
 insert into cd_abastecimento_eventos(operacao_id,usuario_id,acao,dados)values(p_op,j.usuario_id,'ajuste-vm-confirmado',jsonb_build_object('contagens',j.contagens));
end $$;
revoke all on function cd_abastecimento_ajuste_iniciar(uuid,uuid,text,jsonb,jsonb),cd_abastecimento_ajuste_confirmar(uuid) from public,anon,authenticated;
grant execute on function cd_abastecimento_ajuste_iniciar(uuid,uuid,text,jsonb,jsonb),cd_abastecimento_ajuste_confirmar(uuid) to service_role;
create or replace function cd_abastecimento_enviar(p_user uuid,p_op uuid,p_escopo text) returns boolean
language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;j cd_abastecimento_vm;ref text[];
begin
 select * into o from cd_operacoes where id=p_op for update;
 select * into j from cd_abastecimento_vm where operacao_id=p_op for update;
 if not found or j.usuario_id<>p_user or j.estado<>'preparado' or j.manifesto<>cd_abastecimento_manifesto(p_op) then return false;end if;
 if p_escopo !~ '^\d+:\d+:\d+$' then raise exception 'Escopo VM inválido';end if;
 ref:=string_to_array(p_escopo,':');
 update cd_abastecimento_vm set estado='enviando',fase='aplicacao',escopo=p_escopo,
 referencia_vm=coalesce(referencia_vm,jsonb_build_object('machine',ref[1]::bigint,'installation',ref[2]::bigint,'category',ref[3]::bigint)),erro=null,atualizado_em=now() where operacao_id=p_op;
 return true;
end $$;

create function cd_erro_operacional_decidir(p_id uuid,p_gestor uuid,p_email text,p_estado text,p_causa text,p_responsavel uuid,p_motivo text) returns void
language plpgsql security definer set search_path=public as $$
declare e cd_erros_operacionais;
begin
 if p_estado not in ('pendente','em_analise','resolvido') or p_causa not in ('nao_apurada','separacao','transporte','conferencia','cadastro','falta_estoque','outro') or length(trim(p_motivo))<5 or length(p_motivo)>2000 then raise exception 'Informe estado, causa e justificativa da análise';end if;
 if p_responsavel is not null and not exists(select 1 from equipe_operacao_cd where user_id=p_responsavel) then raise exception 'Responsável inválido';end if;
 select * into e from cd_erros_operacionais where id=p_id for update;
 if not found then raise exception 'Erro não encontrado';end if;
 update cd_erros_operacionais set estado=p_estado,causa=p_causa,responsavel_id=p_responsavel,motivo=trim(p_motivo),gestor_id=p_gestor,gestor_email=p_email,atualizado_em=now() where id=p_id;
 insert into cd_erros_operacionais_eventos(erro_id,ator,nome_ator,acao,dados)values(p_id,p_gestor,'Gestão','analise_gestor',jsonb_build_object('antes',jsonb_build_object('estado',e.estado,'causa',e.causa,'responsavel',e.responsavel_id),'estado',p_estado,'causa',p_causa,'responsavel',p_responsavel,'motivo',trim(p_motivo)));
end $$;
revoke all on function cd_erro_operacional_decidir(uuid,uuid,text,text,text,uuid,text) from public,anon,authenticated;
grant execute on function cd_erro_operacional_decidir(uuid,uuid,text,text,text,uuid,text) to service_role;

create function cd_erro_separacao_registrar(p_op uuid) returns void
language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;p record;expected integer;counted integer;e cd_erros_operacionais;name text;at timestamptz;
begin
 select * into o from cd_operacoes where id=p_op;
 if not found or o.teste or o.dados->>'status' is distinct from 'separated' or o.sync->>'status' is distinct from 'confirmed' or o.sync->>'vmState' is distinct from 'separated' then return;end if;
 select nome into name from equipe_operacao_cd where user_id=o.responsavel;
 for p in
  select line->>'id' id,line->>'name' name,line->>'vmProductId' product,line->>'requested' requested,o.dados#>>array['entries',line->>'id','quantity'] counted
  from jsonb_array_elements(coalesce(o.dados->'products','[]'))line
  where o.dados->'entries' ? (line->>'id') and coalesce(o.dados#>>array['entries',line->>'id','confirmed'],'true')='true'
  union all
  select line->>'lineId',line->>'name',line->>'productId',line->>'requested',line->>'quantity'
  from jsonb_array_elements(coalesce(o.dados->'packs','[]'))line where line->>'ready'='true'
 loop
  if p.requested is null or p.counted is null then continue;end if;
  expected:=p.requested::integer;counted:=p.counted::integer;
  select * into e from cd_erros_operacionais where origem='separacao' and operacao_id=o.id and codigo='' and linha_id=p.id for update;
  if expected=counted and not found then continue;end if;
  if e.id is not null and e.conferido_atual=counted then continue;end if;
  if e.id is null then
   at:=coalesce(o.pronto_em,o.atualizado_em);
   insert into cd_erros_operacionais(origem,operacao_id,codigo,linha_id,vm_id,local_id,local_nome,produto_id,produto_nome,enviado,conferido_inicial,conferido_atual,detectado_por,ultima_contagem_por,separador_id,criado_em)
   values('separacao',o.id,'',p.id,o.vm_id,o.local_id,o.local_nome,p.product::bigint,coalesce(p.name,p.id),expected,counted,counted,o.responsavel,o.responsavel,o.responsavel,at) returning * into e;
  else
   at:=now();
   update cd_erros_operacionais set conferido_atual=counted,ultima_contagem_por=o.responsavel,estado=case when counted<>expected then 'pendente' else estado end,atualizado_em=now() where id=e.id;
  end if;
  insert into cd_erros_operacionais_eventos(erro_id,ator,nome_ator,acao,dados,criado_em) values(e.id,o.responsavel,coalesce(name,'Separação sem responsável identificado'),case when counted=expected then 'separacao_corrigida' else 'divergencia_separacao' end,jsonb_build_object('solicitado',expected,'separado',counted),at);
 end loop;
end $$;
create function cd_erro_separacao_trigger() returns trigger language plpgsql security definer set search_path=public as $$
begin perform cd_erro_separacao_registrar(new.id);return new;end $$;
create trigger cd_erro_separacao after update of dados,sync,etapa on cd_operacoes for each row execute function cd_erro_separacao_trigger();
revoke all on function cd_erro_separacao_registrar(uuid),cd_erro_separacao_trigger() from public,anon,authenticated;
grant execute on function cd_erro_separacao_registrar(uuid) to service_role;
do $$ declare r record;begin for r in select id from cd_operacoes where not teste and dados->>'status'='separated' loop perform cd_erro_separacao_registrar(r.id);end loop;end $$;

create or replace function public.cd_abastecimento_preparar(p_user uuid,p_op uuid) returns jsonb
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
 insert into cd_abastecimento_vm(operacao_id,usuario_id,estado,contagens,manifesto,erro) values(p_op,p_user,'preparado',totals,m,null)
 on conflict(operacao_id) do update set usuario_id=p_user,estado=excluded.estado,contagens=totals,manifesto=m,erro=excluded.erro,atualizado_em=now() returning * into j;
 insert into cd_abastecimento_eventos(operacao_id,usuario_id,acao,dados) values(p_op,p_user,'finalizar-conferencia',jsonb_build_object('diferencas',diff,'contagens',totals));
 return jsonb_build_object('fresh',true,'job',to_jsonb(j));
end $$;
