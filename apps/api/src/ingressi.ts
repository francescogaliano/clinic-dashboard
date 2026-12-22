/*
 * Ingresso da un dispositivo nuovo (0062, mockup del 22/12/2026).
 *
 * Chi ha una passkey non entra con il solo codice via email. Il codice giusto apre un ingresso in attesa, che diventa
 * una sessione in uno di questi modi:
 *  - entra con la passkey su quello stesso dispositivo (la strada di sempre, /auth/passkey/accesso);
 *  - apre Quadro su un dispositivo dove è già dentro e dice «Sì, sono io», confermando con la passkey;
 *  - ha perso il telefono ma ha il codice di riserva (0063): email + codice, e rientra subito;
 *  - non ha più nessuno dei suoi dispositivi, né il codice: chiede l'attesa di 3 giorni, con avvisi, e poi entra con un codice nuovo.
 * «No, bloccalo» si può dire senza passkey: fermare è sempre più sicuro che far entrare.
 *
 * Il browser che aspetta tiene un segreto (gettone); nel database c'è solo la sua impronta. Gli avvisi via email non
 * bastano da soli (chi legge la posta li cancella): per questo l'avviso compare anche dentro l'app.
 */
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { UsaRiserva, type IngressoInAttesa, type ServeConferma, type StatoIngresso } from '@quadro/shared';
import type { Contesto, Env } from './env';
import { apriSessione, richiediUtente } from './accesso';
import { casuale, codiceDiRiserva, impronta, nuovoId, sha256 } from './cripto';
import { inviaEmail } from './email';
import { haPasskey, nomeDispositivo, verificaConferma } from './passkey';
import { registra, voceRegistro } from './registro';

