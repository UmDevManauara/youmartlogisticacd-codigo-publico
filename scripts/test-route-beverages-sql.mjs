// Isolated database: npm install --prefix .local/pglite @electric-sql/pglite
import { readFile } from "node:fs/promises";
import { PGlite } from "../.local/pglite/node_modules/@electric-sql/pglite/dist/index.js";
import assert from "node:assert/strict";
const db = new PGlite();
try {
  await db.exec("create role anon;create role authenticated;create role service_role;");
  const base = await readFile("drizzle/migrations/0008_pwa_cd.sql", "utf8");
  await db.exec(base.slice(0, base.indexOf("CREATE FUNCTION public.cd_ativar_aparelho")));
  const fn = base.slice(
    base.indexOf("CREATE FUNCTION public.cd_gravar("),
    base.indexOf("CREATE FUNCTION public.cd_sync_lock("),
  );
  await db.exec(fn);
  await db.exec(
    `create table equipe_operacao_cd(user_id uuid primary key,perfil text,ativo boolean);create table cd_motorista_testes(id uuid primary key,ativo boolean,expira_em timestamptz,rota jsonb);alter table cd_operacoes add column rota_local_sessao uuid;alter table cd_operacoes add column teste boolean default false;create table cd_vm_estados(operacao_id uuid,status text);create table cd_motorista_cargas(operacao_id uuid,teste_sessao uuid,saiu_em timestamptz,coletadas text[]);`,
  );
  await db.exec(await readFile("drizzle/migrations/0059_cd_route_beverages.sql", "utf8"));
  const route = "00000000-0000-4000-8000-000000000001",
    actor = "00000000-0000-4000-8000-000000000002",
    device = "00000000-0000-4000-8000-000000000003",
    batch = "00000000-0000-4000-8000-000000000004";
  await db.query(
    `insert into cd_motorista_testes values($1,true,now()+interval '1 day','{"routeOnly":true}');`,
    [route],
  );
  await db.query("insert into equipe_operacao_cd values($1,'separador',true)", [actor]);
  await db.query(
    "insert into cd_dispositivos(id,nome,secret_id,ativado_por) values($1,'Teste',$1,$2)",
    [device, actor],
  );
  const ops = ["00000000-0000-4000-8000-000000000005", "00000000-0000-4000-8000-000000000006"];
  for (let i = 0; i < ops.length; i++)
    await db.query(
      `insert into cd_operacoes(id,vm_id,local_id,local_nome,data_rota,rota_local_sessao,liberada,dados,original,criado_por) values($1,$2,$3,'Loja',current_date,$4,true,'{"status":"pending","boxes":[]}','{}',$5)`,
      [ops[i], 8000000000100 + i, String(i), route, actor],
    );
  const items = ops.map((operationId) => ({
    operationId,
    revision: 0,
    pick: { status: "separated", boxes: [], entries: {}, products: [] },
  }));
  const run = (items) =>
    db.query("select cd_bebidas_confirmar($1,$2,$3,$4,$5,$6)", [
      batch,
      route,
      actor,
      device,
      "hash",
      JSON.stringify(items),
    ]);
  await assert.rejects(run([items[0], { ...items[1], revision: 99 }]));
  assert.deepEqual(
    (await db.query("select revisao from cd_operacoes order by id")).rows.map((r) => r.revisao),
    [0, 0],
    "transaction rolls all orders back",
  );
  await run(items);
  await run(items);
  assert.deepEqual(
    (await db.query("select revisao from cd_operacoes order by id")).rows.map((r) => r.revisao),
    [1, 1],
    "idempotent repeat does not reapply",
  );
  assert.equal((await db.query("select count(*)::int n from cd_bebidas_lotes")).rows[0].n, 1);
  await assert.rejects(
    db.query("select cd_bebidas_confirmar($1,$2,$3,$4,$5,$6)", [
      batch,
      route,
      device,
      device,
      "hash",
      JSON.stringify(items),
    ]),
  );
  console.log(
    "PASS: PostgreSQL migration, atomic rollback across stores, batch replay, actor protection.",
  );
} finally {
  await db.close();
}
