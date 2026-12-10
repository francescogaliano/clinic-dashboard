/*
 * Consensi, spazi, persone seguite, membri e inviti.
 *
 * Tutte le rotte qui richiedono un utente collegato. Le operazioni che
 * toccano piu' righe passano da un batch: o vanno a buon fine tutte, o nessuna.
 */
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import {
  AREE_BASE, AccettaInvito, CONSENSI_ACCOUNT, NuovaPersona, NuovoConsensoAccount, NuovoInvito, NuovoSpazio,
  VERSIONI_DOCUMENTI, leggiCodiceFiscale, normalizzaCodiceFiscale, type Consenso, type PersonaSeguita, type Invito, type InvitoCreato, type Membro, type Persona, type Ruolo, type Spazio,
} from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { casuale, nuovoId, sha256 } from './cripto';
import { inviaEmail } from './email';
import { puo, ruoloNelloSpazio, ruoloSullaPersona } from './permessi';
import { registra, voceRegistro } from './registro';

export const INVITO_GIORNI = 7;
const GIORNO = 24 * 60 * 60 * 1000;
const NON_TROVATO = { errore: 'Non trovato' } as const;

async function leggiJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return null;
  }
}
function primoErrore(e: { issues: { message: string }[] }): string {
  return e.issues[0]?.message ?? 'Dati non validi';
}

export const spazi = new Hono<Contesto>();
/* Middleware solo sui percorsi di questo modulo: un use('*') su un router
   montato in /api catturerebbe anche /api/salute e il login. */
for (const percorso of ['/consensi', '/consensi/*', '/spazi', '/spazi/*', '/persone', '/persone/:id', '/inviti/*']) {
  spazi.use(percorso, bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ errore: 'Richiesta troppo grande' }, 413) }));
  spazi.use(percorso, richiediUtente);
}

/* ================================================================ consensi */

/** I consensi validi (non revocati) dell'utente. */
spazi.get('/consensi', async (c) => {
  const io = c.get('utente');
  const r = await c.env.DB.prepare(
    `SELECT id, tipo, versione_documento, spazio_id, persona_id, dato, revocato
     FROM consensi WHERE utente_id = ? AND revocato IS NULL ORDER BY dato`,
  ).bind(io.id).all<Consenso>();
  return c.json(r.results);
});

