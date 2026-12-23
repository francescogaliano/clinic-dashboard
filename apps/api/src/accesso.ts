/*
 * Accesso con codice via email, sessioni, uscita.
 *
 * Flusso: l'utente scrive l'email -> riceve un codice di 6 cifre -> lo inserisce
 * -> riceve un cookie di sessione. Registrarsi ed entrare sono la stessa cosa:
 * se l'email non esiste ancora, l'utente nasce alla prima verifica riuscita.
 *
 * Scelte di sicurezza (ognuna ha un perché):
 * - la risposta alla richiesta di codice è sempre la stessa, che l'email sia
 *   registrata o no: non si può scoprire chi usa il servizio;
 * - il codice vale 10 minuti, una volta sola, con al massimo 5 tentativi contati PRIMA del confronto (tentativi.ts);
 *   un nuovo codice invalida quelli chiesti dallo stesso indirizzo IP, non quelli chiesti da altri;
 * - al massimo 5 codici l'ora per email da uno stesso IP, 10 l'ora e 30 al giorno per email in tutto, 20 l'ora per IP:
 *   i limiti stanno nella stessa istruzione che crea il codice, quindi valgono anche con richieste insieme;
 * - nel database ci sono solo impronte: HMAC per codici e IP, SHA-256 per il
 *   token di sessione (256 bit casuali, non indovinabile);
 * - cookie __Host- (solo HTTPS, solo questo dominio), HttpOnly (JavaScript non
 *   lo legge), SameSite=Strict (non parte da altri siti);
 * - sessione di 30 giorni al massimo, che scade dopo 7 giorni senza uso;
 * - chi ha una passkey non entra con il solo codice: serve una conferma (ingressi.ts, 0062).
 */
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { ModificaIo, RichiestaCodice, VerificaCodice, type AnteprimaInvito, type Io } from '@quadro/shared';
import type { Contesto, Env } from './env';
import { casuale, codiceSeiCifre, impronta, nuovoId, sha256, uguali } from './cripto';
import { conInvio } from './invii';
import { emailCodice, inviaEmail } from './email';
import { registra, voceRegistro } from './registro';
import { MAX_TENTATIVI, provaCodice } from './tentativi';

/** Nome del cookie: Hono aggiunge il prefisso __Host- (opzione prefix: 'host'). */
export const COOKIE = 'quadro';
export const CODICE_MINUTI = 10;
export { MAX_TENTATIVI };
export const MAX_CODICI_EMAIL_ORA = 5;
export const MAX_CODICI_EMAIL_ORA_TUTTI = 10;
export const MAX_CODICI_EMAIL_GIORNO = 30;
export const MAX_CODICI_IP_ORA = 20;
export const SESSIONE_GIORNI = 30;
export const INATTIVITA_GIORNI = 7;

const MINUTO = 60_000;
const GIORNO = 24 * 60 * MINUTO;
const iso = (t: number) => new Date(t).toISOString();

const ERRORE_CODICE = 'Codice non valido o scaduto';

/** Le rotte di accesso funzionano solo se i segreti sono configurati. */
function configurato(env: Env): env is Env & { AUTH_SEGRETO: string; RESEND_API_KEY: string } {
  return Boolean(env.AUTH_SEGRETO && env.RESEND_API_KEY);
}

async function leggiJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

export const accesso = new Hono<Contesto>();

const limite4k = bodyLimit({ maxSize: 4 * 1024, onError: (c) => c.json({ errore: 'Richiesta troppo grande' }, 413) });
// le passkey (sotto /api/auth/passkey) hanno il loro limite: le risposte dei dispositivi sono più grandi
accesso.use('*', (c, next) => (new URL(c.req.url).pathname.startsWith('/api/auth/passkey') ? next() : limite4k(c, next)));

/**
 * Crea un codice se i limiti lo permettono: contare e inserire sono UNA istruzione, così cento richieste insieme non
 * passano tutte. I codici aperti chiesti prima dallo stesso indirizzo IP (per lo stesso scopo) non valgono più.
 */