export const INGRESSO_MINUTI = 15;
export const GIORNI_ATTESA = 3;
/** finita l'attesa, quanto resta aperta la porta prima di doverla richiedere */
export const GIORNI_PER_ENTRARE = 7;
const MINUTO = 60_000;
const GIORNO = 24 * 60 * MINUTO;
const iso = (t: number) => new Date(t).toISOString();
const quando = (t: string) => new Date(t).toLocaleString('it-IT', { timeZone: 'Europe/Rome', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

async function avvisa(env: Env, email: string, oggetto: string, testo: string) {
  if (!env.RESEND_API_KEY) return;
  try { await inviaEmail(env.RESEND_API_KEY, env.MITTENTE_EMAIL ?? 'Quadro <onboarding@resend.dev>', { a: email, oggetto, testo }, env.RISPONDI_A_EMAIL); }
  catch { /* l'avviso si vede comunque nell'app */ }
}
const COME_FERMARE = 'Se non sei tu, apri Quadro sul telefono che usi di solito e tocca «No, bloccalo». Poi cambia la password della tua posta: qualcuno la sta leggendo.\n';

const attesaLunga = (db: D1Database, utenteId: string, ora: string) =>
  db.prepare("SELECT id, entra_dal FROM ingressi WHERE utente_id = ? AND stato = 'attesa' AND entra_dal IS NOT NULL AND scade > ?").bind(utenteId, ora).first<{ id: string; entra_dal: string }>();

/**
 * Il codice è giusto: basta? Null se sì (nessuna passkey, o attesa di 3 giorni finita); altrimenti l'ingresso in attesa.
 */
export async function serveConferma(c: Context<Contesto>, utente: { id: string; email: string }): Promise<ServeConferma | null> {
  const db = c.env.DB;
  if (!(await haPasskey(db, utente.id))) return null;
  const adesso = Date.now(), ora = iso(adesso);
  const finita = await db.prepare(`UPDATE ingressi SET stato = 'usato', deciso = ?1 WHERE utente_id = ?2 AND stato = 'attesa' AND entra_dal <= ?1 AND scade > ?1`).bind(ora, utente.id).run();
  if (finita.meta.changes) {
    await registra(db, { utenteId: utente.id, azione: 'accesso', risorsa: 'ingressi', dettaglio: { fase: 'ingresso_dopo_attesa' } });
    await avvisa(c.env, utente.email, 'Sei rientrato in Quadro dopo l’attesa', `Sono passati ${GIORNI_ATTESA} giorni e nessuno ha bloccato l'ingresso: sei entrato con il codice.\n\nDa «Il tuo account» attiva Face ID o l'impronta su questo dispositivo.\n\n${COME_FERMARE}`);
    return null;
  }
  const gettone = casuale(32), id = nuovoId('ing');
  const dispositivo = nomeDispositivo(c.req.header('User-Agent') ?? '');
  /* al massimo un avviso ogni 10 minuti: chi sbaglia e riprova non si riempie la posta */
  const recente = await db.prepare('SELECT 1 FROM ingressi WHERE utente_id = ? AND creato > ? LIMIT 1').bind(utente.id, iso(adesso - 10 * MINUTO)).first();
  await db.batch([
    db.prepare('INSERT INTO ingressi (id, utente_id, gettone_hash, dispositivo, creato, scade) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, utente.id, await sha256(gettone), dispositivo, ora, iso(adesso + INGRESSO_MINUTI * MINUTO)),
    voceRegistro(db, { utenteId: utente.id, azione: 'accesso', risorsa: 'ingressi/' + id, dettaglio: { fase: 'ingresso_in_attesa' } }),
  ]);
  if (!recente) await avvisa(c.env, utente.email, 'Stai entrando in Quadro da un altro dispositivo?',
    `Qualcuno ha scritto il codice giusto da un dispositivo nuovo (${dispositivo}), ${quando(ora)}. Per ora non è entrato: serve la tua conferma.\n\n` +
    `Se sei tu, apri Quadro sul telefono che usi di solito e tocca «Sì, sono io».\n\n${COME_FERMARE}`);
  return { serve_conferma: true, gettone, entra_dal: (await attesaLunga(db, utente.id, ora))?.entra_dal ?? null };
}

/** Ogni giorno, mentre qualcuno aspetta: un promemoria con il modo per fermarlo. */
export async function promemoriaIngressi(env: Env, adesso = Date.now()): Promise<number> {
  const ora = iso(adesso);
  const r = (await env.DB.prepare(`SELECT i.id, i.entra_dal, i.dispositivo, u.email FROM ingressi i JOIN utenti u ON u.id = i.utente_id
    WHERE i.stato = 'attesa' AND i.entra_dal > ?1 AND i.avvisato < ?2 LIMIT 50`).bind(ora, iso(adesso - 23 * 60 * MINUTO)).all<{ id: string; entra_dal: string; dispositivo: string; email: string }>()).results;
  for (const x of r) {
    const preso = await env.DB.prepare('UPDATE ingressi SET avvisato = ?1 WHERE id = ?2 AND avvisato < ?3').bind(ora, x.id, iso(adesso - 23 * 60 * MINUTO)).run();
    if (preso.meta.changes) await avvisa(env, x.email, 'Promemoria: un ingresso in attesa su Quadro',
      `Un dispositivo nuovo (${x.dispositivo}) potrà entrare nel tuo account da ${quando(x.entra_dal)}.\n\nSe l'hai chiesto tu perché hai perso il telefono, non devi fare niente.\n\n${COME_FERMARE}`);
  }
  return r.length;
}

/* ================================================================ le rotte */

export const ingressi = new Hono<Contesto>();
ingressi.use('*', bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ errore: 'Richiesta troppo grande' }, 413) }));

type Riga = { id: string; utente_id: string; stato: string; scade: string; entra_dal: string | null; email: string; nome: string; attivo: number };
/** L'ingresso del browser che aspetta: il gettone è il segreto (32 byte casuali). */
async function mio(c: Context<Contesto>): Promise<Riga | null> {
  const g = ((await c.req.json().catch(() => null)) as { gettone?: unknown } | null)?.gettone;
  if (typeof g !== 'string' || g.length < 20 || g.length > 200) return null;
  return c.env.DB.prepare(`SELECT i.id, i.utente_id, i.stato, i.scade, i.entra_dal, u.email, u.nome, u.stato = 'attivo' AS attivo
    FROM ingressi i JOIN utenti u ON u.id = i.utente_id WHERE i.gettone_hash = ?`).bind(await sha256(g)).first<Riga>();
}
const SCADUTO: StatoIngresso = { stato: 'scaduto' };

