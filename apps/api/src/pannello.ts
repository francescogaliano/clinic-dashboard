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
import { inviaEmail } from './email';
import { rotteAssistenzaPannello } from './assistenza';
import { rotteRipristiniPannello } from './ripristini';
import { rotteDesk } from './segnalazioni';

export const PANNELLO_MINUTI = 30;
const TENTATIVI_ORA = 5;
const MINUTO = 60_000, GIORNO = 86_400_000;
const iso = (t: number) => new Date(t).toISOString();
const NO = { errore: 'Non trovato' } as const;

export const pannello = new Hono<Contesto>();
const limite16k = bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ errore: 'Richiesta troppo grande' }, 413) });
/* il file preparato per un ripristino (ripristini.ts) ha il suo limite, più largo */
pannello.use('/pannello/*', richiediUtente, async (c, next) => (/\/pannello\/ripristini\/[^/]+\/foto$/.test(c.req.path) ? next() : limite16k(c, next)));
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

/* ---- Utenti (canvas AD2-AD3): account e conteggi; mai le schede. */
const mascherata = (e: string) => `${e.split('@')[0]!.slice(0, 8)}@…`;
pannello.get('/pannello/utenti', richiediPannello, async (c) => {
  const filtro = c.req.query('filtro') ?? 'tutti', q = (c.req.query('q') ?? '').trim().toLowerCase();
  const d30 = iso(Date.now() - 30 * GIORNO);
  const dove = { tutti: '?1 = ?1', attivi: "x.stato = 'attivo' AND x.ultimo > ?1", fermi: "x.stato = 'attivo' AND (x.ultimo IS NULL OR x.ultimo <= ?1)", sospesi: "x.stato = 'sospeso'" }[filtro] ?? '?1 = ?1';
  const r = await c.env.DB.prepare(`SELECT * FROM (SELECT u.id, u.email, u.nome, u.stato, u.creato,
      (SELECT MAX(s.ultimo_uso) FROM sessioni s WHERE s.utente_id = u.id) AS ultimo,
      (SELECT COUNT(*) FROM membri m JOIN spazi sp ON sp.id = m.spazio_id WHERE m.utente_id = u.id AND sp.prova = 0) AS schede,
      (SELECT COUNT(*) FROM passkey p WHERE p.utente_id = u.id) AS passkey
    FROM utenti u WHERE u.stato <> 'cancellato') x WHERE ${dove} ${q.length >= 3 ? 'AND (x.email LIKE ?2 OR lower(x.nome) LIKE ?2)' : ''}
    ORDER BY x.ultimo DESC NULLS LAST LIMIT 200`).bind(...(q.length >= 3 ? [d30, `%${q}%`] : [d30])).all<{ id: string; email: string; nome: string; stato: string; creato: string; ultimo: string | null; schede: number; passkey: number }>();
  const conti = await c.env.DB.prepare(`SELECT
      SUM(stato <> 'cancellato') AS tutti,
      SUM(stato = 'attivo' AND (SELECT MAX(ultimo_uso) FROM sessioni s WHERE s.utente_id = u.id) > ?1) AS attivi,
      SUM(stato = 'attivo' AND COALESCE((SELECT MAX(ultimo_uso) FROM sessioni s WHERE s.utente_id = u.id), '') <= ?1) AS fermi,
      SUM(stato = 'sospeso') AS sospesi FROM utenti u`).bind(d30).first<Record<string, number>>();
  await registra(c.env.DB, { utenteId: c.get('utente').id, azione: 'lettura', risorsa: 'pannello/utenti', dettaglio: { righe: r.results.length } });
  return c.json({ conti, utenti: r.results.map((u) => ({ ...u, email: mascherata(u.email) })) });
});

