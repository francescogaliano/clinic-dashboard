/*
 * Entrare con Face ID, Touch ID, l'impronta o Windows Hello: passkey (WebAuthn).
 *
 * Come funziona: quando l'utente la attiva, il suo dispositivo crea una coppia di
 * chiavi; la privata resta nel chip di sicurezza e si sblocca solo con volto,
 * impronta o PIN del dispositivo. Qui arriva e si salva solo la PUBBLICA.
 * Per entrare, il server manda una sfida (numero casuale monouso), il dispositivo
 * la firma dopo Face ID, il server verifica la firma con la chiave pubblica.
 * Volto e impronta non lasciano mai il dispositivo.
 *
 * L'identita' del sito (rpID) è il nome a dominio da cui arriva la richiesta:
 * una passkey di app.quadroclinico.it non vale altrove (dev, staging, imitazioni).
 * Il codice via email resta come riserva, ma per chi ha una passkey non basta da solo: vedi ingressi.ts (0062).
 *
 * Entrare e confermare non sono la stessa cosa (0061). Una passkey aggiunta serve subito per entrare, ma per confermare
 * le azioni importanti chi ha già una passkey deve aspettare 7 giorni: chi ha rubato solo la casella email non può
 * aggiungerne una sua e usarla come se fosse la prova che è lui. Intanto arriva un avviso, e l'altra passkey la può togliere.
 * Per chi amministra non basta aspettare: vale solo se la aggiunge con il pannello aperto.
 */
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type AuthenticatorTransport, type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { isoBase64URL, isoUint8Array } from '@simplewebauthn/server/helpers';
import { RinominaPasskey, RispostaPasskey, type PasskeyMia } from '@quadro/shared';
import type { Contesto } from './env';
import { apriSessione, richiediUtente } from './accesso';
import { impronta, nuovoId, sha256 } from './cripto';
import { inviaEmail } from './email';
import { scriviAgliAmministratori } from './conservazione';
import { registra, voceRegistro } from './registro';
import { emailAmministra, pannelloAperto } from './porta';

export const SFIDA_MINUTI = 5;
export const MAX_SFIDE_IP_ORA = 30;
export const GIORNI_NUOVA_PASSKEY = 7;
export const MAX_PASSKEY = 10;
export const MAX_CAMBI_GIORNO = 10;
const MINUTO = 60_000;
const iso = (t: number) => new Date(t).toISOString();
const NO = { errore: 'Accesso con Face ID non riuscito: riprova o entra con il codice via email' } as const;

export const passkey = new Hono<Contesto>();
passkey.use('*', bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ errore: 'Richiesta troppo grande' }, 413) }));

async function leggiJson(req: Request): Promise<unknown> {
  try { return await req.json(); } catch { return null; }
}
/** Il sito per cui valgono le passkey: il nome a dominio da cui arriva la richiesta (vedi stessaOrigine). */
function sito(c: Context<Contesto>) {
  const u = new URL(c.req.url);
  return { rpID: u.hostname, origine: u.origin };
}

/** «iPhone», «Mac», «Android»…: un nome leggibile per l'elenco, che l'utente può cambiare. */
export function nomeDispositivo(ua: string): string {
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Macintosh|Mac OS X/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  if (/CrOS/.test(ua)) return 'Chromebook';
  if (/Linux/.test(ua)) return 'Linux';
  return 'Dispositivo';
}

type Riga = { id: string; nome: string; creata: string; ultimo_uso: string | null; sincronizzata: number; conferma_dal: string | null };
const COLONNE = 'id, nome, creata, ultimo_uso, sincronizzata, conferma_dal';
const mia = (r: Riga): PasskeyMia => ({ id: r.id, nome: r.nome, creata: r.creata, ultimo_uso: r.ultimo_uso, sincronizzata: r.sincronizzata === 1, conferma_dal: r.conferma_dal });

/** Attivazioni e rimozioni di oggi: ognuna manda un'email, e la posta serve anche ai codici per entrare. */
async function troppiCambi(db: D1Database, utenteId: string): Promise<boolean> {
  const n = await db.prepare("SELECT COUNT(*) AS n FROM registro_accessi WHERE utente_id = ? AND risorsa = 'passkey' AND azione = 'accesso' AND esito = 'ok' AND quando > ?")
    .bind(utenteId, iso(Date.now() - 24 * 60 * MINUTO)).first<{ n: number }>();
  return (n?.n ?? 0) >= MAX_CAMBI_GIORNO;
}
const TROPPI = { errore: 'Hai cambiato troppe volte i dispositivi oggi: riprova domani' } as const;