/** PUBBLICA: il browser che aspetta chiede se è stato confermato. Se sì, qui nasce la sua sessione (una volta sola). */
ingressi.post('/stato', async (c) => {
  const i = await mio(c);
  const ora = iso(Date.now());
  if (!i || !i.attivo) return c.json(SCADUTO);
  if (i.stato === 'bloccato') return c.json({ stato: 'bloccato' } satisfies StatoIngresso);
  if (i.scade <= ora) return c.json(SCADUTO);
  if (i.stato === 'attesa') return c.json({ stato: 'attesa', entra_dal: (await attesaLunga(c.env.DB, i.utente_id, ora))?.entra_dal ?? null } satisfies StatoIngresso);
  const preso = await c.env.DB.prepare("UPDATE ingressi SET stato = 'usato' WHERE id = ? AND stato = 'approvato' AND scade > ?").bind(i.id, ora).run();
  if (!preso.meta.changes) return c.json(SCADUTO);
  const io = await apriSessione(c, { id: i.utente_id, email: i.email, nome: i.nome }, 'conferma');
  return c.json({ stato: 'entrato', io } satisfies StatoIngresso);
});

/** PUBBLICA: «Non ho più quel telefono». Fa partire i 3 giorni; se erano già partiti, non cambia niente. */
ingressi.post('/aspetta', async (c) => {
  const i = await mio(c);
  const adesso = Date.now(), ora = iso(adesso);
  if (!i || !i.attivo || i.stato !== 'attesa' || i.scade <= ora) return c.json({ errore: 'Questo ingresso è scaduto: chiedi un codice nuovo' }, 409);
  const dal = iso(adesso + GIORNI_ATTESA * GIORNO);
  /* un'attesa finita e mai usata non occupa il posto di quella nuova */
  await c.env.DB.prepare("UPDATE ingressi SET stato = 'usato', deciso = ?1 WHERE utente_id = ?2 AND stato = 'attesa' AND entra_dal IS NOT NULL AND scade <= ?1").bind(ora, i.utente_id).run();
  const r = await c.env.DB.prepare(`UPDATE ingressi SET entra_dal = ?1, scade = ?2, avvisato = ?3 WHERE id = ?4 AND stato = 'attesa' AND entra_dal IS NULL
    AND NOT EXISTS (SELECT 1 FROM ingressi x WHERE x.utente_id = ?5 AND x.stato = 'attesa' AND x.entra_dal IS NOT NULL)`)
    .bind(dal, iso(adesso + (GIORNI_ATTESA + GIORNI_PER_ENTRARE) * GIORNO), ora, i.id, i.utente_id).run();
  if (r.meta.changes) {
    await registra(c.env.DB, { utenteId: i.utente_id, azione: 'accesso', risorsa: 'ingressi/' + i.id, dettaglio: { fase: 'attesa_chiesta' } });
    await avvisa(c.env, i.email, `Fra ${GIORNI_ATTESA} giorni si potrà entrare nel tuo account Quadro`,
      `Da un dispositivo nuovo qualcuno ha detto di non avere più il telefono con cui entravi. Potrà entrare da ${quando(dal)}, con un codice nuovo.\n\n` +
      `Se sei tu, non devi fare altro: quel giorno torna su Quadro e chiedi un codice.\n\n${COME_FERMARE}`);
  }
  const salvata = await attesaLunga(c.env.DB, i.utente_id, ora);
  return c.json({ stato: 'attesa', entra_dal: salvata?.entra_dal ?? null } satisfies StatoIngresso);
});

/* ================================================= codice di riserva (0063) */

const pulito = (k: string) => k.toUpperCase().replace(/[^A-Z0-9]/g, '');
const improntaRiserva = (segreto: string, utenteId: string, codice: string) => impronta(segreto, `riserva:${utenteId}:${pulito(codice)}`);
/** Il nuovo prende il posto di quello di prima, nello stesso momento. */
async function nuovoCodice(env: Env & { AUTH_SEGRETO: string }, utenteId: string, perche: 'usato' | 'sostituito'): Promise<string> {
  const codice = codiceDiRiserva(), ora = iso(Date.now());
  await env.DB.batch([
    env.DB.prepare('UPDATE codici_riserva SET finito = ?, perche = ? WHERE utente_id = ? AND finito IS NULL').bind(ora, perche, utenteId),
    env.DB.prepare('INSERT INTO codici_riserva (id, utente_id, impronta, creato) VALUES (?, ?, ?, ?)').bind(nuovoId('ris'), utenteId, await improntaRiserva(env.AUTH_SEGRETO, utenteId, codice), ora),
    env.DB.prepare('DELETE FROM codici_riserva WHERE utente_id = ? AND finito < ?').bind(utenteId, iso(Date.now() - 30 * GIORNO)),
  ]);
  return codice;
}

