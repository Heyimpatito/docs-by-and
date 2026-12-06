// Bloqueo local de la cartera con la huella / Face ID del dispositivo (WebAuthn).
// Es una barrera de acceso en este dispositivo, no un cifrado.
const K = 'dba-lock';
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
const b64 = a => btoa(String.fromCharCode(...new Uint8Array(a)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export const lockAvailable = () => !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext);
export const lockEnabled = () => !!localStorage.getItem(K);

export async function enableLock() {
  if (!lockAvailable()) throw new Error('No disponible en este navegador');
  if (PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable && !(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())) throw new Error('Este dispositivo no tiene huella ni Face ID configurados');
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: rnd(32), rp: { name: 'docs by and' },
    user: { id: rnd(16), name: 'cartera', displayName: 'Mi cartera' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' }, timeout: 60000
  } });
  localStorage.setItem(K, b64(cred.rawId));
}
export async function disableLock() { await unlockWithDevice(); localStorage.removeItem(K); }
export async function unlockWithDevice() {
  const id = localStorage.getItem(K); if (!id) return true;
  await navigator.credentials.get({ publicKey: { challenge: rnd(32), allowCredentials: [{ type: 'public-key', id: unb64(id) }], userVerification: 'required', timeout: 60000 } });
  return true;
}