export async function creaCodice(db: D1Database, k: { id: string; email: string; hash: string; scopo: 'accesso' | 'conferma' | 'assistito'; ipHash: string; adesso: number }): Promise<boolean> {
  const ora = iso(k.adesso - 60 * MINUTO), giorno = iso(k.adesso - GIORNO);
  const r = await db.prepare(`INSERT INTO codici_accesso (id, email, codice_hash, scopo, creato, scade, ip_hash) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
    WHERE (SELECT COUNT(*) FROM codici_accesso WHERE email = ?2 AND scopo = ?4 AND ip_hash = ?7 AND creato > ?8) < ${MAX_CODICI_EMAIL_ORA}
      AND (SELECT COUNT(*) FROM codici_accesso WHERE email = ?2 AND scopo = ?4 AND creato > ?8) < ${MAX_CODICI_EMAIL_ORA_TUTTI}
      AND (SELECT COUNT(*) FROM codici_accesso WHERE email = ?2 AND scopo = ?4 AND creato > ?9) < ${MAX_CODICI_EMAIL_GIORNO}
      AND (SELECT COUNT(*) FROM codici_accesso WHERE ip_hash = ?7 AND creato > ?8) < ${MAX_CODICI_IP_ORA}`)
    .bind(k.id, k.email, k.hash, k.scopo, iso(k.adesso), iso(k.adesso + CODICE_MINUTI * MINUTO), k.ipHash, ora, giorno).run();
  if (!r.meta.changes) return false;
  await db.prepare('UPDATE codici_accesso SET usato = 1 WHERE email = ? AND scopo = ? AND ip_hash = ? AND usato = 0 AND id <> ?').bind(k.email, k.scopo, k.ipHash, k.id).run();
  return true;
}

/**
 * Prova un codice contro quelli aperti di quell'email e scopo (più d'uno solo se chiesti da indirizzi diversi).
 * Il tentativo si prende prima di ogni confronto: mai un confronto gratis.
 */
export async function verificaCodice(env: Env & { AUTH_SEGRETO: string }, email: string, scopo: 'accesso' | 'conferma' | 'assistito', testo: string): Promise<string | null> {
  const aperti = (await env.DB.prepare('SELECT id, codice_hash FROM codici_accesso WHERE email = ? AND scopo = ? AND usato = 0 AND scade > ? ORDER BY creato DESC')
    .bind(email, scopo, iso(Date.now())).all<{ id: string; codice_hash: string }>()).results;
  const atteso = await impronta(env.AUTH_SEGRETO, testo);
  for (const k of aperti) if ((await provaCodice(env.DB, 'codici_accesso', k.id, async () => uguali(atteso, k.codice_hash))) === 'giusto') return k.id;
  return null;
}

/* ----------------------------------------------------- 1. chiedi un codice */
accesso.post('/codice', async (c) => {
  const env = c.env;
  const dati = RichiestaCodice.safeParse(await leggiJson(c.req.raw));
  if (!dati.success) return c.json({ errore: 'Indirizzo email non valido' }, 400);
  if (!configurato(env)) return c.json({ errore: "L'invio dei codici non è ancora configurato" }, 503);

  const { email } = dati.data;
  const adesso = Date.now();
  const ipHash = await impronta(env.AUTH_SEGRETO, 'ip:' + (c.req.header('CF-Connecting-IP') ?? ''));

  const codice = codiceSeiCifre();
  const id = nuovoId('cod');
  if (!(await creaCodice(env.DB, { id, email, hash: await impronta(env.AUTH_SEGRETO, email + ':' + codice), scopo: 'accesso', ipHash, adesso }))) {
    await registra(env.DB, { azione: 'accesso', esito: 'negato', dettaglio: { fase: 'troppi_codici' } });
    return c.json({ errore: 'Troppe richieste: riprova fra un po\'' }, 429);
  }


  try {
    await inviaEmail(env.RESEND_API_KEY, env.MITTENTE_EMAIL ?? 'Quadro <onboarding@resend.dev>', { a: email, ...emailCodice(codice, CODICE_MINUTI) }, env.RISPONDI_A_EMAIL);
  } catch {
    await env.DB.batch([
      env.DB.prepare('UPDATE codici_accesso SET usato = 1 WHERE id = ?').bind(id),
      voceRegistro(env.DB, { azione: 'accesso', esito: 'errore', risorsa: 'codici/' + id, dettaglio: { fase: 'invio_email' } }),
    ]);
    return c.json({ errore: "Non sono riuscito a inviare l'email: riprova" }, 502);
  }
  await registra(env.DB, { azione: 'accesso', risorsa: 'codici/' + id, dettaglio: { fase: 'codice_inviato' } });
  // stessa risposta che l'email sia nota o no
  return c.json({ inviato: true }, 202);
});

