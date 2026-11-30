// Isolated transport check; never calls the VM or the real Logística backend.
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { once } = require('node:events');
const source = pathToFileURL(path.resolve(__dirname, 'serve-real.mjs')).href;
(async () => {
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    globalThis.fetch = async (url, options = {}) => {
      if (new URL(url).origin !== 'https://backend.example') throw Error('Unexpected upstream');
      if (new URL(url).pathname === '/api/pwa/me') return Response.json({error:'Entre novamente'},{status:401});
      if (new URL(url).pathname === '/api/pwa/login') {
        if (options.headers.get('origin') !== 'https://backend.example' || options.headers.get('x-youmart-pwa') !== '1') return Response.json({error:'headers'}, {status:400});
        return Response.json({ok:true}, {headers:{'Set-Cookie':'ym_cd_access=test-only; HttpOnly; Secure; SameSite=Lax; Path=/api/pwa'}});
      }
      if (new URL(url).pathname === '/api/pwa/operations') return Response.json({cookie:options.headers.get('cookie')});
      return new Response('<html>Hosting login</html>',{headers:{'Content-Type':'text/html'}});
    };
    await import(${JSON.stringify(source)});
  `], { env: { ...process.env, CD_BACKEND_URL: 'https://backend.example', CD_LOCAL_PORT: '5192', CD_LOCAL_HOST: '0.0.0.0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', d => stderr += d);
  try {
    await Promise.race([
      once(child.stdout, 'data'),
      once(child, 'exit').then(() => { throw Error(stderr || 'Proxy failed to start'); }),
      new Promise((_, reject) => { const timer = setTimeout(() => reject(Error('Startup timeout')), 10000); timer.unref(); }),
    ]);
    const base = 'http://127.0.0.1:5192';
    const redirect = await fetch(base + '/?demo=1', {redirect:'manual'});
    assert.equal(redirect.status, 302);
    assert.equal(redirect.headers.get('location'), '/');
    const login = await fetch(base + '/api/pwa/login', {method:'POST', headers:{origin:base, 'content-type':'application/json', 'x-youmart-pwa':'1'},body:'{}'});
    assert.equal(login.status, 200);
    assert.match(login.headers.get('set-cookie'), /HttpOnly/);
    assert.doesNotMatch(login.headers.get('set-cookie'), /;\s*Secure\b/i);
    const httpsLogin = await fetch(base + '/api/pwa/login', {method:'POST',headers:{origin:base, 'x-youmart-pwa':'1', 'x-forwarded-proto':'https'},body:'{}'});
    assert.match(httpsLogin.headers.get('set-cookie'), /HttpOnly; Secure/);
    const operations = await fetch(base + '/api/pwa/operations', {headers:{cookie:'ym_cd_access=test-only'}});
    assert.equal((await operations.json()).cookie, 'ym_cd_access=test-only');
    const wrongOrigin = await fetch(base + '/api/pwa/login', {method:'POST',headers:{origin:'https://other.example'}});
    assert.equal(wrongOrigin.status, 403);
    const hostingLogin = await fetch(base + '/api/pwa/other');
    assert.equal(hostingLogin.status, 502);
    assert.equal(hostingLogin.headers.get('cache-control'), 'no-store');
    assert.match((await hostingLogin.json()).error, /Logística/);
    const { chromium } = require('playwright');
    const localIp = Object.values(require('node:os').networkInterfaces()).flat().find(n => n && n.family === 'IPv4' && !n.internal && /^192\.168\./.test(n.address))?.address;
    assert.ok(localIp, 'LAN interface required for insecure-origin regression');
    const browser = await chromium.launch({channel:'msedge',headless:true});
    try {
      const page = await browser.newPage({viewport:{width:390,height:844}});
      const errors=[]; page.on('pageerror',e=>errors.push(e.message));
      const lan = 'http://' + localIp + ':5192';
      await page.goto(lan);
      await page.getByRole('button',{name:'Entrar',exact:false}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Instalar PWA',exact:true}).count(),0);
      assert.equal(await page.locator('link[rel="manifest"]').count(),1,'Browser retains native installation metadata');
      assert.equal(await page.evaluate(()=>window.isSecureContext),false);
      assert.equal(await page.evaluate(()=>typeof crypto.randomUUID),'undefined');
      const echoed = await page.evaluate(async () => {
        await fetch('/api/pwa/login',{method:'POST',headers:{'x-youmart-pwa':'1'},body:'{}'});
        return (await (await fetch('/api/pwa/operations')).json()).cookie;
      });
      assert.equal(echoed,'ym_cd_access=test-only','LAN browser must retain and send the login cookie');
      assert.deepEqual(errors,[]);
      await page.screenshot({path:require('node:os').tmpdir()+'/youmart-pwa-install-lan.png'});
    } finally { await browser.close(); }
    console.log('PASS: real-mode bridge preserves auth cookies, rewrites validated origin, rejects hosting pages and removes demo query. No live provider calls.');
  } finally { child.kill(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
