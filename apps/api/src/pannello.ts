/*
 * Il pannello dell'amministratore (19/12/2026, canvas AD0-AD5). Solo chi è in AMMINISTRATORI, e solo dopo averlo
 * aperto: con la passkey, o se la passkey è persa con un codice di recupero o con la chiave d'emergenza (un segreto
 * che il titolare mette a mano nel Worker). Si chiude dopo 30 minuti senza usarlo. Ogni ingresso nel registro.
 * Mostra account, conteggi e stato del servizio: mai le schede né dati sanitari (regola 9).
 */
import { Hono, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { Contesto, Env } from './env';
import { richiediUtente } from './accesso';
import { amministra } from './ammessi';
import { leggiJson } from './comuni';
import { impronta, nuovoId, sha256, uguali } from './cripto';
import { scriviAgliAmministratori } from './conservazione';
import { haPasskey, opzioniConferma, verificaConferma } from './passkey';
import { registra } from './registro';

export const PANNELLO_MINUTI = 30;
const TENTATIVI_ORA = 5;
const MINUTO = 60_000, GIORNO = 86_400_000;
const iso = (t: number) => new Date(t).toISOString();
const NO = { errore: 'Non trovato' } as const;

export const pannello = new Hono<Contesto>();
pannello.use('/pannello/*', richiediUtente, bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ errore: 'Richiesta troppo grande' }, 413) }));
/* chi non amministra non sa nemmeno che il pannello esiste */
pannello.use('/pannello/*', async (c, next) => (amministra(c) ? next() : c.json(NO, 404)));

/** Il pannello è aperto su questa sessione e usato negli ultimi 30 minuti; ogni richiesta lo tiene aperto. */
export const richiediPannello: MiddlewareHandler<Contesto> = async (c, next) => {
  const a = await c.env.DB.prepare('SELECT ultimo FROM pannello_aperture WHERE sessione_id = ? AND utente_id = ?')
    .bind(c.get('sessioneId'), c.get('utente').id).first<{ ultimo: string }>();
  if (!a || Date.parse(a.ultimo) < Date.now() - PANNELLO_MINUTI * MINUTO) return c.json({ errore: 'Il pannello è chiuso: aprilo di nuovo', chiuso: true }, 401);
  await c.env.DB.prepare('UPDATE pannello_aperture SET ultimo = ? WHERE sessione_id = ?').bind(iso(Date.now()), c.get('sessioneId')).run();
  return next();
};

async function apri(c: Parameters<MiddlewareHandler<Contesto>>[0], modo: 'passkey' | 'recupero' | 'emergenza') {
  const ora = iso(Date.now()), io = c.get('utente');
  await c.env.DB.prepare(`INSERT INTO pannello_aperture (sessione_id, utente_id, modo, aperto, ultimo) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (sessione_id) DO UPDATE SET modo = excluded.modo, aperto = excluded.aperto, ultimo = excluded.ultimo`).bind(c.get('sessioneId'), io.id, modo, ora, ora).run();
  await registra(c.env.DB, { utenteId: io.id, azione: 'accesso', risorsa: 'pannello', dettaglio: { modo } });
  if (modo !== 'passkey') await scriviAgliAmministratori(c.env, `Quadro (${c.env.AMBIENTE}): pannello aperto ${modo === 'emergenza' ? 'con la chiave d’emergenza' : 'con un codice di recupero'}`,
    `Il pannello è stato aperto da ${io.email} con ${modo === 'emergenza' ? 'la chiave d’emergenza' : 'un codice di recupero'} il ${ora}.\n\n`
    + 'Se sei stato tu: registra una passkey nuova e genera codici nuovi; se hai usato la chiave d’emergenza, toglila dai segreti del Worker.\n'
    + 'Se non sei stato tu: chiudi tutte le sessioni dal tuo account e segui docs/ACCESSI-AMMINISTRATIVI.md.\n');
  return c.json({ aperto: true, modo, minuti: PANNELLO_MINUTI });
}

