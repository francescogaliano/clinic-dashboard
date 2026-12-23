/*
 * La demo prima di registrarsi (0064, 23/12/2026). «Guarda prima la demo»: si entra senza email, con una copia propria della
 * famiglia inventata (prova.ts). Chi guarda è un OSPITE: un utente senza indirizzo, che dura 24 ore.
 *
 *  - Può leggere e scrivere solo nella sua famiglia inventata. Tutto il resto è chiuso QUI, con un elenco di ciò che si può
 *    (ospitePuo): una rotta nuova è chiusa finché non la si aggiunge. Il database fa lo stesso controllo sulle schede (0064).
 *  - Sparisce dopo 24 ore, uscendo, o appena la stessa persona entra con il suo account: si comincia puliti.
 *  - Limiti: per indirizzo (largo: con la rete del telefono in tanti hanno lo stesso), in tutto, e quante cose si scrivono.
 */
import { Hono, type Context } from 'hono';
import type { Contesto, Env } from './env';
import { apriSessione } from './accesso';
import { eseguiCancellaAccount } from './cancellazioni';
import { impronta, nuovoId } from './cripto';
import { creaFamigliaInventata } from './prova';
import { registra } from './registro';

export const DEMO_ORE = 24;
export const MAX_DEMO_IP_ORA = 20;
export const MAX_DEMO_APERTE = 800;
export const MAX_SCRITTURE_DEMO = 400;
const ORA = 3_600_000;
const iso = (t: number) => new Date(t).toISOString();

export const SOLO_CON_ACCOUNT = { errore: 'Nella demo questo non si può fare. Per farlo registrati: bastano un’email e un minuto', demo: true } as const;

/* scrivere: solo le cose della scheda. I file sono già chiusi da prova.ts, qui non passano proprio */
const COSE = 'agenda|analiti|cestino|collegamenti|condizioni|decorso|domande|eventi|farmaci|fasi|fusioni|medici|medicine-sintomo|misure|pannelli|passaggi|presidi|scelte-terapia|sedute|terapia-medicine|terapia-prima|terapie|unioni-percorso';
const NELLA_SCHEDA = 'agenda|analiti|aree|collegamenti|condizioni|discipline|domande|esiti|eventi|farmaci|medici|misure|pannelli|percorsi|presidi|profilo|segue|terapie|visite';
const SCRIVE = [new RegExp(`^/api/(${COSE})/`), new RegExp(`^/api/persone/[^/]+/(${NELLA_SCHEDA})(/|$)`), /^\/api\/auth\/esci$/, /^\/api\/errori$/];
const LEGGE = [/^\/api\/auth\/io$/, /^\/api\/(consensi|famiglie|persone|richieste-gestione|ultime-letture)$/, /^\/api\/(ammessi\/io|assistenza\/attiva)$/, /^\/api\/eventi\/[^/]+$/, /^\/api\/persone\/[^/]+$/,
  new RegExp(`^/api/persone/[^/]+/(${NELLA_SCHEDA}|assistenza|cestino|consenso|cronologia|documenti|dosi|emergenza|fusioni|registro|richieste|ripristino)(/|$)`)];
export function ospitePuo(metodo: string, percorso: string): boolean {
  if (metodo === 'GET' || metodo === 'HEAD') return LEGGE.some((r) => r.test(percorso));
  return !/\/allegati(\/|$)/.test(percorso) && SCRIVE.some((r) => r.test(percorso));
}

/** Il cancello degli ospiti: lo chiama richiediUtente. Una risposta = non si passa. */
export async function fermaOspite(c: Context<Contesto>, utenteId: string): Promise<Response | null> {
  const via = new URL(c.req.url).pathname;
  if (!ospitePuo(c.req.method, via)) return c.json(SOLO_CON_ACCOUNT, 403);
  if (c.req.method === 'GET' || c.req.method === 'HEAD' || via === '/api/auth/esci') return null;
  const r = await c.env.DB.prepare('UPDATE demo_aperte SET scritture = scritture + 1 WHERE utente_id = ? AND scritture < ?').bind(utenteId, MAX_SCRITTURE_DEMO).run();
  return r.meta.changes ? null : c.json({ errore: 'Hai provato tantissime cose! Per continuare registrati', demo: true }, 429);
}

