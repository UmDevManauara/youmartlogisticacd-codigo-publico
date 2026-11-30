# Como usar este levantamento no Youmart

Este documento é **proposta**, não implementação concluída. O PWA ainda é local e o adaptador existente `src/lib/vm-picking.ts` permanece de consulta/simulação da API pública. O levantamento não habilitou escritas nem modificou telas.

## Divisão de responsabilidades

| Informação/ação | Sistema responsável |
|---|---|
| Demanda e identidade da linha/produto | VM, com snapshot e vínculo guardados no Youmart. |
| Ativação do aparelho para a API nativa | VMstock; conexão armazenada de forma protegida pelo backend Youmart. |
| Login da pessoa, permissões e responsável | Youmart. Não derivar permissão do nome do aparelho VM. |
| Conteúdo por caixa, código, etiqueta e auditoria | Youmart. A API examinada conhece separação por linha, não as nossas caixas. |
| Total separado por linha e conclusão da separação | VMstock, sincronizado pelo backend após confirmação. |
| Packs, coleta, rota, entrega e divergência local | Youmart, conforme a definição de cada etapa. |
| Aplicar abastecimento/saldo da loja | Fluxo VM definido pela operação; continua separado da finalização de picking. |

## Conexão do aparelho

Fluxo proposto: login Youmart → verificar conexão do aparelho → escanear/colar código VM → confirmar identificação → backend ativa → consultar demandas autorizadas. Nas entradas seguintes, não exigir QR novamente enquanto a conexão continuar válida.

O backend deve associar aparelho, ativação VM e permissões Youmart. O retorno `operator` do VM não substitui o login Youmart. Evitar expor ao operador demandas fora do escopo permitido apenas porque a ativação VM retornou uma lista ampla.

O campo `name` foi localizado; falta testar sua posição na requisição, persistência e exibição. Cabeçalhos `Device`/`AppVersion`/`SOVersion` têm outra finalidade e não devem ser assumidos como correção automática do cadastro vazio. Registros de separação já gerados podem não ser renomeados retroativamente.

## Caixas e soma sincronizada

Manter a alocação por linha VM, além do produto. A tela pode agrupar produtos, mas a gravação precisa recuperar os IDs de linha corretos.

Exemplo apenas proposto: a linha pede 10, caixa 01 contém 6 e caixa 02 recebe mais 4. Total local evolui 0 → 6 → 10. O envio deve representar o **total separado da linha**, usando o último estado VM confirmado como quantidade anterior; nunca tratar 4 da segunda caixa como total final sem validar a semântica da API.

Fechar uma caixa torna seu conteúdo imutável para o separador. Ajustes autorizados pela gestão antes da coleta geram revisão auditada, motivo e retorno à separação. Essa restrição deve existir no backend Youmart; não esperar que o VM conheça o conceito de caixa fechada. Se a separação VM já estiver finalizada, o contrato para reabrir/ajustar ainda não foi identificado: não prometer essa possibilidade pelo mesmo endpoint.

## Confirmação e recuperação

Estados de sincronização sugeridos:

```mermaid
stateDiagram-v2
    [*] --> Local
    Local --> Enviando
    Enviando --> Confirmado: resposta e reconciliação
    Enviando --> Verificando: timeout / conexão interrompida
    Verificando --> Confirmado: leitura confirma resultado
    Verificando --> Conflito: estado diverge
    Verificando --> Local: reenvio considerado seguro
    Confirmado --> Finalizando: todas as linhas confirmadas
    Finalizando --> ConcluidoVM: leitura confirma separated
    Finalizando --> Verificando: resultado incerto
```

Esse desenho é nosso; não foi extraído do APK. Acrescentar auditoria por comando, tentativa, pessoa, aparelho, demanda, linha, horário local e confirmação VM. Respostas e logs precisam ser sanitizados: tokens na query não podem aparecer em erros, observabilidade ou histórico de requisições exposto ao frontend.

## Matriz de validação

| Caso | Situação atual | Próxima evidência necessária |
|---|---|---|
| Login com QR real | Comprovado | Nome de aparelho preenchido e estado no VMpay. |
| Listar/detalhar demandas e produtos | Comprovado | `per_page`, paginação/teto e escopo de rotas/dispositivo. |
| Iniciar demanda | Comprovado | Duplo início, retomada, outro dispositivo. |
| Registrar 0 → 2 | Comprovado | Edição 2 → 3 e 3 → 1, leitura/auditoria posterior. |
| Finalizar sem iniciar / sem processar itens | 422 comprovado | Preservar as mensagens e confirmar que não houve mutação. |
| Finalizar demanda sem divergência | Comprovado | Resultado na UI, operador/aparelho e reserva. |
| Registrar zero/falta por nosso cliente | Não testado | Quantidade final, flags, reserva e relatório. |
| Excesso e estoque insuficiente | Tratamento encontrado no APK | Status/payload de erro, `ids` e recuperação. |
| Desfazer um item / vários | Contratos estáticos localizados | Formato exato do DELETE, efeito e permissão após concluir. |
| Duas caixas do mesmo produto | Só comportamento local | Total agregado enviado e edição sem reduzir caixa fechada. |
| Concorrência e `quantity_was` obsoleto | Não testado | Resposta ao conflito; nenhuma sobrescrita silenciosa. |
| Timeout durante registro/finalização | Não testado | Reconciliação antes de nova tentativa. |
| Peso/fracionáveis | Campos/telas localizados | Unidade aceita, decimais, arredondamento e quantidade em embalagem. |
| Revogação/expiração/reativação | Tratamento de UI localizado | Resposta real e preservação das caixas pendentes. |
| Socket | Cliente identificado | URL, autenticação, join, eventos e recuperação. |
| Visitas, fotos, contagem, restock, BLE | Apenas levantamento estático | Projeto e testes separados, conforme processo autorizado. |

Os testes anteriores já foram cancelados; **não reutilizar IDs cancelados para iniciar novas gravações**. Nova bateria deve criar demandas isoladas no Youmart CD, registrar antes/depois e cancelar ao final. Não restaurar um saldo físico antigo sobre movimentos reais feitos por outros usuários.

## Ordem de implementação recomendada

1. Validar `name` e guardar conexão por aparelho no backend, mantendo o token VM privado.
2. Implementar adaptador nativo com caminhos fixos e modelos mínimos; testes com respostas sanitizadas.
3. Validar a matriz de quantidades/concorrência/recuperação antes de conectar a finalização automática.
4. Conectar o PWA: importar demanda, assumir, montar caixas, sincronizar totais e confirmar a finalização.
5. Conectar a gestão ao mesmo backend e sua auditoria, com as regras de edição antes/depois da coleta.
6. Tratar transporte, conferência e possível abastecimento como próximas etapas explícitas.

## Limites que permanecem

- O servidor pode mudar sem aviso; a análise corresponde a um APK e uma data, sem compromisso público de estabilidade.
- Não identificamos uma API de administração de smartphones, um endpoint público para emitir o QR ou refresh token. O QR foi gerado no menu VMstock do VMpay.
- Não inferimos exclusividade de demanda, transações entre várias linhas ou entrega exatamente uma vez.
- A pesquisa não executou nem validou todos os caminhos de UI, endpoints ou bibliotecas de terceiros. O inventário distingue presença de código de comportamento comprovado.
- As transições de separação foram verificadas ao vivo; o suporte oficial ao uso por cliente terceiro continua não confirmado.
