-- Corrige qualquer texto com acento gravado com a codificacao quebrada (ex.: "conferÃªncia").
-- ASCII de proposito: so usa chr()/decode(), para nao ser corrompido pelo canal que gerou o problema.
-- Cobre letras minusculas acentuadas (segundo byte A0-BF) e o ponto medio.
create function pg_temp.cd_fix_mojibake(t text) returns text language plpgsql as $$
declare m text; r text := t;
begin
  if t is null then return null; end if;
  for m in
    select distinct (regexp_matches(t, '(' || chr(195) || '[' || chr(160) || '-' || chr(191) || ']|' || chr(194) || '[' || chr(160) || '-' || chr(191) || '])', 'g'))[1]
  loop
    r := replace(r, m, convert_from(decode(to_hex(ascii(substr(m, 1, 1))) || to_hex(ascii(substr(m, 2, 1))), 'hex'), 'UTF8'));
  end loop;
  return r;
end $$;

do $$
declare
  f record;
  def text;
  fixed text;
begin
  -- Funcoes (triggers incluidos) cujo corpo tem texto quebrado.
  for f in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
  loop
    def := pg_get_functiondef(f.oid);
    fixed := pg_temp.cd_fix_mojibake(def);
    if fixed <> def then execute fixed; end if;
  end loop;
  -- Textos ja gravados.
  update public.cd_ocorrencias
    set motivo = pg_temp.cd_fix_mojibake(motivo)
    where motivo <> pg_temp.cd_fix_mojibake(motivo);
  update public.cd_erros_operacionais
    set motivo = pg_temp.cd_fix_mojibake(motivo)
    where motivo <> pg_temp.cd_fix_mojibake(motivo);
end $$;
