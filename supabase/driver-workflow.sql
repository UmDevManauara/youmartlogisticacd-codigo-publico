-- Driver evidence belongs to Logistica; IDs for drivers/stops belong to Geral.
create table if not exists public.cd_motorista_cargas (
  operacao_id uuid primary key references public.cd_operacoes(id),
  motorista_id uuid not null,
  usuario_id uuid not null,
  parada_id uuid not null,
  rota_id uuid not null,
  data_rota date not null,
  previstas text[] not null,
  coletadas text[] not null default '{}',
  entregues text[] not null default '{}',
  saiu_em timestamptz,
  chegou_em timestamptz,
  entregue_em timestamptz,
  pendencia text,
  gps jsonb,
  geral_pendente boolean not null default false,
  atualizado_em timestamptz not null default now()
);
create table if not exists public.cd_motorista_eventos (
  id uuid primary key,
  operacao_id uuid not null references public.cd_motorista_cargas(operacao_id),
  ator uuid not null,
  acao text not null,
  payload jsonb not null,
  ocorrido_em timestamptz not null,
  criado_em timestamptz not null default now()
);
alter table public.cd_motorista_cargas enable row level security;
alter table public.cd_motorista_eventos enable row level security;
revoke all on public.cd_motorista_cargas, public.cd_motorista_eventos from anon, authenticated;
grant all on public.cd_motorista_cargas, public.cd_motorista_eventos to service_role;

create or replace function public.cd_motorista_registrar(
 p_op uuid, p_event uuid, p_actor uuid, p_driver uuid, p_stop uuid, p_route uuid,
 p_date date, p_action text, p_code text, p_at timestamptz, p_details jsonb
) returns jsonb language plpgsql security definer set search_path=public as $$
declare o cd_operacoes; c cd_motorista_cargas; e cd_motorista_eventos;
 payload jsonb; expected text[]; next_stage text; scope_id uuid;
