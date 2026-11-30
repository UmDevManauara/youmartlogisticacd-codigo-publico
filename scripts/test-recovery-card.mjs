import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const require = createRequire(resolve("pwa-repositor/package.json"));
const { build } = require("esbuild");
const bundle = await build({
  stdin: {
    contents: `import React from 'react';import{createRoot}from'react-dom/client';import Management from './src/features/picklist-cd/cd-management';createRoot(document.getElementById('root')).render(<Management view={new URLSearchParams(location.search).get('view')||'separacao'}/>);`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  write: false,
  outdir: ".local/modal-test",
  format: "esm",
  platform: "browser",
  jsx: "automatic",
  alias: { "@": resolve("src") },
  plugins: [
    {
      name: "fixtures",
      setup(b) {
        b.onResolve({ filter: /^@tanstack\/react-start$/ }, () => ({
          path: "start",
          namespace: "fixture",
        }));
        b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents: "export const useServerFn=fn=>fn;",
        }));
        b.onLoad({ filter: /cd-api\.ts$/ }, () => ({
          contents: "export const cdCall=(path,body)=>window.__api(path,body);",
          loader: "js",
        }));
        b.onLoad({ filter: /geral-auth\.ts$/ }, () => ({
          contents:
            "export const geralAuth=()=>({auth:{getSession:async()=>({data:{session:null}})}});",
          loader: "js",
        }));
        b.onLoad({ filter: /\.functions\.ts$/ }, async (args) => ({
          contents: [
            ...(await readFile(args.path, "utf8")).matchAll(
              /export\s+(?:async\s+)?(?:const|function)\s+(\w+)/g,
            ),
          ]
            .map((m) => `export const ${m[1]}=input=>window.__fn('${m[1]}',input);`)
            .join("\n"),
          loader: "js",
        }));
      },
    },
  ],
});
const js = bundle.outputFiles.find((f) => f.path.endsWith(".js")).text,
  css = bundle.outputFiles.find((f) => f.path.endsWith(".css"))?.text || "";
const server = createServer((req, res) => {
  res.setHeader(
    "Content-Type",
    req.url === "/app.js" ? "text/javascript" : req.url === "/app.css" ? "text/css" : "text/html",
  );
  res.end(
    req.url.startsWith("/separacao/")
      ? "<p>Etiqueta de teste</p>"
      : req.url === "/app.js"
        ? js
        : req.url === "/app.css"
          ? css
          : '<meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{font-family:system-ui;margin:16px}.sr-only{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip:rect(0,0,0,0)}button{font:inherit} [hidden]{display:none!important}</style><link rel="stylesheet" href="/app.css"><div id="root"></div><script type="module" src="/app.js"></script>',
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 850 } });
  const errors = [];page.on("pageerror",e=>errors.push(e.message));
  await page.addInitScript(() => {
    const date = new Intl.DateTimeFormat("en-CA",{timeZone:"America/Manaus"}).format(new Date());
    const op = { id:"recovery",vm_id:8000000000099,local_id:"41",data_rota:date,rota:"",revisao:1,
      simulacao:true,liberada:true,etapa:"estoque_pronto",designar_nova_rota:true,
      recuperacao_caixa:{codigo:"AU-000002",origem_id:"recovery",local_encontrado:"found",local_encontrado_nome:"Youmart CD"},
      dados:{store:"Acacias Um 1",status:"separated",products:[],entries:{},boxes:[{id:"box",code:"AU-000002",status:"closed",items:{}}],packs:[]}}
    const completed = { ...op, id:"completed",local_id:"42",etapa:"abastecido",designar_nova_rota:false,recuperacao_caixa:undefined,
      divergencias_estoque:{extras:1,contagem:1,pendentes:2,resolvidas:0,total:2},
      vm_estado:{status:"applied",checkedAt:date},dados:{...op.dados,store:"Youmart CD"} };
    const old = {...completed,id:"old",local_id:"43",data_rota:"2020-01-01",dados:{...completed.dados,store:"Concluída antiga"}};
    const external = {...completed,id:"external",local_id:"44",etapa:"estoque_pronto",dados:{...completed.dados,store:"Aplicada fora do app"}};
    window.__api=async path=>path.startsWith("operations")?{operations:[op,completed,old,external]}:{devices:[]};
    window.__fn=async name=>name==="listarOcorrencias"?{occurrences:[],routes:[],summaries:[]}:[];
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const card = page.locator(".cd-card-recovery");await card.waitFor();
  assert.equal(await card.evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(37, 40, 46)","recovery black overrides ready orange");
  await card.getByText("Reprogramar rota",{exact:true}).waitFor();
  await card.getByText("Recoletar em Youmart CD",{exact:true}).waitFor();
  await card.hover();
  await page.waitForFunction(()=>getComputedStyle(document.querySelector(".cd-card-recovery")).backgroundColor==="rgb(23, 26, 31)");
  await page.screenshot({path:".local/merchandise-recovery-black-card.png"});
  await card.click();
  await page.getByRole("heading",{name:"Designar nova rota",exact:true}).waitFor();
  await page.goto(`http://127.0.0.1:${server.address().port}/?view=abastecimento`);
  await page.getByRole("heading",{name:"Abastecimento concluído",exact:true}).waitFor();
  await page.locator(".cd-card-delivered").getByText("Youmart CD",{exact:true}).waitFor();
  assert.equal(await page.locator(".cd-card").count(),1,"today's app-confirmed supply remains visible, old and external applications stay out");
  await page.getByRole("button",{name:"Produto adicionado (1) · Tratar",exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>JSON.parse(sessionStorage.getItem("youmart-stock-history-target"))),{storeId:"42",storeName:"Youmart CD",simulation:true},"badge routes to this store and preserves simulation scope");
  await page.getByRole("button",{name:"Diferença de contagem (1) · Tratar",exact:true}).waitFor();
  await page.screenshot({path:".local/merchandise-completed-supply.png"});
  assert.deepEqual(errors,[]);
  console.log("PASS: recovery card is black, stays dark on hover, identifies pickup location and opens route assignment.");
} finally {
  await browser.close();server.close();
}
