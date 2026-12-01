// Testserver: draait de app + de echte API-code op deze computer, met SQLite in plaats van Cloudflare D1.
// Zo kun je desktop en telefoon (zelfde wifi) samen testen zonder Cloudflare-account.
// Gebruik: node testserver.mjs   (data blijft bewaard in testdata.sqlite)
import http from 'http'; import fs from 'fs'; import path from 'path'; import os from 'os';
import { fileURLToPath } from 'url';
import { DatabaseSync } from 'node:sqlite';
import { onRequest } from './functions/api/[[pad]].js';

const map = path.dirname(fileURLToPath(import.meta.url));
const types = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
const BESTANDEN = new Set(['index.html', 'app.mjs', 'tellijst.mjs', 'sw.js', 'manifest.json', 'icoon-192.png', 'icoon-512.png',
  'lib/pdf.min.mjs', 'lib/pdf.worker.min.mjs', 'lib/pdf-lib.min.js']);

export function start(poort, dbBestand = ':memory:') {
  const sql = new DatabaseSync(dbBestand);
  sql.exec(fs.readFileSync(path.join(map, 'schema.sql'), 'utf8'));
  // Kleine nabootsing van de D1-interface die de API gebruikt.
  const stmt = (q, args = []) => ({
    q, args,
    bind: (...a) => stmt(q, a),
    first: async () => sql.prepare(q).get(...args) ?? null,
    all: async () => ({ results: sql.prepare(q).all(...args) }),
    run: async () => sql.prepare(q).run(...args),
  });
  const env = {
    DB: { prepare: q => stmt(q), batch: async list => { for (const s of list) sql.prepare(s.q).run(...s.args); } },
    LOKAAL_TESTEN: '1',
  };
  return http.createServer(async (q, s) => {
    try {
      if (q.url.startsWith('/api/')) {
        const chunks = []; for await (const c of q) chunks.push(c);
        const url = 'http://x' + q.url;
        const pad = new URL(url).pathname.slice(5).split('/').map(decodeURIComponent);
        const res = await onRequest({ request: new Request(url, { method: q.method, body: ['GET', 'HEAD'].includes(q.method) ? undefined : Buffer.concat(chunks), headers: q.headers }), env, params: { pad } });
        s.writeHead(res.status, { 'content-type': 'application/json' }); s.end(await res.text()); return;
      }
      // Alleen de app-bestanden serveren, niets anders uit deze map (zoals PDF's).
      const f = decodeURIComponent(q.url.split('?')[0]).replace(/^\//, '') || 'index.html';
      if (!BESTANDEN.has(f)) { s.writeHead(404); s.end(); return; }
      s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' });
      fs.createReadStream(path.join(map, f)).pipe(s);
    } catch (e) { s.writeHead(500); s.end(String(e.message)); }
  }).listen(poort);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const poort = 8766;
  start(poort, path.join(map, 'testdata.sqlite'));
  const ips = Object.values(os.networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal).map(i => i.address);
  console.log('Testserver draait. Open op deze computer: http://localhost:' + poort);
  for (const ip of ips) console.log('Op je telefoon (zelfde wifi): http://' + ip + ':' + poort);
}
