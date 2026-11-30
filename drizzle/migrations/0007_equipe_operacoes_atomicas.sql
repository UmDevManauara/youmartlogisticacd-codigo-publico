CREATE OR REPLACE FUNCTION public.equipe_criar_perfil(p_user_id uuid, p_nome text, p_email text, p_perfil text, p_gestor uuid, p_gestor_email text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO equipe_operacao_cd (user_id, nome, email, perfil, criado_por, criado_por_email, atualizado_por, atualizado_por_email)
  VALUES (p_user_id, p_nome, p_email, p_perfil, p_gestor, p_gestor_email, p_gestor, p_gestor_email);
  INSERT INTO equipe_operacao_cd_eventos (user_id, acao, gestor_id, gestor_email, detalhes)
  VALUES (p_user_id, 'criado', p_gestor, p_gestor_email, jsonb_build_object('perfil', p_perfil));
END $$;

CREATE OR REPLACE FUNCTION public.equipe_editar_perfil(p_user_id uuid, p_nome text, p_perfil text, p_gestor uuid, p_gestor_email text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old equipe_operacao_cd;
BEGIN
  SELECT * INTO v_old FROM equipe_operacao_cd WHERE user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'membro_inexistente'; END IF;
  UPDATE equipe_operacao_cd SET nome = p_nome, perfil = p_perfil, atualizado_por = p_gestor, atualizado_por_email = p_gestor_email, atualizado_em = now() WHERE user_id = p_user_id;
  INSERT INTO equipe_operacao_cd_eventos (user_id, acao, gestor_id, gestor_email, detalhes)
  VALUES (p_user_id, 'editado', p_gestor, p_gestor_email, jsonb_build_object('de', jsonb_build_object('nome', v_old.nome, 'perfil', v_old.perfil), 'para', jsonb_build_object('nome', p_nome, 'perfil', p_perfil)));
END $$;

CREATE OR REPLACE FUNCTION public.equipe_definir_ativo(p_user_id uuid, p_ativo boolean, p_gestor uuid, p_gestor_email text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE equipe_operacao_cd SET ativo = p_ativo, desativado_em = CASE WHEN p_ativo THEN NULL ELSE now() END, atualizado_por = p_gestor, atualizado_por_email = p_gestor_email, atualizado_em = now() WHERE user_id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'membro_inexistente'; END IF;
  INSERT INTO equipe_operacao_cd_eventos (user_id, acao, gestor_id, gestor_email)
  VALUES (p_user_id, CASE WHEN p_ativo THEN 'ativado' ELSE 'desativado' END, p_gestor, p_gestor_email);
END $$;

CREATE OR REPLACE FUNCTION public.equipe_registrar_evento(p_user_id uuid, p_acao text, p_gestor uuid, p_gestor_email text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO equipe_operacao_cd_eventos (user_id, acao, gestor_id, gestor_email) VALUES (p_user_id, p_acao, p_gestor, p_gestor_email);
END $$;

REVOKE ALL ON FUNCTION public.equipe_criar_perfil(uuid,text,text,text,uuid,text) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.equipe_editar_perfil(uuid,text,text,uuid,text) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.equipe_definir_ativo(uuid,boolean,uuid,text) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.equipe_registrar_evento(uuid,text,uuid,text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.equipe_criar_perfil(uuid,text,text,text,uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.equipe_editar_perfil(uuid,text,text,uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.equipe_definir_ativo(uuid,boolean,uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.equipe_registrar_evento(uuid,text,uuid,text) TO service_role;