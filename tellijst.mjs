// Leest een Inventarisatielijst-PDF (zelfde opmaak voor alle vestigingen) en geeft de regels terug,
// inclusief positie op de pagina zodat het getelde aantal later in het origineel geschreven kan worden.
const KOPPEN = [
  ['datum', 'datum'], ['doc', 'Documentnr.'], ['art', 'Artikelnr.'], ['oms', 'Omschrijving'],
  ['vest', 'Vestiging'], ['loc', 'Opslaglocatie'], ['lot', 'Lotnr.'], ['tht', 'THT'],
  ['eenheid', 'eenheid'], ['berekend', '(Berekend)'], ['geteld', '(Geteld)'],
];
const DATUM = /^\d{2}-\d{2}-\d{4}$/;

export async function parseTellijst(pdfjs, bytes) {
  const doc = await pdfjs.getDocument({ data: bytes, isEvalSupported: false }).promise;
  const regels = [];
  let kop = '', teller = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const items = (await page.getTextContent()).items
      .filter(i => i.str && i.str.trim())
      .map(i => ({ s: i.str.trim(), x: i.transform[4], y: i.transform[5], w: i.width }));

    // Kolomgrenzen uit de koptekst halen, zodat een iets andere opmaak per vestiging ook werkt.
    const kopY = items.find(i => i.s === '(Geteld)')?.y;
    if (kopY == null) throw new Error(`Pagina ${p}: geen kolom "Aantal (Geteld)" gevonden – is dit een tellijst?`);
    const start = {};
    for (const [k, txt] of KOPPEN) {
      const h = items.find(i => i.s === txt && Math.abs(i.y - kopY) < 15);
      if (!h) throw new Error(`Pagina ${p}: kolom "${txt}" niet gevonden.`);
      start[k] = h.x - 8;
    }
    start.datum = -1;
    start.berekend = start.eenheid + 40; // getallen staan rechts uitgelijnd
    const kolommen = Object.entries(start).sort((a, b) => a[1] - b[1]);
    const kolomVan = x => kolommen.filter(([, s]) => s <= x).pop()[0];

    const t = items.find(i => i.s.startsWith('Teller'));
    if (t) teller.push({ page: p - 1, x: t.x + t.w + 8, y: t.y });
    if (p === 1) kop = items.find(i => /^\d+\s/.test(i.s) && i.y > kopY + 30 && i.x < 100)?.s || '';

    const ankers = items.filter(i => DATUM.test(i.s) && i.x < start.doc && i.y < kopY - 5);
    const rijen = ankers.map(a => ({ y: a.y, cel: {} }));
    for (const it of items) {
      if (it.y >= kopY - 5 || !rijen.length) continue;
      // Item hoort bij de dichtstbijzijnde regel (lotnummers lopen soms over twee regels).
      let best = null;
      for (const r of rijen) if (!best || Math.abs(r.y - it.y) < Math.abs(best.y - it.y)) best = r;
      if (Math.abs(best.y - it.y) > 12) continue;
      const k = kolomVan(it.x);
      best.cel[k] = best.cel[k] ? best.cel[k] + ' ' + it.s : it.s;
    }
    for (const r of rijen) {
      const c = r.cel;
      regels.push({
        id: regels.length, page: p - 1, y: r.y, gx: start.geteld, datum: c.datum || '', doc: c.doc || '',
        art: c.art || '', oms: c.oms || '', vest: c.vest || '', loc: c.loc || '', lot: c.lot || '',
        tht: c.tht || '', eenheid: c.eenheid || '', berekend: c.berekend || '',
      });
    }
  }
  if (!regels.length) throw new Error('Geen telregels gevonden in deze PDF.');
  return { kop, teller, regels };
}

// "ZAK25KG" -> 25, "POT700GR" -> 0.7, "DOOS11,68K" -> 11.68, "KG"/"L" -> 1, "DOOS10" -> null (onbekend)
export function eenheidInhoud(eenheid) {
  const e = eenheid.toUpperCase().replace(/\s/g, '');
  if (e === 'KG' || e === 'L') return 1;
  const m = e.match(/(\d+(?:,\d+)?)(KG|K|GR|G|L)$/);
  if (!m) return null;
  const n = parseFloat(m[1].replace(',', '.'));
  return m[2] === 'GR' || m[2] === 'G' ? n / 1000 : n;
}

export const getal = s => parseFloat(String(s).replace(/\./g, '').replace(',', '.'));

// Zelfde notatie als de lijst: komma, max 5 decimalen, minstens 1 decimaal ("2,0").
export function nlGetal(n) {
  const r = Math.round(n * 1e5) / 1e5;
  let s = r.toFixed(5).replace(/0+$/, '');
  if (s.endsWith('.')) s += '0';
  return s.replace('.', ',');
}

// Schrijft de getelde aantallen en de naam van de teller in de originele PDF; de rest blijft precies gelijk.
export async function vulPdfIn(PDFLib, bytes, lijst, geteld, tellerNaam) {
  const pdf = await PDFLib.PDFDocument.load(bytes);
  const font = await pdf.embedFont(PDFLib.StandardFonts.Helvetica);
  const pages = pdf.getPages();
  const zwart = PDFLib.rgb(0, 0, 0);
  for (const r of lijst.regels) {
    const v = geteld[r.id];
    if (v == null) continue;
    const s = nlGetal(v), size = 7.5;
    pages[r.page].drawText(s, { x: r.gx + 40 - font.widthOfTextAtSize(s, size), y: r.y, size, font, color: zwart });
  }
  if (tellerNaam) for (const t of lijst.teller) pages[t.page].drawText(tellerNaam, { x: t.x, y: t.y, size: 10, font, color: zwart });
  return pdf.save();
}