async function avvisa(env: Contesto['Bindings'], email: string, oggetto: string, testo: string) {
  if (!env.RESEND_API_KEY) return;
  try { await inviaEmail(env.RESEND_API_KEY, env.MITTENTE_EMAIL ?? 'Quadro <onboarding@resend.dev>', { a: email, oggetto, testo }, env.RISPONDI_A_EMAIL); }
  catch { /* l'avviso è una cortesia: non blocca l'operazione */ }
}

/** Consuma una sfida (una volta sola, anche con due richieste insieme) e ne restituisce l'impronta. */
async function consumaSfida(db: D1Database, id: string, scopo: 'registrazione' | 'accesso', utenteId: string | null): Promise<string | null> {
  const r = await db.prepare(
    `SELECT sfida_hash FROM sfide_passkey WHERE id = ? AND scopo = ? AND usata = 0 AND scade > ? AND ${utenteId ? 'utente_id = ?' : 'utente_id IS NULL'}`,
  ).bind(id, scopo, iso(Date.now()), ...(utenteId ? [utenteId] : [])).first<{ sfida_hash: string }>();
  if (!r) return null;
  const preso = await db.prepare('UPDATE sfide_passkey SET usata = 1 WHERE id = ? AND usata = 0').bind(id).run();
  return preso.meta.changes === 1 ? r.sfida_hash : null;
}

/* ============================================================ registrare */

passkey.get('/', richiediUtente, async (c) => {
  const io = c.get('utente');
  const r = await c.env.DB.prepare('SELECT ' + COLONNE + ' FROM passkey WHERE utente_id = ? ORDER BY creata')
    .bind(io.id).all<Riga>();
  return c.json(r.results.map(mia));
});