/** C'è, e da quando. Mai il codice. */
ingressi.get('/riserva', richiediUtente, async (c) => {
  const io = c.get('utente');
  const r = await c.env.DB.prepare('SELECT creato FROM codici_riserva WHERE utente_id = ? AND finito IS NULL').bind(io.id).first<{ creato: string }>();
  return c.json({ creato: r?.creato ?? null, ha_passkey: await haPasskey(c.env.DB, io.id) });
});

/**
 * Creane uno (o un altro). Serve la passkey: una sessione lasciata aperta non deve bastare a farsi una chiave.
 * Unica eccezione: la prima passkey appena attivata, che ha già chiesto Face ID un momento fa.
 */
ingressi.post('/riserva', richiediUtente, async (c) => {
  const env = c.env, io = c.get('utente');
  if (!env.AUTH_SEGRETO) return c.json({ errore: 'Non configurato' }, 503);
  if (!(await haPasskey(env.DB, io.id))) return c.json({ errore: 'Prima attiva Face ID o l’impronta: senza, entri già con il codice via email' }, 409);
  const prova = ((await c.req.json().catch(() => null)) as { prova?: unknown } | null)?.prova;
  const appena = await env.DB.prepare(`SELECT COUNT(*) AS n, MIN(creata) AS prima, (SELECT COUNT(*) FROM codici_riserva WHERE utente_id = ?1) AS gia FROM passkey WHERE utente_id = ?1`)
    .bind(io.id).first<{ n: number; prima: string; gia: number }>();
  const senzaProva = appena?.n === 1 && !appena.gia && Date.parse(appena.prima) > Date.now() - 10 * MINUTO;
  if (!senzaProva && !(prova && (await verificaConferma(c, io.id, prova)))) return c.json({ errore: 'Conferma con la passkey (Face ID, impronta o codice del telefono)', serve_passkey: true }, 403);
  const codice = await nuovoCodice(env as Env & { AUTH_SEGRETO: string }, io.id, 'sostituito');
  await registra(env.DB, { utenteId: io.id, azione: 'accesso', risorsa: 'ingressi/riserva', dettaglio: { fase: 'riserva_creata' } });
  await avvisa(env, io.email, 'Hai un codice di riserva nuovo per Quadro', 'È stato creato un codice di riserva per rientrare se perdi il telefono. Quello di prima, se c’era, non vale più. Il codice non è in questa email: si vede solo nell’app, una volta.\n\nSe non sei stato tu, apri Quadro e creane subito un altro da «Account».\n');
  return c.json({ codice }, 201);
});

