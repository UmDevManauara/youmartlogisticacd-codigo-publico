# Catálogo compartilhado do Logística

O abastecimento lê códigos e fotos do banco do Logística. O catálogo não contém saldos, PAR nem quantidades esperadas enviados ao operador. A lista de produtos permitidos continua específica de cada loja.

- `POST /api/public/catalog/refresh`: inicia uma execução horária, sem duplicar uma execução ativa.
- `POST /api/public/catalog/tick`: processa pequenos blocos da fila. Ambos exigem `authenticateCronRequest`; não são endpoints públicos de administração.
- Produtos: primeira carga paginada; seguintes usam `start_updated`, com sobreposição e `include_deleted=true`.
- Instalações e planogramas: atualizados em segundo plano para todas as lojas cadastradas no Logística.
- Fotos: bytes copiados para `cd-product-images`, com nome baseado no hash do conteúdo. Falha de foto preserva a foto anterior; referências pendentes são tentadas novamente nos próximos ciclos.
- O PWA recebe somente diferenças ao abrir a loja. Fotos armazenadas são baixadas em segundo plano para cache offline limitado a 350 arquivos.
- Código não encontrado no catálogo pode ser consultado pontualmente no VM, com validação da disponibilidade na loja.

Em **Gestão de Locais → Catálogo e fotos dos produtos**, o gestor consulta a última conclusão e solicita atualização. O botão coloca trabalho na fila; não bloqueia a tela até concluir.

## Diagnóstico remoto

As tabelas do catálogo e da fila são privadas e acessíveis pelo backend. Exemplos para consulta administrativa:

```sql
select produtos_ate, ultima_tentativa, ultimo_sucesso from cd_catalog_state;
select tipo, status, count(*) from cd_catalog_tasks group by tipo, status;
select tipo, tentativas, erro from cd_catalog_tasks where erro is not null;
select count(*) produtos, count(foto_url) fotos_copiadas from cd_catalog_products;
select evento, nivel, detalhes, criado_em from cd_diagnosticos
where evento like 'catalog.background.%' order by criado_em desc limit 30;
```

Uma execução só avança o marcador de sucesso após concluir os dados de produtos e lojas. Fotos são processadas também entre blocos de metadados e não impedem o próximo ciclo horário. Uma falha no VM mantém dados já salvos e tenta novamente usando leases e fila persistente.

Todas as chamadas desta sincronização ao VM são GET. Nenhum estoque real é movimentado.
