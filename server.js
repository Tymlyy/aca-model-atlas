// ACA Model Atlas: serves the dashboard and a live copy of the Business Process Studio data.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8080;
const STUDIO_URL = process.env.STUDIO_URL || 'https://studio-production-82a9829a.up.railway.app/';
const CACHE_MS = 5 * 60 * 1000;
let cache = null, cachedAt = 0, pending = null;

function readJsonScript(html, id) {
  const m = html.match(new RegExp('<script[^>]*id="' + id + '"[^>]*>([\\s\\S]*?)</script>'));
  return m ? JSON.parse(m[1]) : null;
}

async function loadStudio() {
  if (cache && Date.now() - cachedAt < CACHE_MS) return cache;
  if (pending) return pending;
  pending = (async () => {
    const res = await fetch(STUDIO_URL, { headers: { 'user-agent': 'aca-model-atlas' } });
    if (!res.ok) throw new Error('Studio answered ' + res.status);
    const html = await res.text();
    const lib = readJsonScript(html, 'library-data');
    const atlas = readJsonScript(html, 'atlas-data');
    if (!lib || !atlas) throw new Error('Studio data not found in the page');
    const fx = (lib.functions || []).map(f => typeof f === 'string' ? f : (f.name || f.title || ''));
    const links = {};
    (atlas.procs || []).forEach(p => { links[p.id] = p.L || []; });
    const procs = (lib.processes || []).map(q => ({
      number: q.number,
      title: q.title,
      fx: fx.indexOf(q.function),
      L: links[q.id] || [],
      iso: [(q.iso && q.iso.primary) || '', (q.iso && q.iso.clauses) || []]
    }));
    const params = (atlas.params || []).map(p => ({ n: p.n, lv: p.lv, sh: p.sh || [], col: p.col || [], sec: p.sec || '', a: p.a || [] }));
    const isoc = ((lib.assure && lib.assure.clauses) || []).map(c => [c.c, c.name]);
    cache = { at: new Date().toISOString(), model: atlas.meta && atlas.meta.model, fx, procs, params, isoc };
    cachedAt = Date.now();
    return cache;
  })();
  try { return await pending; } finally { pending = null; }
}

const page = path.join(__dirname, 'index.html');

http.createServer(async (req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (url === '/studio.json') {
    try {
      const data = await loadStudio();
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(data));
    } catch (e) {
      res.writeHead(502, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ error: String(e.message || e) }));
    }
    return;
  }
  if (url === '/' || url === '/index.html') {
    fs.readFile(page, (err, buf) => {
      if (err) { res.writeHead(500); res.end('Page not found'); return; }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
      res.end(buf);
    });
    return;
  }
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('Not found');
}).listen(PORT, () => console.log('ACA Model Atlas on port ' + PORT));
