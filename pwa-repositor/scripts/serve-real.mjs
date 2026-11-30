import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, sep, extname } from 'node:path';
import { Readable } from 'node:stream';

// Same-origin bridge: the browser never receives server or VM credentials.
const backend = new URL(process.env.CD_BACKEND_URL || 'https://invalid.local');
if (!process.env.CD_BACKEND_URL || backend.protocol !== 'https:' || backend.username || backend.password || backend.search || backend.hash || backend.pathname !== '/') {
  throw Error('Configure CD_BACKEND_URL com a origem HTTPS publicada do Logística.');
}
const root = fileURLToPath(new URL('../dist/', import.meta.url));
const port = Number(process.env.CD_LOCAL_PORT || 5190);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const browserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36';
const error = (res, status, message) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ error: message }));
};

// An auth failure from the application is expected. A hosting login page is not.
const probe = await fetch(new URL('/api/pwa/me', backend), { headers: { 'User-Agent': browserAgent, Accept: '*/*' }, redirect: 'manual', signal: AbortSignal.timeout(20000) });
const probeBody = await probe.json().catch(() => null);
if (probe.status !== 401 || typeof probeBody?.error !== 'string') {
  throw Error(`O backend do Logística não disponibiliza a API autenticada neste endereço (HTTP ${probe.status}). Atualize a publicação ou forneça a origem correta.`);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/pwa/')) {
      if (!['GET', 'POST'].includes(req.method)) return error(res, 405, 'Método não permitido.');
      if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return error(res, 403, 'Origem não autorizada.');
      const headers = new Headers();
      headers.set('user-agent', req.headers['user-agent'] || browserAgent);
      for (const name of ['cookie', 'content-type', 'accept', 'x-youmart-pwa', 'x-youmart-geral-token']) {
        if (typeof req.headers[name] === 'string') headers.set(name, req.headers[name]);
      }
      if (req.headers.origin) headers.set('origin', backend.origin);
      let body;
      if (req.method === 'POST') {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 400000) return error(res, 413, 'Solicitação muito grande.');
          chunks.push(chunk);
        }
        body = Buffer.concat(chunks);
      }
      const controller = new AbortController();
      res.on('close', () => controller.abort());
      const timeout = setTimeout(() => controller.abort(), 90000);
      let upstream;
      try {
        upstream = await fetch(new URL(url.pathname + url.search, backend), { method: req.method, headers, body, redirect: 'manual', signal: controller.signal });
      } finally { clearTimeout(timeout); }
      const contentType = upstream.headers.get('content-type') || '';
      if (!contentType.includes('application/json') && !contentType.includes('text/event-stream')) return error(res, 502, 'O backend do Logística não respondeu como API.');
      res.statusCode = upstream.status;
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'no-store');
      const cookies = upstream.headers.getSetCookie();
      // Only the explicitly enabled LAN test mode may adapt secure upstream cookies.
      const localHttp = process.env.CD_LOCAL_HOST === '0.0.0.0' && req.headers['x-forwarded-proto'] !== 'https';
      if (cookies.length) res.setHeader('Set-Cookie', localHttp ? cookies.map(c => c.replace(/;\s*Secure\b/gi, '')) : cookies);
      if (upstream.body) Readable.fromWeb(upstream.body).on('error', () => res.destroy()).pipe(res);
      else res.end();
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) return error(res, 405, 'Método não permitido.');
    // The real entry point never selects the isolated demo, even from an old shortcut.
    if (url.searchParams.has('demo')) {
      url.searchParams.delete('demo');
      res.writeHead(302, { Location: url.pathname + url.search, 'Cache-Control': 'no-store' });
      res.end();
      return;
    }
    const file = resolve(root, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(root.endsWith(sep) ? root : root + sep)) return error(res, 404, 'Arquivo não encontrado.');
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch (e) {
    if (!res.headersSent) error(res, e?.code === 'ENOENT' ? 404 : 502, e?.code === 'ENOENT' ? 'Arquivo não encontrado.' : 'Não foi possível conectar ao Logística. Tente novamente.');
    else res.destroy();
  }
});
server.listen(port, process.env.CD_LOCAL_HOST || '127.0.0.1', () => console.log(`PWA REAL: http://127.0.0.1:${port} | backend ${backend.origin} | sem dados demonstrativos`));
