// Cámara integrada: vídeo en directo, linterna y captura de fotogramas.
let stream = null;

export const cameraSupported = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
export const cameraOn = () => !!stream;

export async function startCamera(video) {
  stopCamera();
  const base = { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } };
  try { stream = await navigator.mediaDevices.getUserMedia({ video: base, audio: false }); }
  catch (e) {
    if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) throw e;
    stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  }
  video.srcObject = stream;
  video.setAttribute('playsinline', ''); video.muted = true;
  await video.play().catch(() => { });
  if (!video.videoWidth) await new Promise(r => { video.addEventListener('loadedmetadata', r, { once: true }); setTimeout(r, 2500); });
  return stream;
}

export function stopCamera() {
  if (!stream) return;
  stream.getTracks().forEach(t => t.stop());
  stream = null;
}

const track = () => stream && stream.getVideoTracks()[0];
export function torchSupported() {
  try { const t = track(); return !!(t && t.getCapabilities && t.getCapabilities().torch); } catch { return false; }
}
export async function setTorch(on) {
  try { await track().applyConstraints({ advanced: [{ torch: !!on }] }); return true; } catch { return false; }
}

// Fotograma actual del vídeo como lienzo (lado mayor limitado).
export function grabFrame(video, max = 2400) {
  const w = video.videoWidth, h = video.videoHeight; if (!w || !h) return null;
  const k = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  return c;
}

// Dónde cae un punto del vídeo (en %) dentro de un contenedor con object-fit: cover.
export function coverMap(video, box) {
  const vw = video.videoWidth, vh = video.videoHeight, cw = box.clientWidth, ch = box.clientHeight;
  const s = Math.max(cw / vw, ch / vh), ox = (cw - vw * s) / 2, oy = (ch - vh * s) / 2;
  return p => [ox + p[0] / 100 * vw * s, oy + p[1] / 100 * vh * s];
}
