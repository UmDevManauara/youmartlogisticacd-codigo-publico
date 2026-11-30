# Consulta somente leitura: URL publicada e /api/pwa/me

Nada foi editado, publicado ou alterado.

## Resultado
- URL publicada exata: https://youmartlogisticacd.lovable.app (também é a URL primária; sem domínio personalizado).
- GET https://youmartlogisticacd.lovable.app/api/pwa/me -> **404 text/html** (página de "não encontrado" do app), não o 401 JSON esperado.
- GET /separacao/index.html na publicada -> 404.
- Conclusão: a publicação atual é anterior ao backend `/api/pwa/*` de `src/server.ts` e aos arquivos de `public/separacao/`. O código existe no projeto, mas não está no ar.
- URLs estáveis `project--<id>.lovable.app` e `project--<id>-dev.lovable.app` -> 403 "Forbidden" (mesmo bloqueio do preview).

## Próximo passo necessário (não executado)
Publicar a versão atual (botão Publicar -> Atualizar). Depois, conferir de novo `GET /api/pwa/me` na URL publicada: o esperado é 401 JSON. A URL publicada não tem o bloqueio de login do Lovable, então o túnel/PWA pode apontar para ela.
Publicar também coloca no ar as outras mudanças pendentes (Acessos da equipe, correções do Checkup).
