// Almacenamiento local: todo vive en IndexedDB del dispositivo.
import { createStore, get, set, del, keys, getMany } from 'idb-keyval';

const docsStore = createStore('dba-docs', 'docs');
const blobStore = createStore('dba-blobs', 'blobs');
const kvStore = createStore('dba-kv', 'kv');

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export async function listDocs() {
  const ks = await keys(docsStore);
  const ds = (await getMany(ks, docsStore)).filter(Boolean);
  return ds.sort((a, b) => b.updated - a.updated);
}
export const getDoc = id => get(id, docsStore);
export const putDoc = d => set(d.id, d, docsStore);
export async function deleteDoc(d) {
  const blobs = new Set([d.file, ...d.pages.flatMap(p => [p.file, p.blob, p.orig])].filter(Boolean));
  // una copia del documento comparte archivos con el original: no borrar lo que otro aún usa
  for (const o of await listDocs()) if (o.id !== d.id) [o.file, ...o.pages.flatMap(p => [p.file, p.blob, p.orig])].forEach(k => blobs.delete(k));
  for (const b of blobs) await del(b, blobStore);
  await del(d.id, docsStore);
}

export async function putBlob(blob, key = uid()) { await set(key, blob, blobStore); return key; }
export const getBlob = key => get(key, blobStore);

export const kvGet = async (k, d) => { const v = await get(k, kvStore); return v === undefined ? d : v; };
export const kvSet = (k, v) => set(k, v, kvStore);

export async function usage() {
  try { const e = await navigator.storage.estimate(); return e; } catch { return null; }
}
export async function persist() {
  try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch {}
  return false;
}
