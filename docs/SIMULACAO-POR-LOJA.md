# Piloto por loja

`src/lib/cd/vm-write-policy.ts` centraliza o piloto. O modo atual usa `VM_REAL_LOCATION_IDS=[]`: **todas as lojas, incluindo Youmart CD, são simuladas**. Pedidos reais existentes são preservados e bloqueados para movimentação. Consultas de catálogo/planograma/saldo continuam permitidas para preparar os testes. O código real foi mantido com guardas e comentários, sem remoção de métodos.

Novos pedidos das demais lojas usam `cd_operacoes.simulacao=true` e IDs locais a partir de 8000000000000. Continuam com `teste=false`: o campo antigo `teste` pertence ao simulador anterior de motorista, não ao novo piloto. O novo campo é imutável, acompanha os pedidos nos PWAs/gestão e impede uso dos IDs locais em consultas/escritas VM. Pedidos reais existentes nunca são convertidos. A listagem mostra selos Real · VM / Simulação e bloqueia movimentação de reais fora do piloto; a proteção também ocorre no servidor.

Fluxo: cadastrar locais/equipe/planejamento no Logística, criar pedido pelo compositor habitual, enviar ao App Separação, separar/encaixotar/etiquetar, confirmar embarque por loja, descarregar com QR, conferir no App Abastecimento e finalizar. O abastecimento simulado mantém as validações, divergências e trilha operacional, mas soma somente a quantidade conferida em `cd_simulacao_estoque`. Seu saldo inicial é uma cópia de consulta; depois, novas pesquisas usam o saldo simulado. Nunca reserva/baixa estoque do CD real. A transação impede duplicação ao repetir finalização. Erros Operacionais filtra reais por padrão e oferece filtro de simulações.

As rotas continuam locais e a integração operacional com Geral continua pausada. A autorização, os bloqueios após saída e a conferência cega não mudam. As leituras VM ainda dependem da conexão existente.

## Reativação futura

Somente após autorização do usuário: preencher `VM_REAL_LOCATION_IDS` com os IDs que poderão escrever no VM, ou alterar `VM_STORE_PILOT=false` para reativar todas as lojas. Não alterar flags/IDs das simulações nem reenviar seu histórico. A separação/abastecimento/cancelamento de operações marcadas como simulação continua local independentemente dessa configuração. Repetir o requestId de uma criação simulada recupera o mesmo pedido local, inclusive após reativação. A migração `0029_cd_simulacao_incluir_cd.sql` permite novos pedidos simulados do CD sem converter seus pedidos reais antigos.

## Validação

- Migração aditiva `0028_cd_simulacao_por_loja.sql` aplicada no Logística; registros reais preservados.
- `supabase/store-simulation.test.sql`: execução em transação com rollback; pedido/retry, identidade imutável, separação, embarque, trajeto, QR, entrega, divergência, saldo local e finalização repetida.
- Testes de backend verificam as guardas e ausência de HTTP na separação/finalização simuladas. Testes de navegador usam mocks e verificam selos, botões bloqueados e confirmação explícita sem VM.
- Não foram enviados pedidos, separações, cancelamentos ou abastecimentos reais para validar este piloto.
