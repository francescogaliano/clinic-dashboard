/*
 * Consensi, persone seguite e parentele. Chi vede quale scheda, famiglie e inviti stanno in accessi.ts.
 *
 * Tutte le rotte qui richiedono un utente collegato. Le operazioni che
 * toccano più righe passano da un batch: o vanno a buon fine tutte, o nessuna.
 */
import { Hono, type Context } from 'hono';
import { sospesa, rispostaSospesa, type Sospesa } from './sospensioni';
import { z } from 'zod';
import { bodyLimit } from 'hono/body-limit';
import {
  AREE_BASE, CONSENSI_ACCOUNT, NuovaParentela, NuovaPersona, NuovoConsensoAccount, VERSIONI_DOCUMENTI, PROSSIME_VERSIONI, versioneInVigore, oggiRoma, inversa, diciottoAnni, maggiorenneDal, leggiCodiceFiscale,
  sessoDaRelazione, type Consenso, type Persona, type PersonaSeguita, type Ruolo, type Sesso,
} from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { nuovoId } from './cripto';
import { inviaEmail } from './email';
import { conEmail, emailNote, nomePulito, puo, ruoloSullaPersona } from './permessi';
import { dopo } from './dopo';
import { E_DI_PROVA, famigliaInProva, inProva } from './prova';
import { registra, voceRegistro } from './registro';
import { eliminaPersona } from './cancellazioni';
import { CON_PERMESSO } from './accessi';
import { chiSei, nuovaRichiesta, Prova } from './decisioni';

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
for (const percorso of ['/consensi', '/consensi/*', '/persone', '/persone/:id', '/persone/:id/parentela']) {
  spazi.use(percorso, bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ errore: 'Richiesta troppo grande' }, 413) }));
  spazi.use(percorso, richiediUtente);
}

/* ================================================================ consensi */