export const demo = new Hono<Contesto>();

/** PUBBLICA: nessun dato in entrata, e in uscita solo un ospite nuovo con persone inventate. */
demo.post('/auth/demo', async (c) => {
  const env = c.env, db = env.DB, adesso = Date.now();
  if (!env.AUTH_SEGRETO) return c.json({ errore: 'La demo non è ancora configurata' }, 503);
  const id = nuovoId('u'), ip = await impronta(env.AUTH_SEGRETO, 'ip:' + (c.req.header('CF-Connecting-IP') ?? ''));
  /* contare e inserire sono una istruzione sola: tante richieste insieme non passano tutte */
  const posto = await db.prepare(`INSERT INTO demo_aperte (utente_id, ip_hash, creata) SELECT ?1, ?2, ?3
    WHERE (SELECT COUNT(*) FROM demo_aperte WHERE ip_hash = ?2 AND creata > ?4) < ${MAX_DEMO_IP_ORA}
      AND (SELECT COUNT(*) FROM demo_aperte WHERE chiusa IS NULL) < ${MAX_DEMO_APERTE}`).bind(id, ip, iso(adesso), iso(adesso - ORA)).run();
  if (!posto.meta.changes) return c.json({ errore: 'Tante persone stanno guardando la demo in questo momento: riprova fra un po’, oppure registrati' }, 429);
  try {
    const email = `demo-${id.replace(/[^a-z0-9]/gi, '').toLowerCase()}@demo.invalid`;
    await db.prepare('INSERT INTO utenti (id, email, nome, creato, ospite) VALUES (?, ?, ?, ?, 1)').bind(id, email, 'Ospite', iso(adesso)).run();
    await creaFamigliaInventata(db, id);
    await registra(db, { utenteId: id, azione: 'accesso', risorsa: 'demo', dettaglio: { fase: 'demo_aperta' } });
    return c.json({ ...(await apriSessione(c, { id, email, nome: 'Ospite' }, 'demo', DEMO_ORE)), ospite: true }, 201);
  } catch (x) {
    await chiudiDemo(env, id).catch(() => undefined);
    throw x;
  }
});

/** Via tutto: persone, sessione, ospite. Nel registro resta un identificativo senza nome, come per un account cancellato. */
export async function chiudiDemo(env: Env, utenteId: string): Promise<void> {
  if (!(await env.DB.prepare("SELECT 1 FROM utenti WHERE id = ? AND ospite = 1 AND stato <> 'cancellato'").bind(utenteId).first())) {
    await env.DB.prepare('UPDATE demo_aperte SET chiusa = COALESCE(chiusa, ?) WHERE utente_id = ?').bind(iso(Date.now()), utenteId).run();
    return;
  }
  await eseguiCancellaAccount(env, utenteId);
  await env.DB.prepare('UPDATE demo_aperte SET chiusa = ? WHERE utente_id = ?').bind(iso(Date.now()), utenteId).run();
}

/** Nei lavori programmati (ogni ora): le demo di più di 24 ore, e le righe dei limiti. */
export async function togliDemoVecchie(env: Env, ora = Date.now(), max = 40): Promise<number> {
  const prima = iso(ora - DEMO_ORE * ORA);
  const r = (await env.DB.prepare("SELECT id FROM utenti WHERE ospite = 1 AND stato <> 'cancellato' AND creato <= ? ORDER BY creato LIMIT ?").bind(prima, max).all<{ id: string }>()).results;
  for (const u of r) await chiudiDemo(env, u.id);
  await env.DB.prepare('DELETE FROM demo_aperte WHERE chiusa IS NOT NULL AND creata <= ?').bind(prima).run();
  return r.length;
}
