/*
 * Consensi, spazi, persone seguite, membri e inviti.
 *
 * Tutte le rotte qui richiedono un utente collegato. Le operazioni che
 * toccano più righe passano da un batch: o vanno a buon fine tutte, o nessuna.
 */
import { Hono, type Context } from 'hono';
import { sospesa, rispostaSospesa, type Sospesa } from './sospensioni';
import { z } from 'zod';
import { bodyLimit } from 'hono/body-limit';
import {
  AREE_BASE, AccettaInvito, CONSENSI_ACCOUNT, CambiaRuolo, NuovaParentela, NuovaPersona, NuovoConsensoAccount, NuovoInvito, NuovoSpazio,
  RinominaSpazio, SpostaPersona, VERSIONI_DOCUMENTI, PROSSIME_VERSIONI, versioneInVigore, oggiRoma, inversa, leggiCodiceFiscale, sessoDaRelazione, type Consenso, type Famiglia, type Sesso, type PersonaSeguita, type Invito, type InvitoCreato, type Membro, type Persona, type Ruolo, type Spazio,
} from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { casuale, nuovoId, sha256 } from './cripto';
import { inviaEmail } from './email';
import { puo, ruoloNelloSpazio, ruoloSullaPersona } from './permessi';
import { E_DI_PROVA, inProva } from './prova';
import { registra, voceRegistro } from './registro';
import { eliminaPersona } from './cancellazioni';
import { avvisa, chiSei, nuovaRichiesta, Prova, richiestaApertaNelloSpazio } from './decisioni';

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
for (const percorso of ['/consensi', '/consensi/*', '/spazi', '/spazi/*', '/persone', '/persone/:id', '/persone/:id/parentela', '/persone/:id/sposta', '/inviti/*', '/famiglie', '/richieste/*']) {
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

/** Accetta termini o informativa: la versione in vigore, o quella già annunciata (Termini §8). */
spazi.post('/consensi', async (c) => {
  const io = c.get('utente');
  const d = NuovoConsensoAccount.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const futura = (PROSSIME_VERSIONI as Partial<Record<string, { versione: string }>>)[d.data.tipo]?.versione;
  if (d.data.versione_documento !== versioneInVigore(d.data.tipo, oggiRoma()) && d.data.versione_documento !== futura) {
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

/** Revoca: la riga resta, con la data di revoca. È la prova di cosa valeva e quando. */
spazi.post('/consensi/:id/revoca', async (c) => {
  const io = c.get('utente');
  const id = c.req.param('id');
  const r = await c.env.DB.prepare('UPDATE consensi SET revocato = ? WHERE id = ? AND utente_id = ? AND revocato IS NULL')
    .bind(new Date().toISOString(), id, io.id).run();
  if (r.meta.changes !== 1) return c.json(NON_TROVATO, 404);
  await registra(c.env.DB, { utenteId: io.id, azione: 'consenso', risorsa: 'consensi/' + id, dettaglio: { revoca: true } });
  return c.json({ revocato: true });
});

/**
 * Perché l'account non può ancora creare famiglie, persone o accettare inviti; null se può.
 * Valgono le versioni in vigore oggi: chi aveva accettato una versione precedente (per esempio le bozze
 * `bozza-2026-12`) deve riaccettare, e il messaggio lo dice.
 */
export async function motivoAccountNonValido(db: D1Database, utenteId: string, ora = Date.now()): Promise<string | null> {
  const r = await db.prepare(
    `SELECT tipo, versione_documento FROM consensi WHERE utente_id = ? AND revocato IS NULL AND spazio_id IS NULL AND persona_id IS NULL`,
  ).bind(utenteId).all<{ tipo: string; versione_documento: string }>();
  const oggi = oggiRoma(ora);
  const mancano = CONSENSI_ACCOUNT.filter((t) => !r.results.some((x) => x.tipo === t && x.versione_documento === versioneInVigore(t, oggi)));
  if (mancano.length) {
    const vecchi = mancano.some((t) => r.results.some((x) => x.tipo === t));
    return vecchi
      ? "Termini d'uso e informativa privacy sono stati aggiornati: leggili e accettali di nuovo per continuare"
      : "Prima vanno accettati i termini d'uso e l'informativa privacy";
  }
  const m = await db.prepare('SELECT maggiorenne_dal FROM utenti WHERE id = ?').bind(utenteId).first<{ maggiorenne_dal: string | null }>();
  return m?.maggiorenne_dal ? null : 'Prima va dichiarato di avere almeno 18 anni';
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
  { const motivo = await motivoAccountNonValido(c.env.DB, io.id); if (motivo) return c.json({ errore: motivo, riaccettare: true }, 403); }
  const id = nuovoId('sp');
  const ora = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO spazi (id, nome, creato, creato_da) VALUES (?, ?, ?, ?)').bind(id, d.data.nome, ora, io.id),
    c.env.DB.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto, titolare_dal) VALUES (?, ?, 'titolare', ?, ?)").bind(id, io.id, ora, ora),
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

/** Una persona in un gruppo che esiste già (stesse regole di POST /persone con spazio_id). */
spazi.post('/spazi/:id/persone', async (c) => {
  const corpo = await leggiJson(c.req.raw);
  return creaPersona(c, corpo && typeof corpo === 'object' ? { ...corpo, spazio_id: c.req.param('id') } : corpo);
});

/* consenso, persona e aree di partenza: sempre insieme, in una transazione */
function istruzioniPersona(db: D1Database, utenteId: string, spazioId: string, personaId: string,
  p: { nome: string; cognome: string; nato: string | null; base_giuridica: string; versione_documento: string; estremi: string; codice_fiscale?: string; sesso?: Sesso; relazione?: string },
  tipo: 'rappresentanza' | 'dati_salute', ora: string): D1PreparedStatement[] {
  const consensoId = nuovoId('cons');
  return [
    db.prepare(
      `INSERT INTO consensi (id, utente_id, spazio_id, persona_id, tipo, versione_documento, dato, metodo, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'web', ?)`,
    ).bind(consensoId, utenteId, spazioId, personaId, tipo, p.versione_documento, ora, p.estremi),
    db.prepare(
      /* 0035: una scheda nuova nasce in bozza; diventa attiva col consenso della persona (o del suo rappresentante) */
      `INSERT INTO persone (id, spazio_id, base_giuridica, consenso_id, nome, cognome, nato, codice_fiscale, sesso, creato, modificato, stato)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'bozza')`,
    ).bind(personaId, spazioId, p.base_giuridica, consensoId, p.nome, p.cognome, p.nato, p.codice_fiscale ?? '', p.sesso ?? '', ora, ora),
    ...(p.relazione ? [db.prepare('INSERT INTO parentele (persona_id, utente_id, relazione, inversa) VALUES (?, ?, ?, ?)')
      .bind(personaId, utenteId, p.relazione, p.relazione === 'io' ? 'io' : '')] : []),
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
      `SELECT p.id, p.spazio_id, p.nome, p.cognome, p.nato, p.base_giuridica, p.sesso, m.ruolo, s.nome AS famiglia, p.stato, s.prova,
              COALESCE(pa.relazione, '') AS relazione,
              (p.stato = 'attiva' AND s.prova = 0 AND NOT EXISTS (SELECT 1 FROM consensi k WHERE k.persona_id = p.id AND k.prova <> '' AND k.revocato IS NULL)) AS consenso_da_completare,
              so.dal AS sosp_dal, so.motivo AS sosp_motivo
       FROM persone p LEFT JOIN sospensioni so ON so.persona_id = p.id AND so.chiusa IS NULL JOIN membri m ON m.spazio_id = p.spazio_id AND m.utente_id = ?1
       JOIN spazi s ON s.id = p.spazio_id
       LEFT JOIN parentele pa ON pa.persona_id = p.id AND pa.utente_id = ?1
       ORDER BY s.creato, p.creato`,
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
  const lista: PersonaSeguita[] = (pers!.results as (Persona & { ruolo: Ruolo; sesso: Sesso; relazione: string; famiglia: string; prova: number; sosp_dal: string | null; sosp_motivo: Sospesa['motivo'] | null })[])
    .map(({ sosp_dal, sosp_motivo, ...p }) => ({ ...p, prova: Boolean(p.prova), consenso_da_completare: Boolean(p.consenso_da_completare), aiutanti: perGruppo.get(p.spazio_id) ?? [],
      ...(sosp_dal && sosp_motivo ? { sospesa: { dal: sosp_dal, motivo: sosp_motivo } } : {}) }));
  await registra(db, { utenteId: io.id, azione: 'lettura', risorsa: 'persone', dettaglio: { righe: lista.length } });
  return c.json(lista);
});

/**
 * Aggiungere una persona da seguire, in un gruppo che hai già (`spazio_id`) oppure
 * in un gruppo nuovo di cui sei responsabile (nome in `famiglia`, se no il suo nome).
 * Gruppo, consenso, persona, parentela e aree in UNA transazione.
 */
spazi.post('/persone', async (c) => creaPersona(c, await leggiJson(c.req.raw)));

async function creaPersona(c: Context<Contesto>, corpo: unknown) {
  const io = c.get('utente');
  const d = NuovaPersona.safeParse(corpo);
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const p = d.data;
  let spazioEsistente: string | null = null;
  if (p.spazio_id) {
    const ruolo = await ruoloNelloSpazio(c.env.DB, p.spazio_id, io.id);
    if (!puo(ruolo, 'leggere')) return c.json(NON_TROVATO, 404);
    if (!puo(ruolo, 'scrivere')) return c.json({ errore: 'Il tuo ruolo permette solo di leggere' }, 403);
    if (await inProva(c.env.DB, p.spazio_id)) return c.json(E_DI_PROVA, 409);
    spazioEsistente = p.spazio_id;
  } else { const motivo = await motivoAccountNonValido(c.env.DB, io.id); if (motivo) return c.json({ errore: motivo, riaccettare: true }, 403);
  }
  const tipo = p.base_giuridica === 'rappresentante_legale' ? 'rappresentanza' : 'dati_salute';
  if (p.versione_documento !== VERSIONI_DOCUMENTI[tipo]) {
    return c.json({ errore: 'Versione del documento non aggiornata: ricarica la pagina' }, 409);
  }
  /* riconoscere la persona: codice fiscale, oppure (senza) cognome e data di nascita */
  let cf = '';
  let sesso: Sesso = sessoDaRelazione(p.relazione);
  if (!p.senza_cf) {
    const letto = leggiCodiceFiscale(p.codice_fiscale);
    if (!letto) return c.json({ errore: 'Codice fiscale non valido: controlla lettere e cifre (sono 16)' }, 400);
    if (p.nato && p.nato !== letto.nato) return c.json({ errore: 'La data di nascita non coincide con il codice fiscale' }, 400);
    cf = letto.cf;
    p.nato = letto.nato;
    sesso = letto.sesso;
    if (p.relazione && sessoDaRelazione(p.relazione) && sessoDaRelazione(p.relazione) !== sesso) {
      return c.json({ errore: `Il codice fiscale è di ${sesso === 'F' ? 'una donna' : 'un uomo'}: controlla chi è per te` }, 400);
    }
  } else if (!p.cognome || !p.nato) {
    return c.json({ errore: 'Senza codice fiscale servono cognome e data di nascita' }, 400);
  }
  /* nel proprio elenco: mai un doppione */
  const mia = await c.env.DB.prepare(
    `SELECT p.nome, p.cognome FROM persone p JOIN membri m ON m.spazio_id = p.spazio_id
     WHERE m.utente_id = ? AND (${cf ? 'p.codice_fiscale = ?' : "lower(trim(p.nome)) = lower(?) AND lower(trim(p.cognome)) = lower(?) AND p.nato = ?"}) LIMIT 1`,
  ).bind(io.id, ...(cf ? [cf] : [p.nome, p.cognome, p.nato])).first<{ nome: string; cognome: string }>();
  if (mia) return c.json({ errore: `Segui già questa persona: è «${`${mia.nome} ${mia.cognome}`.trim()}» nel tuo elenco` }, 409);
  /* il proprio profilo è uno solo */
  if (p.relazione === 'io') {
    const gia = await c.env.DB.prepare(
      "SELECT p.nome, p.cognome FROM parentele pa JOIN persone p ON p.id = pa.persona_id WHERE pa.utente_id = ? AND pa.relazione = 'io'",
    ).bind(io.id).first<{ nome: string; cognome: string }>();
    if (gia) return c.json({ errore: `Il tuo profilo c'è già: è «${`${gia.nome} ${gia.cognome}`.trim()}»` }, 409);
  }
  const salvare = { ...p, codice_fiscale: cf, sesso };
  const spazioId = spazioEsistente ?? nuovoId('sp');
  const personaId = nuovoId('p');
  const ora = new Date().toISOString();
  await c.env.DB.batch([
    ...(spazioEsistente ? [] : [
      c.env.DB.prepare('INSERT INTO spazi (id, nome, creato, creato_da) VALUES (?, ?, ?, ?)').bind(spazioId, p.famiglia || `${p.nome} ${p.cognome}`.trim(), ora, io.id),
      c.env.DB.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto, titolare_dal) VALUES (?, ?, 'titolare', ?, ?)").bind(spazioId, io.id, ora, ora),
      voceRegistro(c.env.DB, { utenteId: io.id, spazioId, azione: 'creazione', risorsa: 'spazi/' + spazioId }),
    ]),
    ...istruzioniPersona(c.env.DB, io.id, spazioId, personaId, salvare, tipo, ora),
  ]);
  const persona = await c.env.DB.prepare('SELECT id, spazio_id, nome, cognome, nato, base_giuridica, stato FROM persone WHERE id = ?')
    .bind(personaId).first<Persona>();
  if (cf) await chiediAiResponsabili(c.env, io, cf, personaId);
  // risposta identica sia che la persona fosse già seguita da altri sia che no: nessun dato rivelato
  return c.json(persona, 201);
}

const RICHIESTA_GIORNI = 30;
/**
 * La stessa persona (stesso codice fiscale) è seguita in altri quadri: chi la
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
          /* 19 · blocco 1.6: mai il nome della persona assistita nelle email; solo che c'è una richiesta da vedere nell'app */
          oggetto: 'Una richiesta da vedere su Quadro Clinico',
          testo:
            `${chi} vorrebbe aiutarti a seguire una persona che segui già tu su Quadro Clinico.\n\n` +
            `Non gli abbiamo detto niente e non gli abbiamo mostrato niente.\n` +
            `Per vedere la richiesta apri Quadro Clinico, in «Famiglia e persone», alla voce «Richieste». Se non vi conoscete, ignorala.\n`,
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
  { const s = await sospesa(c.env.DB, personaId); if (s) return rispostaSospesa(c, s); }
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
  { const s = await sospesa(c.env.DB, personaId); if (s) return rispostaSospesa(c, s); }
  if (!puo(acc.ruolo, 'gestire')) return c.json({ errore: 'Solo il responsabile può eliminare una persona' }, 403);
  if (await inProva(c.env.DB, acc.spazioId)) return c.json({ errore: 'È inventata: la famiglia di prova si toglie tutta insieme, con «Togli la prova»' }, 409);
  const p = await c.env.DB.prepare('SELECT nome, stato FROM persone WHERE id = ?').bind(personaId).first<{ nome: string; stato: string }>();
  const corpo = await leggiJson(c.req.raw).catch(() => null) as { conferma?: unknown; prova?: unknown } | null;
  /* una scheda in bozza ha solo l'anagrafica: si toglie subito, riscrivendo il nome (19 · blocco 2.1: nel corpo) */
  if (p?.stato === 'bozza') {
    const conferma = typeof corpo?.conferma === 'string' ? corpo.conferma : '';
    if (conferma.trim().toLowerCase() !== p.nome.trim().toLowerCase()) return c.json({ errore: 'Per confermare scrivi il nome della persona' }, 400);
    const { file } = await eliminaPersona(c.env, personaId, io.id, acc.spazioId);
    return c.json({ eliminata: true, file });
  }
  /* 19 · blocco 2 bis: una scheda con dati non si elimina in un colpo. Si chiede (con passkey o codice); se ci sono
     altri responsabili uno conferma; poi 7 giorni in cui chiunque può fermarla. */
  const d = z.object({ prova: Prova }).safeParse({ prova: corpo?.prova });
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const no = await chiSei(c, d.data.prova);
  if (no) return c.json({ errore: no }, 403);
  const r = await nuovaRichiesta(c, { tipo: 'elimina_persona', spazioId: acc.spazioId, personaId });
  if (r instanceof Response) return r;
  return c.json(r, 202);
});

/* ================================================================== membri */

const RUOLI_BLOCCATI = { errore: 'C’è una richiesta in corso in questa famiglia: i ruoli si cambiano quando è chiusa' };

/** Declassare o togliere un altro responsabile: conferma chi sei, poi una richiesta come per eliminare. */
async function richiestaRuolo(c: Context<Contesto>, spazioId: string, altro: string, ruolo: 'caregiver' | 'lettore' | 'fuori', prova?: unknown) {
  if (prova === undefined) prova = ((await leggiJson(c.req.raw).catch(() => null)) as { prova?: unknown } | null)?.prova;
  const p = z.object({ prova: Prova }).safeParse({ prova });
  if (!p.success) return c.json({ errore: primoErrore(p.error) }, 400);
  if (await richiestaApertaNelloSpazio(c.env.DB, spazioId)) return c.json(RUOLI_BLOCCATI, 409);
  const no = await chiSei(c, p.data.prova);
  if (no) return c.json({ errore: no }, 403);
  const r = await nuovaRichiesta(c, { tipo: 'ruolo', spazioId, bersaglioId: altro, dati: { ruolo } });
  return r instanceof Response ? r : c.json(r, 202);
}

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
  // chiunque può uscire da solo; togliere altri spetta al titolare
  if (altro !== io.id && !puo(ruolo, 'gestire')) return c.json({ errore: 'Solo il titolare gestisce i membri' }, 403);
  /* 19 · blocco 2 bis: togliere un ALTRO responsabile è una richiesta; uscire da sé resta immediato */
  if (altro !== io.id && (await ruoloNelloSpazio(c.env.DB, spazioId, altro)) === 'titolare') {
    return richiestaRuolo(c, spazioId, altro, 'fuori');
  }
  if (altro !== io.id && (await richiestaApertaNelloSpazio(c.env.DB, spazioId))) return c.json(RUOLI_BLOCCATI, 409);
  // lo spazio non resta mai senza titolare: la condizione è nella stessa istruzione, niente corse
  const r = await c.env.DB.prepare(
    `DELETE FROM membri WHERE spazio_id = ?1 AND utente_id = ?2
     AND NOT (ruolo = 'titolare' AND (SELECT COUNT(*) FROM membri WHERE spazio_id = ?1 AND ruolo = 'titolare') <= 1)`,
  ).bind(spazioId, altro).run();
  if (r.meta.changes !== 1) {
    const esiste = await ruoloNelloSpazio(c.env.DB, spazioId, altro);
    if (esiste === 'titolare') return c.json({ errore: "Lo spazio non può restare senza titolare" }, 409);
    return c.json(NON_TROVATO, 404);
  }
  // le sue parentele con le persone del gruppo se ne vanno con lui
  await c.env.DB.prepare('DELETE FROM parentele WHERE utente_id = ? AND persona_id IN (SELECT id FROM persone WHERE spazio_id = ?)').bind(altro, spazioId).run();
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
  if (!puo(ruolo, 'gestire')) return c.json({ errore: 'Solo il titolare può invitare' }, 403);
  if (await inProva(c.env.DB, spazioId)) return c.json(E_DI_PROVA, 409);
  const d = NuovoInvito.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);

  const giaMembro = await c.env.DB.prepare(
    'SELECT 1 AS si FROM membri m JOIN utenti u ON u.id = m.utente_id WHERE m.spazio_id = ? AND u.email = ?',
  ).bind(spazioId, d.data.email).first();
  if (giaMembro) return c.json({ errore: "Questa persona è già nello spazio" }, 409);

  /* parentele dichiarate: solo per persone di questo gruppo, mai «io» (si dice da se') */
  const delGruppo = new Set((await c.env.DB.prepare('SELECT id FROM persone WHERE spazio_id = ?').bind(spazioId).all<{ id: string }>()).results.map((r) => r.id));
  const parentele = Object.fromEntries(Object.entries(d.data.parentele).filter(([k, v]) => delGruppo.has(k) && v && v !== 'io'));
  const token = casuale(32);
  const id = nuovoId('inv');
  const adesso = Date.now();
  const scade = new Date(adesso + INVITO_GIORNI * GIORNO).toISOString();
  await c.env.DB.batch([
    // un nuovo invito alla stessa email sostituisce i precedenti ancora aperti
    c.env.DB.prepare('UPDATE inviti SET revocato = ? WHERE spazio_id = ? AND email = ? AND accettato IS NULL AND revocato IS NULL')
      .bind(new Date(adesso).toISOString(), spazioId, d.data.email),
    c.env.DB.prepare(
      `INSERT INTO inviti (id, spazio_id, email, ruolo, token_hash, creato, creato_da, scade, parentele) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, spazioId, d.data.email, d.data.ruolo, await sha256(token), new Date(adesso).toISOString(), io.id, scade, JSON.stringify(parentele)),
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
  { const motivo = await motivoAccountNonValido(c.env.DB, io.id); if (motivo) return c.json({ errore: motivo, riaccettare: true }, 403); }
  const adesso = new Date().toISOString();
  const inv = await c.env.DB.prepare(
    `SELECT id, spazio_id, email, ruolo, parentele FROM inviti
     WHERE token_hash = ? AND accettato IS NULL AND revocato IS NULL AND scade > ?`,
  ).bind(await sha256(d.data.token), adesso).first<{ id: string; spazio_id: string; email: string; ruolo: Ruolo; parentele: string }>();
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
      c.env.DB.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto, aggiunto_da, titolare_dal) SELECT ?1, ?2, ?3, ?4, creato_da, CASE WHEN ?3 = 'titolare' THEN ?4 END FROM inviti WHERE id = ?5")
        .bind(inv.spazio_id, io.id, inv.ruolo, adesso, inv.id),
    );
  }
  /* chi è per ciascuna persona, come l'ha indicato chi invita: si salva nei due versi
     (dal sesso della persona, «figlia» -> la persona è «padre» o «madre»). Una parentela
     che l'utente ha già indicato da se' non si tocca. */
  let dette: Record<string, string> = {};
  try { dette = JSON.parse(inv.parentele) as Record<string, string>; } catch { /* nessuna */ }
  const sessi = new Map((await c.env.DB.prepare('SELECT id, sesso FROM persone WHERE spazio_id = ?').bind(inv.spazio_id).all<{ id: string; sesso: Sesso }>()).results.map((r) => [r.id, r.sesso]));
  for (const [personaId, parola] of Object.entries(dette)) {
    if (!sessi.has(personaId) || parola === 'io') continue;
    istruzioni.push(c.env.DB.prepare(
      'INSERT INTO parentele (persona_id, utente_id, relazione, inversa) VALUES (?, ?, ?, ?) ON CONFLICT (persona_id, utente_id) DO NOTHING',
    ).bind(personaId, io.id, inversa(parola, sessi.get(personaId)!), parola));
  }
  await c.env.DB.batch(istruzioni);
  return c.json({ spazio_id: inv.spazio_id });
});

/* ======================================================= famiglie e gruppi */

/**
 * Tutti i tuoi gruppi in una volta, per la pagina «Famiglia e persone»:
 * persone (con chi sono per te), membri (con chi sono per ciascuna persona),
 * e, se ne sei responsabile, inviti aperti e richieste d'aiuto da guardare.
 */
spazi.get('/famiglie', async (c) => {
  const io = c.get('utente');
  const db = c.env.DB;
  const adesso = new Date().toISOString();
  const [gruppi, pers, mem, par, inv, ric] = await db.batch([
    db.prepare('SELECT s.id, s.nome, m.ruolo, s.prova FROM spazi s JOIN membri m ON m.spazio_id = s.id AND m.utente_id = ? ORDER BY s.creato').bind(io.id),
    db.prepare(
      `SELECT p.spazio_id, p.id, p.nome, p.cognome, p.nato, p.sesso, p.codice_fiscale, COALESCE(pa.relazione, '') AS relazione,
              (SELECT so.dal FROM sospensioni so WHERE so.persona_id = p.id AND so.chiusa IS NULL) AS sosp_dal,
              (SELECT so.motivo FROM sospensioni so WHERE so.persona_id = p.id AND so.chiusa IS NULL) AS sosp_motivo
       FROM persone p JOIN membri m ON m.spazio_id = p.spazio_id AND m.utente_id = ?1
       LEFT JOIN parentele pa ON pa.persona_id = p.id AND pa.utente_id = ?1 ORDER BY p.creato`,
    ).bind(io.id),
    db.prepare(
      `SELECT m.spazio_id, m.utente_id, u.email, u.nome, m.ruolo, m.aggiunto, m.titolare_dal FROM membri m JOIN utenti u ON u.id = m.utente_id
       WHERE m.spazio_id IN (SELECT spazio_id FROM membri WHERE utente_id = ?) ORDER BY m.aggiunto`,
    ).bind(io.id),
    db.prepare(
      `SELECT pa.persona_id, pa.utente_id, pa.inversa FROM parentele pa JOIN persone p ON p.id = pa.persona_id
       WHERE pa.inversa <> '' AND p.spazio_id IN (SELECT spazio_id FROM membri WHERE utente_id = ?)`,
    ).bind(io.id),
    db.prepare(
      `SELECT i.spazio_id, i.id, i.email, i.ruolo, i.creato, i.scade, i.parentele FROM inviti i
       WHERE i.accettato IS NULL AND i.revocato IS NULL AND i.scade > ?2
       AND i.spazio_id IN (SELECT spazio_id FROM membri WHERE utente_id = ?1 AND ruolo = 'titolare') ORDER BY i.creato`,
    ).bind(io.id, adesso),
    db.prepare(
      `SELECT p.spazio_id, r.id, r.persona_id, p.nome AS persona, u.nome, u.email, r.creato FROM richieste_accesso r
       JOIN persone p ON p.id = r.persona_id JOIN utenti u ON u.id = r.utente_id
       WHERE r.ignorata IS NULL AND u.stato = 'attivo'
       AND p.spazio_id IN (SELECT spazio_id FROM membri WHERE utente_id = ?1 AND ruolo = 'titolare')
       AND NOT EXISTS (SELECT 1 FROM membri m2 WHERE m2.spazio_id = p.spazio_id AND m2.utente_id = r.utente_id)
       ORDER BY r.creato DESC`,
    ).bind(io.id),
  ]);
  type ConGruppo<T> = T & { spazio_id: string };
  const per = <T,>(righe: unknown[], id: string) => (righe as ConGruppo<T>[]).filter((r) => r.spazio_id === id).map(({ spazio_id: _, ...r }) => r as unknown as T);
  const inverse = new Map<string, Record<string, string>>();
  for (const r of par!.results as { persona_id: string; utente_id: string; inversa: string }[]) {
    inverse.set(r.utente_id, { ...(inverse.get(r.utente_id) ?? {}), [r.persona_id]: r.inversa });
  }
  const lista: Famiglia[] = (gruppi!.results as { id: string; nome: string; ruolo: Ruolo; prova: number }[]).map((g) => {
    const persone = per<Famiglia['persone'][number] & { sosp_dal: string | null; sosp_motivo: Sospesa['motivo'] | null }>(pers!.results, g.id);
    const ids = new Set(persone.map((x) => x.id));
    return {
      ...g, prova: Boolean(g.prova),
      // il codice fiscale si mostra mascherato, e solo a chi può modificare
      persone: persone.map(({ sosp_dal, sosp_motivo, ...x }) => ({ ...x, ...(sosp_dal && sosp_motivo ? { sospesa: { dal: sosp_dal, motivo: sosp_motivo } } : {}), codice_fiscale: g.ruolo === 'lettore' || !x.codice_fiscale ? '' : `${x.codice_fiscale.slice(0, 3)}•••••••••${x.codice_fiscale.slice(12)}` })),
      membri: per<Membro>(mem!.results, g.id).map((m) => ({
        ...m, parentele: Object.fromEntries(Object.entries(inverse.get(m.utente_id) ?? {}).filter(([k]) => ids.has(k))),
      })),
      inviti: per<Invito & { parentele: string }>(inv!.results, g.id).map((i) => {
        let pa: Record<string, string> = {};
        try { pa = JSON.parse(i.parentele) as Record<string, string>; } catch { /* vuoto */ }
        return { ...i, parentele: pa };
      }),
      richieste: per<Famiglia['richieste'][number]>(ric!.results, g.id),
    };
  });
  await registra(db, { utenteId: io.id, azione: 'lettura', risorsa: 'famiglie', dettaglio: { gruppi: lista.length } });
  return c.json(lista);
});


spazi.patch('/spazi/:id', async (c) => {
  const io = c.get('utente');
  const spazioId = c.req.param('id');
  const ruolo = await ruoloNelloSpazio(c.env.DB, spazioId, io.id);
  if (!puo(ruolo, 'leggere')) return c.json(NON_TROVATO, 404);
  if (!puo(ruolo, 'gestire')) return c.json({ errore: 'Solo il responsabile può rinominare il gruppo' }, 403);
  const d = RinominaSpazio.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE spazi SET nome = ? WHERE id = ?').bind(d.data.nome, spazioId),
    voceRegistro(c.env.DB, { utenteId: io.id, spazioId, azione: 'modifica', risorsa: 'spazi/' + spazioId }),
  ]);
  const r = await c.env.DB.prepare('SELECT nome FROM spazi WHERE id = ?').bind(spazioId).first<{ nome: string }>();
  return c.json({ id: spazioId, nome: r!.nome });
});

/**
 * Si chiude solo un gruppo vuoto: le persone si spostano o si eliminano prima, una per una.
 * La riga del gruppo resta (la citano i consensi dati in quel gruppo, che non si toccano):
 * se ne vanno i membri e gli inviti aperti, e nessuno lo vede più.
 */
spazi.delete('/spazi/:id', async (c) => {
  const io = c.get('utente');
  const spazioId = c.req.param('id');
  const ruolo = await ruoloNelloSpazio(c.env.DB, spazioId, io.id);
  if (!puo(ruolo, 'leggere')) return c.json(NON_TROVATO, 404);
  if (!puo(ruolo, 'gestire')) return c.json({ errore: 'Solo il responsabile può eliminare il gruppo' }, 403);
  const PIENO = { errore: 'Nel gruppo ci sono ancora persone: spostale o eliminale prima' };
  if (await c.env.DB.prepare('SELECT 1 FROM persone WHERE spazio_id = ? LIMIT 1').bind(spazioId).first()) return c.json(PIENO, 409);
  const vuoto = 'NOT EXISTS (SELECT 1 FROM persone WHERE spazio_id = ?1)';   // di nuovo nell'istruzione: niente corse
  const [, , tolti] = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE inviti SET revocato = ?2 WHERE spazio_id = ?1 AND accettato IS NULL AND revocato IS NULL AND ${vuoto}`).bind(spazioId, new Date().toISOString()),
    voceRegistro(c.env.DB, { utenteId: io.id, spazioId, azione: 'eliminazione', risorsa: 'spazi/' + spazioId }),
    c.env.DB.prepare(`DELETE FROM membri WHERE spazio_id = ?1 AND ${vuoto}`).bind(spazioId),
  ]);
  if (!tolti!.meta.changes) return c.json(PIENO, 409);
  return c.json({ eliminato: true });
});

