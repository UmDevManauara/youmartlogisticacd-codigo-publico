# Integrar Quebras e Sobras ao WebYoumart

## Objetivo
Substituir os dados demonstrativos da tela de Quebras e Sobras pelos dados reais da API do WebYoumart, mantendo o visual atual do Youmart Logística e reproduzindo as três visões da referência enviada.

## O que será construído
- Adicionar um seletor sempre visível com **Inventário 1/2/3**, **Equipe do Nilton** e **Todas as rotas**.
- Buscar os dados somente pelo servidor, enviando a chave privada apenas no cabeçalho de autorização.
- Carregar o ranking mensal em páginas de até 100 registros e eliminar instalações repetidas antes de calcular os totais.
- Manter valores monetários como strings decimais durante o transporte e convertê-los para centavos somente nos cálculos e na exibição.
- Ao trocar a visão, atualizar em conjunto ranking, totais, filtros, detalhes e estado de atualização, sem reaproveitar dados de outro grupo.

## Tabelas e detalhes
- **Inventário 1/2/3:** ranking por local com as quatro janelas de ciclos e detalhe consultado em `/v1/resumos/ciclos` somente para o local aberto.
- **Equipe do Nilton** e **Todas as rotas:** ranking por local com minijanelas semanais consultadas em `/v1/resumos/semanais` para os locais exibidos.
- Cada minijanela semanal mostrará valor e um chip discreto com os ícones circulares de inventário e moto de carga, acompanhados de suas contagens.
- Quebra, sobra e quebra menos sobra continuarão disponíveis nas bases de preço de venda e custo.
- Valores de quebra e sobra serão somados; impactos serão sempre recalculados a partir do total monetário e das vendas únicas por `localId`, nunca somados.

## Integridade e atualização
- Consultar `/v1/status` para Equipe do Nilton e Todas as rotas.
- Tratar a ausência de `INVENTARIO_123` no status como comportamento normal, usando `calculadoAte` do resumo quando disponível.
- Exibir aviso quando o resumo estiver desatualizado ou em preparação.
- Sinalizar locais, semanas ou ciclos com preço incompleto sem esconder seus valores disponíveis.
- Preservar a última visão válida durante uma falha de atualização, identificando claramente que os dados anteriores foram mantidos.

## Filtros e consistência
- Popular o filtro de local somente com os locais da visão selecionada.
- Manter os filtros visuais existentes que tiverem suporte nos dados reais; remover opções demonstrativas sem correspondência confiável na API.
- Reiniciar filtros incompatíveis ao trocar de grupo e impedir respostas atrasadas de sobrescreverem a seleção mais recente.

## Validação
- Conferir carregamento, troca das três visões, mês, métrica, base de preço, filtros e detalhes em desktop e celular.
- Conferir que a paginação termina corretamente e que um `localId` repetido não duplica vendas nem totais.
- Comparar setembro/2026 nas três visões, em preço de venda e de custo, com a referência atual do WebYoumart, incluindo **Viva Vida Tarumã**.
- Verificar erros de execução e a compilação automática. A publicação não será feita sem um pedido explícito.

## Detalhes técnicos
- Criar funções de servidor tipadas para status, resumos mensais paginados, semanas e ciclos; o navegador receberá apenas dados normalizados, nunca a chave.
- Usar inteiros em centavos para agregações financeiras e calcular impacto com a fórmula `total / faturamento × 100` quando houver faturamento válido.
- Manter consultas de detalhe sob demanda; `/v1/impacto` não será consultado em massa.
