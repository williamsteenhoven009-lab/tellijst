// API voor de tel-app op Cloudflare Pages. Bewaart lijsten en tellingen in D1 (binding DB),
// zodat desktop en telefoon dezelfde telling zien. Alleen bereikbaar via Cloudflare Access.

export async function onRequest({ request, env, params }) {
  let email;
  try { email = await gebruiker(request, env); }
  catch (e) { return json({ fout: 'Niet ingelogd: ' + e.message }, 401); }

  const pad = params.pad || [];
  const m = request.method;
  try {
    if (pad[0] === 'lijsten' && pad.length === 1 && m === 'GET') return lijsten(env);
    if (pad[0] === 'lijsten' && pad.length === 1 && m === 'POST') return nieuweLijst(env, await request.json());
    if (pad[0] === 'lijsten' && pad.length === 2 && m === 'GET') return lijst(env, pad[1]);
    if (pad[0] === 'lijsten' && pad[2] === 'telling' && m === 'GET') return wijzigingen(env, pad[1], new URL(request.url).searchParams.get('sinds'));
    if (pad[0] === 'lijsten' && pad[2] === 'telling' && m === 'PUT') return bewaarTelling(env, pad[1], await request.json(), email);
    if (pad[0] === 'inhoud' && m === 'PUT') return bewaarInhoud(env, await request.json());
    if (pad[0] === 'ik') return json({ email });
    return json({ fout: 'Onbekend adres' }, 404);
  } catch (e) {
    return json({ fout: e.message }, e instanceof Invoerfout ? 400 : 500);
  }
}

class Invoerfout extends Error {}
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const tekst = (v, max) => { if (typeof v !== 'string' || v.length > max) throw new Invoerfout('Ongeldige invoer'); return v; };

async function lijsten(env) {
  const { results } = await env.DB.prepare(
    `SELECT l.id, l.bestand, l.vest, l.aantal, l.aangemaakt,
            (SELECT COUNT(*) FROM telling t WHERE t.lijst = l.id AND (t.klopt = 1 OR t.n <> '' OR t.los <> '')) AS geteld
     FROM lijst l ORDER BY l.aangemaakt DESC LIMIT 20`).all();
  return json(results);
}

async function nieuweLijst(env, b) {
  const lijst = b.lijst;
  if (!lijst || !Array.isArray(lijst.regels) || !lijst.regels.length || lijst.regels.length > 5000) throw new Invoerfout('Ongeldige lijst');
  const bestand = tekst(b.bestand, 200), pdf = tekst(b.pdf, 20_000_000);
  const r0 = lijst.regels[0];
  // Dezelfde lijst nog eens inladen (bijv. op de telefoon) geeft dezelfde id, de telling blijft staan.
  const id = `${r0.doc || bestand}-${r0.vest}`.replace(/[^\w.-]/g, '_').slice(0, 120);
  await env.DB.prepare(
    `INSERT INTO lijst (id, bestand, vest, aantal, lijst, pdf, aangemaakt) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
     ON CONFLICT(id) DO NOTHING`)
    .bind(id, bestand, String(r0.vest || ''), lijst.regels.length, JSON.stringify(lijst), pdf, Date.now()).run();
  return json({ id });
}

async function lijst(env, id) {
  const l = await env.DB.prepare('SELECT id, bestand, vest, lijst, pdf FROM lijst WHERE id = ?1').bind(id).first();
  if (!l) return json({ fout: 'Lijst niet gevonden' }, 404);
  const w = await wijzigingenData(env, id, 0, l.vest);
  return json({ id: l.id, bestand: l.bestand, vest: l.vest, lijst: JSON.parse(l.lijst), pdf: l.pdf, ...w });
}

async function wijzigingen(env, id, sinds) {
  const l = await env.DB.prepare('SELECT vest FROM lijst WHERE id = ?1').bind(id).first();
  if (!l) return json({ fout: 'Lijst niet gevonden' }, 404);
  return json(await wijzigingenData(env, id, Number(sinds) || 0, l.vest));
}

