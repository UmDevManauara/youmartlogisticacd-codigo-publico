// Isolated database: npm install --prefix .local/pglite @electric-sql/pglite
import { readFile } from "node:fs/promises";
import { PGlite } from "../.local/pglite/node_modules/@electric-sql/pglite/dist/index.js";
import assert from "node:assert/strict";
const db = new PGlite();
try {
  await db.exec("create role anon;create role authenticated;create role service_role;");
  const base = await readFile("drizzle/migrations/0008_pwa_cd.sql", "utf8");
  await db.exec(base.slice(0, base.indexOf("CREATE FUNCTION public.cd_ativar_aparelho")));
  await db.exec(await readFile("supabase/driver-workflow.sql", "utf8"));
  await db.exec(await readFile("supabase/driver-test-mode.sql", "utf8"));
  await db.exec(await readFile("supabase/driver-local-routes.sql", "utf8"));
  await db.exec(
    `create table equipe_operacao_cd(user_id uuid,perfil text,ativo boolean);create table cd_vm_estados(operacao_id uuid,status text);create table cd_abastecimento_vm(operacao_id uuid,estado text);create table cd_rotas_encerramentos(sessao_id uuid);`,
  );
  const active = await readFile("drizzle/migrations/0026_cd_manifesto_pedidos_ativos.sql", "utf8");
  await db.exec(
    active.slice(
      active.indexOf("create function cd_motorista_operacoes_da_carga"),
      active.indexOf("create or replace function public.cd_motorista_manifesto") >= 0
        ? active.indexOf("create or replace function public.cd_motorista_manifesto")
        : active.indexOf("create or replace function cd_motorista_manifesto"),
    ),
  );
  await db.exec(
    await readFile("drizzle/migrations/0036_cd_driver_replay_after_supply.sql", "utf8"),
  );
  await db.exec(await readFile("drizzle/migrations/0059_cd_route_beverages.sql", "utf8"));
  const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    route = id(1),
    actor = id(2),
    driver = id(3),
    ops = [id(10), id(11)];
  const date = (await db.query("select (now() at time zone 'America/Manaus')::date::text d"))
    .rows[0].d;
  const stops = ops.map((_, i) => ({ id: id(20 + i), routeId: route, vmLocationIds: [i + 1] }));
  await db.query(
    "insert into cd_motorista_testes(id,token_hash,gestor_id,ator_id,rota) values($1,'hash',$2,$2,$3)",
    [
      route,
      actor,
      JSON.stringify({ date, routeOnly: true, driver: { id: driver, userId: actor }, stops }),
    ],
  );
  for (let i = 0; i < ops.length; i++)
    await db.query(
      `insert into cd_operacoes(id,vm_id,local_id,local_nome,data_rota,etapa,rota_local_sessao,dados,original,criado_por) values($1,$2,$3,'Loja',$4,'estoque_pronto',$5,$6,'{}',$7)`,
      [
        ops[i],
        8000000000200 + i,
        String(i + 1),
        date,
        route,
        JSON.stringify({
          status: "separated",
          packs: [],
          boxes: [
            { code: `BF-${i}`, kind: "beverage", status: "closed", items: { water: 6 } },
            { code: `BOX-${i}`, status: "closed", items: { food: 1 } },
          ],
        }),
        actor,
      ],
    );
  const manifest = ops.map((id, i) => ({ id, codes: [`BF-${i}`] }));
  const call = (m) =>
    db.query("select cd_bebidas_embarcar($1,$2,$3,$4,$5,now(),$6)", [
      route,
      actor,
      driver,
      date,
      id(30),
      JSON.stringify(m),
    ]);
  await assert.rejects(call([{ ...manifest[0], codes: ["BOX-0"] }, manifest[1]]));
  assert.equal((await db.query("select count(*)::int n from cd_motorista_cargas")).rows[0].n, 0);
  await call(manifest);
  await call(manifest);
  assert.deepEqual(
    (await db.query("select coletadas from cd_motorista_cargas order by operacao_id")).rows.map(
      (r) => r.coletadas,
    ),
    [["BF-0"], ["BF-1"]],
  );
  assert.equal((await db.query("select count(*)::int n from cd_motorista_eventos")).rows[0].n, 2);
  await db.query("update cd_motorista_cargas set saiu_em=now()");
  await assert.rejects(call(manifest), /Embarque encerrado/);
  console.log(
    "PASS: real driver event function, beverage-only atomic boarding, regular boxes untouched, idempotency and departed-route gate.",
  );
} catch (e) {
  console.error(e.message, e.where || "");
  process.exitCode = 1;
} finally {
  await db.close();
}