/** Cambiare il ruolo di un membro. Il gruppo non resta mai senza responsabile (condizione nella stessa istruzione). */
spazi.patch('/spazi/:id/membri/:utente', async (c) => {
  const io = c.get('utente');
  const spazioId = c.req.param('id');
  const altro = c.req.param('utente');
  const ruolo = await ruoloNelloSpazio(c.env.DB, spazioId, io.id);
  if (!puo(ruolo, 'leggere')) return c.json(NON_TROVATO, 404);
  if (!puo(ruolo, 'gestire')) return c.json({ errore: 'Solo il responsabile gestisce i ruoli' }, 403);
  const corpo = await leggiJson(c.req.raw);
  const d = CambiaRuolo.safeParse(corpo);
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const prima = await ruoloNelloSpazio(c.env.DB, spazioId, altro);
  /* 19 · blocco 2 bis: declassare un ALTRO responsabile è una richiesta; i ruoli più bassi si cambiano subito */
  if (altro !== io.id && prima === 'titolare' && d.data.ruolo !== 'titolare') {
    return richiestaRuolo(c, spazioId, altro, d.data.ruolo as 'caregiver' | 'lettore', (corpo as { prova?: unknown } | null)?.prova);
  }
  if (altro !== io.id && (await richiestaApertaNelloSpazio(c.env.DB, spazioId))) return c.json(RUOLI_BLOCCATI, 409);
  const r = await c.env.DB.prepare(
    `UPDATE membri SET ruolo = ?3, titolare_dal = CASE WHEN ?3 = 'titolare' THEN COALESCE(titolare_dal, ?4) END WHERE spazio_id = ?1 AND utente_id = ?2
     AND NOT (ruolo = 'titolare' AND ?3 <> 'titolare' AND (SELECT COUNT(*) FROM membri WHERE spazio_id = ?1 AND ruolo = 'titolare') <= 1)`,
  ).bind(spazioId, altro, d.data.ruolo, new Date().toISOString()).run();
  if (r.meta.changes !== 1) {
    if ((await ruoloNelloSpazio(c.env.DB, spazioId, altro)) === 'titolare') return c.json({ errore: "Il gruppo non può restare senza responsabile: prima nominane un altro" }, 409);
    return c.json(NON_TROVATO, 404);
  }
  await registra(c.env.DB, { utenteId: io.id, spazioId, azione: 'modifica', risorsa: `spazi/${spazioId}/membri/${altro}`, dettaglio: { ruolo: d.data.ruolo } });
  /* un responsabile nuovo: tutti gli altri lo sanno (per 7 giorni non potrà confermare) */
  if (d.data.ruolo === 'titolare' && prima !== 'titolare') {
    await avvisa(c.env, spazioId, io.id, true, 'Un nuovo responsabile su Quadro Clinico',
      'In una famiglia che segui su Quadro Clinico c’è un nuovo responsabile. Puoi vedere chi è in «Famiglie, persone e inviti».\n');
  }
  const salvato = await ruoloNelloSpazio(c.env.DB, spazioId, altro);
  return c.json({ utente_id: altro, ruolo: salvato });
});

