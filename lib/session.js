// Sesión firmada con HMAC (Web Crypto: funciona en Middleware y en Functions).
export const COOKIE = 'dba_s';
const enc = new TextEncoder();
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64u = s => atob(s.replace(/-/g, '+').replace(/_/g, '/'));

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

// ACCESS_CODES = "Andrés:codigo-largo, Laura:otro-codigo"
export function parseCodes(raw = process.env.ACCESS_CODES || '') {
  return raw.split(/[,;\n]/).map(s => s.trim()).filter(Boolean).map(s => {
    const i = s.lastIndexOf(':');
    return i > 0 ? { name: s.slice(0, i).trim(), code: s.slice(i + 1).trim() } : { name: 'Invitado', code: s };
  }).filter(c => c.code.length >= 6);
}
const norm = c => c.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, '-');

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('Falta SESSION_SECRET');
  return s;
}

export async function findCode(input) {
  const want = norm(input || '');
  for (const c of parseCodes()) if (want && norm(c.code) === want) return c;
  return null;
}

export async function makeSession(entry) {
  const fp = (await hmac(secret(), 'code:' + norm(entry.code))).slice(0, 12);
  const payload = b64u(enc.encode(JSON.stringify({ n: entry.name, k: fp, t: Date.now() })));
  return payload + '.' + (await hmac(secret(), payload));
}

export async function readSession(token) {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (sig !== (await hmac(secret(), payload))) return null;
  let data; try { data = JSON.parse(decodeURIComponent(escape(fromB64u(payload)))); } catch { return null; }
  // Sigue siendo válida solo si el código sigue existiendo (quitarlo revoca el acceso).
  for (const c of parseCodes()) if (c.name === data.n && (await hmac(secret(), 'code:' + norm(c.code))).slice(0, 12) === data.k) return data;
  return null;
}

export function getCookie(req, name) {
  const m = (req.headers.get('cookie') || '').match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return m ? decodeURIComponent(m[1]) : null;
}
