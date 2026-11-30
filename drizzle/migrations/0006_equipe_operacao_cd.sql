CREATE TABLE public.equipe_operacao_cd (
  user_id uuid PRIMARY KEY,
  nome text NOT NULL CHECK (char_length(btrim(nome)) BETWEEN 2 AND 100),
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  perfil text NOT NULL CHECK (perfil IN ('separador','motorista','repositor')),
  ativo boolean NOT NULL DEFAULT true,
  criado_por uuid NOT NULL,
  criado_por_email text,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid,
  atualizado_por_email text,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  desativado_em timestamptz
);
GRANT ALL ON public.equipe_operacao_cd TO service_role;
GRANT SELECT ON public.equipe_operacao_cd TO authenticated;
ALTER TABLE public.equipe_operacao_cd ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Operador lê o próprio cadastro" ON public.equipe_operacao_cd
  FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE TABLE public.equipe_operacao_cd_eventos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.equipe_operacao_cd(user_id),
  acao text NOT NULL CHECK (acao IN ('criado','editado','desativado','ativado','senha_redefinida')),
  gestor_id uuid NOT NULL,
  gestor_email text,
  detalhes jsonb NOT NULL DEFAULT '{}'::jsonb,
  ocorrido_em timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.equipe_operacao_cd_eventos TO service_role;
ALTER TABLE public.equipe_operacao_cd_eventos ENABLE ROW LEVEL SECURITY;
CREATE INDEX ON public.equipe_operacao_cd_eventos (user_id, ocorrido_em DESC);

CREATE OR REPLACE FUNCTION public.operador_cd_ativo()
RETURNS TABLE (user_id uuid, nome text, perfil text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e.user_id, e.nome, e.perfil FROM public.equipe_operacao_cd e
  WHERE e.user_id = auth.uid() AND e.ativo
$$;
REVOKE ALL ON FUNCTION public.operador_cd_ativo() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.operador_cd_ativo() TO authenticated;