/** Chi è una persona per te. Si tiene l'altro verso solo se resta coerente. */
spazi.put('/persone/:id/parentela', async (c) => {
  const io = c.get('utente');
  const personaId = c.req.param('id');
  const acc = await ruoloSullaPersona(c.env.DB, personaId, io.id);
  if (!acc || !puo(acc.ruolo, 'leggere')) return c.json(NON_TROVATO, 404);
  { const s = await sospesa(c.env.DB, personaId); if (s) return rispostaSospesa(c, s); }
  const d = NuovaParentela.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const rel = d.data.relazione;
  const pers = await c.env.DB.prepare('SELECT sesso FROM persone WHERE id = ?').bind(personaId).first<{ sesso: Sesso }>();
  if (pers?.sesso && sessoDaRelazione(rel) && sessoDaRelazione(rel) !== pers.sesso) {
    return c.json({ errore: `Non torna con il sesso della persona: scegli ${pers.sesso === 'F' ? 'la forma femminile' : 'la forma maschile'}` }, 400);
  }
  const prima = await c.env.DB.prepare('SELECT inversa FROM parentele WHERE persona_id = ? AND utente_id = ?').bind(personaId, io.id).first<{ inversa: string }>();
  const inv = rel === 'io' ? 'io' : prima?.inversa && prima.inversa !== 'io' && inversa(prima.inversa, pers?.sesso ?? '') === rel ? prima.inversa : '';
  if (rel === 'io') {
    const gia = await c.env.DB.prepare(
      "SELECT p.nome FROM parentele pa JOIN persone p ON p.id = pa.persona_id WHERE pa.relazione = 'io' AND ((pa.utente_id = ? AND pa.persona_id <> ?) OR (pa.persona_id = ? AND pa.utente_id <> ?))",
    ).bind(io.id, personaId, personaId, io.id).first<{ nome: string }>();
    if (gia) return c.json({ errore: `«Sono io» è già indicato per «${gia.nome}»` }, 409);
  }
  await c.env.DB.batch([
    rel || inv
      ? c.env.DB.prepare(
        `INSERT INTO parentele (persona_id, utente_id, relazione, inversa) VALUES (?, ?, ?, ?)
         ON CONFLICT (persona_id, utente_id) DO UPDATE SET relazione = excluded.relazione, inversa = excluded.inversa`,
      ).bind(personaId, io.id, rel, inv)
      : c.env.DB.prepare('DELETE FROM parentele WHERE persona_id = ? AND utente_id = ?').bind(personaId, io.id),
    voceRegistro(c.env.DB, { utenteId: io.id, spazioId: acc.spazioId, personaId, azione: 'modifica', risorsa: `persone/${personaId}/parentela` }),
  ]);
  const r = await c.env.DB.prepare('SELECT relazione, inversa FROM parentele WHERE persona_id = ? AND utente_id = ?').bind(personaId, io.id).first<{ relazione: string; inversa: string }>();
  return c.json(r ?? { relazione: '', inversa: '' });
});