/** Accetta termini o informativa. Si accetta solo la versione corrente. */
spazi.post('/consensi', async (c) => {
  const io = c.get('utente');
  const d = NuovoConsensoAccount.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  if (d.data.versione_documento !== VERSIONI_DOCUMENTI[d.data.tipo]) {
    return c.json({ errore: 'Versione del documento non aggiornata: ricarica la pagina' }, 409);
  }
  const id = nuovoId('cons');
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO consensi (id, utente_id, tipo, versione_documento, dato, metodo) VALUES (?, ?, ?, ?, ?, 'web')`,
    ).bind(id, io.id, d.data.tipo, d.data.versione_documento, new Date().toISOString()),
    voceRegistro(c.env.DB, { utenteId: io.id, azione: 'consenso', risorsa: 'consensi/' + id, dettaglio: { tipo: d.data.tipo } }),
  ]);
  return c.json({ id }, 201);
});

/** Revoca: la riga resta, con la data di revoca. E' la prova di cosa valeva e quando. */
spazi.post('/consensi/:id/revoca', async (c) => {
  const io = c.get('utente');
  const id = c.req.param('id');
  const r = await c.env.DB.prepare('UPDATE consensi SET revocato = ? WHERE id = ? AND utente_id = ? AND revocato IS NULL')
    .bind(new Date().toISOString(), id, io.id).run();
  if (r.meta.changes !== 1) return c.json(NON_TROVATO, 404);
  await registra(c.env.DB, { utenteId: io.id, azione: 'consenso', risorsa: 'consensi/' + id, dettaglio: { revoca: true } });
  return c.json({ revocato: true });
});

async function consensiAccountValidi(db: D1Database, utenteId: string): Promise<boolean> {
  const r = await db.prepare(
    `SELECT tipo, versione_documento FROM consensi WHERE utente_id = ? AND revocato IS NULL AND spazio_id IS NULL AND persona_id IS NULL`,
  ).bind(utenteId).all<{ tipo: string; versione_documento: string }>();
  return CONSENSI_ACCOUNT.every((t) => r.results.some((x) => x.tipo === t && x.versione_documento === VERSIONI_DOCUMENTI[t]));
}

/* =================================================================== spazi */

spazi.get('/spazi', async (c) => {
  const io = c.get('utente');
  const r = await c.env.DB.prepare(
    `SELECT s.id, s.nome, m.ruolo, (SELECT COUNT(*) FROM persone p WHERE p.spazio_id = s.id) AS persone
     FROM spazi s JOIN membri m ON m.spazio_id = s.id AND m.utente_id = ? ORDER BY s.creato`,
  ).bind(io.id).all<Spazio>();
  return c.json(r.results);
});

spazi.post('/spazi', async (c) => {
  const io = c.get('utente');
  const d = NuovoSpazio.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  if (!(await consensiAccountValidi(c.env.DB, io.id))) {
    return c.json({ errore: "Prima vanno accettati i termini d'uso e l'informativa privacy" }, 403);
  }
  const id = nuovoId('sp');
  const ora = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO spazi (id, nome, creato, creato_da) VALUES (?, ?, ?, ?)').bind(id, d.data.nome, ora, io.id),
    c.env.DB.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto) VALUES (?, ?, 'titolare', ?)").bind(id, io.id, ora),
    voceRegistro(c.env.DB, { utenteId: io.id, spazioId: id, azione: 'creazione', risorsa: 'spazi/' + id }),
  ]);
  const spazio: Spazio = { id, nome: d.data.nome, ruolo: 'titolare', persone: 0 };
  return c.json(spazio, 201);
});

/* ================================================================= persone */

spazi.get('/spazi/:id/persone', async (c) => {
  const io = c.get('utente');
  const spazioId = c.req.param('id');
  if (!puo(await ruoloNelloSpazio(c.env.DB, spazioId, io.id), 'leggere')) return c.json(NON_TROVATO, 404);
  const r = await c.env.DB.prepare(
    'SELECT id, spazio_id, nome, cognome, nato, base_giuridica FROM persone WHERE spazio_id = ? ORDER BY creato',
  ).bind(spazioId).all<Persona>();
  await registra(c.env.DB, { utenteId: io.id, spazioId, azione: 'lettura', risorsa: `spazi/${spazioId}/persone`, dettaglio: { righe: r.results.length } });
  return c.json(r.results);
});

spazi.post('/spazi/:id/persone', async (c) => {
  const io = c.get('utente');
  const spazioId = c.req.param('id');
  const ruolo = await ruoloNelloSpazio(c.env.DB, spazioId, io.id);
  if (!puo(ruolo, 'leggere')) return c.json(NON_TROVATO, 404);
  if (!puo(ruolo, 'scrivere')) return c.json({ errore: 'Il tuo ruolo permette solo di leggere' }, 403);

  const d = NuovaPersona.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const p = d.data;
  const tipo = p.base_giuridica === 'rappresentante_legale' ? 'rappresentanza' : 'dati_salute';
  if (p.versione_documento !== VERSIONI_DOCUMENTI[tipo]) {
    return c.json({ errore: 'Versione del documento non aggiornata: ricarica la pagina' }, 409);
  }

  const personaId = nuovoId('p');
  await c.env.DB.batch(istruzioniPersona(c.env.DB, io.id, spazioId, personaId, p, tipo, new Date().toISOString()));
  // si restituisce cio' che e' stato salvato, riletto dal database
  const persona = await c.env.DB.prepare('SELECT id, spazio_id, nome, cognome, nato, base_giuridica FROM persone WHERE id = ?')
    .bind(personaId).first<Persona>();
  return c.json(persona, 201);
});


/* consenso, persona e aree di partenza: sempre insieme, in una transazione */
function istruzioniPersona(db: D1Database, utenteId: string, spazioId: string, personaId: string,
  p: { nome: string; cognome: string; nato: string | null; base_giuridica: string; versione_documento: string; estremi: string; codice_fiscale?: string },
  tipo: 'rappresentanza' | 'dati_salute', ora: string): D1PreparedStatement[] {
  const consensoId = nuovoId('cons');
  return [
    db.prepare(
      `INSERT INTO consensi (id, utente_id, spazio_id, persona_id, tipo, versione_documento, dato, metodo, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'web', ?)`,
    ).bind(consensoId, utenteId, spazioId, personaId, tipo, p.versione_documento, ora, p.estremi),
    db.prepare(
      `INSERT INTO persone (id, spazio_id, base_giuridica, consenso_id, nome, cognome, nato, codice_fiscale, creato, modificato)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(personaId, spazioId, p.base_giuridica, consensoId, p.nome, p.cognome, p.nato, p.codice_fiscale ?? '', ora, ora),
    ...AREE_BASE.map((a, i) =>
      db.prepare('INSERT INTO aree (persona_id, id, nome, colore, gruppo, ordine) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(personaId, a.id, a.nome, a.colore, a.gruppo, i)),
    voceRegistro(db, { utenteId, spazioId, personaId, azione: 'creazione', risorsa: 'persone/' + personaId, dettaglio: { base: p.base_giuridica } }),
  ];
}

/**
 * Le persone che segui, in tutti i tuoi gruppi, con il tuo ruolo e chi altro aiuta.
 * Nell'app ogni persona ha il suo gruppo: «chi aiuta con Carlo» sono gli altri membri del suo gruppo.
 */
spazi.get('/persone', async (c) => {
  const io = c.get('utente');
  const db = c.env.DB;
  const [pers, altri] = await db.batch([
    db.prepare(
      `SELECT p.id, p.spazio_id, p.nome, p.cognome, p.nato, p.base_giuridica, m.ruolo
       FROM persone p JOIN membri m ON m.spazio_id = p.spazio_id AND m.utente_id = ? ORDER BY p.creato`,
    ).bind(io.id),
    db.prepare(
      `SELECT m.spazio_id, u.nome, u.email, m.ruolo FROM membri m JOIN utenti u ON u.id = m.utente_id
       WHERE m.utente_id <> ? AND m.spazio_id IN (SELECT spazio_id FROM membri WHERE utente_id = ?) ORDER BY m.aggiunto`,
    ).bind(io.id, io.id),
  ]);
  const perGruppo = new Map<string, { nome: string; email: string; ruolo: Ruolo }[]>();
  for (const a of (altri!.results as { spazio_id: string; nome: string; email: string; ruolo: Ruolo }[])) {
    perGruppo.set(a.spazio_id, [...(perGruppo.get(a.spazio_id) ?? []), { nome: a.nome, email: a.email, ruolo: a.ruolo }]);
  }
  const lista: PersonaSeguita[] = (pers!.results as (Persona & { ruolo: Ruolo })[]).map((p) => ({ ...p, aiutanti: perGruppo.get(p.spazio_id) ?? [] }));
  await registra(db, { utenteId: io.id, azione: 'lettura', risorsa: 'persone', dettaglio: { righe: lista.length } });
  return c.json(lista);
});

/**
 * Aggiungere una persona da seguire: nasce con il suo gruppo, di cui sei responsabile.
 * Gruppo, consenso, persona e aree in UNA transazione.
 */
spazi.post('/persone', async (c) => {
  const io = c.get('utente');
  const d = NuovaPersona.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  if (!(await consensiAccountValidi(c.env.DB, io.id))) {
    return c.json({ errore: "Prima vanno accettati i termini d'uso e l'informativa privacy" }, 403);
  }
  const p = d.data;
  const tipo = p.base_giuridica === 'rappresentante_legale' ? 'rappresentanza' : 'dati_salute';
  if (p.versione_documento !== VERSIONI_DOCUMENTI[tipo]) {
    return c.json({ errore: 'Versione del documento non aggiornata: ricarica la pagina' }, 409);
  }
  /* riconoscere la persona: codice fiscale, oppure (senza) cognome e data di nascita */
  let cf = '';
  if (!p.senza_cf) {
    const letto = leggiCodiceFiscale(p.codice_fiscale);
    if (!letto) return c.json({ errore: 'Codice fiscale non valido: controlla lettere e cifre (sono 16)' }, 400);
    if (p.nato && p.nato !== letto.nato) return c.json({ errore: 'La data di nascita non coincide con il codice fiscale' }, 400);
    cf = letto.cf;
    p.nato = letto.nato;
  } else if (!p.cognome || !p.nato) {
    return c.json({ errore: 'Senza codice fiscale servono cognome e data di nascita' }, 400);
  }
  /* nel proprio elenco: mai un doppione */
  const mia = await c.env.DB.prepare(
    `SELECT p.nome, p.cognome FROM persone p JOIN membri m ON m.spazio_id = p.spazio_id
     WHERE m.utente_id = ? AND (${cf ? 'p.codice_fiscale = ?' : "lower(trim(p.nome)) = lower(?) AND lower(trim(p.cognome)) = lower(?) AND p.nato = ?"}) LIMIT 1`,
  ).bind(io.id, ...(cf ? [cf] : [p.nome, p.cognome, p.nato])).first<{ nome: string; cognome: string }>();
  if (mia) return c.json({ errore: `Segui gia' questa persona: e' «${`${mia.nome} ${mia.cognome}`.trim()}» nel tuo elenco` }, 409);
  p.codice_fiscale = cf;
  const spazioId = nuovoId('sp');
  const personaId = nuovoId('p');
  const ora = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO spazi (id, nome, creato, creato_da) VALUES (?, ?, ?, ?)').bind(spazioId, `${p.nome} ${p.cognome}`.trim(), ora, io.id),
    c.env.DB.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto) VALUES (?, ?, 'titolare', ?)").bind(spazioId, io.id, ora),
    voceRegistro(c.env.DB, { utenteId: io.id, spazioId, azione: 'creazione', risorsa: 'spazi/' + spazioId }),
    ...istruzioniPersona(c.env.DB, io.id, spazioId, personaId, p, tipo, ora),
  ]);
  const persona = await c.env.DB.prepare('SELECT id, spazio_id, nome, cognome, nato, base_giuridica FROM persone WHERE id = ?')
    .bind(personaId).first<Persona>();
  if (cf) await chiediAiResponsabili(c.env, io, cf, personaId);
  // risposta identica sia che la persona fosse gia' seguita da altri sia che no: nessun dato rivelato
  return c.json(persona, 201);
});