/* ------------------------------------------------------ 2. verifica codice */
accesso.post('/verifica', async (c) => {
  const env = c.env;
  const dati = VerificaCodice.safeParse(await leggiJson(c.req.raw));
  if (!dati.success) return c.json({ errore: ERRORE_CODICE }, 400);
  if (!configurato(env)) return c.json({ errore: "L'accesso non è ancora configurato" }, 503);

  const { email, codice } = dati.data;
  const adesso = Date.now();
  if (!(await verificaCodice(env, email, 'accesso', email + ':' + codice))) {
    await registra(env.DB, { azione: 'accesso', esito: 'negato', risorsa: 'codici', dettaglio: { fase: 'codice_errato' } });
    return c.json({ errore: ERRORE_CODICE }, 400);
  }

  /* 19 · blocco 9: durante la prova un account nuovo nasce solo con un invito aperto o se l'email è fra gli ammessi */
  const esiste = await env.DB.prepare('SELECT 1 FROM utenti WHERE email = ?').bind(email).first();
  if (!esiste && env.REGISTRAZIONE !== 'libera') {
    const ammesso = await env.DB.prepare(`SELECT 1 FROM ammessi WHERE email = ?1
      UNION SELECT 1 FROM inviti WHERE email = ?1 AND accettato IS NULL AND revocato IS NULL AND scade > ?2 LIMIT 1`).bind(email, iso(adesso)).first();
    if (!ammesso) {
      await registra(env.DB, { azione: 'accesso', esito: 'negato', dettaglio: { fase: 'solo_invito' } });
      return c.json({ errore: 'Quadro è in prova su invito: per entrare serve che qualcuno ti inviti.', solo_invito: true }, 403);
    }
    await env.DB.prepare('UPDATE ammessi SET usato = ? WHERE email = ? AND usato IS NULL').bind(iso(adesso), email).run();
  }
  await env.DB.prepare('INSERT INTO utenti (id, email, creato) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING')
    .bind(nuovoId('u'), email, iso(adesso)).run();
  const utente = await env.DB.prepare('SELECT id, email, nome, stato FROM utenti WHERE email = ?')
    .bind(email).first<{ id: string; email: string; nome: string; stato: string }>();
  if (!utente || utente.stato !== 'attivo') {
    await registra(env.DB, { utenteId: utente?.id ?? null, azione: 'accesso', esito: 'negato', dettaglio: { fase: 'utente_non_attivo' } });
    return c.json({ errore: 'Account non attivo' }, 403);
  }

  /* 0062: chi ha una passkey non entra con il solo codice (import qui: passkey.ts usa già questo file) */
  const attesa = await (await import('./ingressi')).serveConferma(c, utente);
  if (attesa) return c.json(attesa, 202);
  return c.json(await apriSessione(c, utente, 'codice'));
});

/**
 * Apre una sessione per un utente già riconosciuto (codice via email o passkey):
 * cookie HttpOnly con il token, nel database solo la sua impronta.
 */