/**
 * Spostare una persona in un altro dei tuoi gruppi. Serve essere responsabile
 * di tutti e due: chi sta nel gruppo nuovo comincia a vederla, chi stava solo
 * nel vecchio smette. Il gruppo vecchio, se resta vuoto, resta (si elimina a parte).
 */
spazi.post('/persone/:id/sposta', async (c) => {
  const io = c.get('utente');
  const personaId = c.req.param('id');
  const acc = await ruoloSullaPersona(c.env.DB, personaId, io.id);
  if (!acc || !puo(acc.ruolo, 'leggere')) return c.json(NON_TROVATO, 404);
  { const s = await sospesa(c.env.DB, personaId); if (s) return rispostaSospesa(c, s); }
  const corpoS = await leggiJson(c.req.raw);
  const d = SpostaPersona.safeParse(corpoS);
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const verso = await ruoloNelloSpazio(c.env.DB, d.data.spazio_id, io.id);
  if (!puo(verso, 'leggere')) return c.json(NON_TROVATO, 404);
  if (!puo(acc.ruolo, 'gestire') || !puo(verso, 'gestire')) return c.json({ errore: 'Serve essere responsabile di tutti e due i gruppi' }, 403);
  if (d.data.spazio_id === acc.spazioId) return c.json({ errore: "È già in questo gruppo" }, 409);
  if (await inProva(c.env.DB, d.data.spazio_id) || await inProva(c.env.DB, acc.spazioId)) return c.json(E_DI_PROVA, 409);
  /* 19 · blocco 2 bis: portarla via da un gruppo con altri responsabili è una richiesta (come eliminarla da lì) */
  const altri = await c.env.DB.prepare("SELECT 1 FROM membri WHERE spazio_id = ? AND ruolo = 'titolare' AND utente_id <> ? LIMIT 1").bind(acc.spazioId, io.id).first();
  if (altri) {
    const p = z.object({ prova: Prova }).safeParse({ prova: (corpoS as { prova?: unknown } | null)?.prova });
    if (!p.success) return c.json({ errore: primoErrore(p.error) }, 400);
    const no = await chiSei(c, p.data.prova);
    if (no) return c.json({ errore: no }, 403);
    const r = await nuovaRichiesta(c, { tipo: 'sposta_persona', spazioId: acc.spazioId, personaId, dati: { verso: d.data.spazio_id } });
    return r instanceof Response ? r : c.json(r, 202);
  }
  if (await c.env.DB.prepare("SELECT 1 FROM richieste_gestione WHERE persona_id = ? AND stato IN ('attesa_conferma','in_attesa')").bind(personaId).first()) {
    return c.json({ errore: 'C’è una richiesta aperta su questa persona: si sposta dopo' }, 409);
  }
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE persone SET spazio_id = ? WHERE id = ? AND spazio_id = ?').bind(d.data.spazio_id, personaId, acc.spazioId),
    // chi non è nel gruppo nuovo non la vede più: via anche le sue parentele con lei
    c.env.DB.prepare('DELETE FROM parentele WHERE persona_id = ? AND utente_id NOT IN (SELECT utente_id FROM membri WHERE spazio_id = ?)').bind(personaId, d.data.spazio_id),
    voceRegistro(c.env.DB, { utenteId: io.id, spazioId: d.data.spazio_id, personaId, azione: 'modifica', risorsa: 'persone/' + personaId, dettaglio: { da: acc.spazioId } }),
  ]);
  const r = await c.env.DB.prepare('SELECT spazio_id FROM persone WHERE id = ?').bind(personaId).first<{ spazio_id: string }>();
  return c.json({ id: personaId, spazio_id: r!.spazio_id });
});

/** Lasciar cadere una richiesta d'aiuto: non si mostra più. La riga resta, segnata. */
spazi.post('/richieste/:id/ignora', async (c) => {
  const io = c.get('utente');
  const id = c.req.param('id');
  const r = await c.env.DB.prepare('SELECT r.persona_id, p.spazio_id FROM richieste_accesso r JOIN persone p ON p.id = r.persona_id WHERE r.id = ?')
    .bind(id).first<{ persona_id: string; spazio_id: string }>();
  const ruolo = r ? await ruoloNelloSpazio(c.env.DB, r.spazio_id, io.id) : null;
  if (!r || !puo(ruolo, 'gestire')) return c.json(NON_TROVATO, 404);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE richieste_accesso SET ignorata = ? WHERE id = ? AND ignorata IS NULL').bind(new Date().toISOString(), id),
    voceRegistro(c.env.DB, { utenteId: io.id, spazioId: r.spazio_id, personaId: r.persona_id, azione: 'invito', risorsa: 'richieste/' + id, dettaglio: { fase: 'ignorata' } }),
  ]);
  return c.json({ ignorata: true });
});
