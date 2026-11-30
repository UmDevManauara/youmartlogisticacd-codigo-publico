-- Permite o mesmo e-mail visível em PWAs distintos. Cada perfil continua sendo
-- uma identidade Auth separada, com senha e bloqueio independentes.
ALTER TABLE public.equipe_operacao_cd
  DROP CONSTRAINT IF EXISTS equipe_operacao_cd_email_key;

ALTER TABLE public.equipe_operacao_cd
  ADD CONSTRAINT equipe_operacao_cd_email_perfil_key UNIQUE (email, perfil);

