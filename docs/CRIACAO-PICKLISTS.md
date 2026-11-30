# Recuperação da criação de picklists

A criação em lote retoma pedidos individualmente; não cancela automaticamente pedidos já confirmados. Os endpoints documentados do VM e o fluxo atual criam/cancelam cada pedido separadamente, sem desfazer o lote em uma única operação.

- Antes de enviar cada pedido, o painel salva seu identificador, quantidades e estado no armazenamento local, separado pelo gestor autenticado. Se não conseguir confirmar essa gravação, não envia o pedido.
- Durante o processamento, o X fica oculto; Escape e clique fora não fecham a janela. O navegador recebe um aviso antes de recarregar/sair. Esse aviso não impede um encerramento forçado.
- Ao retornar no mesmo navegador e endereço do painel, **Retomar criação** recupera a lista. Pesquisas interrompidas podem ser refeitas; pedidos ainda não enviados mantêm seus identificadores. O servidor continua revalidando o estoque antes de criar.
- Um envio interrompido vira **Resultado não confirmado**. **Conferir resultado no VM** usa somente leitura: busca o `requestId` local da simulação ou a anotação `Youmart demanda <requestId>` no VM. Não executa POST de criação, DELETE ou movimentação de estoque.
- Se o resultado ainda não aparecer, permanece não confirmado. Ausência na consulta não prova que a primeira requisição falhou; por isso o painel não reenvia esse pedido automaticamente.
- Pedidos confirmados não são criados novamente. Se apenas o vínculo com a rota falhou, a ação de concluir o vínculo continua separada da criação.

O rascunho não contém tokens e não é transferido entre navegadores/computadores. Pedidos confirmados permanecem no backend/VM, independentemente do rascunho.

## Redistribuição do estoque na lista em preparação

Depois da pesquisa, **Redistribuir produtos com baixo estoque** recalcula apenas produtos cuja demanda conjunta supera o saldo consultado no mesmo CD. Dá prioridade a lojas com saldo zero; em seguida, aos menores saldos. Empates recebem rodadas de unidades/packs inteiros até atingir a necessidade ou o limite do CD. Produtos com saldo suficiente não são alterados. Produtos não selecionados de pedidos personalizados não entram automaticamente na redistribuição; suas quantidades desejadas são preservadas quando o compartilhamento reduz a distribuição inicial.

**Redistribuir um produto** abre uma modal com busca/seleção do produto e linhas por loja/pedido. Mostra saldo na loja, quantidade destinada e controles −/+; diminuir devolve ao saldo livre e aumentar consome esse saldo. Cada linha usa uma unidade ou um pack inteiro, conforme seu cadastro. Os ajustes são provisórios até **Aplicar distribuição**; cancelar não modifica a lista. Ambos os botões têm dicas ao passar o mouse.

Pedidos criados ficam fora dos ajustes; quantidades em revisão, bloqueadas ou com resultado incerto são protegidas. Produtos de CDs diferentes não compartilham saldo. Essas ações alteram somente o rascunho; não criam/cancelam pedidos nem movimentam estoque no VM. A criação continua fazendo a validação atual do servidor.

Validação: testes de recuperação, resposta perdida, pesquisa interrompida, armazenamento indisponível e consulta sem escrita em `demand-journal.test.ts`, `demand-status-api.test.ts` e `scripts/test-demand-recovery.mjs`.
