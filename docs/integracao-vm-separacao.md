# Integração da separação VM — 19/10/2026

> Atualização: o contrato nativo foi identificado no APK e a finalização foi comprovada em teste autorizado, depois cancelado. A referência atual é o [levantamento detalhado da API VMstock](vmstock-api/README.md). As seções abaixo preservam a evolução cronológica dos testes; o adaptador e o PWA ainda não foram conectados às escritas nativas.

Implementação local parcial. Não publicada, sem alteração do PWA e sem envio de separação ao VM. A finalização nativa ainda depende do contrato oficial de escrita do VMstock; não se deve substituí-la por PATCH de quantidades ou ajuste de estoque.

## Arquivos

- `src/lib/vm-picking.ts`: cliente exclusivamente GET, consultas paginadas de demandas confirmadas/pendentes ou em separação, detalhe com todos os itens, fingerprint e simulação de resultado.
- `src/lib/vm-picking.functions.ts`: funções preparadas para o servidor TanStack com `exigirGestor`, validação Zod e token apenas em `VMPAY_TOKEN` no servidor. O POST da simulação é interno: nenhuma escrita é enviada ao VM. Essas funções ainda não foram ligadas à interface nem verificadas ponta a ponta com login em produção.
- `scripts/vm-picking.test.ts`: validações e transporte HTTP controlado em teste.
- `scripts/vm-picking-captured.test.ts`: reprodução das respostas reais capturadas, sem novas requisições.
- `docs/vm-picking-live-2026-10-19.json`: evidência das consultas GET reais via backend do Integração VM, sem credenciais.

Não há fallback para dados fictícios quando falta token. Erros não devolvem a URL autenticada. Os IDs de linha e de item de planograma são preservados, inclusive quando um produto aparece em linhas diferentes. A demanda original não é substituída pelo resultado. Linhas ignoradas e de demanda zero permanecem no snapshot; a simulação exige resultado somente das linhas positivas não ignoradas. Resultado zero é permitido para registrar falta; excedentes ficam bloqueados até validação de saldo e contrato definitivo. Fingerprint protege contra uso de demanda alterada, mas não é ainda um snapshot histórico persistido no banco.

## Testes realizados

Consultas reais de leitura pelo backend existente (credencial mantida dentro do banco): relatório de demandas, detalhe histórico #5990530, demanda pendente #6001150 e saldos de dois produtos. Nenhum PATCH, DELETE, POST ao VM, restock, adjust ou confirm executado. Uma tentativa de relatório sem corte recente expirou; com corte recente retornou HTTP 200.

Demanda #6001150: máquina 52036, instalação 120464, CD 2313, categoria de abastecimento 10105. Snapshot com 9 linhas de planograma, das quais 4 têm demanda positiva, totalizando 9 unidades. Reprodução local do resultado: 8 separadas, falta de 1, sem gravação. Consulta posterior confirmou que a demanda real manteve `pending=true`, `status=confirmed`, `separate_status=pending`, quantidades e `updated_at` idênticos.

O picklist #5990530 já estava com `pending=false` e `separate_status=separated`; a pré-validação rejeitou sua reutilização. As leituras de estoque tiveram mudanças concorrentes no intervalo: não são prova de saldo invariável nem podem ser atribuídas ao teste, que emitiu somente consultas. A auditoria posterior está em `vm-picking-audit-after-2026-10-19.json`.

`node --test scripts/vm-picking.test.ts scripts/vm-picking-captured.test.ts`: 9 testes aprovados. TypeScript sem erros. Build do Logística aprovado, com avisos existentes de tamanho de bundle e depreciação de inputValidator. Não foi feito teste da autenticação do servidor publicado nem finalização real.

## Contrato ainda necessário

Pedir à VM os endpoints e payloads públicos de início, atualização por item e conclusão da separação: autenticação do dispositivo/operador, identidade das linhas, idempotência, concorrência, estados permitidos e efeitos sobre reserva. O manual afirma que a finalização ajusta a reserva; a documentação de picklist disponível só comprova consulta de `separate_status` e edição genérica de quantidades. Não experimentar campos presumidos na produção.

