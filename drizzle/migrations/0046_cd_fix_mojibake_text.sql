-- Corrige textos gravados com a codificacao quebrada ("DiferenÃ§a" no lugar de "Diferença").
-- Arquivo somente ASCII de proposito: acentos sao montados com chr() para que esta correcao
-- nao seja corrompida pelo mesmo canal que corrompeu o texto original.
do $$
declare
  f record;
  def text;
  fixed text;
  pairs text[][] := array[
    -- [texto quebrado, texto correto]
    ['Diferen' || chr(195) || chr(167) || 'a', 'Diferen' || chr(231) || 'a'],
    ['autoriza' || chr(195) || chr(167) || chr(195) || chr(163) || 'o', 'autoriza' || chr(231) || chr(227) || 'o']
  ];
  i int;
begin
  -- 1) Funcoes (triggers incluidos) que ainda carregam o texto quebrado.
  for f in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
  loop
    def := pg_get_functiondef(f.oid);
    fixed := def;
    for i in 1 .. array_length(pairs, 1) loop
      fixed := replace(fixed, pairs[i][1], pairs[i][2]);
    end loop;
    if fixed <> def then execute fixed; end if;
  end loop;
  -- 2) Ocorrencias ja gravadas com o texto quebrado.
  for i in 1 .. array_length(pairs, 1) loop
    update public.cd_ocorrencias
      set motivo = replace(motivo, pairs[i][1], pairs[i][2])
      where motivo like '%' || pairs[i][1] || '%';
  end loop;
end $$;
