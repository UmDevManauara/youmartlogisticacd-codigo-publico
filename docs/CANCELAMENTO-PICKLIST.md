# Cancelar uma picklist

Em **Picklists VM → menu de três pontos do card → Cancelar picklist**, o gestor informa um motivo e confirma na modal. O servidor revalida o acesso de gestor e consulta a picklist no VM antes de enviar DELETE para a máquina/instalação daquele pedido. A localização é resolvida pela máquina e loja exatas, sem consultar o relatório geral de picklists. Referências locais servem apenas para localizar o pedido; identidade e estado pendente são confirmados ao vivo antes de qualquer exclusão. Múltiplas instalações exigem localizar o ID exato, sem escolher a primeira por aproximação.

Somente pedidos ainda pendentes de abastecimento no VM podem ser excluídos, inclusive os cuja separação já foi iniciada. Uma caixa já coletada pelo caminhão, uma operação fora da separação ou uma sincronização em andamento/incerta bloqueiam o cancelamento. O cancelamento não registra retorno físico: mercadorias já separadas precisam ser conferidas com a equipe.

Antes do DELETE, a migração `0025_cd_cancelamento_picklist.sql` preserva os dados do pedido, responsável pela solicitação e motivo. Pedidos que ainda não estavam no Logística recebem um registro para histórico, sem serem liberados no App Separação. Comandos de clientes antigos, sincronizações e coleta de caixas são bloqueados pelo banco durante um cancelamento em andamento ou incerto.

HTTP 204 confirma o cancelamento. Perda de resposta mantém a operação bloqueada para conferência; uma nova confirmação consulta novamente o VM. Se o pedido desapareceu nos dois endpoints, confirma o resultado sem outro DELETE. Se continua pendente, somente uma nova confirmação explícita pode iniciar outra tentativa; não existe reenvio automático. Erros de validação recusados pelo VM não são apresentados como sucesso.

O pedido confirmado sai das picklists abertas e aparece no **Histórico de Mercadoria**, com produtos, gestor, motivo e hora da confirmação local. Um HTTP 404 posterior preserva o cancelamento conhecido. Nenhum comando de abastecimento nem ajuste avulso de estoque é enviado; os efeitos da exclusão sobre reservas pertencem ao VM.

Se o VM já informa cancelamento sem uma intenção registrada pelo app, apenas concilia esse estado no histórico local: não envia DELETE nem atribui autoria ao Logística. Falhas de consulta/timeout exibem mensagem operacional específica e registram recurso (sem token), método, status/categoria de falha e duração em `cd_diagnosticos`. Erros de rede não são enviados ao usuário com URLs ou credenciais.

Validação: `vm-cancel.test.ts` usa API simulada; `scripts/test-vm-cancel.mjs` verifica menu, confirmação, desistência, sucesso e recusa na interface; `supabase/cancelamento-picklist.test.sql` usa transação com rollback e verifica as travas do banco. A implantação não cancela uma picklist real.