/** I consensi validi (non revocati) dell'account. Quelli delle persone stanno nella loro scheda: chi li ha raccolti non li possiede. */
spazi.get('/consensi', async (c) => {
  const io = c.get('utente');
  const r = await c.env.DB.prepare(
    `SELECT id, tipo, versione_documento, spazio_id, persona_id, dato, revocato
     FROM consensi WHERE utente_id = ? AND persona_id IS NULL AND spazio_id IS NULL AND revocato IS NULL ORDER BY dato`,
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

/** Revoca di un consenso del proprio account: la riga resta, con la data di revoca. È la prova di cosa valeva e quando. */
spazi.post('/consensi/:id/revoca', async (c) => {
  const io = c.get('utente');
  const id = c.req.param('id');
  const r = await c.env.DB.prepare('UPDATE consensi SET revocato = ? WHERE id = ? AND utente_id = ? AND persona_id IS NULL AND spazio_id IS NULL AND revocato IS NULL')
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

/* ================================================================= persone */

/* consenso, persona e aree di partenza: sempre insieme, in una transazione */
function istruzioniPersona(db: D1Database, utenteId: string, spazioId: string, personaId: string, diUtente: string | null,
  p: { nome: string; cognome: string; nato: string | null; base_giuridica: string; versione_documento: string; estremi: string; codice_fiscale?: string; sesso?: Sesso; relazione?: string;
    rappresentante?: 'genitore' | 'tutore' | 'amministratore_sostegno' | undefined },
  tipo: 'rappresentanza' | 'dati_salute', ora: string): D1PreparedStatement[] {
  const consensoId = nuovoId('cons');
  /* la propria scheda (0067): nessuna dichiarazione da registrare qui, il consenso vero arriva con la spunta (consenso/mio) */
  const perSe = diUtente !== null;
  return [
    ...(perSe ? [] : [db.prepare(
      `INSERT INTO consensi (id, utente_id, spazio_id, persona_id, tipo, versione_documento, dato, metodo, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'web', ?)`,
    ).bind(consensoId, utenteId, spazioId, personaId, tipo, p.versione_documento, ora, p.estremi)]),
    db.prepare(
      /* 0035: una scheda nuova nasce in bozza; diventa attiva col consenso della persona (o del suo rappresentante) */
      `INSERT INTO persone (id, spazio_id, base_giuridica, consenso_id, nome, cognome, nato, codice_fiscale, sesso, creato, modificato, stato, di_utente)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'bozza', ?)`,
    ).bind(personaId, spazioId, p.base_giuridica, perSe ? null : consensoId, p.nome, p.cognome, p.nato, p.codice_fiscale ?? '', p.sesso ?? '', ora, ora, diUtente),
    /* 0058: chi la crea dichiarandosi rappresentante legale è il primo dei suoi rappresentanti */
    ...(p.base_giuridica === 'rappresentante_legale' ? [db.prepare(`INSERT INTO rappresentanti (id, persona_id, utente_id, nome, email, tipo, estremi, dal, aggiunto_da)
      SELECT ?, ?, id, CASE WHEN trim(nome) <> '' THEN nome ELSE email END, '', ?, ?, ?, id FROM utenti WHERE id = ?`)
      .bind(nuovoId('rap'), personaId, p.rappresentante ?? (p.estremi.startsWith('Genitore di un minore') || (p.nato && diciottoAnni(p.nato) > oggiRoma()) ? 'genitore' : ''), p.estremi, ora, utenteId)] : []),
    ...(p.relazione ? [db.prepare('INSERT INTO parentele (persona_id, utente_id, relazione, inversa) VALUES (?, ?, ?, ?)')
      .bind(personaId, utenteId, p.relazione, p.relazione === 'io' ? 'io' : '')] : []),
    ...AREE_BASE.map((a, i) =>
      db.prepare('INSERT INTO aree (persona_id, id, nome, colore, gruppo, ordine) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(personaId, a.id, a.nome, a.colore, a.gruppo, i)),
    voceRegistro(db, { utenteId, spazioId, personaId, azione: 'creazione', risorsa: 'persone/' + personaId, dettaglio: { base: p.base_giuridica } }),
  ];
}

/**
 * Le persone che segui, con il tuo ruolo e chi altro le vede. Di quelle con «solo le emergenze» si dice solo che ci sono.
 */
spazi.get('/persone', async (c) => {
  const io = c.get('utente');
  const db = c.env.DB;
  const [pers, altri, fam, rapT] = await db.batch([
    db.prepare(
      `SELECT p.id, p.spazio_id, p.nome, p.cognome, p.nato, p.base_giuridica, p.sesso, m.ruolo, m.solo_emergenze AS emergenze, p.di_utente = ?1 AS mia, p.stato, s.prova,
              COALESCE(pa.relazione, '') AS relazione,
              (p.stato = 'attiva' AND s.prova = 0 AND NOT EXISTS (SELECT 1 FROM consensi k WHERE k.persona_id = p.id AND k.prova <> '' AND k.revocato IS NULL)) AS consenso_da_completare,
              so.dal AS sosp_dal, so.motivo AS sosp_motivo
       FROM persone p LEFT JOIN sospensioni so ON so.persona_id = p.id AND so.chiusa IS NULL JOIN membri m ON m.spazio_id = p.spazio_id AND m.utente_id = ?1
       JOIN spazi s ON s.id = p.spazio_id
       LEFT JOIN parentele pa ON pa.persona_id = p.id AND pa.utente_id = ?1
       ORDER BY m.solo_emergenze, p.creato`,
    ).bind(io.id),
    db.prepare(
      `SELECT m.spazio_id, m.utente_id, u.nome, u.email, m.ruolo FROM membri m JOIN utenti u ON u.id = m.utente_id
       WHERE m.utente_id <> ? AND m.spazio_id IN (SELECT spazio_id FROM membri WHERE utente_id = ? AND solo_emergenze = 0) ORDER BY m.aggiunto`,
    ).bind(io.id, io.id),
    /* solo le famiglie di cui faccio parte: delle altre non si dice nemmeno che ci sono */
    db.prepare(`SELECT x.spazio_id, f.id, f.nome FROM spazi_famiglie x JOIN famiglie f ON f.id = x.famiglia_id JOIN famiglie_membri m ON m.famiglia_id = f.id AND m.utente_id = ? ORDER BY f.creato`).bind(io.id),
    /* 0058: di che tipo sono i rappresentanti, per sapere chi ha compiuto 18 anni */
    db.prepare(`SELECT r.persona_id, r.tipo FROM rappresentanti r JOIN persone p ON p.id = r.persona_id JOIN membri m ON m.spazio_id = p.spazio_id AND m.utente_id = ? AND m.solo_emergenze = 0
      WHERE r.tolto IS NULL`).bind(io.id),
  ]);
  const tipiRapp = new Map<string, string[]>();
  for (const r of rapT!.results as { persona_id: string; tipo: string }[]) tipiRapp.set(r.persona_id, [...(tipiRapp.get(r.persona_id) ?? []), r.tipo]);
  const oggi = oggiRoma();
  const note = await emailNote(db, io.id);
  const etichette = fam!.results as { spazio_id: string; id: string; nome: string }[];
  const mieDeleghe = new Set((pers!.results as { spazio_id: string; ruolo: Ruolo }[]).filter((p) => p.ruolo === 'titolare').map((p) => p.spazio_id));
  const perGruppo = new Map<string, { utente_id: string; nome: string; email: string; ruolo: Ruolo }[]>();
  for (const a of (altri!.results as { spazio_id: string; utente_id: string; nome: string; email: string; ruolo: Ruolo }[])) {
    perGruppo.set(a.spazio_id, [...(perGruppo.get(a.spazio_id) ?? []), { utente_id: a.utente_id, ruolo: a.ruolo, ...conEmail(a, mieDeleghe.has(a.spazio_id) || note.has(a.utente_id)) }]);
  }
  const lista: PersonaSeguita[] = (pers!.results as (Persona & { ruolo: Ruolo; sesso: Sesso; relazione: string; emergenze: number; mia: number; prova: number; sosp_dal: string | null; sosp_motivo: Sospesa['motivo'] | null })[])
    .map(({ sosp_dal, sosp_motivo, ...p }) => ({ ...p, maggiorenne_dal: p.emergenze ? null : maggiorenneDal(p, tipiRapp.get(p.id) ?? [], oggi), prova: Boolean(p.prova), emergenze: Boolean(p.emergenze), mia: Boolean(p.mia), consenso_da_completare: Boolean(p.consenso_da_completare) && !p.emergenze, aiutanti: perGruppo.get(p.spazio_id) ?? [],
      famiglie: etichette.filter((e) => e.spazio_id === p.spazio_id).map(({ id, nome }) => ({ id, nome })),
      ...(sosp_dal && sosp_motivo ? { sospesa: { dal: sosp_dal, motivo: sosp_motivo } } : {}) }));
  await registra(db, { utenteId: io.id, azione: 'lettura', risorsa: 'persone', dettaglio: { righe: lista.length } });
  return c.json(lista);
});

/**
 * Aggiungere una persona da seguire, in una famiglia di cui fai parte (`famiglia_id`) o in una nuova. La scheda nasce visibile
 * solo a chi la crea: essere in famiglia non la apre a nessuno. Famiglia, consenso, persona, parentela e aree in UNA transazione.
 */
spazi.post('/persone', async (c) => creaPersona(c, await leggiJson(c.req.raw)));

async function creaPersona(c: Context<Contesto>, corpo: unknown) {
  const io = c.get('utente');
  const d = NuovaPersona.safeParse(corpo);
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const p = d.data;
  { const motivo = await motivoAccountNonValido(c.env.DB, io.id); if (motivo) return c.json({ errore: motivo, riaccettare: true }, 403); }
  if (p.famiglia_id) {
    if (!(await c.env.DB.prepare('SELECT 1 FROM famiglie_membri WHERE famiglia_id = ? AND utente_id = ?').bind(p.famiglia_id, io.id).first())) return c.json(NON_TROVATO, 404);
    if (await famigliaInProva(c.env.DB, p.famiglia_id)) return c.json(E_DI_PROVA, 409);
  }
  const oggi = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM registro_accessi WHERE utente_id = ? AND azione = 'creazione' AND risorsa LIKE 'persone/%' AND risorsa NOT LIKE 'persone/%/%' AND quando > ?")
    .bind(io.id, new Date(Date.now() - 86_400_000).toISOString()).first<{ n: number }>();
  if ((oggi?.n ?? 0) >= MAX_PERSONE_GIORNO) return c.json({ errore: 'Hai aggiunto molte persone oggi: riprova domani' }, 429);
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
  const perSe = p.relazione === 'io' && p.base_giuridica === 'se_stesso';
  if (p.relazione === 'io') {
    const gia = await c.env.DB.prepare(
      "SELECT p.nome, p.cognome FROM parentele pa JOIN persone p ON p.id = pa.persona_id WHERE pa.utente_id = ? AND pa.relazione = 'io'",
    ).bind(io.id).first<{ nome: string; cognome: string }>();
    if (gia) return c.json({ errore: `Il tuo profilo c'è già: è «${`${gia.nome} ${gia.cognome}`.trim()}»` }, 409);
  }
  const salvare = { ...p, codice_fiscale: cf, sesso };
  const spazioId = nuovoId('sp');
  const famigliaId = p.famiglia_id ?? nuovoId('fam');
  const personaId = nuovoId('p');
  const ora = new Date().toISOString();
  await c.env.DB.batch([
    ...(p.famiglia_id ? [] : [
      c.env.DB.prepare('INSERT INTO famiglie (id, nome, creato, creato_da) VALUES (?, ?, ?, ?)').bind(famigliaId, p.famiglia || `Famiglia ${p.cognome || p.nome}`, ora, io.id),
      c.env.DB.prepare('INSERT INTO famiglie_membri (famiglia_id, utente_id, aggiunto) VALUES (?, ?, ?)').bind(famigliaId, io.id, ora),
    ]),
    c.env.DB.prepare("INSERT INTO spazi (id, nome, creato, creato_da) VALUES (?, 'Scheda', ?, ?)").bind(spazioId, ora, io.id),
    c.env.DB.prepare('INSERT INTO spazi_famiglie (spazio_id, famiglia_id) VALUES (?, ?)').bind(spazioId, famigliaId),
    c.env.DB.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto, titolare_dal) VALUES (?, ?, 'titolare', ?, ?)").bind(spazioId, io.id, ora, ora),
    ...istruzioniPersona(c.env.DB, io.id, spazioId, personaId, perSe ? io.id : null, salvare, tipo, ora),
  ]);
  const persona = await c.env.DB.prepare('SELECT id, spazio_id, nome, cognome, nato, base_giuridica, stato FROM persone WHERE id = ?')
    .bind(personaId).first<Persona>();
  // dopo la risposta: né il testo né il tempo dicono se la persona è già seguita da altri
  if (cf) await dopo(c, () => chiediAiResponsabili(c.env, io, cf, personaId));
  // risposta identica sia che la persona fosse già seguita da altri sia che no: nessun dato rivelato
  return c.json(persona, 201);
}

const RICHIESTA_GIORNI = 30;
export const MAX_PERSONE_GIORNO = 20;
/** richieste ad altre famiglie: al giorno, da uno stesso utente e verso una stessa scheda */
const MAX_RICHIESTE_UTENTE = 5, MAX_RICHIESTE_SCHEDA = 5;
/**
 * La stessa persona (stesso codice fiscale) è seguita in altri quadri: chi la
 * aggiunge non lo sa; i responsabili di quei quadri ricevono una richiesta e
 * decidono se invitarlo. Al massimo una email per persona e richiedente ogni
 * RICHIESTA_GIORNI giorni. Un errore d'invio non cambia la risposta. Solo schede vere, con il permesso della persona:
 * una bozza la può creare chiunque con il codice fiscale di un altro, e saprebbe così chi lo segue.
 */
async function chiediAiResponsabili(env: Contesto['Bindings'], io: { id: string; email: string; nome: string }, cf: string, nuovaId: string) {
  const db = env.DB;
  const altre = (await db.prepare(
    `SELECT p.id, p.nome, p.spazio_id FROM persone p
     WHERE p.codice_fiscale = ? AND p.id <> ? AND ${CON_PERMESSO} AND NOT EXISTS (SELECT 1 FROM membri m WHERE m.spazio_id = p.spazio_id AND m.utente_id = ?)`,
  ).bind(cf, nuovaId, io.id).all<{ id: string; nome: string; spazio_id: string }>()).results;
  const da = new Date(Date.now() - RICHIESTA_GIORNI * 86400000).toISOString();
  for (const a of altre) {
    /* contare e inserire sono una sola istruzione: due richieste insieme non passano tutte e due */
    const nuova = await db.prepare(`INSERT INTO richieste_accesso (id, persona_id, utente_id, creato) SELECT ?1, ?2, ?3, ?4
      WHERE NOT EXISTS (SELECT 1 FROM richieste_accesso WHERE persona_id = ?2 AND utente_id = ?3 AND (creato >= ?5 OR ignorata IS NULL))
        AND (SELECT COUNT(*) FROM richieste_accesso WHERE utente_id = ?3 AND creato >= ?6) < ${MAX_RICHIESTE_UTENTE}
        AND (SELECT COUNT(*) FROM richieste_accesso WHERE persona_id = ?2 AND creato >= ?6) < ${MAX_RICHIESTE_SCHEDA}`)
      .bind(nuovoId('ri'), a.id, io.id, new Date().toISOString(), da, new Date(Date.now() - 86_400_000).toISOString()).run();
    if (!nuova.meta.changes) continue;
    await registra(db, { utenteId: io.id, spazioId: a.spazio_id, personaId: a.id, azione: 'invito', risorsa: 'persone/' + a.id, dettaglio: { fase: 'richiesta' } });
    if (!env.RESEND_API_KEY) continue;
    const titolari = (await db.prepare(`SELECT u.email FROM membri m JOIN utenti u ON u.id = m.utente_id WHERE m.spazio_id = ? AND m.ruolo = 'titolare' AND u.stato = 'attivo'
      AND NOT EXISTS (SELECT 1 FROM persone p WHERE p.spazio_id = m.spazio_id AND p.delega_libera = 0 AND p.di_utente <> m.utente_id)`)
      .bind(a.spazio_id).all<{ email: string }>()).results;
    const chi = nomePulito(io.nome) || 'Una persona';   // l'indirizzo si vede nell'app, nella richiesta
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

/* ============================================================== parentele */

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
