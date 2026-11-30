-- Additive operational storage. VM credentials are encrypted by Supabase Vault.
CREATE TABLE public.cd_dispositivos (
 id uuid PRIMARY KEY, nome text NOT NULL CHECK(length(nome) BETWEEN 2 AND 100),
 secret_id uuid NOT NULL, ativado_por uuid NOT NULL, criado_em timestamptz NOT NULL DEFAULT now(), ativo boolean NOT NULL DEFAULT true
);
CREATE TABLE public.cd_operacoes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), vm_id bigint NOT NULL UNIQUE,
 local_id text NOT NULL, local_nome text NOT NULL, data_rota date NOT NULL, rota text NOT NULL DEFAULT '',
 liberada boolean NOT NULL DEFAULT false, responsavel uuid, aparelho uuid, posse_ate timestamptz,
 etapa text NOT NULL DEFAULT 'separacao' CHECK(etapa IN('separacao','estoque_pronto','coletado')),
 revisao integer NOT NULL DEFAULT 0, dados jsonb NOT NULL, original jsonb NOT NULL,
 sync jsonb NOT NULL DEFAULT '{"status":"pending","lines":{}}',
 sync_lock uuid, sync_ate timestamptz, criado_por uuid NOT NULL,
 criado_em timestamptz NOT NULL DEFAULT now(), atualizado_em timestamptz NOT NULL DEFAULT now(), pronto_em timestamptz
);
CREATE TABLE public.cd_series (local_id text PRIMARY KEY, sigla text NOT NULL UNIQUE, ultimo integer NOT NULL DEFAULT 0 CHECK(ultimo BETWEEN 0 AND 999999));
CREATE TABLE public.cd_produto_envio (produto_id bigint PRIMARY KEY, via text NOT NULL CHECK(via IN('box','pack')), unidades integer NOT NULL CHECK(unidades BETWEEN 1 AND 10000), atualizado_por uuid NOT NULL, atualizado_em timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.cd_comandos (
 id uuid PRIMARY KEY, operacao_id uuid NOT NULL REFERENCES public.cd_operacoes(id), ator uuid NOT NULL,
 hash text NOT NULL, revisao integer NOT NULL, criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.cd_eventos (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, operacao_id uuid NOT NULL REFERENCES public.cd_operacoes(id),
 ator uuid, acao text NOT NULL, detalhes jsonb NOT NULL DEFAULT '{}', criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.cd_operacoes(data_rota, liberada, etapa);
CREATE INDEX ON public.cd_eventos(operacao_id, criado_em DESC);
ALTER TABLE public.cd_dispositivos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cd_operacoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cd_series ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cd_produto_envio ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cd_comandos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cd_eventos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cd_dispositivos,public.cd_operacoes,public.cd_series,public.cd_comandos,public.cd_eventos FROM anon,authenticated;
REVOKE ALL ON public.cd_produto_envio FROM anon,authenticated;
GRANT ALL ON public.cd_produto_envio TO service_role;
GRANT ALL ON public.cd_dispositivos,public.cd_operacoes,public.cd_series,public.cd_comandos,public.cd_eventos TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.cd_eventos_id_seq TO service_role;

CREATE FUNCTION public.cd_ativar_aparelho(p_id uuid,p_nome text,p_token text,p_ator uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s uuid;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM equipe_operacao_cd WHERE user_id=p_ator AND ativo AND perfil IN('separador','repositor')) THEN RAISE EXCEPTION 'acesso_negado'; END IF;
 SELECT secret_id INTO s FROM cd_dispositivos WHERE id=p_id FOR UPDATE;
 IF s IS NULL THEN
  s := vault.create_secret(p_token,'cd-device-'||p_id::text,'VMstock activation',NULL);
  INSERT INTO cd_dispositivos(id,nome,secret_id,ativado_por) VALUES(p_id,p_nome,s,p_ator);
 ELSE
  PERFORM vault.update_secret(s,p_token,NULL,NULL,NULL);
  UPDATE cd_dispositivos SET nome=p_nome,ativo=true,ativado_por=p_ator WHERE id=p_id;
 END IF;
END $$;
CREATE FUNCTION public.cd_token_aparelho(p_id uuid) RETURNS text
LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
 SELECT v.decrypted_secret FROM cd_dispositivos d JOIN vault.decrypted_secrets v ON v.id=d.secret_id WHERE d.id=p_id AND d.ativo
$$;

-- Only trusted server code can submit state. Version + command receipt are atomic.
CREATE FUNCTION public.cd_gravar(p_op uuid,p_cmd uuid,p_hash text,p_revisao integer,p_ator uuid,p_aparelho uuid,p_gestor boolean,p_acao text,p_dados jsonb,p_liberada boolean DEFAULT NULL,p_responsavel uuid DEFAULT NULL,p_motivo text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o cd_operacoes; c cd_comandos; sig text; n integer; bx jsonb; i integer; candidate text; suffix integer:=0; pref jsonb;
BEGIN
 SELECT * INTO o FROM cd_operacoes WHERE id=p_op FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'operacao_inexistente'; END IF;
 SELECT * INTO c FROM cd_comandos WHERE id=p_cmd;
 IF FOUND THEN
  IF c.operacao_id<>p_op OR c.ator<>p_ator OR c.hash<>p_hash THEN RAISE EXCEPTION 'comando_invalido'; END IF;
  RETURN to_jsonb(o);
 END IF;
 IF o.revisao<>p_revisao THEN RAISE EXCEPTION 'revisao_alterada'; END IF;
 IF o.etapa='coletado' THEN RAISE EXCEPTION 'coletado_bloqueado'; END IF;
 IF o.sync_ate>now() THEN RAISE EXCEPTION 'sincronizacao_em_andamento'; END IF;
 IF NOT p_gestor THEN
  IF NOT EXISTS(SELECT 1 FROM equipe_operacao_cd WHERE user_id=p_ator AND ativo AND perfil IN('separador','repositor')) THEN RAISE EXCEPTION 'acesso_negado'; END IF;
  IF NOT o.liberada THEN RAISE EXCEPTION 'demanda_nao_liberada'; END IF;
  IF p_acao='start' THEN
   PERFORM pg_advisory_xact_lock(hashtextextended('cd_local:'||o.local_id,0));
   IF EXISTS(SELECT 1 FROM cd_operacoes other WHERE other.id<>o.id AND other.local_id=o.local_id AND other.etapa='separacao' AND other.dados->>'status'<>'separated' AND other.responsavel IS NOT NULL AND (other.responsavel<>p_ator OR other.aparelho IS DISTINCT FROM p_aparelho)) THEN RAISE EXCEPTION 'local_em_separacao'; END IF;
   IF o.responsavel IS NOT NULL AND (o.responsavel<>p_ator OR o.aparelho<>p_aparelho) THEN RAISE EXCEPTION 'demanda_assumida'; END IF;
  ELSIF o.responsavel IS DISTINCT FROM p_ator OR o.aparelho IS DISTINCT FROM p_aparelho OR o.posse_ate<now() OR o.posse_ate IS NULL THEN RAISE EXCEPTION 'posse_expirada';
  END IF;
 END IF;
 IF p_acao='open-box' THEN
  -- Serialize series creation as well as allocation across distinct demands.
  PERFORM pg_advisory_xact_lock(hashtextextended('cd_series',0));
  SELECT sigla INTO sig FROM cd_series WHERE local_id=o.local_id;
  IF sig IS NULL THEN
   candidate := regexp_replace(translate(upper(o.local_nome),'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','AAAAAEEEEIIIIOOOOOUUUUC'),'[^A-Z ]','','g');
   SELECT string_agg(left(w,1),'') INTO sig FROM regexp_split_to_table(candidate,' +') w WHERE w<>'' AND w NOT IN('CONDOMINIO','RESIDENCIAL','DE','DA','DO','DAS','DOS');
   sig := coalesce(nullif(sig,''),'CD'); candidate:=sig;
   WHILE EXISTS(SELECT 1 FROM cd_series WHERE sigla=candidate) LOOP suffix:=suffix+1;candidate:=sig||suffix;END LOOP;
   sig:=candidate; INSERT INTO cd_series(local_id,sigla) VALUES(o.local_id,sig);
  END IF;
  UPDATE cd_series SET ultimo=ultimo+1 WHERE local_id=o.local_id AND ultimo<999999 RETURNING ultimo INTO n;
  IF n IS NULL THEN RAISE EXCEPTION 'serie_esgotada'; END IF;
  i:=jsonb_array_length(p_dados->'boxes')-1; bx:=p_dados->'boxes'->i;
  p_dados:=jsonb_set(p_dados,ARRAY['boxes',i::text,'code'],to_jsonb(sig||'-'||lpad(n::text,6,'0')));
 END IF;
 IF p_gestor AND p_acao='packs' THEN
  FOR pref IN SELECT value FROM jsonb_array_elements(coalesce(p_dados->'_preferences','[]'::jsonb)) LOOP
   INSERT INTO cd_produto_envio(produto_id,via,unidades,atualizado_por) VALUES((pref->>'productId')::bigint,pref->>'via',(pref->>'units')::integer,p_ator)
   ON CONFLICT(produto_id) DO UPDATE SET via=excluded.via,unidades=excluded.unidades,atualizado_por=excluded.atualizado_por,atualizado_em=now();
  END LOOP;
 END IF;
 p_dados:=p_dados-'_preferences';
 UPDATE cd_operacoes SET dados=p_dados,revisao=revisao+1,atualizado_em=now(),
  liberada=coalesce(p_liberada,liberada),
  responsavel=CASE WHEN p_acao='start' THEN p_ator WHEN p_acao='transferir' THEN p_responsavel ELSE responsavel END,
  aparelho=CASE WHEN p_acao='start' THEN p_aparelho WHEN p_acao='transferir' THEN NULL ELSE aparelho END,
  posse_ate=CASE WHEN NOT p_gestor THEN now()+interval '3 minutes' WHEN p_acao='transferir' THEN NULL ELSE posse_ate END,
  etapa=CASE WHEN p_acao='coletar' THEN 'coletado' WHEN p_acao='reabrir' THEN 'separacao' ELSE etapa END,
  sync=CASE WHEN p_acao IN('liberar','coletar','transferir') THEN sync ELSE sync||'{"status":"pending","error":null}' END
 WHERE id=p_op RETURNING * INTO o;
 INSERT INTO cd_comandos(id,operacao_id,ator,hash,revisao) VALUES(p_cmd,p_op,p_ator,p_hash,o.revisao);
 INSERT INTO cd_eventos(operacao_id,ator,acao,detalhes) VALUES(p_op,p_ator,p_acao,jsonb_build_object('revisao',o.revisao,'comando',p_cmd,'motivo',p_motivo));
 RETURN to_jsonb(o);
END $$;

CREATE FUNCTION public.cd_sync_lock(p_op uuid,p_lock uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 UPDATE cd_operacoes SET sync_lock=p_lock,sync_ate=now()+interval '2 minutes' WHERE id=p_op AND (sync_ate IS NULL OR sync_ate<now()) AND etapa<>'coletado';
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.cd_ativar_aparelho(uuid,text,text,uuid),public.cd_token_aparelho(uuid),public.cd_gravar(uuid,uuid,text,integer,uuid,uuid,boolean,text,jsonb,boolean,uuid,text),public.cd_sync_lock(uuid,uuid) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cd_ativar_aparelho(uuid,text,text,uuid),public.cd_token_aparelho(uuid),public.cd_gravar(uuid,uuid,text,integer,uuid,uuid,boolean,text,jsonb,boolean,uuid,text),public.cd_sync_lock(uuid,uuid) TO service_role;