/** PUBBLICA: email (già provata dal codice di 6 cifre) + codice di riserva. Cinque tentativi per ingresso, contati prima. */
ingressi.post('/riserva/usa', async (c) => {
  const env = c.env;
  const d = UsaRiserva.safeParse(await c.req.json().catch(() => null));
  const NO = { errore: 'Codice di riserva non valido: controlla e riprova' };
  if (!d.success || !env.AUTH_SEGRETO) return c.json(NO, 400);
  const ora = iso(Date.now());
  const i = await env.DB.prepare(`UPDATE ingressi SET tentativi = tentativi + 1 WHERE gettone_hash = ? AND stato = 'attesa' AND scade > ? AND tentativi < 5 RETURNING id, utente_id`)
    .bind(await sha256(d.data.gettone), ora).first<{ id: string; utente_id: string }>();
  if (!i) return c.json({ errore: 'Troppi tentativi, o è passato troppo tempo: chiedi un codice nuovo via email' }, 409);
  const u = await env.DB.prepare("SELECT id, email, nome FROM utenti WHERE id = ? AND stato = 'attivo'").bind(i.utente_id).first<{ id: string; email: string; nome: string }>();
  const usato = u && await env.DB.prepare("UPDATE codici_riserva SET finito = ?, perche = 'usato' WHERE utente_id = ? AND impronta = ? AND finito IS NULL")
    .bind(ora, i.utente_id, await improntaRiserva(env.AUTH_SEGRETO, i.utente_id, d.data.codice)).run();
  if (!u || !usato || !usato.meta.changes) {
    await registra(env.DB, { utenteId: i.utente_id, azione: 'accesso', esito: 'negato', risorsa: 'ingressi/' + i.id, dettaglio: { fase: 'riserva_errata' } });
    return c.json(NO, 400);
  }
  /* l'ingresso è finito, e con lui un'eventuale attesa lunga: è rientrato il proprietario */
  await env.DB.prepare("UPDATE ingressi SET stato = 'usato', deciso = ?1 WHERE utente_id = ?2 AND stato = 'attesa' AND (id = ?3 OR entra_dal IS NOT NULL)").bind(ora, u.id, i.id).run();
  const codice = await nuovoCodice(env as Env & { AUTH_SEGRETO: string }, u.id, 'usato');
  await avvisa(env, u.email, 'Sei rientrato in Quadro con il codice di riserva', `Qualcuno è entrato nel tuo account con il codice di riserva, ${quando(ora)}. Quel codice non vale più.\n\nSe non sei stato tu, scrivici subito rispondendo a questa email.\n`);
  return c.json({ io: await apriSessione(c, u, 'riserva'), codice });
});

/** Chi sta provando a entrare nel mio account, adesso. */
ingressi.get('/', richiediUtente, async (c) => {
  const r = await c.env.DB.prepare(`SELECT id, dispositivo, creato, entra_dal FROM ingressi WHERE utente_id = ? AND stato = 'attesa' AND scade > ? ORDER BY creato DESC LIMIT 5`)
    .bind(c.get('utente').id, iso(Date.now())).all<IngressoInAttesa>();
  return c.json(r.results);
});

/** «Sì, sono io»: solo con la passkey, perché una sessione lasciata aperta non basta a farne entrare un'altra. */
ingressi.post('/:id/si', richiediUtente, async (c) => {
  const io = c.get('utente');
  const prova = ((await c.req.json().catch(() => null)) as { prova?: unknown } | null)?.prova;
  if (!prova || !(await verificaConferma(c, io.id, prova))) {
    await registra(c.env.DB, { utenteId: io.id, azione: 'accesso', esito: 'negato', risorsa: 'ingressi', dettaglio: { fase: 'conferma_senza_passkey' } });
    return c.json({ errore: 'Conferma con la passkey (Face ID, impronta o codice del telefono)' }, 403);
  }
  const adesso = Date.now();
  const r = await c.env.DB.prepare("UPDATE ingressi SET stato = 'approvato', deciso = ?1, scade = ?2 WHERE id = ?3 AND utente_id = ?4 AND stato = 'attesa' AND scade > ?1")
    .bind(iso(adesso), iso(adesso + INGRESSO_MINUTI * MINUTO), c.req.param('id'), io.id).run();
  if (!r.meta.changes) return c.json({ errore: 'Questo ingresso non aspetta più: rifallo dall’altro dispositivo' }, 409);
  await registra(c.env.DB, { utenteId: io.id, azione: 'accesso', risorsa: 'ingressi/' + c.req.param('id'), dettaglio: { fase: 'ingresso_confermato' } });
  return c.json({ confermato: true });
});

/** «No, bloccalo». */
ingressi.post('/:id/no', richiediUtente, async (c) => {
  const io = c.get('utente');
  const r = await c.env.DB.prepare("UPDATE ingressi SET stato = 'bloccato', deciso = ?1 WHERE id = ?2 AND utente_id = ?3 AND stato IN ('attesa', 'approvato') AND scade > ?1")
    .bind(iso(Date.now()), c.req.param('id'), io.id).run();
  if (!r.meta.changes) return c.json({ errore: 'Questo ingresso non aspetta più' }, 409);
  await registra(c.env.DB, { utenteId: io.id, azione: 'accesso', risorsa: 'ingressi/' + c.req.param('id'), dettaglio: { fase: 'ingresso_bloccato' } });
  return c.json({ bloccato: true });
});
