/* Dove la demo si ricorda, su questo dispositivo: un solo posto in IndexedDB, valido 24 ore. Se il browser non lo permette
   (navigazione privata), la demo funziona lo stesso e finisce chiudendo la pagina. */
export type Salvata = { gettone: string; creata: number; byte: Uint8Array };
export const DURA = 24 * 3_600_000;
const NOME = 'quadro-demo';

function apri(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(NOME, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('demo'); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
async function con<T>(modo: IDBTransactionMode, fai: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  try {
    const db = await apri();
    try { return await new Promise<T>((ok, no) => { const t = db.transaction('demo', modo), r = fai(t.objectStore('demo')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); }); } finally { db.close(); }
  } catch { return null; }
}
export async function leggi(): Promise<Salvata | null> {
  const s = await con<Salvata | undefined>('readonly', (x) => x.get('demo') as IDBRequest<Salvata | undefined>);
  if (!s) return null;
  if (Date.now() - s.creata < DURA) return s;
  await cancella(); return null;
}
/** Per i conteggi (conta.ts): da quale link si è arrivati, e se si è già toccato «Registrati». */
export type Segno = { da: string; registrati: boolean };
export const leggiSegno = async (): Promise<Segno | null> => (await con<Segno | undefined>('readonly', (x) => x.get('segno') as IDBRequest<Segno | undefined>)) ?? null;
export const scriviSegno = async (s: Segno): Promise<void> => { await con('readwrite', (x) => x.put(s, 'segno')); };
export const scrivi = async (s: Salvata): Promise<void> => { await con('readwrite', (x) => x.put(s, 'demo')); };
export const cancella = async (): Promise<void> => { await con('readwrite', (x) => x.clear()); };