export async function apriSessione(c: Context<Contesto>, utente: { id: string; email: string; nome: string }, come: 'codice' | 'passkey' | 'conferma' | 'riserva' | 'demo', ore = SESSIONE_GIORNI * 24): Promise<Io> {
  const env = c.env;
  /* chi stava guardando la demo ed entra con il suo account: la demo sparisce, si comincia puliti (0064) */
  const prima = getCookie(c, COOKIE, 'host');
  const ospite = prima ? await env.DB.prepare('SELECT u.id FROM sessioni s JOIN utenti u ON u.id = s.utente_id WHERE s.id = ? AND u.ospite = 1').bind(await sha256(prima)).first<{ id: string }>() : null;
  if (ospite) await (await import('./demo')).chiudiDemo(env, ospite.id);
  const adesso = Date.now();
  const token = casuale(32);
  const sessioneId = await sha256(token);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO sessioni (id, utente_id, creata, scade, ultimo_uso, dispositivo) VALUES (?, ?, ?, ?, ?, ?)`,
    ).bind(sessioneId, utente.id, iso(adesso), iso(adesso + ore * 60 * MINUTO), iso(adesso), (c.req.header('User-Agent') ?? '').slice(0, 160)),
    env.DB.prepare('UPDATE utenti SET ultimo_accesso = ? WHERE id = ?').bind(iso(adesso), utente.id),
    voceRegistro(env.DB, { utenteId: utente.id, azione: 'accesso', risorsa: 'sessioni', dettaglio: { fase: 'entrato', come, ...(ospite && come !== 'demo' ? { dopo: 'demo' } : {}) } }),
  ]);
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
    path: '/',
    maxAge: ore * 60 * 60,
    prefix: 'host',
  });
  return { id: utente.id, email: utente.email, nome: utente.nome };
}


/* ---------------------------------------------- sessione: chi sta chiamando */
/**
 * Middleware per tutte le rotte che richiedono un utente collegato.
 * Rifiuta sessioni assenti, revocate, scadute o inattive da troppo tempo.
 */
export const richiediUtente: MiddlewareHandler<Contesto> = async (c, next) => {
  const token = getCookie(c, COOKIE, 'host');
  if (!token) return c.json({ errore: 'Accesso richiesto' }, 401);
  const id = await sha256(token);
  const s = await c.env.DB.prepare(
    `SELECT s.id, s.scade, s.ultimo_uso, s.revocata, u.id AS utente_id, u.email, u.nome, u.stato, u.ospite
     FROM sessioni s JOIN utenti u ON u.id = s.utente_id WHERE s.id = ?`,
  ).bind(id).first<{ id: string; scade: string; ultimo_uso: string; revocata: number; utente_id: string; email: string; nome: string; stato: string; ospite: number }>();

  const adesso = Date.now();
  const valida = s && !s.revocata && s.stato === 'attivo' && Date.parse(s.scade) > adesso
    && Date.parse(s.ultimo_uso) > adesso - INATTIVITA_GIORNI * GIORNO;
  if (!valida) {
    deleteCookie(c, COOKIE, { path: '/', secure: true, prefix: 'host' });
    return c.json({ errore: 'Sessione scaduta: entra di nuovo' }, 401);
  }
  // aggiorna l'ultimo uso al massimo una volta l'ora, per non scrivere a ogni richiesta
  if (Date.parse(s.ultimo_uso) < adesso - 60 * MINUTO) {
    await c.env.DB.prepare('UPDATE sessioni SET ultimo_uso = ? WHERE id = ?').bind(iso(adesso), s.id).run();
  }
  if (s.ospite) { const no = await (await import('./demo')).fermaOspite(c, s.utente_id); if (no) return no; }
  c.set('utente', { id: s.utente_id, email: s.email, nome: s.nome, ...(s.ospite ? { ospite: true } : {}) });
  c.set('sessioneId', s.id);
  return conInvio(c, next);
};

/* ------------------------------------------------------- 3. chi sono / esci */
accesso.get('/io', richiediUtente, async (c) => {
  const io = c.get('utente');
  const r = await c.env.DB.prepare('SELECT maggiorenne_dal FROM utenti WHERE id = ?').bind(io.id).first<{ maggiorenne_dal: string | null }>();
  return c.json({ ...io, maggiorenne: Boolean(r?.maggiorenne_dal) });
});

/**
 * «Ho almeno 18 anni»: una dichiarazione, senza età, data di nascita né documento. Si salva solo quando è stata fatta
 * (la prima volta: ripeterla non la sposta). Senza, non si creano famiglie, persone né si accettano inviti.
 */
accesso.post('/maggiorenne', richiediUtente, async (c) => {
  const io = c.get('utente');
  const r = await c.env.DB.prepare('UPDATE utenti SET maggiorenne_dal = ? WHERE id = ? AND maggiorenne_dal IS NULL').bind(iso(Date.now()), io.id).run();
  if (r.meta.changes) await registra(c.env.DB, { utenteId: io.id, azione: 'consenso', risorsa: 'utenti/' + io.id, dettaglio: { tipo: 'maggiorenne' } });
  return c.json({ maggiorenne: true });
});

/** Il proprio nome (al primo accesso, o per cambiarlo). Restituisce cio' che è salvato. */
accesso.patch('/io', richiediUtente, async (c) => {
  const d = ModificaIo.safeParse(await c.req.json().catch(() => null));
  if (!d.success) return c.json({ errore: d.error.issues[0]?.message ?? 'Nome non valido' }, 400);
  const io = c.get('utente');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE utenti SET nome = ? WHERE id = ?').bind(d.data.nome, io.id),
    voceRegistro(c.env.DB, { utenteId: io.id, azione: 'modifica', risorsa: 'utenti/' + io.id, dettaglio: { campi: 'nome' } }),
  ]);
  const r = await c.env.DB.prepare('SELECT id, email, nome FROM utenti WHERE id = ?').bind(io.id).first<Io>();
  return c.json(r);
});

/* ------------------------------------------------------- 4. anteprima di un invito */

/** a***@esempio.it: abbastanza per riconoscere il proprio indirizzo, non per leggerlo. */
export function mascheraEmail(e: string): string {
  const [u = '', d = ''] = e.split('@');
  return `${u.slice(0, 1)}***@${d}`;
}

/**
 * PUBBLICA: chi apre il link d'invito vede, prima di entrare, chi lo invita e
 * per seguire chi. Il token è il segreto (lungo e casuale, nel database solo
 * l'impronta); la risposta ha solo nomi e ruolo, mai dati clinici, e l'email
 * destinataria mascherata. Invito scaduto, revocato o già accettato: 404.
 */
accesso.post('/invito', async (c) => {
  const corpo = (await c.req.json().catch(() => null)) as { token?: unknown } | null;
  const token = typeof corpo?.token === 'string' && corpo.token.length >= 20 && corpo.token.length <= 200 ? corpo.token : null;
  const NO = { errore: 'Invito non valido o scaduto' };
  if (!token) return c.json(NO, 404);
  const r = await c.env.DB.prepare(
    `SELECT i.id, i.email, u.nome AS da_nome, u.email AS da_email
     FROM inviti i JOIN utenti u ON u.id = i.creato_da
     WHERE i.token_hash = ? AND i.accettato IS NULL AND i.revocato IS NULL AND i.scade > ?`,
  ).bind(await sha256(token), iso(Date.now())).first<{ id: string; email: string; da_nome: string; da_email: string }>();
  if (!r) return c.json(NO, 404);
  /* le schede che si aprono: «Giulio Bianchi» se è una, «Giulio e Maria» se sono più, niente se si entra solo in famiglia */
  const pers = (await c.env.DB.prepare('SELECT p.nome, p.cognome, x.ruolo, x.solo_emergenze, x.e_lei FROM inviti_schede x JOIN persone p ON p.spazio_id = x.spazio_id WHERE x.invito_id = ? ORDER BY p.creato')
    .bind(r.id).all<{ nome: string; cognome: string; ruolo: 'titolare' | 'caregiver' | 'lettore'; solo_emergenze: number; e_lei: number }>()).results;
  const livelli = new Set(pers.map((x) => (x.solo_emergenze ? 'emergenze' : x.ruolo)));
  const persona = pers.length === 1 ? `${pers[0]!.nome} ${pers[0]!.cognome}`.trim()
    : pers.length > 1 ? `${pers.slice(0, -1).map((x) => x.nome).join(', ')} e ${pers.at(-1)!.nome}` : '';
  const a: AnteprimaInvito = { da: r.da_nome || mascheraEmail(r.da_email), persona, ruolo: livelli.size === 1 ? [...livelli][0]! : '', tua: pers.some((x) => x.e_lei), email: mascheraEmail(r.email) };
  return c.json(a);
});

accesso.post('/esci', richiediUtente, async (c) => {
  const utente = c.get('utente');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE sessioni SET revocata = 1 WHERE id = ?').bind(c.get('sessioneId')),
    voceRegistro(c.env.DB, { utenteId: utente.id, azione: 'uscita', risorsa: 'sessioni' }),
  ]);
  if (utente.ospite) await (await import('./demo')).chiudiDemo(c.env, utente.id);
  deleteCookie(c, COOKIE, { path: '/', secure: true, prefix: 'host' });
  return c.json({ uscito: true });
});
