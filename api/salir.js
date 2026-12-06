export function POST() {
  const headers = new Headers({ 'cache-control': 'no-store' });
  headers.append('set-cookie', 'dba_s=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax');
  headers.append('set-cookie', 'dba_u=; Path=/; Max-Age=0; Secure; SameSite=Lax');
  return new Response(null, { status: 204, headers });
}