async function troppiTentativi(env: Env, utenteId: string) {
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM registro_accessi WHERE utente_id = ? AND risorsa = 'pannello' AND esito = 'negato' AND quando > ?")
    .bind(utenteId, iso(Date.now() - 60 * MINUTO)).first<{ n: number }>();
  return (n?.n ?? 0) >= TENTATIVI_ORA;
}

pannello.get('/pannello/stato', async (c) => {
  const io = c.get('utente'), db = c.env.DB;
  const a = await db.prepare('SELECT modo, ultimo FROM pannello_aperture WHERE sessione_id = ?').bind(c.get('sessioneId')).first<{ modo: string; ultimo: string }>();
  const aperto = Boolean(a && Date.parse(a.ultimo) >= Date.now() - PANNELLO_MINUTI * MINUTO);
  const codici = await db.prepare('SELECT COUNT(*) AS n FROM codici_recupero WHERE utente_id = ? AND usato IS NULL').bind(io.id).first<{ n: number }>();
  const passkey = await db.prepare('SELECT COUNT(*) AS n FROM passkey WHERE utente_id = ?').bind(io.id).first<{ n: number }>();
  return c.json({ aperto, modo: aperto ? a!.modo : null, codici_rimasti: codici?.n ?? 0, passkey: passkey?.n ?? 0, emergenza_impostata: Boolean(c.env.CHIAVE_EMERGENZA_PANNELLO) });
});

/** La sfida per la passkey (solo se ne ha una). */
pannello.post('/pannello/apri/opzioni', async (c) => {
  const io = c.get('utente');
  if (!(await haPasskey(c.env.DB, io.id))) return c.json({ errore: 'Nessuna passkey su questo account: usa un codice di recupero', senza_passkey: true }, 409);
  return c.json(await opzioniConferma(c, io.id));
});

const Apri = z.union([
  z.object({ passkey: z.unknown() }),
  z.object({ codice: z.string().trim().max(40) }),
  z.object({ emergenza: z.string().max(200) }),
]);
pannello.post('/pannello/apri', async (c) => {
  const io = c.get('utente'), env = c.env;
  if (await troppiTentativi(env, io.id)) return c.json({ errore: 'Troppi tentativi: riprova fra un’ora' }, 429);
  const d = Apri.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: 'Richiesta non valida' }, 400);
  const no = async (fase: string) => { await registra(env.DB, { utenteId: io.id, azione: 'accesso', risorsa: 'pannello', esito: 'negato', dettaglio: { fase } }); return c.json({ errore: 'Non riconosciuto' }, 403); };
  const m = d.data;
  if ('passkey' in m) return (await verificaConferma(c, io.id, m.passkey)) ? apri(c, 'passkey') : no('passkey');
  if ('codice' in m) {
    if (!env.AUTH_SEGRETO) return no('senza_segreto');
    const imp = await impronta(env.AUTH_SEGRETO, `recupero:${io.id}:${m.codice.toUpperCase().replace(/[^A-Z0-9]/g, '')}`);
    const r = await env.DB.prepare('UPDATE codici_recupero SET usato = ? WHERE utente_id = ? AND impronta = ? AND usato IS NULL').bind(iso(Date.now()), io.id, imp).run();
    return r.meta.changes ? apri(c, 'recupero') : no('codice');
  }
  const k = env.CHIAVE_EMERGENZA_PANNELLO;
  if (!k || k.length < 24) return no('emergenza_non_impostata');
  return uguali(await sha256(m.emergenza), await sha256(k)) ? apri(c, 'emergenza') : no('emergenza');
});

pannello.post('/pannello/chiudi', async (c) => {
  await c.env.DB.prepare('DELETE FROM pannello_aperture WHERE sessione_id = ?').bind(c.get('sessioneId')).run();
  return c.body(null, 204);
});

