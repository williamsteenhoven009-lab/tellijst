import * as pdfjs from './lib/pdf.min.mjs';
import { parseTellijst, eenheidInhoud, getal, nlGetal, vulPdfIn } from './tellijst.mjs';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('./lib/pdf.worker.min.mjs', import.meta.url).href;
const $ = id => document.getElementById(id);
const opslag = {
  lees: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  schrijf: (k, v) => {
    try { localStorage.setItem(k, JSON.stringify(v)); }
    catch { alert('Opslaan op deze telefoon is mislukt (geheugen vol?). Verstuur de lijst zo snel mogelijk.'); }
  },
};

let sessie = null;  // { bestand, pdf (base64), lijst, telling: {id: {n, los}} }
let inhoud = opslag.lees('inhoud', {});  // aangepaste verpakkingsinhoud per artikelnummer, blijft bewaard

$('naam').value = opslag.lees('naam', '');
$('naam').addEventListener('input', () => opslag.schrijf('naam', $('naam').value.trim()));

const oud = opslag.lees('sessie', null);
if (oud) {
  $('verder').textContent = `Verder tellen: ${oud.bestand}`;
  $('verder').classList.remove('verborgen');
  $('verder').onclick = () => { sessie = oud; toonLijst(); };
}

$('bestand').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  $('fout').textContent = 'Lijst inlezen…';
  try {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const lijst = await parseTellijst(pdfjs, bytes.slice());
    if (oud && oud.bestand === f.name && Object.keys(oud.telling).length &&
        confirm('Je was deze lijst al aan het tellen. Doorgaan waar je was?')) {
      sessie = oud;
    } else {
      if (oud && Object.keys(oud.telling).length && !confirm(`Je telling van "${oud.bestand}" wordt vervangen. Doorgaan?`)) { $('fout').textContent = ''; return; }
      sessie = { bestand: f.name, pdf: naarB64(bytes), lijst, telling: {} };
      opslag.schrijf('sessie', sessie);
    }
    $('fout').textContent = '';
    toonLijst();
  } catch (err) {
    $('fout').textContent = 'Kon deze PDF niet lezen: ' + err.message;
  }
});

$('terug').onclick = () => location.reload();
$('filter').onchange = $('zoek').oninput = () => tekenLijst();

// --- rekenen ---
function info(r) {
  const uw = eenheidInhoud(r.eenheid);
  const inh = inhoud[r.art] ?? uw;
  const soort = uw === 1 ? 'direct' : uw == null ? 'stuks' : 'pak';
  return { uw, inh, soort };
}
function uitkomst(r) {
  const t = sessie.telling[r.id];
  if (t?.klopt) return getal(r.berekend);  // afgevinkt: systeemaantal overnemen
  if (!t || (t.n === '' && t.los === '')) return null;
  const n = getal(t.n || 0), los = getal(t.los || 0);
  if (isNaN(n) || isNaN(los)) return NaN;
  const { uw, inh, soort } = info(r);
  if (soort === 'direct') return los;
  if (soort === 'stuks') return n;
  return (n * inh + los) / uw;  // omrekenen naar de eenheid van de lijst
}
const afwijking = (r, v) => v != null && Math.abs(v - getal(r.berekend)) > Math.max(0.02 * getal(r.berekend), 0.001);

// --- scherm ---
function toonLijst() {
  $('start').classList.add('verborgen');
  $('tellen').classList.remove('verborgen');
  const r0 = sessie.lijst.regels[0];
  $('titel').textContent = `${sessie.bestand.replace(/\.pdf$/i, '')} · ${r0.vest}`;
  tekenLijst();
}

function tekenLijst() {
  const zoek = $('zoek').value.trim().toLowerCase();
  const filter = $('filter').value;
  const main = $('lijst');
  main.innerHTML = '';
  let loc = null;
  for (const r of sessie.lijst.regels) {
    const v = uitkomst(r);
    if (zoek && !`${r.oms} ${r.art} ${r.lot} ${r.loc}`.toLowerCase().includes(zoek)) continue;
    if (filter === 'open' && v != null) continue;
    if (filter === 'afwijking' && !afwijking(r, v)) continue;
    if (r.loc !== loc) {
      loc = r.loc;
      const h = document.createElement('h2');
      h.className = 'loc';
      h.textContent = `Locatie ${loc}`;
      main.append(h);
    }
    main.append(kaart(r));
  }
  if (!main.children.length) main.innerHTML = '<p class="klein" style="text-align:center;margin-top:40px">Niets gevonden.</p>';
  voortgang();
}