passkey.post('/registra/opzioni', richiediUtente, async (c) => {
  const io = c.get('utente');
  const { rpID } = sito(c);
  if (await troppiCambi(c.env.DB, io.id)) return c.json(TROPPI, 429);
  const esistenti = (await c.env.DB.prepare('SELECT id, trasporti FROM passkey WHERE utente_id = ?').bind(io.id).all<{ id: string; trasporti: string }>()).results;
  if (esistenti.length >= MAX_PASSKEY) return c.json({ errore: `Hai già ${MAX_PASSKEY} dispositivi: prima togline uno` }, 409);
  const opzioni = await generateRegistrationOptions({
    rpName: 'Quadro Clinico',
    rpID,
    userName: io.email,
    userDisplayName: io.nome || io.email,
    userID: isoUint8Array.fromUTF8String(io.id),
    attestationType: 'none',
    // lo stesso dispositivo non si registra due volte
    excludeCredentials: esistenti.map((p) => ({ id: p.id, transports: p.trasporti ? (p.trasporti.split(',') as AuthenticatorTransport[]) : [] })),
    // passkey vera (si trova da sola, senza scrivere l'email) e sempre con Face ID, impronta o PIN
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  const id = nuovoId('sf');
  const adesso = Date.now();
  await c.env.DB.prepare('INSERT INTO sfide_passkey (id, scopo, utente_id, sfida_hash, creata, scade) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, 'registrazione', io.id, await sha256(opzioni.challenge), iso(adesso), iso(adesso + SFIDA_MINUTI * MINUTO)).run();
  return c.json({ sfida: id, opzioni });
});

passkey.post('/registra', richiediUtente, async (c) => {
  const io = c.get('utente');
  const d = RispostaPasskey.safeParse(await leggiJson(c.req.raw));
  const ERR = { errore: 'Attivazione non riuscita: riprova' };
  if (!d.success) return c.json(ERR, 400);
  const sfidaHash = await consumaSfida(c.env.DB, d.data.sfida, 'registrazione', io.id);
  if (!sfidaHash) return c.json(ERR, 400);
  const { rpID, origine } = sito(c);
  let info;
  try {
    const v = await verifyRegistrationResponse({
      response: d.data.risposta as unknown as RegistrationResponseJSON,
      expectedChallenge: async (ch) => (await sha256(ch)) === sfidaHash,
      expectedOrigin: origine, expectedRPID: rpID, requireUserVerification: true,
    });
    if (!v.verified || !v.registrationInfo) throw new Error('non verificata');
    info = v.registrationInfo;
  } catch {
    await registra(c.env.DB, { utenteId: io.id, azione: 'accesso', esito: 'negato', dettaglio: { fase: 'passkey_attivazione' } });
    return c.json(ERR, 400);
  }
  /* il nome: quello scelto, altrimenti il tipo di dispositivo; mai due uguali per lo stesso utente */
  const base = (d.data.nome || nomeDispositivo(c.req.header('User-Agent') ?? '')).slice(0, 50);
  const usati = new Set((await c.env.DB.prepare('SELECT nome FROM passkey WHERE utente_id = ?').bind(io.id).all<{ nome: string }>()).results.map((r) => r.nome));
  let nome = base;
  for (let i = 2; usati.has(nome); i++) nome = `${base} ${i}`;
  const ora = iso(Date.now());
  /* da quando vale per confermare: subito se è la prima, o se il pannello è aperto (chi amministra); altrimenti fra 7 giorni */
  const admin = emailAmministra(c.env, io.email);
  const conferma = admin ? ((await pannelloAperto(c)) ? ora : null)
    : (await haPasskey(c.env.DB, io.id)) ? iso(Date.now() + GIORNI_NUOVA_PASSKEY * 24 * 60 * MINUTO) : ora;
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO passkey (id, utente_id, chiave_pubblica, contatore, nome, creata, trasporti, sincronizzata, conferma_dal) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(info.credential.id, io.id, isoBase64URL.fromBuffer(info.credential.publicKey), info.credential.counter, nome, ora,
        (info.credential.transports ?? []).join(','), info.credentialBackedUp ? 1 : 0, conferma),
      voceRegistro(c.env.DB, { utenteId: io.id, azione: 'accesso', risorsa: 'passkey', dettaglio: { fase: 'passkey_attivata' } }),
    ]);
  } catch {
    return c.json({ errore: "Questo dispositivo è già attivo" }, 409);
  }
  await avvisa(c.env, io.email, 'Hai attivato l\'accesso con Face ID o impronta',
    `Su Quadro Clinico è stato attivato l'accesso senza codice su «${nome}».\n\n` +
    (conferma === ora ? '' : conferma ? `Per confermare le azioni importanti varrà fra ${GIORNI_NUOVA_PASSKEY} giorni.\n\n` : 'Per aprire il pannello non vale: aggiungila di nuovo con il pannello aperto.\n\n') +
    `Se sei stato tu, non devi fare niente. Se non sei stato tu, entra con il codice via email e toglilo subito da «Il tuo account», poi scrivici rispondendo a questa email.\n`);
  if (admin) await scriviAgliAmministratori(c.env, `Quadro (${c.env.AMBIENTE}): una passkey nuova per chi amministra`,
    `${io.email} ha attivato una passkey il ${ora}${conferma ? ', con il pannello aperto' : ', che NON apre il pannello'}.\nSe non è stato lui: chiudi le sue sessioni e segui docs/ACCESSI-AMMINISTRATIVI.md.\n`).catch(() => {});
  const r = await c.env.DB.prepare('SELECT ' + COLONNE + ' FROM passkey WHERE id = ?').bind(info.credential.id).first<Riga>();
  return c.json(mia(r!), 201);
});

passkey.patch('/:id', richiediUtente, async (c) => {
  const io = c.get('utente');
  const d = RinominaPasskey.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: d.error.issues[0]?.message ?? 'Nome non valido' }, 400);
  try {
    const r = await c.env.DB.prepare('UPDATE passkey SET nome = ? WHERE id = ? AND utente_id = ?').bind(d.data.nome, c.req.param('id'), io.id).run();
    if (r.meta.changes !== 1) return c.json({ errore: 'Non trovato' }, 404);
  } catch {
    return c.json({ errore: 'Hai già un dispositivo con questo nome' }, 409);
  }
  const r = await c.env.DB.prepare('SELECT ' + COLONNE + ' FROM passkey WHERE id = ?').bind(c.req.param('id')).first<Riga>();
  return c.json(mia(r!));
});

