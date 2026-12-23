/*
 * Worker unico per ambiente: serve l'app (file statici) e l'API sotto /api.
 *
 * Stessa origine per app e API = cookie di sessione stretti (SameSite=Strict),
 * nessuna configurazione CORS, meno superficie d'attacco.
 */
import { Hono, type Context } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import { conIntestazioni } from './intestazioni';
import { errori, registraErrore } from './errori';
import { pannello } from './pannello';
import { segnalazioni } from './segnalazioni';
import { assistenza } from './assistenza';
import { sintomi } from './sintomi';
import { terapie } from './terapie';
import { ripristini } from './ripristini';
import type { Salute } from '@quadro/shared';
import type { Contesto, Env } from './env';
import { accesso } from './accesso';
import { spazi } from './spazi';
import { accessi } from './accessi';
import { eventi } from './eventi';
import { misure } from './misure';
import { pannelli } from './pannelli';
import { farmaci } from './farmaci';
import { agenda } from './agenda';
import { visite } from './visite';
import { schede } from './schede';
import { profilo } from './profilo';
import { documenti } from './documenti';
import { importa } from './importa';
import { cronologia } from './cronologia';
import { passaggi } from './passaggi';
import { passkey } from './passkey';
import { ingressi } from './ingressi';
import { percorsi } from './percorsi';
import { legami } from './legami';
import { fileDiAmbiente } from './ambiente';
import { sviluppo } from './sviluppo';
import { consenso } from './consenso';
import { cancellazioni } from './cancellazioni';
import { decisioni, lavoriProgrammati } from './decisioni';
import { cestino } from './cestino';
import { ammessi } from './ammessi';
import { sospensioni } from './sospensioni';
import { bedrock } from './bedrock';
import { provaai } from './provaai';
import { letturaai } from './letturaai';
import { segue } from './segue';
import { esporta } from './esporta';
import { chivisto } from './chivisto';
import { prova } from './prova';
import { contaDemo } from './conta-demo';
import { stessaOrigine } from './sicurezza';

export const app = new Hono<Contesto>();

/* Errori imprevisti: risposta generica, nessun dettaglio verso l'esterno.
   Nel log solo il tipo di errore, mai messaggi che potrebbero contenere dati. */
/** Il modello della rotta che ha risposto, senza quello che c'era al posto dei parametri. */
function rottaDi(c: Context<Contesto>): string {
  const r = c.req.matchedRoutes.filter((x) => x.method === c.req.method && !x.path.includes('*')).at(-1)?.path;
  return r ?? '/api/…';
}

app.onError((err, c) => {
  /* la forma della rotta (/api/persone/:id/discipline/:area/:nome), mai l'indirizzo vero: può contenere parole scritte dall'utente */
  const via = rottaDi(c);
  console.error('errore non gestito:', err.name, c.req.method, via);
  const reg = registraErrore(c.env, 'server', err.name, err.message, `${c.req.method} ${via}`).catch(() => undefined);
  try { c.executionCtx.waitUntil(reg); } catch { /* nelle prove non c'è ExecutionContext: la promessa va avanti da sola */ }
  return c.json({ errore: 'Errore interno: riprova' }, 500);
});

/* Intestazioni di sicurezza su ogni risposta dell'API. */
app.use(
  '/api/*',
  secureHeaders({
    strictTransportSecurity: 'max-age=63072000; includeSubDomains; preload',
    xFrameOptions: 'DENY',
    referrerPolicy: 'no-referrer',
    crossOriginResourcePolicy: 'same-origin',
  }),
);
/* Le risposte dell'API non vanno mai in cache: contengono dati personali. */
app.use('/api/*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
});

/* Ogni richiesta che modifica qualcosa deve venire dalla nostra app. */
app.use('/api/*', stessaOrigine);

app.route('/api', contaDemo);
app.route('/api/auth/passkey', passkey);
app.route('/api/auth', accesso);
app.route('/api/ingressi', ingressi);

/**
 * Stato del servizio. Non legge nessun dato personale: verifica solo che
 * database e storage rispondano e quante migrazioni sono applicate.
 */
app.get('/api/salute', async (c) => {
  const env = c.env;
  let db: Salute['db'] = { ok: false, migrazioni: null };
  try {
    await env.DB.prepare('SELECT 1').first();
    let migrazioni: number | null = null;
    try {
      const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM d1_migrations').first<{ n: number }>();
      migrazioni = r?.n ?? 0;
    } catch {
      migrazioni = 0; // tabella delle migrazioni non ancora creata
    }
    db = { ok: true, migrazioni };
  } catch {
    /* db resta ko */
  }
  let file: Salute['file'] = { ok: false };
  try {
    await env.FILES.list({ limit: 1 });
    file = { ok: true };
  } catch {
    /* file resta ko */
  }
  const corpo: Salute = {
    ok: db.ok && file.ok,
    ambiente: env.AMBIENTE,
    versione: env.VERSIONE ?? 'sviluppo-locale',
    db,
    file,
  };
  return c.json(corpo, corpo.ok ? 200 : 503);
});

app.route('/api', spazi);
app.route('/api', accessi);
app.route('/api', eventi);
app.route('/api', misure);
app.route('/api', pannelli);
app.route('/api', farmaci);
app.route('/api', agenda);
app.route('/api', visite);
app.route('/api', schede);
app.route('/api', profilo);
app.route('/api', documenti);
app.route('/api', importa);
app.route('/api', percorsi);
app.route('/api', legami);
app.route('/api', passaggi);
app.route('/api', cronologia);
app.route('/api', sviluppo);
app.route('/api', consenso);
app.route('/api', prova);
app.route('/api', cancellazioni);
app.route('/api', decisioni);
app.route('/api', cestino);
app.route('/api', ammessi);
app.route('/api', sospensioni);
app.route('/api', bedrock);
app.route('/api', provaai);
app.route('/api', letturaai);
app.route('/api', segue);
app.route('/api', errori);
app.route('/api', pannello);
app.route('/api', segnalazioni);
app.route('/api', assistenza);
app.route('/api', sintomi);
app.route('/api', terapie);
app.route('/api', ripristini);
app.route('/api', esporta);
app.route('/api', chivisto);

/* Qualunque altro /api/... non esiste: 404 in JSON, mai la pagina dell'app. */
app.all('/api/*', (c) => c.json({ errore: 'non trovato' }, 404));

/* Tutto il resto è l'app: lo servono gli asset statici (in dev e staging con nome e icona dell'ambiente). */
app.all('*', async (c) => conIntestazioni((await fileDiAmbiente(c)) ?? await c.env.ASSETS.fetch(c.req.raw)));

/* Il lavoro programmato (Cron, ogni ora): richieste scadute o da eseguire, cestino (doc 19, blocchi 2 bis e 5). */
export default {
  fetch: app.fetch,
  async scheduled(_e: ScheduledController, env: Env, ctx: ExecutionContext) { ctx.waitUntil(lavoriProgrammati(env).then(() => undefined)); },
} satisfies ExportedHandler<Env>;
