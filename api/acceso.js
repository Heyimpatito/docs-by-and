import { findCode, makeSession, COOKIE } from '../lib/session.js';

const YEAR = 60 * 60 * 24 * 365;

export async function POST(request) {
  let code = '';
  try { code = String((await request.json()).code || ''); } catch {}
  const entry = await findCode(code);
  if (!entry) {
    await new Promise(r => setTimeout(r, 900)); // frena los intentos a ciegas
    return Response.json({ ok: false, error: 'Ese código no es válido.' }, { status: 401 });
  }
  const token = await makeSession(entry);
  const headers = new Headers({ 'content-type': 'application/json', 'cache-control': 'no-store' });
  headers.append('set-cookie', `${COOKIE}=${token}; Path=/; Max-Age=${YEAR}; HttpOnly; Secure; SameSite=Lax`);
  headers.append('set-cookie', `dba_u=${encodeURIComponent(entry.name)}; Path=/; Max-Age=${YEAR}; Secure; SameSite=Lax`);
  return new Response(JSON.stringify({ ok: true, name: entry.name }), { headers });
}