begin
 select coalesce(rota_local_sessao,teste_sessao) into scope_id from cd_operacoes where id=p_op;
 if scope_id is not null then perform 1 from cd_motorista_testes where id=scope_id for update; end if;
 select * into o from cd_operacoes where id=p_op for update;
 if not found then raise exception 'Carga não encontrada'; end if;
 if coalesce(o.rota_local_sessao,o.teste_sessao) is distinct from scope_id then raise exception 'A rota foi alterada. Atualize antes de continuar'; end if;
 payload:=jsonb_build_object('op',p_op,'driver',p_driver,'stop',p_stop,'route',p_route,'date',p_date,'action',p_action,'code',p_code,'at',p_at,'details',p_details);
 select * into e from cd_motorista_eventos where id=p_event;
 if found then
   if e.ator<>p_actor or e.payload<>payload then raise exception 'Identificador de evento já utilizado'; end if;
   return (select to_jsonb(x) from cd_motorista_cargas x where operacao_id=p_op);
 end if;
 if p_at>now()+interval '2 minutes' or p_at<now()-interval '14 days' then raise exception 'Horário do registro inválido'; end if;
 if o.rota_local_sessao is not null then
   if not exists(select 1 from cd_motorista_testes s where s.id=o.rota_local_sessao and s.ativo and s.rota->>'date'=p_date::text and s.rota#>>'{driver,id}'=p_driver::text and s.rota#>>'{stops,0,id}'=p_stop::text) then raise exception 'Carga de outra rota local'; end if;
 elsif o.data_rota<>p_date then raise exception 'Caixa de outra data'; end if;
 if o.etapa not in ('estoque_pronto','coletado','transito','entregue') then raise exception 'Aguarde a separação ficar pronta'; end if;
 select coalesce(array_agg(b->>'code' order by b->>'code'),'{}') into expected
 from jsonb_array_elements(coalesce(o.dados->'boxes','[]')) b where b->>'status'='closed';
 if cardinality(expected)=0 then raise exception 'Carga sem caixas etiquetadas; gestão precisa revisar os volumes'; end if;
 if exists(select 1 from jsonb_array_elements(coalesce(o.dados->'packs','[]')) p where coalesce((p->>'quantity')::numeric,0)>0) then
   raise exception 'Carga contém packs sem etiqueta de caixa; gestão precisa acondicionar e etiquetar os volumes antes do PWA';
 end if;
 select * into c from cd_motorista_cargas where operacao_id=p_op for update;
 if not found then
   if p_action<>'load' or o.etapa not in ('estoque_pronto','coletado') then raise exception 'Registre a primeira caixa no CD'; end if;
   insert into cd_motorista_cargas(operacao_id,motorista_id,usuario_id,parada_id,rota_id,data_rota,previstas,teste_sessao)
   values(p_op,p_driver,p_actor,p_stop,p_route,p_date,expected,coalesce(o.rota_local_sessao,o.teste_sessao)) returning * into c;
 end if;
 if c.motorista_id<>p_driver or c.usuario_id<>p_actor or c.parada_id<>p_stop or c.rota_id<>p_route then
   raise exception 'Carga vinculada a outro caminhão ou parada; solicite transferência à gestão';
 end if;
 if c.previstas<>expected then raise exception 'Etiquetas alteradas após iniciar a coleta; gestão precisa revisar'; end if;
 if c.entregue_em is not null then raise exception 'Entrega já concluída'; end if;
 next_stage:=o.etapa;
 if p_action='load' then
   if c.saiu_em is not null then raise exception 'Coleta encerrada'; end if;
   if not(p_code=any(c.previstas)) then raise exception 'CAIXA NÃO É DESTE CAMINHÃO'; end if;
   if not(p_code=any(c.coletadas)) then c.coletadas:=array_append(c.coletadas,p_code); end if;
   next_stage:='coletado';
 elsif p_action='depart' then
   if cardinality(c.coletadas)=0 then raise exception 'Nenhuma caixa coletada'; end if;
   if c.saiu_em is not null then raise exception 'Trajeto já iniciado'; end if;
   if cardinality(c.coletadas)<>cardinality(c.previstas) and length(trim(coalesce(p_details->>'reason','')))<5 then raise exception 'Informe o motivo das caixas faltantes'; end if;
   c.pendencia:=nullif(p_details->>'reason',''); c.saiu_em:=p_at; next_stage:='transito';
 elsif p_action='arrival' then
   if c.saiu_em is null or p_at<c.saiu_em then raise exception 'Inicie o trajeto antes da chegada'; end if;
   c.chegou_em:=coalesce(c.chegou_em,p_at); c.geral_pendente:=true;
 elsif p_action='unload' then
   if c.chegou_em is null then raise exception 'Registre a chegada na loja'; end if;
   if not(p_code=any(c.coletadas)) then raise exception 'Caixa não foi coletada neste caminhão'; end if;
   if not(p_code=any(c.entregues)) then c.entregues:=array_append(c.entregues,p_code); end if;
 elsif p_action='deliver' then
   if c.chegou_em is null or p_at<c.chegou_em then raise exception 'Registre a chegada antes da entrega'; end if;
   if cardinality(c.entregues)<>cardinality(c.coletadas) then raise exception 'Leia todas as caixas descarregadas'; end if;
   c.gps:=p_details;
   if cardinality(c.entregues)<>cardinality(c.previstas) then
     c.pendencia:=coalesce(c.pendencia,'Entrega parcial: caixas faltantes no CD');
   end if;
   -- A saída parcial já foi autorizada; finaliza o que de fato foi transportado.
   c.entregue_em:=p_at; c.geral_pendente:=true; next_stage:='entregue';
 else raise exception 'Ação inválida'; end if;
 update cd_motorista_cargas set coletadas=c.coletadas,entregues=c.entregues,saiu_em=c.saiu_em,chegou_em=c.chegou_em,
   entregue_em=c.entregue_em,pendencia=c.pendencia,gps=c.gps,geral_pendente=c.geral_pendente,atualizado_em=now()
 where operacao_id=p_op returning * into c;
 update cd_operacoes set etapa=next_stage,revisao=revisao+1,atualizado_em=now() where id=p_op;
 insert into cd_motorista_eventos(id,operacao_id,ator,acao,payload,ocorrido_em) values(p_event,p_op,p_actor,p_action,payload,p_at);
 insert into cd_eventos(operacao_id,ator,acao,detalhes) values(p_op,p_actor,'motorista-'||p_action,jsonb_build_object('comando',p_event,'caixa',p_code,'pendencia',c.pendencia,'gps',c.gps,'motivo',coalesce(p_details->>'reason',c.pendencia)));
 return to_jsonb(c);
end $$;
revoke all on function public.cd_motorista_registrar(uuid,uuid,uuid,uuid,uuid,uuid,date,text,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.cd_motorista_registrar(uuid,uuid,uuid,uuid,uuid,uuid,date,text,text,timestamptz,jsonb) to service_role;
