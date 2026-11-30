// Isolated PostgreSQL engine; no live DB, credentials or operational changes.
// npm install --prefix <temporary-folder> @electric-sql/pglite
// PGLITE_MODULE=<temporary-folder>/node_modules/@electric-sql/pglite/dist/index.js
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import assert from "node:assert/strict";
const modulePath =
  process.env.PGLITE_MODULE ||
  join(
    process.env.TEMP,
    "youmart-driver-departure-sql/node_modules/@electric-sql/pglite/dist/index.js",
  );
const { PGlite } = await import(pathToFileURL(modulePath).href);
const db = new PGlite();
try {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create function gen_random_bytes(n integer) returns bytea language sql as $$ select decode(repeat(md5(random()::text),ceil(n/16.0)::int),'hex') $$;`);
  const base = await readFile("drizzle/migrations/0008_pwa_cd.sql", "utf8");
  await db.exec(base.slice(0, base.indexOf("CREATE FUNCTION public.cd_ativar_aparelho")));
  await db.exec(`alter table cd_operacoes drop constraint cd_operacoes_etapa_check;`);
  // Workflow references the session column at execution time, after these additive DDLs.
  await db.exec(await readFile("supabase/driver-workflow.sql", "utf8"));
  await db.exec(await readFile("supabase/driver-test-mode.sql", "utf8"));
  await db.exec(await readFile("supabase/driver-local-routes.sql", "utf8"));
  const migration = await readFile("drizzle/migrations/0014_cd_driver_departure.sql", "utf8");
  const normalize = (s) => s.replace(/\r\n/g, "\n").trim();
  assert.ok(
    normalize(migration).includes(
      normalize(await readFile("supabase/driver-departure.sql", "utf8")),
    ),
    "migration matches departure source",
  );
  assert.ok(
    normalize(migration).includes(
      normalize(await readFile("supabase/driver-workflow.sql", "utf8")),
    ),
    "migration matches event RPC",
  );
  assert.ok(
    normalize(migration).includes(
      normalize(await readFile("supabase/driver-local-routes.sql", "utf8")),
    ),
    "migration matches route binding locks",
  );
  await db.exec(migration);
  for (const name of ["driver-workflow", "driver-local-routes", "driver-departure"]) {
    const result = await db.exec(await readFile(`supabase/${name}.test.sql`, "utf8"));
    console.log(result.at(-1)?.rows);
  }
} catch (error) {
  console.error(error.message, error.where || "");
  process.exitCode = 1;
} finally {
  await db.close();
}
