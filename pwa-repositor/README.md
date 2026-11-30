# Emulador Youmart — fluxo VMstock

PWA independente dentro do projeto Logistica. Somente local: sem login real, gravacao no VM, mudanca de estoque, sincronizacao com a gestao ou publicacao. O prototipo anterior de caixas permanece no backup do projeto.

`npm install`, `npm test`, `npm run build`, `npm run preview` (porta 5175). Em desenvolvimento: `npm run dev`.

Fluxo: A Separar → Separar/Continuar → produtos A Separar/Separados → quantidade efetivamente separada, inclusive zero → Finalizar → confirmacao → Separados → relatorio com operador. Demanda original e resultado permanecem separados. Todos os produtos devem ser processados; faltas parciais nao bloqueiam encerramento. Excedentes exigem saldo conhecido. No emulador, apenas os dois produtos do teste Youmart CD possuem saldo de exemplo; esses valores nao sao atuais.

Busca, filtros de rota/categoria, ordenacao, leitura por camera quando suportada e entrada manual/leitor fisico. Nenhuma foto ou peso real foi inventado; fixtures sem esses dados mostram icone de produto. Rotas dos exemplos historicos sao demonstrativas.

Dados em IndexedDB proprio, preservados no F5. Reinicio apenas nas configuracoes, com confirmacao. PWA antigo nao compartilha este banco. Service worker no build permite reabrir offline apos primeiro acesso.

Paridade do processo de separacao, nao do backend proprietario: ativacao de dispositivo, login, bloqueio entre usuarios, fotos/pesos completos, finalizacao automatica e comandos nativos da API VM ainda dependem de integracao. A confirmacao mostra tambem as diferencas, para evitar encerramento involuntario com faltas.

## Caixas na separacao

Abra uma caixa antes de registrar produtos. Quantidade no formulario corresponde apenas a caixa aberta; totais incluem todas as caixas fechadas. Produto parcial continua em A Separar, a menos que o operador use a acao Registrar falta e confirme. Uma caixa aberta por vez, conteudo fechado imutavel e bloqueio da finalizacao enquanto houver caixa aberta. Caixas vazias podem ser descartadas.

Formato adotado no prototipo: sigla fixa do local + 6 numeros, como FH-000001 ou VVT-000001. Exemplos atuais: YCD (Youmart CD), VV (Ville Violeta), S (Singolare). Catalogo vinculado ao ID VM quando conhecido, com contador por local independente do dia e da picklist. Reiniciar o teste e descartar caixas nao reutiliza os numeros reservados. Siglas iguais recebem um sufixo distinto no mock; cadastro e unicidade global dependerao do servidor. Codigos legados ja emitidos permanecem intactos. Reimpressao preserva o codigo. Etiqueta com nome do local, QR e CODE128, previa 60x40mm; impressao pelo navegador, sem comandos diretos a impressora.

UX: caixa atual fixa no topo; caixas prontas recolhidas; quantidade solicitada, total em caixas fechadas e quantidade na caixa atual separados. Salvar na caixa mantem o restante pendente. Registrar falta e uma acao secundaria com confirmacao sem quantidade nao enviada. Leitura continua opcional nas configuracoes retorna a camera apos escanear e salvar.