passkey.delete('/:id', richiediUtente, async (c) => {
  const io = c.get('utente');
  const p = await c.env.DB.prepare('SELECT nome, creata FROM passkey WHERE id = ? AND utente_id = ?').bind(c.req.param('id'), io.id).first<{ nome: string; creata: string }>();
  if (!p) return c.json({ errore: 'Non trovato' }, 404);
  /* una passkey appena aggiunta si toglie subito (potrebbe non averla messa lui); una di prima solo confermando con una passkey */
  const recente = Date.parse(p.creata) > Date.now() - GIORNI_NUOVA_PASSKEY * 24 * 60 * MINUTO;
  if (!recente && (await haPasskey(c.env.DB, io.id))) {
    const prova = ((await leggiJson(c.req.raw)) as { prova?: unknown } | null)?.prova;
    if (!prova) return c.json({ errore: 'Conferma con una tua passkey (Face ID, impronta o codice del telefono)', serve_passkey: true }, 403);
    if (!(await verificaConferma(c, io.id, prova))) return c.json({ errore: 'Passkey non riconosciuta: riprova' }, 403);
  }
  if (await troppiCambi(c.env.DB, io.id)) return c.json(TROPPI, 429);
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM passkey WHERE id = ? AND utente_id = ?').bind(c.req.param('id'), io.id),
    voceRegistro(c.env.DB, { utenteId: io.id, azione: 'accesso', risorsa: 'passkey', dettaglio: { fase: 'passkey_tolta' } }),
  ]);
  await avvisa(c.env, io.email, 'Hai tolto un accesso con Face ID o impronta',
    `Su Quadro Clinico è stato tolto l'accesso senza codice da «${p.nome}». Da quel dispositivo si entra di nuovo con il codice via email.\n\n` +
    `Se non sei stato tu, rispondi a questa email.\n`);
  return c.json({ tolta: true });
});

/* =============================================================== entrare */
/* Rotte pubbliche (si usano prima di essere entrati): vedi PUBBLICHE in test/rotte.test.ts. */

