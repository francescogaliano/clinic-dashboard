/*
 * Copie di sicurezza (doc 19, blocco 6; scelta di Francesco 14/12: tutto su Cloudflare UE, piano Workers Paid).
 *
 *  - Ogni file caricato ha una copia cifrata nel bucket COPIE, sotto `file/<chiave originale>.qcb`.
 *  - Ogni giorno il lavoro programmato salva una copia cifrata di tutto il database: `db/<giorno>.qcb` (JSON per tabella, compresso gzip dal 22/12/2026).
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

/** Righe lette per volta: un referto può avere un testo lungo, quindi poche. */
const PAGINA = 500;
const MAX_INSIEME = 25 * 1024 * 1024;

/** Da due giorni non c'è una copia nuova (e prima c'erano)? Il lavoro può interrompersi senza un errore da leggere: si guarda il risultato. */
export async function copieFerme(env: Env, ora = Date.now()): Promise<string | null> {
  if (!attive(env)) return null;
  const nomi = (await env.COPIE!.list({ prefix: 'db/', limit: 1000 })).objects.map((o) => o.key.slice(3, 13)).sort();
  const ultima = nomi.at(-1);
  return ultima && ultima < oggiRoma(new Date(ora - 86_400_000)) ? ultima : null;
}

/** Una volta al giorno (fuso di Roma): tutto il database, cifrato. Ritorna la chiave scritta, o null se c'era già. */
export async function copiaDatabase(env: Env, ora = Date.now()): Promise<string | null> {
  if (!attive(env)) return null;
  const chiave = `db/${oggiRoma(new Date(ora))}.qcb`;
  if (await env.COPIE!.head(chiave)) return null;
  const elenco = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all<{ name: string }>();
  const tabelle = elenco.results.map((t) => t.name).filter((t) => !INTERNE.test(t));
  /* finché il database è piccolo si legge tutto in una transazione sola, così le tabelle tornano fra loro anche se intanto qualcuno
     scrive; oltre la soglia non starebbe in memoria e si legge a pagine */
  const insieme = (((elenco.meta as { size_after?: number } | undefined)?.size_after) ?? 0) <= MAX_INSIEME ? await env.DB.batch<Record<string, unknown>>(tabelle.map((t) => env.DB.prepare(`SELECT * FROM "${t}"`))) : null;
  /* a pezzi: si legge una pagina di righe per volta, si scrive il JSON e si comprime subito. In memoria restano solo i byte compressi */
  const { readable, writable } = new CompressionStream('gzip');
  const scrivi = writable.getWriter(), testo = new TextEncoder();
  const compressi = new Response(readable).arrayBuffer();
  const metti = (x: string) => scrivi.write(testo.encode(x));
  try {
    await metti(`{"formato":"quadro-db-1","creato":${JSON.stringify(new Date(ora).toISOString())},"ambiente":${JSON.stringify(env.AMBIENTE)},"versione":${JSON.stringify(env.VERSIONE ?? '')},"tabelle":{`);
    for (const [i, t] of tabelle.entries()) {
      await metti(`${i ? ',' : ''}${JSON.stringify(t)}:[`);
      if (insieme) {
        const r = insieme[i]!.results;
        for (let k = 0; k < r.length; k += PAGINA) await metti((k ? ',' : '') + r.slice(k, k + PAGINA).map((x) => JSON.stringify(x)).join(','));
      } else for (let da = -1, prima = true; ;) {
        const r = (await env.DB.prepare(`SELECT rowid AS _r, * FROM "${t}" WHERE rowid > ? ORDER BY rowid LIMIT ${PAGINA}`).bind(da).all<Record<string, unknown> & { _r: number }>()).results;
        if (!r.length) break;
        await metti(r.map(({ _r, ...x }) => `${prima && !(prima = false) ? '' : ','}${JSON.stringify(x)}`).join(''));
        da = r.at(-1)!._r;
        if (r.length < PAGINA) break;
      }
      await metti(']');
    }
    await metti('}}');
    await scrivi.close();
  } catch (e) { await scrivi.abort(e).catch(() => {}); await compressi.catch(() => {}); throw e; }
  await env.COPIE!.put(chiave, await cifra(env.BACKUP_CHIAVE_PUBBLICA!, new Uint8Array(await compressi)));
  return chiave;
}

/**
 * I file caricati prima che esistessero le copie (o una copia non riuscita): il lavoro programmato le recupera,
 * pochi per volta. Solo i file delle persone (non le note di sviluppo).
 */
export async function recuperaCopie(env: Env, max = 20): Promise<number> {
  if (!attive(env)) return 0;
  /* si confrontano i due elenchi (mille nomi per volta), invece di chiedere una copia alla volta */
  const nomi = async (b: R2Bucket, prefix: string) => {
    const out: string[] = [];
    let cursor: string | undefined;
    do { const l = await b.list({ prefix, limit: 1000, ...(cursor ? { cursor } : {}) }); out.push(...l.objects.map((o) => o.key)); cursor = l.truncated ? l.cursor : undefined; } while (cursor);
    return out;
  };
  const ci = new Set(await nomi(env.COPIE!, 'file/persone/'));
  const mancano = (await nomi(env.FILES, 'persone/')).filter((k) => !ci.has(`file/${k}.qcb`));
  const vive = new Map<string, boolean>();
  let fatti = 0;
  for (const k of mancano) {
    if (fatti >= max) break;
    /* i file di una persona eliminata non si copiano: se ne stanno andando */
    const p = k.split('/')[1] ?? '';
    if (!vive.has(p)) vive.set(p, Boolean(await env.DB.prepare('SELECT 1 FROM persone WHERE id = ?').bind(p).first()));
    if (!vive.get(p)) continue;
    const f = await env.FILES.get(k);
    if (f && await copiaFile(env, k, new Uint8Array(await f.arrayBuffer()))) fatti++;
  }
  return fatti;
}
