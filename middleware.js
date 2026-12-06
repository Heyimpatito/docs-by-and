// Solo entra quien tiene un código de invitación válido.
import { next } from '@vercel/functions';
import { readSession, getCookie, COOKIE } from './lib/session.js';

export const config = {
  matcher: ['/((?!api/|assets/|pdfjs/|fonts/|tesseract/|acceso|icon-|favicon-|apple-touch-icon|manifest\\.webmanifest|favicon).*)'],
};

export default async function middleware(request) {
  let ok = false;
  try { ok = !!(await readSession(getCookie(request, COOKIE))); } catch (e) { console.error(e); }
  if (ok) return next();
  const url = new URL(request.url);
  if (url.pathname === '/sw.js') return new Response('', { status: 404 });
  return Response.redirect(new URL('/acceso', request.url), 302);
}