pannello.get('/pannello/utenti/:id', richiediPannello, async (c) => {
  const db = c.env.DB, id = c.req.param('id');
  const u = await db.prepare("SELECT id, email, nome, stato, creato FROM utenti WHERE id = ? AND stato <> 'cancellato'").bind(id).first<{ id: string; email: string; nome: string; stato: string; creato: string }>();
  if (!u) return c.json({ errore: 'Non trovato' }, 404);
  const [sess, pk, ruoli, consensi] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS aperte, MAX(ultimo_uso) AS ultimo FROM sessioni WHERE utente_id = ? AND revocata = 0 AND scade > ?").bind(id, iso(Date.now())).first<{ aperte: number; ultimo: string | null }>(),
    db.prepare('SELECT COUNT(*) AS n FROM passkey WHERE utente_id = ?').bind(id).first<{ n: number }>(),
    db.prepare("SELECT m.ruolo, m.solo_emergenze, COUNT(*) AS n FROM membri m JOIN spazi sp ON sp.id = m.spazio_id WHERE m.utente_id = ? AND sp.prova = 0 GROUP BY m.ruolo, m.solo_emergenze").bind(id).all<{ ruolo: string; solo_emergenze: number; n: number }>(),
    db.prepare("SELECT tipo, versione_documento AS versione, MAX(dato) AS quando FROM consensi WHERE utente_id = ? AND persona_id IS NULL AND revocato IS NULL GROUP BY tipo").bind(id).all<{ tipo: string; versione: string; quando: string }>(),
  ]);
  await registra(db, { utenteId: c.get('utente').id, azione: 'lettura', risorsa: `utenti/${id}`, dettaglio: { da: 'pannello' } });
  return c.json({ ...u, sessioni_aperte: sess?.aperte ?? 0, ultimo: sess?.ultimo ?? null, passkey: pk?.n ?? 0, ruoli: ruoli.results, consensi: consensi.results, sei_tu: id === c.get('utente').id });
});

pannello.post('/pannello/utenti/:id/sessioni-chiudi', richiediPannello, async (c) => {
  const id = c.req.param('id');
  const r = await c.env.DB.prepare('UPDATE sessioni SET revocata = 1 WHERE utente_id = ? AND revocata = 0').bind(id).run();
  await registra(c.env.DB, { utenteId: c.get('utente').id, azione: 'modifica', risorsa: `utenti/${id}/sessioni`, dettaglio: { chiuse: r.meta.changes } });
  return c.json({ chiuse: r.meta.changes });
});

pannello.post('/pannello/utenti/:id/stato', richiediPannello, async (c) => {
  const id = c.req.param('id');
  if (id === c.get('utente').id) return c.json({ errore: 'Non puoi sospendere te stesso' }, 400);
  const d = z.object({ stato: z.enum(['attivo', 'sospeso']) }).safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: 'Stato non valido' }, 400);
  const db = c.env.DB;
  const r = await db.prepare("UPDATE utenti SET stato = ? WHERE id = ? AND stato IN ('attivo','sospeso')").bind(d.data.stato, id).run();
  if (!r.meta.changes) return c.json({ errore: 'Non trovato' }, 404);
  if (d.data.stato === 'sospeso') await db.prepare('UPDATE sessioni SET revocata = 1 WHERE utente_id = ?').bind(id).run();
  await registra(db, { utenteId: c.get('utente').id, azione: 'modifica', risorsa: `utenti/${id}`, dettaglio: { stato: d.data.stato } });
  return c.json({ stato: d.data.stato });
});

/** «Come entrare»: un’email con le istruzioni (il codice lo chiede lui dalla pagina di accesso). */
pannello.post('/pannello/utenti/:id/come-entrare', richiediPannello, async (c) => {
  const id = c.req.param('id'), env = c.env;
  const u = await env.DB.prepare("SELECT email FROM utenti WHERE id = ? AND stato = 'attivo'").bind(id).first<{ email: string }>();
  if (!u) return c.json({ errore: 'Non trovato' }, 404);
  if (!env.RESEND_API_KEY) return c.json({ errore: 'L’invio delle email non è configurato' }, 503);
  await inviaEmail(env.RESEND_API_KEY, env.MITTENTE_EMAIL ?? 'Quadro <onboarding@resend.dev>', {
    a: u.email, oggetto: 'Come entrare in Quadro Clinico',
    testo: 'Per entrare apri https://app.quadroclinico.it, scrivi questa email e tocca «Mandami il codice»: arriva qui in un minuto (guarda anche nella posta indesiderata).\n\nSe hai attivato Face ID o l’impronta, puoi entrare anche con quelli.\n\n— Quadro Clinico, supporto\n',
  }, env.RISPONDI_A_EMAIL);
  await registra(env.DB, { utenteId: c.get('utente').id, azione: 'modifica', risorsa: `utenti/${id}/come-entrare` });
  return c.body(null, 204);
});

/* ---- Service desk (canvas AD4) */
pannello.use('/pannello/segnalazioni', richiediPannello);
pannello.use('/pannello/segnalazioni/*', richiediPannello);
rotteDesk(pannello);
pannello.use('/pannello/assistenze', richiediPannello);
pannello.use('/pannello/assistenze/*', richiediPannello);
rotteAssistenzaPannello(pannello);
pannello.use('/pannello/ripristini', richiediPannello);
pannello.use('/pannello/ripristini/*', richiediPannello);
rotteRipristiniPannello(pannello);
