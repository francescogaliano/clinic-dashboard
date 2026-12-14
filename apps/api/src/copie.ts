/*
 * Copie di sicurezza (doc 19, blocco 6; scelta di Francesco 14/12: tutto su Cloudflare UE, piano Workers Paid).
 *
 *  - Ogni file caricato ha una copia cifrata nel bucket COPIE, sotto `file/<chiave originale>.qcb`.
 *  - Ogni giorno il lavoro programmato salva una copia cifrata di tutto il database: `db/<giorno>.qcb` (JSON per tabella).
 *  - Il bucket cancella da sé ogni oggetto dopo 30 giorni (regola di ciclo di vita, vedi infra/README.md).
 *  - Eliminando una persona, le copie dei suoi file si tolgono subito; nelle copie del database resta al più 30 giorni.
 *
 * Cifratura (formato QCB1, lo stesso della pagina delle chiavi e di scripts/leggi-copia.mjs):
 *   "QCB1" | 2 byte: lunghezza della chiave AES cifrata | chiave AES-256 cifrata con RSA-OAEP-SHA256 | 12 byte IV | dati AES-GCM
 * Qui c'è solo la chiave PUBBLICA (secret BACKUP_CHIAVE_PUBBLICA): da qui le copie si scrivono ma non si leggono.
 * La privata la tiene Francesco, fuori da Cloudflare e da GitHub (su dev c'è una chiave di prova a parte).
 */
import type { Env } from './env';
import { oggiRoma } from './comuni';

const daPem = (t: string) => Uint8Array.from(atob(t.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0));

export async function cifra(pem: string, dati: Uint8Array): Promise<Uint8Array> {
  const pub = await crypto.subtle.importKey('spki', daPem(pem), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
  const aes = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']) as CryptoKey;
  const avvolta = new Uint8Array(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, pub, await crypto.subtle.exportKey('raw', aes) as ArrayBuffer));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cifrati = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, dati));
  const out = new Uint8Array(6 + avvolta.length + 12 + cifrati.length);
  out.set(new TextEncoder().encode('QCB1'), 0);
  out[4] = avvolta.length >> 8; out[5] = avvolta.length & 255;
  out.set(avvolta, 6); out.set(iv, 6 + avvolta.length); out.set(cifrati, 18 + avvolta.length);
  return out;
}

const attive = (env: Env) => Boolean(env.COPIE && env.BACKUP_CHIAVE_PUBBLICA);

/** Dopo ogni caricamento: la copia cifrata del file. Se non riesce non si ferma il caricamento (lo dice il registro). */
export async function copiaFile(env: Env, chiave: string, dati: ArrayBuffer | Uint8Array): Promise<boolean> {
  if (!attive(env)) return false;
  try {
    await env.COPIE!.put(`file/${chiave}.qcb`, await cifra(env.BACKUP_CHIAVE_PUBBLICA!, dati instanceof Uint8Array ? dati : new Uint8Array(dati)));
    return true;
  } catch { return false; }
}

/** Le copie dei file di una persona eliminata se ne vanno subito. */
export async function togliCopiePersona(env: Env, personaId: string) {
  if (!env.COPIE) return;
  let cursore: string | undefined;
  do {
    const l = await env.COPIE.list({ prefix: `file/persone/${personaId}/`, limit: 1000, ...(cursore ? { cursor: cursore } : {}) });
    if (l.objects.length) await env.COPIE.delete(l.objects.map((o) => o.key));
    cursore = l.truncated ? l.cursor : undefined;
  } while (cursore);
}

export async function togliCopieFile(env: Env, chiavi: string[]) {
  if (env.COPIE && chiavi.length) await env.COPIE.delete(chiavi.map((k) => `file/${k}.qcb`));
}

/** Tabelle da non copiare: quelle interne di D1/Cloudflare. */
const INTERNE = /^(sqlite_|_cf_|d1_)/;

/** Una volta al giorno (fuso di Roma): tutto il database, cifrato. Ritorna la chiave scritta, o null se c'era già. */
export async function copiaDatabase(env: Env, ora = Date.now()): Promise<string | null> {
  if (!attive(env)) return null;
  const chiave = `db/${oggiRoma(new Date(ora))}.qcb`;
  if (await env.COPIE!.head(chiave)) return null;
  const tabelle = (await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all<{ name: string }>()).results
    .map((t) => t.name).filter((t) => !INTERNE.test(t));
  const ris = await env.DB.batch(tabelle.map((t) => env.DB.prepare(`SELECT * FROM "${t}"`)));
  const dump = { formato: 'quadro-db-1', creato: new Date(ora).toISOString(), ambiente: env.AMBIENTE, versione: env.VERSIONE ?? '',
    tabelle: Object.fromEntries(tabelle.map((t, i) => [t, ris[i]!.results])) };
  await env.COPIE!.put(chiave, await cifra(env.BACKUP_CHIAVE_PUBBLICA!, new TextEncoder().encode(JSON.stringify(dump))));
  return chiave;
}

/**
 * I file caricati prima che esistessero le copie (o una copia non riuscita): il lavoro programmato le recupera,
 * pochi per volta. Solo i file delle persone (non le note di sviluppo).
 */
export async function recuperaCopie(env: Env, max = 20): Promise<number> {
  if (!attive(env)) return 0;
  let fatti = 0;
  let cursore: string | undefined;
  do {
    const l = await env.FILES.list({ prefix: 'persone/', limit: 500, ...(cursore ? { cursor: cursore } : {}) });
    for (const o of l.objects) {
      if (fatti >= max) return fatti;
      if (await env.COPIE!.head(`file/${o.key}.qcb`)) continue;
      const f = await env.FILES.get(o.key);
      if (!f) continue;
      if (await copiaFile(env, o.key, new Uint8Array(await f.arrayBuffer()))) fatti++;
    }
    cursore = l.truncated ? l.cursor : undefined;
  } while (cursore);
  return fatti;
}