const RICHIESTA_GIORNI = 30;
/**
 * La stessa persona (stesso codice fiscale) e' seguita in altri quadri: chi la
 * aggiunge non lo sa; i responsabili di quei quadri ricevono una richiesta e
 * decidono se invitarlo. Al massimo una email per persona e richiedente ogni
 * RICHIESTA_GIORNI giorni. Un errore d'invio non cambia la risposta.
 */
async function chiediAiResponsabili(env: Contesto['Bindings'], io: { id: string; email: string; nome: string }, cf: string, nuovaId: string) {
  const db = env.DB;
  const altre = (await db.prepare(
    `SELECT p.id, p.nome, p.spazio_id FROM persone p
     WHERE p.codice_fiscale = ? AND p.id <> ? AND NOT EXISTS (SELECT 1 FROM membri m WHERE m.spazio_id = p.spazio_id AND m.utente_id = ?)`,
  ).bind(cf, nuovaId, io.id).all<{ id: string; nome: string; spazio_id: string }>()).results;
  const da = new Date(Date.now() - RICHIESTA_GIORNI * 86400000).toISOString();
  for (const a of altre) {
    if (await db.prepare('SELECT 1 FROM richieste_accesso WHERE persona_id = ? AND utente_id = ? AND creato >= ?').bind(a.id, io.id, da).first()) continue;
    await db.batch([
      db.prepare('INSERT INTO richieste_accesso (id, persona_id, utente_id, creato) VALUES (?, ?, ?, ?)').bind(nuovoId('ri'), a.id, io.id, new Date().toISOString()),
      voceRegistro(db, { utenteId: io.id, spazioId: a.spazio_id, personaId: a.id, azione: 'invito', risorsa: 'persone/' + a.id, dettaglio: { fase: 'richiesta' } }),
    ]);
    if (!env.RESEND_API_KEY) continue;
    const titolari = (await db.prepare(`SELECT u.email FROM membri m JOIN utenti u ON u.id = m.utente_id WHERE m.spazio_id = ? AND m.ruolo = 'titolare' AND u.stato = 'attivo'`)
      .bind(a.spazio_id).all<{ email: string }>()).results;
    const chi = io.nome ? `${io.nome} (${io.email})` : io.email;
    for (const t of titolari) {
      try {
        await inviaEmail(env.RESEND_API_KEY, env.MITTENTE_EMAIL ?? 'Quadro <onboarding@resend.dev>', {
          a: t.email,
          oggetto: `Qualcuno vorrebbe aiutarti a seguire ${a.nome}`,
          testo:
            `${chi} ha aggiunto su Quadro Clinico una persona con lo stesso codice fiscale di ${a.nome}, che segui tu.\n\n` +
            `Non gli abbiamo detto che ${a.nome} e' gia' su Quadro, ne' gli abbiamo mostrato niente.\n` +
            `Se vi conoscete e vuoi che veda lo stesso quadro, invitalo da «Chi ti aiuta». Altrimenti ignora questa email.\n`,
        }, env.RISPONDI_A_EMAIL);
      } catch { /* la richiesta resta registrata */ }
    }
  }
}