passkey.post('/accesso/opzioni', async (c) => {
  const env = c.env;
  if (!env.AUTH_SEGRETO) return c.json({ errore: "L'accesso non è ancora configurato" }, 503);
  const adesso = Date.now();
  const ipHash = await impronta(env.AUTH_SEGRETO, 'ip:' + (c.req.header('CF-Connecting-IP') ?? ''));
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM sfide_passkey WHERE ip_hash = ? AND creata > ?').bind(ipHash, iso(adesso - 60 * MINUTO)).first<{ n: number }>();
  if ((n?.n ?? 0) >= MAX_SFIDE_IP_ORA) return c.json({ errore: 'Troppe richieste: riprova fra un po\'' }, 429);
  const opzioni = await generateAuthenticationOptions({ rpID: sito(c).rpID, userVerification: 'required', allowCredentials: [] });
  const id = nuovoId('sf');
  await env.DB.batch([
    // le sfide vecchie non servono più a niente
    env.DB.prepare('DELETE FROM sfide_passkey WHERE scade < ?').bind(iso(adesso - 24 * 60 * MINUTO)),
    env.DB.prepare('INSERT INTO sfide_passkey (id, scopo, sfida_hash, creata, scade, ip_hash) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, 'accesso', await sha256(opzioni.challenge), iso(adesso), iso(adesso + SFIDA_MINUTI * MINUTO), ipHash),
  ]);
  return c.json({ sfida: id, opzioni });
});

passkey.post('/accesso', async (c) => {
  const env = c.env;
  const d = RispostaPasskey.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json(NO, 400);
  const sfidaHash = await consumaSfida(env.DB, d.data.sfida, 'accesso', null);
  if (!sfidaHash) return c.json(NO, 400);
  const p = await env.DB.prepare(
    `SELECT p.id, p.chiave_pubblica, p.contatore, p.trasporti, u.id AS utente_id, u.email, u.nome, u.stato
     FROM passkey p JOIN utenti u ON u.id = p.utente_id WHERE p.id = ?`,
  ).bind(d.data.risposta.id).first<{ id: string; chiave_pubblica: string; contatore: number; trasporti: string; utente_id: string; email: string; nome: string; stato: string }>();
  const risposta = d.data.risposta as unknown as AuthenticationResponseJSON;
  const negato = async (fase: string) => {
    await registra(env.DB, { utenteId: p?.utente_id ?? null, azione: 'accesso', esito: 'negato', dettaglio: { fase } });
    return c.json(NO, 400);
  };
  if (!p) return negato('passkey_sconosciuta');
  // la passkey dice di chi è: deve coincidere con il proprietario salvato
  if (risposta.response.userHandle && isoUint8Array.toUTF8String(isoBase64URL.toBuffer(risposta.response.userHandle)) !== p.utente_id) return negato('passkey_utente_diverso');
  if (p.stato !== 'attivo') return negato('utente_non_attivo');
  const { rpID, origine } = sito(c);
  let nuovo: number;
  try {
    const v = await verifyAuthenticationResponse({
      response: risposta,
      expectedChallenge: async (ch) => (await sha256(ch)) === sfidaHash,
      expectedOrigin: origine, expectedRPID: rpID, requireUserVerification: true,
      credential: { id: p.id, publicKey: isoBase64URL.toBuffer(p.chiave_pubblica), counter: p.contatore,
        transports: p.trasporti ? (p.trasporti.split(',') as AuthenticatorTransport[]) : [] },
    });
    if (!v.verified) throw new Error('non verificata');
    nuovo = v.authenticationInfo.newCounter;
  } catch {
    return negato('passkey_firma');
  }
  await env.DB.prepare('UPDATE passkey SET contatore = ?, ultimo_uso = ? WHERE id = ?').bind(nuovo, iso(Date.now()), p.id).run();
  return c.json(await apriSessione(c, { id: p.utente_id, email: p.email, nome: p.nome }, 'passkey'));
});

/* ===================================================== confermare chi sei */
/*
 * Per le azioni che distruggono (doc 19, blocco 2 bis): chi ha una passkey la usa, perché chi ha rubato solo
 * l'email non basta. La sfida è di scopo «accesso» (senza utente, come per entrare); qui si controlla in più
 * che la passkey firmata sia proprio di chi sta chiedendo.
 */
/** Ha una passkey che vale per confermare (non una appena aggiunta)? */
export async function haPasskey(db: D1Database, utenteId: string): Promise<boolean> {
  return Boolean(await db.prepare('SELECT 1 FROM passkey WHERE utente_id = ? AND conferma_dal <= ? LIMIT 1').bind(utenteId, iso(Date.now())).first());
}

export async function opzioniConferma(c: Context<Contesto>, utenteId: string) {
  const env = c.env;
  const adesso = Date.now();
  const mie = (await env.DB.prepare('SELECT id, trasporti FROM passkey WHERE utente_id = ? AND conferma_dal <= ?').bind(utenteId, iso(adesso)).all<{ id: string; trasporti: string }>()).results;
  const opzioni = await generateAuthenticationOptions({
    rpID: sito(c).rpID, userVerification: 'required',
    allowCredentials: mie.map((p) => ({ id: p.id, transports: p.trasporti ? (p.trasporti.split(',') as AuthenticatorTransport[]) : [] })),
  });
  const id = nuovoId('sf');
  await env.DB.prepare('INSERT INTO sfide_passkey (id, scopo, sfida_hash, creata, scade, ip_hash) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, 'accesso', await sha256(opzioni.challenge), iso(adesso), iso(adesso + SFIDA_MINUTI * MINUTO), '').run();
  return { sfida: id, opzioni };
}

/** Vero se la risposta firma la sfida con una passkey di questo utente. */
export async function verificaConferma(c: Context<Contesto>, utenteId: string, dati: unknown): Promise<boolean> {
  const d = RispostaPasskey.safeParse(dati);
  if (!d.success) return false;
  const sfidaHash = await consumaSfida(c.env.DB, d.data.sfida, 'accesso', null);
  if (!sfidaHash) return false;
  const p = await c.env.DB.prepare('SELECT id, chiave_pubblica, contatore, trasporti FROM passkey WHERE id = ? AND utente_id = ? AND conferma_dal <= ?')
    .bind(d.data.risposta.id, utenteId, iso(Date.now())).first<{ id: string; chiave_pubblica: string; contatore: number; trasporti: string }>();
  if (!p) return false;
  const { rpID, origine } = sito(c);
  try {
    const v = await verifyAuthenticationResponse({
      response: d.data.risposta as unknown as AuthenticationResponseJSON,
      expectedChallenge: async (ch) => (await sha256(ch)) === sfidaHash,
      expectedOrigin: origine, expectedRPID: rpID, requireUserVerification: true,
      credential: { id: p.id, publicKey: isoBase64URL.toBuffer(p.chiave_pubblica), counter: p.contatore,
        transports: p.trasporti ? (p.trasporti.split(',') as AuthenticatorTransport[]) : [] },
    });
    if (!v.verified) return false;
    await c.env.DB.prepare('UPDATE passkey SET contatore = ?, ultimo_uso = ? WHERE id = ?').bind(v.authenticationInfo.newCounter, iso(Date.now()), p.id).run();
    return true;
  } catch { return false; }
}