async function wijzigingenData(env, id, sinds, vest) {
  const nu = Date.now();
  const { results } = await env.DB.prepare('SELECT regel, n, los, klopt, door, tijd FROM telling WHERE lijst = ?1 AND tijd > ?2').bind(id, sinds).all();
  const inh = (await env.DB.prepare('SELECT art, kg FROM inhoud WHERE vest = ?1').bind(vest).all()).results;
  return {
    tijd: nu,
    telling: Object.fromEntries(results.map(r => [r.regel, { n: r.n, los: r.los, klopt: !!r.klopt, door: r.door }])),
    inhoud: Object.fromEntries(inh.map(r => [r.art, r.kg])),
  };
}

async function bewaarTelling(env, id, b, email) {
  if (!Array.isArray(b.rijen) || b.rijen.length > 5000) throw new Invoerfout('Ongeldige telling');
  const nu = Date.now();
  // Lege rij wordt bewaard (niet verwijderd), zodat ook "leegmaken" bij de andere apparaten aankomt.
  const st = env.DB.prepare(
    `INSERT INTO telling (lijst, regel, n, los, klopt, door, tijd) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
     ON CONFLICT(lijst, regel) DO UPDATE SET n = ?3, los = ?4, klopt = ?5, door = ?6, tijd = ?7`);
  const batch = b.rijen.map(r => {
    if (!Number.isInteger(r.regel)) throw new Invoerfout('Ongeldige regel');
    return st.bind(id, r.regel, tekst(r.n ?? '', 30), tekst(r.los ?? '', 30), r.klopt ? 1 : 0, email, nu);
  });
  if (batch.length) await env.DB.batch(batch);
  return json({ ok: true });
}

async function bewaarInhoud(env, b) {
  const vest = tekst(b.vest, 60), art = tekst(b.art, 60);
  if (b.kg == null) await env.DB.prepare('DELETE FROM inhoud WHERE vest = ?1 AND art = ?2').bind(vest, art).run();
  else {
    const kg = Number(b.kg);
    if (!(kg > 0 && kg < 100000)) throw new Invoerfout('Ongeldige inhoud');
    await env.DB.prepare('INSERT INTO inhoud (vest, art, kg) VALUES (?1, ?2, ?3) ON CONFLICT(vest, art) DO UPDATE SET kg = ?3').bind(vest, art, kg).run();
  }
  return json({ ok: true });
}

// --- Cloudflare Access: controleer het ondertekende login-bewijs (JWT), niet alleen een header ---
let sleutels = null, sleutelsTijd = 0;
async function gebruiker(request, env) {
  if (env.LOKAAL_TESTEN === '1') return 'test@lokaal';  // alleen bij `wrangler pages dev`
  if (!env.TEAM_DOMEIN || !env.ACCESS_AUD) throw new Error('login is nog niet ingesteld');
  const token = request.headers.get('cf-access-jwt-assertion');
  if (!token) throw new Error('geen login');
  const [h, p, s] = token.split('.');
  const kop = JSON.parse(b64url(h, true)), inhoudJwt = JSON.parse(b64url(p, true));
  if (Date.now() - sleutelsTijd > 3600_000 || !sleutels) {
    sleutels = (await (await fetch(`https://${env.TEAM_DOMEIN}/cdn-cgi/access/certs`)).json()).keys;
    sleutelsTijd = Date.now();
  }
  const jwk = sleutels.find(k => k.kid === kop.kid);
  if (!jwk || kop.alg !== 'RS256') throw new Error('onbekende sleutel');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(s), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) throw new Error('ongeldige handtekening');
  const aud = [].concat(inhoudJwt.aud);
  if (!aud.includes(env.ACCESS_AUD)) throw new Error('verkeerde app');
  if (inhoudJwt.exp * 1000 < Date.now()) throw new Error('login verlopen');
  if (!inhoudJwt.email) throw new Error('geen e-mailadres');
  return inhoudJwt.email;
}
function b64url(s, alsTekst) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return alsTekst ? new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))) : Uint8Array.from(bin, c => c.charCodeAt(0));
}
