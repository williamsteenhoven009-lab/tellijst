import http from 'http'; import fs from 'fs'; import path from 'path';
import { chromium } from 'playwright-core';
const types = { '.html':'text/html', '.mjs':'text/javascript', '.js':'text/javascript', '.pdf':'application/pdf' };
const srv = http.createServer((q, s) => { const f = '.' + decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html');
  fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); s.end(); } else { s.writeHead(200, {'content-type': types[path.extname(f)]||'application/octet-stream'}); s.end(d); } }); }).listen(8765);
const out = process.argv[2], BESTAND = process.argv[3] || 'tellijst.pdf';
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const p = await b.newPage({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type()==='error' && errs.push(m.text()));
p.on('dialog', d => d.accept(d.type()==='prompt' ? '12' : undefined));
await p.addInitScript(() => { navigator.canShare = undefined; });
await p.goto('http://localhost:8765/');
await p.fill('#naam', 'Test Teller');
await p.setInputFiles('#bestand', BESTAND);
await p.waitForSelector('.kaart');
console.log('kaarten', await p.locator('.kaart').count());
// eerste regels: verpakking + losse kg, direct in liters, plusknop
const k = i => p.locator('.kaart').nth(i);
await k(0).locator('input').first().fill('0'); await k(0).locator('input').nth(1).fill('1151');   // 1151 kg in IBC1360KG
await k(1).locator('input').first().fill('733');  // zonnebloemolie L
await k(4).locator('button[aria-label="Een meer"]').click(); await k(4).locator('button[aria-label="Een meer"]').click();
// derde product met verpakking: inhoud naar 12 kg (dialog), dan 3 stuks
const pak = () => p.locator('.kaart').filter({ has: p.locator('button.inhoud') }).nth(2);
await pak().locator('button.inhoud').click();
await pak().locator('input').first().fill('3');
// afvinken: derde regel neemt systeemaantal over
const ber3 = (await k(2).locator('.systeem b').textContent()).trim();
await k(2).locator('.klopt').click();
await k(2).scrollIntoViewIfNeeded();
await p.screenshot({ path: out + '/app-boven.png' });
await pak().scrollIntoViewIfNeeded();
await p.screenshot({ path: out + '/app-inhoud.png' });
const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#versturen')]);
await dl.saveAs(out + '/uit.pdf');
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
const d = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(out + '/uit.pdf')) }).promise;
const tekst = (await (await d.getPage(1)).getTextContent()).items.map(i => i.str);
if (tekst.filter(s => s === ber3).length !== 2) throw new Error('afgevinkte waarde ' + ber3 + ' niet in kolom Geteld');
console.log('afvinken OK', ber3);
// Render pagina 1 van het resultaat
const p2 = await b.newPage({ viewport: { width: 1300, height: 900 } });
await p2.goto('http://localhost:8765/index.html');
await p2.evaluate(async (b64) => {
  const pdfjs = await import('/lib/pdf.min.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = '/lib/pdf.worker.min.mjs';
  const doc = await pdfjs.getDocument({ data: Uint8Array.from(atob(b64), c => c.charCodeAt(0)) }).promise;
  const pg = await doc.getPage(1); const vp = pg.getViewport({ scale: 1.5 });
  const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; c.id='cv';
  document.body.innerHTML=''; document.body.append(c); await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
}, fs.readFileSync(out + '/uit.pdf').toString('base64'));
await p2.locator('#cv').screenshot({ path: out + '/uit-p1.png' });
console.log('errors', errs);
await b.close(); srv.close();
