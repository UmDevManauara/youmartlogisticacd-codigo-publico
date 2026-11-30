begin;
create table public.cd_abastecimento_limpeza_fotos (
 id uuid primary key,
 local_id uuid not null references public.cd_locais(id),
 usuario_id uuid not null references auth.users(id),
 tarefa text not null check(tarefa in ('chao','lixo','prateleira')),
 operacoes uuid[] not null check(cardinality(operacoes)>0),
 manifesto jsonb not null,
 arquivo text not null unique,
 criado_em timestamptz not null default now()
);
create index cd_abastecimento_limpeza_operacoes on public.cd_abastecimento_limpeza_fotos using gin(operacoes);
alter table public.cd_abastecimento_limpeza_fotos enable row level security;
revoke all on public.cd_abastecimento_limpeza_fotos from public,anon,authenticated;
grant select,insert on public.cd_abastecimento_limpeza_fotos to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('cd-supply-cleaning','cd-supply-cleaning',false,3145728,array['image/jpeg'])
 on conflict(id) do nothing;
commit;
