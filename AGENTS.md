<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Demandas de contagem ficam na tabela `demandas_contagem` (Lovable Cloud), acessada só por server functions em `src/lib/demandas.functions.ts` com service role — a equipe nunca recebe saldo do sistema.
- Uma demanda dividida entre colaboradores usa linhas filhas com `parte_de` + `apelido` (cada uma com código próprio); a linha principal guarda todos os itens e consolida o checkup — recontagem usa `origem_id`, nunca `parte_de`.

- Mockups operacionais de Rotas, Abastecimento, Gestão de locais, Produção e Visão geral usam dados locais isolados até a futura integração VM — evita confundir demonstração com dados reais.
- Quebras e Sobras consome a API WebYoumart exclusivamente por `createServerFn`; grupos não compartilham respostas e valores financeiros são agregados em centavos — mantém a chave privada e os totais precisos.
- A tabela de Quebras e Sobras vem só de `/v1/dashboard` (paginado por `proximoCursor`); semanas são posicionadas por `inicio` e ciclos alinhados à direita — `/v1/resumos/ciclos` desloca colunas.
- Login usa as contas do Youmart Geral (`src/lib/geral-auth.ts`, só chave pública) e as server functions de gestão exigem `exigirGestor`, que revalida o token e o papel (master/admin/logistica_cd) no Youmart Geral — um login só para as duas aplicações, sem confiar no navegador.
- Contas operacionais do CD (PWA futuro) usam o Auth deste backend; só usuários em `equipe_operacao_cd` são administráveis por `src/lib/equipe.functions.ts` (exigirGestor + service role) e desativar = ban no Auth + `ativo=false` — evita mexer em contas fora do módulo; o PWA deve checar `operador_cd_ativo()` a cada acesso. Regras ficam em `equipe-logica.ts` com dependências injetadas (testáveis) e perfil+auditoria gravam juntos via funções SQL só para service_role.