function kaart(r) {
  const { uw, inh, soort } = info(r);
  const k = document.createElement('div');
  k.className = 'kaart';
  const t = sessie.telling[r.id] || { n: '', los: '' };
  const ber = getal(r.berekend);
  const pakNaam = r.eenheid.replace(/[\d,]+.*$/, '').toLowerCase() || 'stuk';
  const sys = soort === 'pak' ? ` ≈ ${nlKort(ber * uw)} kg` : '';
  k.innerHTML = `
    <div class="naam"></div>
    <div class="meta"></div>
    <div class="systeemrij"><div class="systeem klein">Systeem: <b>${esc(r.berekend)}</b> ${esc(r.eenheid)}${sys}</div><button class="klopt" type="button">✓ Klopt</button></div>
    <div class="invoer"></div>
    <div class="uitkomst" aria-live="polite"></div>`;
  k.querySelector('.naam').textContent = r.oms;
  k.querySelector('.meta').textContent = `${r.art} · lot ${r.lot}${r.tht ? ' · THT ' + r.tht : ''}`;
  const invoer = k.querySelector('.invoer');
  const klopt = k.querySelector('.klopt');
  klopt.onclick = () => {
    if (sessie.telling[r.id]?.klopt) delete sessie.telling[r.id];
    else {
      sessie.telling[r.id] = { n: '', los: '', klopt: true };
      if (nVeld) nVeld.value = '';
      if (losVeld) losVeld.value = '';
    }
    opslag.schrijf('sessie', sessie);
    werkBij();
  };

  const veld = (cls, waarde, label) => {
    const i = document.createElement('input');
    i.className = cls; i.value = waarde; i.inputMode = 'decimal'; i.setAttribute('aria-label', label);
    i.enterKeyHint = 'next';
    return i;
  };
  let nVeld = null, losVeld = null;
  if (soort !== 'direct') {
    const st = document.createElement('div');
    st.className = 'stepper';
    const min = document.createElement('button'); min.textContent = '−'; min.setAttribute('aria-label', 'Een minder');
    const plus = document.createElement('button'); plus.textContent = '+'; plus.setAttribute('aria-label', 'Een meer');
    nVeld = veld('', t.n, `Aantal ${pakNaam} ${r.oms}`);
    min.onclick = () => { nVeld.value = Math.max(0, (getal(nVeld.value) || 0) - 1); bewaar(); };
    plus.onclick = () => { nVeld.value = (getal(nVeld.value) || 0) + 1; bewaar(); };
    st.append(min, nVeld, plus);
    const lbl = document.createElement('span');
    lbl.className = 'klein';
    lbl.textContent = soort === 'pak' ? `${pakNaam} à` : pakNaam;
    invoer.append(st, lbl);
    if (soort === 'pak') {
      const ed = document.createElement('button');
      ed.className = 'inhoud' + (inhoud[r.art] != null ? ' aangepast' : '');
      ed.textContent = `${nlKort(inh)} kg ✎`;
      ed.title = 'Inhoud verpakking aanpassen';
      ed.onclick = () => {
        const nieuw = prompt(`Inhoud van één ${pakNaam} ${r.oms} in kg?\n(Lijst zegt ${nlKort(uw)} kg. Leeg laten = terug naar ${nlKort(uw)} kg.)`, nlKort(inh));
        if (nieuw === null) return;
        const g = getal(nieuw);
        if (nieuw.trim() === '' || g === uw) delete inhoud[r.art];
        else if (g > 0) inhoud[r.art] = g;
        else return alert('Vul een getal groter dan 0 in.');
        opslag.schrijf('inhoud', inhoud);
        tekenLijst();
      };
      invoer.append(ed);
    }
  }
  if (soort !== 'stuks') {
    const los = document.createElement('div');
    los.className = 'los';
    const eh = r.eenheid.toUpperCase().endsWith('L') && soort === 'direct' ? 'liter' : 'kg';
    losVeld = veld('', t.los, `${soort === 'pak' ? 'Losse' : 'Aantal'} ${eh} ${r.oms}`);
    const s1 = document.createElement('span'); s1.className = 'klein'; s1.textContent = soort === 'pak' ? '+ los' : '';
    const s2 = document.createElement('span'); s2.className = 'klein'; s2.textContent = eh;
    los.append(s1, losVeld, s2);
    invoer.append(los);
  }

  function bewaar() {
    sessie.telling[r.id] = { n: nVeld ? nVeld.value.trim() : '', los: losVeld ? losVeld.value.trim() : '' };
    if (sessie.telling[r.id].n === '' && sessie.telling[r.id].los === '') delete sessie.telling[r.id];
    opslag.schrijf('sessie', sessie);
    werkBij();
  }
  function werkBij() {
    const v = uitkomst(r);
    const u = k.querySelector('.uitkomst');
    const af = !!sessie.telling[r.id]?.klopt;
    klopt.classList.toggle('aan', af);
    klopt.setAttribute('aria-pressed', af);
    klopt.textContent = af ? '✓ Afgevinkt' : '✓ Klopt';
    klopt.title = af ? 'Tik nog eens om ongedaan te maken' : 'Aantal klopt met het systeem';
    k.classList.toggle('gedaan', v != null && !isNaN(v) && !afwijking(r, v));
    k.classList.toggle('afwijking', v != null && (isNaN(v) || afwijking(r, v)));
    if (v == null) { u.textContent = ''; u.className = 'uitkomst'; }
    else if (isNaN(v)) { u.textContent = 'Geen geldig getal'; u.className = 'uitkomst let'; }
    else {
      const kg = soort === 'pak' ? ` (${nlKort(v * uw)} kg)` : '';
      u.textContent = (sessie.telling[r.id]?.klopt ? 'Afgevinkt: ' : 'Geteld: ') + `${nlGetal(v)} ${r.eenheid}${kg}` + (afwijking(r, v) ? ` · verschil ${nlKort(v - ber)}` : ' ✓');
      u.className = 'uitkomst ' + (afwijking(r, v) ? 'let' : 'ok');
    }
    voortgang();
  }
  for (const i of [nVeld, losVeld].filter(Boolean)) {
    i.addEventListener('input', bewaar);
    i.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const alle = [...document.querySelectorAll('#lijst input')];
      const volgende = alle[alle.indexOf(i) + 1];
      if (volgende) { volgende.focus(); volgende.select(); } else i.blur();
    });
  }
  werkBij();
  return k;
}

