# App Abastecimento

Instalação: `/abastecimento/instalar.html`, disponível em **Acessos da Equipe → Apps PWA → PWA Abastecimento**. O usuário precisa de acesso local ativo com perfil **Repositor** e lojas do tipo **Abastecimento** no planejamento de repositores para o dia atual (America/Manaus). Usa o Auth e os dados operacionais do Logística; não consulta nem altera rotas do Youmart Geral.

## Operação

- Mostra as lojas de hoje e distingue mercadoria aguardando chegada, aguardando abastecimento, em conferência e concluída.
- Caixa só pode ser analisada quando a entrega foi confirmada e sua etiqueta pertence àquela loja. A quantidade esperada não é enviada ao aparelho antes da contagem.
- QR usa câmera traseira e `BarcodeDetector` no Chrome Android. Navegadores sem esse recurso têm digitação manual em uma tela própria. Fechar o leitor libera a câmera.
- Quantidades são digitadas por produto. Uma diferença permite recontar ou confirmar explicitamente a divergência. Revisões impedem que dois aparelhos sobrescrevam conferências sem aviso.
- O botão de finalização exige todas as caixas entregues analisadas, sem volumes sem etiqueta. O servidor repete as verificações, independentemente do botão ou de clientes antigos.
- A confirmação de cada caixa fica no servidor. Digitação ainda não confirmada fica no aparelho, por usuário/operação/caixa. Atualização da rota não recarrega a página nem substitui uma modal aberta. Confirmar caixas e aplicar estoque exigem conexão; não há fila offline de aplicação no VM.

## Estoque e idempotência

A migração `0023_cd_abastecimento.sql` cria conferências, eventos e intenções de aplicação. Tabelas e funções privadas ficam exclusivamente para service_role. Login e cada requisição revalidam perfil e situação do usuário. O banco valida o planejamento de hoje e os volumes entregues.

Sem diferenças, o servidor valida o pedido aberto e separado, instalação/categoria e quantidades do manifesto. Impede outra picklist aberta da mesma categoria e usa uma intenção persistida com bloqueio por operação e escopo antes do POST `/restock`, em modo `restock_only`. O app não chama ajustes de estoque avulsos.

Resposta perdida, erro HTTP ou confirmação incompleta tornam o envio incerto. A próxima tentativa consulta o estado do VM; não repete o POST. Somente após confirmar `applied` no VM a operação local passa a `abastecido`, grava as quantidades conferidas e atualiza a parada do repositor. Repetir a confirmação não duplica o encerramento. A integração exige `VMPAY_TOKEN` no backend.

Diferenças aceitas nas caixas ficam registradas para a gestão. A migração `0024_cd_erros_operacionais.sql` permite aplicar a quantidade realmente conferida: antes de abastecer, o servidor compara o pedido separado com o manifesto original, persiste a intenção de ajuste e envia PATCH das linhas divergentes, com quantidades absolutas. Uma leitura posterior precisa confirmar exatamente as quantidades conferidas antes do POST de abastecimento. Não há ajustes avulsos de estoque para esconder a diferença.

Falha, resposta perdida ou PATCH ignorado preservam a conferência e impedem o abastecimento. Outra tentativa apenas consulta um ajuste/envio incerto; não repete comandos. Após ajuste confirmado, o fluxo pode prosseguir para a aplicação. Alterações externas no pedido exigem revisão, em vez de sobrescrever silenciosamente o VM.

**Operação do CD → Erros Operacionais** oferece dois históricos independentes: solicitado × separado e enviado × conferido no abastecimento/visita. Cada produto/caixa tem um registro com contagem inicial, última contagem e eventos. Recontagens não multiplicam o mesmo erro nem apagam a primeira diferença. O gestor registra causa, responsável opcional, estado e justificativa; essa análise não altera estoques. Quem conferiu não é automaticamente responsabilizado. Os indicadores mostram faltas e sobras iniciais separadamente, correções e pendências, com período, busca e agrupamento por loja/produto/conferente.

O histórico de separação inclui dados locais já confirmados no VM, recuperados na migração. O histórico do abastecimento começa nas conferências capturadas pelo app; a categoria visitas fica preparada para as futuras contagens desse fluxo, sem inventar registros.

Gestão de Mercadorias mostra caixas analisadas, diferenças e pendências do app. O Histórico distingue aplicação confirmada pelo **App Abastecimento** de aplicação com origem não informada.

## Validação

- `supabase/abastecimento.test.sql`: fixtures e rollback; acesso inativo/fora da rota, mercadoria não entregue, caixa incorreta, campos incompletos, diferenças, recontagem, concorrência, dupla finalização, trilha de auditoria e andamento da rota. Não envia comandos ao VM.
- `pwa-repositor/tests-backend/abastecimento*.test.ts`: autenticação, papel de repositor, limites de rota, faltas/sobras/zero, PATCH rejeitado ou ignorado, alterações externas e consulta sem reenvio após perda de resposta.
- `supabase/erros-operacionais.test.sql`: rollback; históricos separados, recontagens, evidência preservada, análise do gestor e permissões privadas.
- `pwa-repositor/tests-backend/operational-errors.test.ts` e `node scripts/test-operational-errors.mjs`: indicadores, agrupamentos, duas modais de histórico e análise do gestor com API simulada.
- `node scripts/test-supply-pwa.mjs`: fluxo mobile com API simulada, login, leitor/manual, rascunhos, divergências, recontagem e finalização.
- O comando real de separação/abastecimento foi validado anteriormente com a #6055419 (loja 0 → 2 e CD 634 → 632). A criação deste PWA não aplica novamente esse pedido e não constitui teste da câmera física no S24.
- O ajuste de quantidades divergentes foi validado com API simulada e banco com rollback. Ainda requer teste real controlado de uma nova picklist divergente; nenhum estoque real foi alterado nesta implementação.
