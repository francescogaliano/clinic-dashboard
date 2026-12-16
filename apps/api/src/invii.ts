/*
 * Niente doppioni quando la rete cade (0045). Una richiesta che crea qualcosa porta una chiave scelta dal telefono
 * (X-Invio); un nuovo tentativo porta la stessa. Qui la prima si prenota, e le altre non rifanno niente:
 *   - già entrata     → 200 con l'id di allora e `ripetuta: true`
 *   - ancora in corso → 409 con X-Invio: in-corso (il telefono aspetta e riprova)
 *   - rifiutata       → la prenotazione si toglie: si può correggere e riprovare
 * La chiave vale per quell'utente e quell'indirizzo soltanto. Non si salva nessun contenuto.
 */
import type { Context, Next } from 'hono';
import type { Contesto } from './env';
import { sha256 } from './cripto';

const FORMA = /^[A-Za-z0-9-]{16,64}$/;
/** oltre questo tempo una richiesta «in corso» è morta per strada: un nuovo tentativo può prenderne il posto */
const FERMA = 60_000;

export async function conInvio(c: Context<Contesto>, next: Next): Promise<Response | void> {
  const k = c.req.header('X-Invio');
  if (!k || c.req.method !== 'POST' || !FORMA.test(k) || c.get('invio')) return next();   // `invio`: una rotta può passare due volte dall'accesso
  c.set('invio', true);
  const db = c.env.DB, utente = c.get('utente').id;
  const chiave = await sha256(`${utente}|${new URL(c.req.url).pathname}|${k}`);
  const ora = Date.now(), creato = new Date(ora).toISOString();
  const preso = await db.prepare('INSERT INTO invii (chiave, utente_id, creato) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').bind(chiave, utente, creato).run();
  if (!preso.meta.changes) {
    const r = await db.prepare('SELECT stato, esito_id, creato FROM invii WHERE chiave = ?').bind(chiave).first<{ stato: string; esito_id: string; creato: string }>();
    if (r?.stato === 'fatto') return c.json({ ...(r.esito_id ? { id: r.esito_id } : {}), ripetuta: true });
    const mio = r && Date.parse(r.creato) < ora - FERMA
      && (await db.prepare("UPDATE invii SET creato = ? WHERE chiave = ? AND stato = 'in_corso' AND creato = ?").bind(creato, chiave, r.creato).run()).meta.changes;
    if (!mio) { c.header('X-Invio', 'in-corso'); return c.json({ errore: 'Sto ancora salvando: aspetta un momento e riprova' }, 409); }
  }
  const libera = () => db.prepare("DELETE FROM invii WHERE chiave = ? AND stato = 'in_corso'").bind(chiave).run();
  try { await next(); } catch (e) { await libera(); throw e; }
  if (!c.res.ok) { await libera(); return; }
  const corpo = (await c.res.clone().json().catch(() => null)) as { id?: unknown } | null;
  await db.prepare("UPDATE invii SET stato = 'fatto', esito_id = ? WHERE chiave = ?").bind(typeof corpo?.id === 'string' ? corpo.id : '', chiave).run();
}