spazi.get('/persone/:id', async (c) => {
  const io = c.get('utente');
  const personaId = c.req.param('id');
  const acc = await ruoloSullaPersona(c.env.DB, personaId, io.id);
  if (!acc || !puo(acc.ruolo, 'leggere')) return c.json(NON_TROVATO, 404);
  const p = await c.env.DB.prepare('SELECT id, spazio_id, nome, cognome, nato, base_giuridica FROM persone WHERE id = ?')
    .bind(personaId).first<Persona>();
  await registra(c.env.DB, { utenteId: io.id, spazioId: acc.spazioId, personaId, azione: 'lettura', risorsa: 'persone/' + personaId });
  return c.json(p);
});

/**
 * Eliminazione di una persona seguita (diritto alla cancellazione): tutti i
 * suoi dati clinici spariscono a cascata e i suoi file vengono tolti da R2.
 * Solo il titolare, e solo riscrivendo il nome della persona (niente incidenti).
 * Restano il registro degli accessi e lo storico dei consensi, senza contenuti clinici.
 */
spazi.delete('/persone/:id', async (c) => {
  const io = c.get('utente');
  const personaId = c.req.param('id');
  const acc = await ruoloSullaPersona(c.env.DB, personaId, io.id);
  if (!acc || !puo(acc.ruolo, 'leggere')) return c.json(NON_TROVATO, 404);
  if (!puo(acc.ruolo, 'gestire')) return c.json({ errore: 'Solo il titolare puo\' eliminare una persona' }, 403);
  const p = await c.env.DB.prepare('SELECT nome FROM persone WHERE id = ?').bind(personaId).first<{ nome: string }>();
  const conferma = c.req.query('conferma') ?? '';
  if (!p || conferma.trim().toLowerCase() !== p.nome.trim().toLowerCase()) return c.json({ errore: 'Per confermare scrivi il nome della persona' }, 400);
  const chiavi = (await c.env.DB.prepare('SELECT chiave FROM allegati WHERE persona_id = ? AND chiave IS NOT NULL').bind(personaId).all<{ chiave: string }>()).results.map((r) => r.chiave);
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM persone WHERE id = ?').bind(personaId),
    voceRegistro(c.env.DB, { utenteId: io.id, spazioId: acc.spazioId, personaId, azione: 'eliminazione', risorsa: 'persone/' + personaId, dettaglio: { file: chiavi.length } }),
  ]);
  for (let i = 0; i < chiavi.length; i += 1000) await c.env.FILES.delete(chiavi.slice(i, i + 1000));
  return c.json({ eliminata: true, file: chiavi.length });
});

