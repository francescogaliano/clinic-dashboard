/*
 * La demo prima di registrarsi (23/12/2026). Questo file NON gira sul server: gira nel browser di chi guarda la demo.
 * È la stessa API dell'app, con le stesse regole, sopra un database SQLite nella memoria del browser (apps/web/src/demo).
 * Così non c'è una seconda app da tenere uguale, e niente di ciò che si scrive nella demo parte verso di noi.
 *
 * Si può fare solo ciò che è in elenco (ospitePuo): il resto (inviti, email, file, AI) ha bisogno del server, e quindi di un account.
 */
import { Hono } from 'hono';
import type { Contesto, Env } from './env';
import { accesso } from './accesso';
import { accessi } from './accessi';
import { agenda } from './agenda';
import { ammessi } from './ammessi';
import { assistenza } from './assistenza';
import { cestino } from './cestino';
import { chivisto } from './chivisto';
import { consenso } from './consenso';
import { cronologia } from './cronologia';
import { decisioni } from './decisioni';
import { documenti } from './documenti';
import { eventi } from './eventi';
import { farmaci } from './farmaci';
import { legami } from './legami';
import { misure } from './misure';
import { pannelli } from './pannelli';
import { passaggi } from './passaggi';
import { percorsi } from './percorsi';
import { profilo } from './profilo';
import { ripristini } from './ripristini';
import { schede } from './schede';
import { segue } from './segue';
import { sintomi } from './sintomi';
import { spazi } from './spazi';
import { terapie } from './terapie';
import { visite } from './visite';
import { casuale, nuovoId, sha256 } from './cripto';
import { creaFamigliaInventata } from './prova';
import { stessaOrigine } from './sicurezza';

export const SOLO_CON_ACCOUNT = 'Nella demo questo non si può fare. Per farlo registrati: bastano un’email e un minuto';

const COSE = 'agenda|analiti|cestino|collegamenti|condizioni|decorso|domande|eventi|farmaci|fasi|fusioni|medici|medicine-sintomo|misure|pannelli|passaggi|presidi|scelte-terapia|sedute|terapia-medicine|terapia-prima|terapie|unioni-percorso';
const NELLA_SCHEDA = 'agenda|analiti|aree|collegamenti|condizioni|discipline|domande|esiti|eventi|farmaci|medici|misure|pannelli|percorsi|presidi|profilo|segue|terapie|visite';
const SCRIVE = [new RegExp(`^/api/(${COSE})/`), new RegExp(`^/api/persone/[^/]+/(${NELLA_SCHEDA})(/|$)`)];
const LEGGE = [/^\/api\/auth\/io$/, /^\/api\/(consensi|famiglie|persone|richieste-gestione|ultime-letture)$/, /^\/api\/(ammessi\/io|assistenza\/attiva)$/, /^\/api\/eventi\/[^/]+$/, /^\/api\/persone\/[^/]+$/,
  new RegExp(`^/api/persone/[^/]+/(${NELLA_SCHEDA}|assistenza|cestino|consenso|cronologia|documenti|dosi|emergenza|fusioni|registro|richieste|ripristino)(/|$)`)];
export function ospitePuo(metodo: string, percorso: string): boolean {
  if (metodo === 'GET' || metodo === 'HEAD') return LEGGE.some((r) => r.test(percorso));
  return !/\/allegati(\/|$)/.test(percorso) && SCRIVE.some((r) => r.test(percorso));
}

const app = new Hono<Contesto>();
app.onError((err, c) => { console.error('demo:', err.name, err.message); return c.json({ errore: 'Qualcosa non ha funzionato: riprova' }, 500); });
app.use('/api/*', async (c, next) => (ospitePuo(c.req.method, new URL(c.req.url).pathname) ? next() : c.json({ errore: SOLO_CON_ACCOUNT, demo: true }, 403)));
app.use('/api/*', stessaOrigine);
app.route('/api/auth', accesso);
for (const r of [spazi, accessi, eventi, misure, pannelli, farmaci, agenda, visite, schede, profilo, documenti, percorsi, legami, passaggi, cronologia, consenso, decisioni, cestino, ammessi, segue, assistenza, sintomi, terapie, ripristini, chivisto]) app.route('/api', r);
app.all('/api/*', (c) => c.json({ errore: 'non trovato' }, 404));

/** Ada, Leo e chi guarda, in un database vuoto. Restituisce il gettone della sessione, che resta nel browser. */
export async function preparaDemo(db: D1Database): Promise<string> {
  const id = nuovoId('u'), g = casuale(), ora = new Date(), iso = ora.toISOString();
  await db.batch([
    db.prepare("INSERT INTO utenti (id, email, nome, creato) VALUES (?, 'ospite@demo.invalid', 'Ospite', ?)").bind(id, iso),
    db.prepare('INSERT INTO sessioni (id, utente_id, creata, scade, ultimo_uso) VALUES (?, ?, ?, ?, ?)').bind(await sha256(g), id, iso, new Date(ora.getTime() + 3 * 86_400_000).toISOString(), iso),
  ]);
  await creaFamigliaInventata(db, id);
  return g;
}

const niente = async () => null;
/** Una richiesta dell'app, servita qui. Il browser non lascia scrivere Cookie e Origin su una Request: si mettono accanto. */
export async function rispondiDemo(db: D1Database, gettoneSessione: string, richiesta: Request): Promise<Response> {
  const h = new Headers(richiesta.headers);
  h.set('Cookie', `__Host-quadro=${gettoneSessione}`); h.set('Origin', new URL(richiesta.url).origin);
  Object.defineProperty(richiesta, 'headers', { value: h });
  const env = { DB: db, FILES: { get: niente, head: niente, delete: niente, put: niente, list: async () => ({ objects: [], truncated: false }) }, ASSETS: {}, AMBIENTE: 'prod', AUTH_SEGRETO: gettoneSessione } as unknown as Env;
  return app.fetch(richiesta, env);
}
