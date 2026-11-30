# Pesquisa rápida de demandas

A gestão lê primeiro a referência sincronizada do **Youmart Integração VM**.
O VM continua sendo a autoridade no momento de criar a picklist.

## Leitura

`integration-reference.server.ts` chama a função `cd-demand-reference` do projeto
Integração VM, enviando o JWT do gestor do Youmart Geral apenas no cabeçalho
`x-youmart-geral-token`. O Logística já revalida o papel antes da chamada; a função
de referência também deve validar usuário e papel. Nenhuma credencial de serviço
é compartilhada entre os projetos ou entregue ao navegador.

O contrato tem três leituras JSON: `options`, `resolve` e `plan`. Todas incluem
`asOf` em ISO 8601. Dados ausentes, inválidos, vencidos há mais de 24 horas ou
indisponíveis fazem o Logística consultar o VM. A tela informa a data dos dados
efetivamente utilizados. As leituras da referência não iniciam uma sincronização
completa do VM dentro da requisição do usuário.

Os snapshots de planograma precisam preservar **IDs originais das linhas VM**.
O `id` de `planogram_stock` não serve como ID VM, pois aquela tabela agrega
produtos por nome/local. O contrato não pode inventar IDs ou omitir produtos
desconhecidos para produzir uma lista aparentemente completa.

## Criação e mudança de saldo

`create()` sempre força uma nova consulta ao VM, ignorando a referência. Confere
instalação ativa, planograma, cadastro de produtos, categoria e saldo, além da
existência de uma demanda aberta e da recuperação pelo mesmo `requestId`.

O fingerprint é calculado da mesma forma para cache e VM, sem incluir fonte ou
horário. Se houver diferença, o backend responde 409 **antes de criar**, incluindo
a prévia atual do VM. A tela mostra essa prévia para nova revisão, preservando
reduções manuais ainda válidas e limitando-as ao novo máximo. Cria um novo
`requestId` somente nessa rejeição confirmada anterior à escrita. Falhas ambíguas
de criação mantêm o ID original e o fluxo existente de conferir antes de repetir.

Nenhuma operação de abastecimento de loja ou ajuste do estoque do CD foi adicionada.

## Composição de várias demandas

A tela mantém uma lista por combinação de local e categoria. `Adicionar` abre
um seletor em duas etapas e apenas inclui a combinação na fila, sem consultar
produtos. `Pesquisar lista` resolve as instalações e consulta todas as pendentes
em uma requisição de leitura. Instalações ambíguas ficam na própria demanda
para escolha e nova pesquisa, sem impedir o resultado das demais.
O resumo agrupa as categorias por local, com expansão e quantidades editáveis.

`Criar todas as picklists` envia as demandas válidas sequencialmente, com um
UUID independente por demanda. Cada resultado aparece na lista. Itens criados
não podem ser editados nem reenviados; uma falha não cancela os demais.
Uma rejeição 409 com prévia atual exige revisão explícita antes de reenviar.
Uma resposta incerta preserva UUID e quantidades; `Conferir resultado no VM`
reutiliza exatamente a mesma requisição e a recuperação já existente no backend.
Não há repetição automática de uma gravação com falha.

A lista permanece ao fechar e reabrir o modal enquanto esta aba do painel
continua montada. É um rascunho em memória, não um armazenamento persistente.
A criação no VM e a liberação para separação continuam separadas.

## PAR, packs e disponibilidade do CD

As opções e o catálogo cadastral vêm da referência do Integração. O contrato
`catalog` versão 2 guarda nomes, categorias, packing e configurações, sem inventários.
A função atualiza esse cadastro diariamente às 08:00 UTC (04:00 Manaus), publicando
uma nova geração somente após completar a sincronização. A validade é de 48h
para atravessar uma falha pontual sem aceitar uma geração incompleta.

O planograma atual (PAR e inventário da loja), a máquina/CD e os saldos do CD
são consultados ao vivo no VM em cada pesquisa. `/storables` é lido uma vez
por lote e compartilhado apenas dentro daquela requisição. O cliente remove
qualquer campo de inventário que venha no catálogo e nunca o usa como saldo.
Ausência de um produto na resposta de estoque exige detalhe ao vivo ou erro;
não é interpretada como zero. Sem catálogo válido, usa-se a leitura integral
do VM. A confirmação de criação continua revalidando todos os dados ao vivo.
Não há cache de inventário entre requisições ou entre usuários.

A necessidade é `max(0, PAR - max(0, saldo da loja))`. Para produtos com packing,
a sugestão usa packs inteiros que cabem nessa necessidade, arredondando para baixo.
O disponível é `max(0, total_quantity - committed_quantity)` apenas do CD vinculado
à máquina. Limita-se a sugestão a esse disponível e novamente a packs inteiros.
Produtos com `ignore_distribution_center=true` respeitam a exceção do VM.
Estoque não informado é erro; lista vazia de inventários representa zero no CD.

Na lista, a sugestão é distribuída na ordem de inclusão entre locais que usam
o mesmo produto/CD. Ajustes manuais que ultrapassem o disponível no conjunto
bloqueiam a criação. Essa distribuição é uma simulação, não uma reserva no VM.
Linhas sem disponibilidade ficam visíveis com zero; demandas totalmente zeradas
não são enviadas. Ao criar, envia-se `packing_quantity` quando houver packing.
Mantém-se o conjunto de regras do VM habilitado, sem enviar `skip_rules=true`.
A prévia não reproduz outros conjuntos personalizados que não sejam expostos na API.

O fingerprint ignora disponibilidade e quantidade limitada por estoque, pois
as demandas anteriores podem ter comprometido saldo durante a criação do lote.
A quantidade escolhida é sempre confrontada com o máximo disponível ao vivo:
se não couber mais, retorna 409 com nova prévia e exige revisão antes da escrita.

## Validação local

- `npx vitest run tests-backend` em `pwa-repositor`: reutilização de cadastro,
  referência vencida/inválida, conferência ao vivo na criação e bloqueio de saldo alterado.
- `node pwa-repositor/scripts/test-vm-picklists.cjs`: pesquisa, recuperação de erro,
  revisão depois de 409 e manutenção de uma quantidade reduzida pelo gestor.
- `npx tsc --noEmit` e `npm run build` na raiz.

Os testes usam provedores isolados. Testes reais de desempenho devem consultar
somente a referência/VM; não criar picklists nem confirmar abastecimento.

## Picklist personalizada

Na etapa local > categoria, o gestor escolhe **Sugerida pelo PAR** ou **Personalizada**.
Adicionar continua apenas montando a fila; **Pesquisar lista** consulta os produtos em lote.
A personalizada lista as linhas ativas do planograma/categoria mesmo quando o PAR já foi
atingido, começa com tudo desmarcado e envia somente produtos marcados com quantidade positiva.
O gestor pode informar quantidades acima da necessidade de PAR, limitadas ao estoque vivo
do CD e a packs inteiros. Produtos marcados para ignorar geração automática podem ser
selecionados manualmente; fracionáveis, excluídos e alternativos continuam fora deste fluxo.
Não cadastra novos produtos no planograma nem pula as regras do VM.
O modo integra o fingerprint e acompanha pesquisa e criação. Após uma resposta 409,
a revisão preserva a seleção explícita; produtos novos permanecem desmarcados.