/* ================================================================== membri */

spazi.get('/spazi/:id/membri', async (c) => {
  const io = c.get('utente');
  const spazioId = c.req.param('id');
  if (!puo(await ruoloNelloSpazio(c.env.DB, spazioId, io.id), 'leggere')) return c.json(NON_TROVATO, 404);
  const r = await c.env.DB.prepare(
    `SELECT m.utente_id, u.email, u.nome, m.ruolo, m.aggiunto FROM membri m JOIN utenti u ON u.id = m.utente_id
     WHERE m.spazio_id = ? ORDER BY m.aggiunto`,
  ).bind(spazioId).all<Membro>();
  return c.json(r.results);
});

spazi.delete('/spazi/:id/membri/:utente', async (c) => {
  const io = c.get('utente');
  const spazioId = c.req.param('id');
  const altro = c.req.param('utente');
  const ruolo = await ruoloNelloSpazio(c.env.DB, spazioId, io.id);
  if (!puo(ruolo, 'leggere')) return c.json(NON_TROVATO, 404);
  // chiunque puo' uscire da solo; togliere altri spetta al titolare
  if (altro !== io.id && !puo(ruolo, 'gestire')) return c.json({ errore: 'Solo il titolare gestisce i membri' }, 403);
  // lo spazio non resta mai senza titolare: la condizione e' nella stessa istruzione, niente corse
  const r = await c.env.DB.prepare(
    `DELETE FROM membri WHERE spazio_id = ?1 AND utente_id = ?2
     AND NOT (ruolo = 'titolare' AND (SELECT COUNT(*) FROM membri WHERE spazio_id = ?1 AND ruolo = 'titolare') <= 1)`,
  ).bind(spazioId, altro).run();
  if (r.meta.changes !== 1) {
    const esiste = await ruoloNelloSpazio(c.env.DB, spazioId, altro);
    if (esiste === 'titolare') return c.json({ errore: "Lo spazio non puo' restare senza titolare" }, 409);
    return c.json(NON_TROVATO, 404);
  }
  await registra(c.env.DB, { utenteId: io.id, spazioId, azione: 'eliminazione', risorsa: `spazi/${spazioId}/membri/${altro}` });
  return c.json({ rimosso: true });
});