/** Dieci codici nuovi (i vecchi non valgono più): si vedono una volta sola, da stampare. */
pannello.post('/pannello/codici', richiediPannello, async (c) => {
  const io = c.get('utente'), env = c.env;
  if (!env.AUTH_SEGRETO) return c.json({ errore: 'Segreto mancante' }, 503);
  const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codici = Array.from({ length: 10 }, () => {
    const b = crypto.getRandomValues(new Uint8Array(12));
    const s = [...b].map((x) => ALFABETO[x % 32]).join('');
    return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
  });
  const ora = iso(Date.now());
  await env.DB.batch([
    env.DB.prepare('DELETE FROM codici_recupero WHERE utente_id = ?').bind(io.id),
    ...(await Promise.all(codici.map(async (k) => env.DB.prepare('INSERT INTO codici_recupero (id, utente_id, impronta, creato) VALUES (?, ?, ?, ?)')
      .bind(nuovoId('rec'), io.id, await impronta(env.AUTH_SEGRETO!, `recupero:${io.id}:${k.replace(/-/g, '')}`), ora)))),
  ]);
  await registra(env.DB, { utenteId: io.id, azione: 'modifica', risorsa: 'pannello/codici', dettaglio: { codici: 10 } });
  return c.json({ codici });
});

/* ---- Panoramica: solo conteggi (regola 9). Le famiglie inventate non contano. */
pannello.get('/pannello/panoramica', richiediPannello, async (c) => {
  const db = c.env.DB, ora = Date.now();
  const d7 = iso(ora - 7 * GIORNO), d14 = iso(ora - 14 * GIORNO), d30 = iso(ora - 30 * GIORNO), d24h = iso(ora - GIORNO);
  const n = async (sql: string, ...b: unknown[]) => (await db.prepare(sql).bind(...b).first<{ n: number }>())?.n ?? 0;
  const vere = "(spazio_id IS NULL OR spazio_id NOT IN (SELECT id FROM spazi WHERE prova = 1))";
  const [attivi, attiviPrima, utenti, nuovi, nuoviSenza, schede, dosi, eventi, documenti, letture, errori, negati, partiti, partitiBase, tornati, tornatiBase] = await Promise.all([
    n('SELECT COUNT(DISTINCT utente_id) AS n FROM sessioni WHERE ultimo_uso > ?', d7),
    n('SELECT COUNT(DISTINCT utente_id) AS n FROM sessioni WHERE ultimo_uso > ? AND ultimo_uso <= ?', d14, d7),
    n('SELECT COUNT(*) AS n FROM utenti'),
    n('SELECT COUNT(*) AS n FROM utenti WHERE creato > ?', d7),
    n('SELECT COUNT(*) AS n FROM utenti u WHERE u.creato > ? AND NOT EXISTS (SELECT 1 FROM membri m JOIN spazi s ON s.id = m.spazio_id WHERE m.utente_id = u.id AND s.prova = 0)', d7),
    n(`SELECT COUNT(DISTINCT persona_id) AS n FROM registro_accessi WHERE azione IN ('creazione','modifica') AND persona_id IS NOT NULL AND quando > ? AND ${vere}`, d30),
    n('SELECT COUNT(*) AS n FROM dosi_prese d JOIN farmaci f ON f.id = d.farmaco_id JOIN persone p ON p.id = f.persona_id JOIN spazi s ON s.id = p.spazio_id WHERE s.prova = 0 AND d.ts > ?', d7),
    n(`SELECT COUNT(*) AS n FROM registro_accessi WHERE azione = 'creazione' AND (risorsa LIKE 'eventi/%' OR risorsa LIKE 'persone/%/eventi%') AND quando > ? AND ${vere}`, d7),
    n(`SELECT COUNT(*) AS n FROM registro_accessi WHERE azione = 'creazione' AND (risorsa LIKE 'documenti/%' OR risorsa LIKE 'allegati/%' OR risorsa LIKE 'persone/%/documenti%') AND quando > ? AND ${vere}`, d7),
    n('SELECT COUNT(*) AS n FROM chiamate_ai WHERE quando > ?', d7),
    n('SELECT COALESCE(SUM(volte), 0) AS n FROM errori WHERE giorno = ?', iso(ora - GIORNO).slice(0, 10)),
    n("SELECT COUNT(*) AS n FROM registro_accessi WHERE azione = 'accesso' AND esito = 'negato' AND quando > ?", d24h),
    /* partono davvero: iscritti fra 37 e 7 giorni fa che hanno scritto qualcosa nei loro primi 7 giorni */
    n(`SELECT COUNT(*) AS n FROM utenti u WHERE u.creato BETWEEN ? AND ? AND EXISTS (SELECT 1 FROM registro_accessi r WHERE r.utente_id = u.id AND r.azione IN ('creazione','modifica') AND r.quando <= strftime('%Y-%m-%dT%H:%M:%fZ', u.creato, '+7 days') AND (r.spazio_id IS NULL OR r.spazio_id NOT IN (SELECT id FROM spazi WHERE prova = 1)))`, iso(ora - 37 * GIORNO), d7),
    n('SELECT COUNT(*) AS n FROM utenti WHERE creato BETWEEN ? AND ?', iso(ora - 37 * GIORNO), d7),
    /* tornano: iscritti fra 44 e 14 giorni fa con una sessione usata dopo i primi 14 giorni */
    n(`SELECT COUNT(*) AS n FROM utenti u WHERE u.creato BETWEEN ? AND ? AND EXISTS (SELECT 1 FROM sessioni s WHERE s.utente_id = u.id AND s.ultimo_uso > strftime('%Y-%m-%dT%H:%M:%fZ', u.creato, '+14 days'))`, iso(ora - 44 * GIORNO), d14),
    n('SELECT COUNT(*) AS n FROM utenti WHERE creato BETWEEN ? AND ?', iso(ora - 44 * GIORNO), d14),
  ]);
  let copia: string | null = null;
  try { const l = await c.env.COPIE?.list({ prefix: 'db/', limit: 1000 }); copia = l?.objects.map((o) => o.uploaded.toISOString()).sort().at(-1) ?? null; } catch { /* copia resta null */ }
  const prova = await db.prepare("SELECT quando FROM registro_accessi WHERE risorsa = 'ripristino/prova' ORDER BY quando DESC LIMIT 1").first<{ quando: string }>();
  await registra(db, { utenteId: c.get('utente').id, azione: 'lettura', risorsa: 'pannello/panoramica' });
  const perc = (a: number, b: number) => (b ? Math.round((100 * a) / b) : null);
  return c.json({
    uso: { attivi, attivi_prima: attiviPrima, utenti, nuovi, nuovi_senza_scheda: nuoviSenza, schede, partono: perc(partiti, partitiBase), partono_su: partitiBase, tornano: perc(tornati, tornatiBase), tornano_su: tornatiBase },
    funzioni: { dosi, eventi, documenti, letture_ai: letture },
    servizio: { versione: c.env.VERSIONE ?? 'sviluppo-locale', ambiente: c.env.AMBIENTE, ultima_copia: copia, ultima_prova_ripristino: prova?.quando ?? null, errori_ieri: errori, accessi_negati_24h: negati },
  });
});

/** «Ho fatto la prova di ripristino»: resta nel registro, la Panoramica la conta. */
pannello.post('/pannello/ripristino-provato', richiediPannello, async (c) => {
  const d = z.object({ nota: z.string().trim().max(200).default('') }).safeParse(await leggiJson(c.req.raw));
  await registra(c.env.DB, { utenteId: c.get('utente').id, azione: 'modifica', risorsa: 'ripristino/prova', dettaglio: { nota: d.success ? d.data.nota : '' } });
  return c.body(null, 204);
});
