ALTER TABLE public.cd_operacoes DROP CONSTRAINT IF EXISTS cd_operacoes_etapa_check;
ALTER TABLE public.cd_operacoes ADD CONSTRAINT cd_operacoes_etapa_check
  CHECK (etapa IN ('separacao','estoque_pronto','coletado','transito','entregue','conferindo','abastecido'));

CREATE OR REPLACE FUNCTION public.cd_avancar_abastecimento(
  p_op uuid, p_cmd uuid, p_hash text, p_revisao integer, p_ator uuid, p_acao text, p_dados jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o cd_operacoes; c cd_comandos; proxima text;
BEGIN
  SELECT * INTO o FROM cd_operacoes WHERE id=p_op FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'operacao_inexistente'; END IF;
  SELECT * INTO c FROM cd_comandos WHERE id=p_cmd;
  IF FOUND THEN
    IF c.operacao_id<>p_op OR c.ator<>p_ator OR c.hash<>p_hash THEN RAISE EXCEPTION 'comando_invalido'; END IF;
    RETURN to_jsonb(o);
  END IF;
  IF o.revisao<>p_revisao THEN RAISE EXCEPTION 'revisao_alterada'; END IF;
  IF p_acao='iniciar-conferencia' AND o.etapa='entregue' THEN proxima:='conferindo';
  ELSIF p_acao='concluir-abastecimento' AND o.etapa='conferindo' THEN proxima:='abastecido';
  ELSE RAISE EXCEPTION 'etapa_abastecimento_invalida';
  END IF;
  UPDATE cd_operacoes SET etapa=proxima,dados=p_dados,revisao=revisao+1,atualizado_em=now()
   WHERE id=p_op RETURNING * INTO o;
  INSERT INTO cd_comandos(id,operacao_id,ator,hash,revisao) VALUES(p_cmd,p_op,p_ator,p_hash,o.revisao);
  INSERT INTO cd_eventos(operacao_id,ator,acao,detalhes)
   VALUES(p_op,p_ator,p_acao,jsonb_build_object('revisao',o.revisao,'comando',p_cmd));
  RETURN to_jsonb(o);
END $$;

REVOKE ALL ON FUNCTION public.cd_avancar_abastecimento(uuid,uuid,text,integer,uuid,text,jsonb) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cd_avancar_abastecimento(uuid,uuid,text,integer,uuid,text,jsonb) TO service_role;