/* ================================================================== inviti */

spazi.get('/spazi/:id/inviti', async (c) => {
  const io = c.get('utente');
  const spazioId = c.req.param('id');
  const ruolo = await ruoloNelloSpazio(c.env.DB, spazioId, io.id);
  if (!puo(ruolo, 'leggere')) return c.json(NON_TROVATO, 404);
  if (!puo(ruolo, 'gestire')) return c.json({ errore: 'Solo il titolare gestisce gli inviti' }, 403);
  const r = await c.env.DB.prepare(
    `SELECT id, email, ruolo, creato, scade FROM inviti
     WHERE spazio_id = ? AND accettato IS NULL AND revocato IS NULL AND scade > ? ORDER BY creato`,
  ).bind(spazioId, new Date().toISOString()).all<Invito>();
  return c.json(r.results);
});

spazi.post('/spazi/:id/inviti', async (c) => {
  const io = c.get('utente');
  const spazioId = c.req.param('id');
  const ruolo = await ruoloNelloSpazio(c.env.DB, spazioId, io.id);
  if (!puo(ruolo, 'leggere')) return c.json(NON_TROVATO, 404);
  if (!puo(ruolo, 'gestire')) return c.json({ errore: 'Solo il titolare puo\' invitare' }, 403);
  const d = NuovoInvito.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);

  const giaMembro = await c.env.DB.prepare(
    'SELECT 1 AS si FROM membri m JOIN utenti u ON u.id = m.utente_id WHERE m.spazio_id = ? AND u.email = ?',
  ).bind(spazioId, d.data.email).first();
  if (giaMembro) return c.json({ errore: "Questa persona e' gia' nello spazio" }, 409);

  const token = casuale(32);
  const id = nuovoId('inv');
  const adesso = Date.now();
  const scade = new Date(adesso + INVITO_GIORNI * GIORNO).toISOString();
  await c.env.DB.batch([
    // un nuovo invito alla stessa email sostituisce i precedenti ancora aperti
    c.env.DB.prepare('UPDATE inviti SET revocato = ? WHERE spazio_id = ? AND email = ? AND accettato IS NULL AND revocato IS NULL')
      .bind(new Date(adesso).toISOString(), spazioId, d.data.email),
    c.env.DB.prepare(
      `INSERT INTO inviti (id, spazio_id, email, ruolo, token_hash, creato, creato_da, scade) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, spazioId, d.data.email, d.data.ruolo, await sha256(token), new Date(adesso).toISOString(), io.id, scade),
    voceRegistro(c.env.DB, { utenteId: io.id, spazioId, azione: 'invito', risorsa: 'inviti/' + id, dettaglio: { ruolo: d.data.ruolo } }),
  ]);

  // il token sta dopo il #: non arriva ai server ne' compare nei log o nel Referer
  const link = `${new URL(c.req.url).origin}/invito#${token}`;
  if (c.env.RESEND_API_KEY) {
    try {
      await inviaEmail(c.env.RESEND_API_KEY, c.env.MITTENTE_EMAIL ?? 'Quadro <onboarding@resend.dev>', {
        a: d.data.email,
        oggetto: 'Sei stato invitato su Quadro Clinico',
        testo:
          `Ti hanno invitato a seguire insieme le informazioni di una persona su Quadro Clinico.\n\n` +
          `Per accettare apri questo link entro ${INVITO_GIORNI} giorni ed entra con questo indirizzo email:\n${link}\n\n` +
          `Se non ti aspettavi l'invito, ignora questa email.\n`,
      }, c.env.RISPONDI_A_EMAIL);
    } catch {
      /* l'invito resta valido: il titolare ha comunque il link da condividere */
    }
  }
  const creato: InvitoCreato = { id, link, scade };
  return c.json(creato, 201);
});

spazi.post('/spazi/:id/inviti/:invito/revoca', async (c) => {
  const io = c.get('utente');
  const spazioId = c.req.param('id');
  const ruolo = await ruoloNelloSpazio(c.env.DB, spazioId, io.id);
  if (!puo(ruolo, 'leggere')) return c.json(NON_TROVATO, 404);
  if (!puo(ruolo, 'gestire')) return c.json({ errore: 'Solo il titolare gestisce gli inviti' }, 403);
  const r = await c.env.DB.prepare('UPDATE inviti SET revocato = ? WHERE id = ? AND spazio_id = ? AND accettato IS NULL AND revocato IS NULL')
    .bind(new Date().toISOString(), c.req.param('invito'), spazioId).run();
  if (r.meta.changes !== 1) return c.json(NON_TROVATO, 404);
  return c.json({ revocato: true });
});

/**
 * Accettare un invito: il link da solo non basta, bisogna essere entrati con
 * la stessa email a cui era destinato. Un link inoltrato o rubato non apre
 * lo spazio a qualcun altro.
 */
spazi.post('/inviti/accetta', async (c) => {
  const io = c.get('utente');
  const d = AccettaInvito.safeParse(await leggiJson(c.req.raw));
  const ERRORE = { errore: 'Invito non valido, scaduto o destinato a un altro indirizzo' };
  if (!d.success) return c.json(ERRORE, 400);
  if (!(await consensiAccountValidi(c.env.DB, io.id))) {
    return c.json({ errore: "Prima vanno accettati i termini d'uso e l'informativa privacy" }, 403);
  }
  const adesso = new Date().toISOString();
  const inv = await c.env.DB.prepare(
    `SELECT id, spazio_id, email, ruolo FROM inviti
     WHERE token_hash = ? AND accettato IS NULL AND revocato IS NULL AND scade > ?`,
  ).bind(await sha256(d.data.token), adesso).first<{ id: string; spazio_id: string; email: string; ruolo: Ruolo }>();
  if (!inv || inv.email !== io.email) {
    await registra(c.env.DB, { utenteId: io.id, azione: 'invito', esito: 'negato', dettaglio: { fase: 'accettazione' } });
    return c.json(ERRORE, 400);
  }
  const giaMembro = await ruoloNelloSpazio(c.env.DB, inv.spazio_id, io.id);
  const istruzioni = [
    c.env.DB.prepare('UPDATE inviti SET accettato = ? WHERE id = ? AND accettato IS NULL').bind(adesso, inv.id),
    voceRegistro(c.env.DB, { utenteId: io.id, spazioId: inv.spazio_id, azione: 'invito', risorsa: 'inviti/' + inv.id, dettaglio: { fase: 'accettato' } }),
  ];
  if (!giaMembro) {
    istruzioni.unshift(
      c.env.DB.prepare('INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto, aggiunto_da) SELECT ?, ?, ?, ?, creato_da FROM inviti WHERE id = ?')
        .bind(inv.spazio_id, io.id, inv.ruolo, adesso, inv.id),
    );
  }
  await c.env.DB.batch(istruzioni);
  return c.json({ spazio_id: inv.spazio_id });
});