function voortgang() {
  const regels = sessie.lijst.regels;
  const klaar = regels.filter(r => uitkomst(r) != null).length;
  $('voortgang').style.width = (100 * klaar / regels.length) + '%';
  $('versturen').textContent = `Klaar – PDF versturen (${klaar}/${regels.length} geteld)`;
}

// --- versturen ---
$('versturen').onclick = async () => {
  const regels = sessie.lijst.regels;
  const geteld = {};
  for (const r of regels) {
    const v = uitkomst(r);
    if (v != null && isNaN(v)) return alert(`Ongeldig getal bij ${r.oms} (${r.loc}). Pas dit eerst aan.`);
    if (v != null) geteld[r.id] = v;
  }
  const open = regels.length - Object.keys(geteld).length;
  if (open && !confirm(`${open} regel(s) zijn nog niet geteld en blijven leeg. Toch versturen?`)) return;
  const naam = $('naam').value.trim() || opslag.lees('naam', '');
  const knop = $('versturen');
  knop.disabled = true; knop.textContent = 'PDF maken…';
  try {
    const bytes = await vulPdfIn(window.PDFLib, vanB64(sessie.pdf), sessie.lijst, geteld, naam);
    const bestandsnaam = sessie.bestand.replace(/\.pdf$/i, '') + ' geteld.pdf';
    const file = new File([bytes], bestandsnaam, { type: 'application/pdf' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: bestandsnaam, text: `Tellijst ingevuld${naam ? ' door ' + naam : ''}.` }); }
      catch (e) { if (e.name !== 'AbortError') downloaden(file); }
    } else downloaden(file);
  } catch (err) {
    alert('PDF maken mislukt: ' + err.message);
  } finally {
    knop.disabled = false; voortgang();
  }
};

function downloaden(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

// --- hulpjes ---
function naarB64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); }
function vanB64(b64) { return Uint8Array.from(atob(b64), c => c.charCodeAt(0)); }
function nlKort(n) { return (Math.round(n * 100) / 100).toLocaleString('nl-NL', { maximumFractionDigits: 2 }); }
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