Fontes: documentação ZIP `doc_api_3-2.zip` preservada no backup do Integração VM; [Manual VMstock](https://vmtecnologiasupport.zendesk.com/hc/pt-br/article_attachments/39938114943771), [Treinamento VMstock](https://vmtecnologiasupport.zendesk.com/hc/pt-br/articles/40194117565595-Treinamento-VMStock).

## Teste posterior de escrita autorizado: #6002293

O usuario pediu explicitamente tentar reproduzir o efeito. Foi criada outra demanda isolada na Youmart CD, categoria 9865, um produto (Coca Cola Zero 1,5L), preservando o teste anterior #6002250. Edicao equivalente a PATCH no endpoint documentado, transportada por POST com X-HTTP-Method-Override: PATCH: quantity 3 para 2; reserva 567 para 566; saldo total 2804 e saldo da loja 8 permaneceram iguais. A tentativa seguinte, com separate_status=separated e a mesma quantidade2, retornou HTTP200 mas manteve separate_status=pending em nova consulta, sem alteracao do updated_at. Portanto, a edicao publica reproduz quantidade/reserva mas este campo nao concluiu a separacao. Nao afirmar impossibilidade em toda a API, apenas o resultado desta chamada. Nao alterar o estado para aplicado nem acionar restock para contornar isso.

Evidencia: teste-api-efeito-6002293.json. Regressao: scripts/vm-picking-effect-captured.test.ts; suite completa agora com 10 testes aprovados. Nenhuma escrita foi habilitada no adaptador ou no PWA. O novo teste continua pendente, com 2 unidades reservadas e sem abastecimento. Credenciais nunca foram retornadas ao cliente. O http PostgreSQL nao foi instalado: a tentativa transacional foi recusada por indisponibilidade na plataforma; o envio foi realizado pelo method override aceito pelo servidor VM.


## 19/10/2026: finalizacao nativa VMstock comprovada

O bloqueio anterior de contrato foi resolvido parcialmente pela analise do APK e teste real autorizado. A credencial de ativacao do VMstock e distinta do token publico; nenhuma credencial esta neste repositorio.

Contrato verificado nesta demanda: POST /api/v1/vmstock_app/login (URL do codigo de ativacao); GET /api/v1/vmstock_app/pick_lists; GET /api/v1/vmstock_app/pick_lists/{id}; GET /api/v1/vmstock_app/pick_lists/{id}/items; POST /api/v1/vmstock_app/pick_lists/{id}/start_separation; POST /api/v1/vmstock_app/pick_lists/{id}/items/{itemId} com {"pick_list_item":{"quantity_was":0,"quantity_new":2}}; POST /api/v1/vmstock_app/pick_lists/{id}/finish_separation sem corpo. Autenticacao access_token na query, mantido somente no servidor.

Teste 6002293, item 1085260045: registro HTTP 201; consulta confirmou separated=true e separated_quantity=2; finalizar HTTP 200; API publica confirmou separate_status=separated, pending=true, status=confirmed. CD 2313 antes/depois da finalizacao: total 2804, reservado 566. Nenhum abastecimento ou ajuste de estoque executado. Teste antigo 5990530 ja cancelado; teste 6002250 cancelado por solicitacao do usuario, DELETE HTTP 204 e leitura nativa confirmada.

Evidencia: teste-finalizacao-vmstock-6002293.json. O adaptador e PWA ainda nao foram conectados a essas escritas. Suporte oficial, concorrencia, tentativas apos timeout, faltas/excedentes e ciclo de credenciais permanecem por validar; nao assumir esses comportamentos a partir do teste de 2 unidades sem divergencia.


## Encerramento dos testes - 19/10/2026

Por solicitacao do usuario, cancelada tambem a demanda 6002293 (DELETE HTTP 204; consulta nativa confirmou cancelled). As tres demandas de teste 5990530, 6002250 e 6002293 foram verificadas como canceladas. Coca Cola 1993984/CD 2313: reserva 566 -> 564, total mantido em 2804, retornando ao saldo anterior ao teste desta demanda. Nenhum ajuste manual nem abastecimento. Evidencia: desfazimento-testes-vm-2026-10-19.json. Os registros historicos de separacao foram preservados.
