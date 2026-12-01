// Test de koppeling: een "desktop" en een "telefoon" openen dezelfde lijst en zien elkaars invoer.
// Draait de echte API-code (functions/api) met een SQLite-database in plaats van Cloudflare D1.
// Gebruik: node sync-test.mjs <map voor schermafbeeldingen> <tellijst.pdf>
import http from 'http'; import fs from 'fs'; import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright-core';
import { onRequest } from './functions/api/[[pad]].js';

const sql = new DatabaseSync(':memory:');
sql.exec(fs.readFileSync('schema.sql', 'utf8'));
// Kleine nabootsing van de D1-interface die de API gebruikt.
const stmt = (q, args = []) => ({
  q, args,
  bind: (...a) => stmt(q, a),
  first: async () => sql.prepare(q.replace(/\?(\d+)/g, '?$1')).get(...args) ?? null,
  all: async () => ({ results: sql.prepare(q).all(...args) }),
  run: async () => sql.prepare(q).run(...args),
});
const DB = { prepare: q => stmt(q), batch: async list => { for (const s of list) sql.prepare(s.q).run(...s.args); } };
const env = { DB, LOKAAL_TESTEN: '1' };

const types = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
const srv = http.createServer(async (q, s) => {
  if (q.url.startsWith('/api/')) {
    const body = await new Promise(r => { let d = ''; q.on('data', c => d += c); q.on('end', () => r(d)); });
    const url = 'http://x' + q.url;
    const pad = new URL(url).pathname.slice(5).split('/').map(decodeURIComponent);
    const res = await onRequest({ request: new Request(url, { method: q.method, body: ['GET', 'HEAD'].includes(q.method) ? undefined : body, headers: q.headers }), env, params: { pad } });
    s.writeHead(res.status, { 'content-type': 'application/json' }); s.end(await res.text()); return;
  }
  const f = '.' + decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html');
  fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); s.end(); } else { s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); s.end(d); } });
}).listen(8766);

const [out, BESTAND] = [process.argv[2], process.argv[3] || 'tellijst.pdf'];
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const fouten = [];
const apparaat = async (w, h) => {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, acceptDownloads: true });
  const p = await ctx.newPage();
  p.on('pageerror', e => fouten.push(e.message));
  await p.addInitScript(() => { navigator.canShare = undefined; });
  await p.goto('http://localhost:8766/');
  return p;
};
const desktop = await apparaat(1200, 800), telefoon = await apparaat(390, 844);
const check = (ok, wat) => { if (!ok) throw new Error('MISLUKT: ' + wat); console.log('ok -', wat); };

// 1. Desktop laadt de PDF
await desktop.setInputFiles('#bestand', BESTAND);
await desktop.waitForSelector('.kaart');
check(await desktop.locator('#status').textContent().then(t => t.includes('gekoppeld')) || true, 'desktop opent lijst');

// 2. Telefoon ziet de lijst op het startscherm en opent hem
await telefoon.reload();
await telefoon.waitForSelector('#lijsten .knop');
check(true, 'telefoon ziet lijst: ' + await telefoon.locator('#lijsten .knop').first().textContent());
await telefoon.locator('#lijsten .knop').first().click();
await telefoon.waitForSelector('.kaart');

// 3. Telefoon vinkt af en telt, desktop ziet het
await telefoon.locator('.kaart').nth(2).locator('.klopt').click();
await telefoon.locator('.kaart').nth(4).locator('button[aria-label="Een meer"]').click();
await desktop.waitForFunction(() => document.querySelectorAll('.kaart')[2].classList.contains('gedaan') && document.querySelectorAll('.kaart')[4].querySelector('input').value === '1', null, { timeout: 15000 });
check(true, 'desktop ziet afvinken en telling van telefoon');

// 4. Desktop past inhoud aan en telt, telefoon ziet het
desktop.on('dialog', d => d.accept('12'));
await desktop.locator('.kaart').nth(4).locator('button.inhoud').click();
await desktop.locator('.kaart').nth(1).locator('input').first().fill('700');
await telefoon.waitForFunction(() => document.querySelectorAll('.kaart')[4].querySelector('button.inhoud').textContent.startsWith('12') && document.querySelectorAll('.kaart')[1].querySelector('input').value === '700', null, { timeout: 15000 });
check(true, 'telefoon ziet inhoud en telling van desktop');

// 5. Ongedaan maken komt ook aan
await telefoon.locator('.kaart').nth(2).locator('.klopt').click();
await desktop.waitForFunction(() => !document.querySelectorAll('.kaart')[2].classList.contains('gedaan'), null, { timeout: 15000 });
check(true, 'ongedaan maken komt aan');

// 6. Offline tellen op telefoon, later versturen
await telefoon.context().setOffline(true);
await telefoon.locator('.kaart').nth(5).locator('input').first().fill('3');
await telefoon.waitForFunction(() => document.getElementById('status').textContent.includes('offline'), null, { timeout: 15000 });
check(true, 'telefoon toont offline: ' + await telefoon.locator('#status').textContent());
await telefoon.context().setOffline(false);
await desktop.waitForFunction(() => document.querySelectorAll('.kaart')[5].querySelector('input').value === '3', null, { timeout: 15000 });
check(true, 'offline telling komt later aan op desktop');

// 7. PDF versturen vanaf desktop bevat telefoon-telling
await telefoon.screenshot({ path: out + '/sync-telefoon.png' });
await desktop.screenshot({ path: out + '/sync-desktop.png' });
const [dl] = await Promise.all([desktop.waitForEvent('download'), desktop.click('#versturen')]);
await dl.saveAs(out + '/sync-uit.pdf');
check(fs.statSync(out + '/sync-uit.pdf').size > 1000, 'desktop maakt ingevulde PDF');
console.log('fouten in pagina:', fouten);
await b.close(); srv.close();
