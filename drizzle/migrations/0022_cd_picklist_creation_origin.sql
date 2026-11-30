-- Server-side provenance of orders actually created by this application.
create table if not exists public.cd_picklist_criadores (
 vm_id bigint primary key check(vm_id>0),
 request_id uuid not null unique,
 ator uuid not null,
 nome text not null,
 criado_em timestamptz not null default now()
);
alter table public.cd_picklist_criadores enable row level security;
revoke all on public.cd_picklist_criadores from public,anon,authenticated;
grant all on public.cd_picklist_criadores to service_role;
