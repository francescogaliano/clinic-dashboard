/*
 * Decisioni condivise (doc 19, blocco 2 bis; mockup Del0–Del12, 14/12/2026).
 *
 * Ciò che distrugge dati che seguono anche altri diventa una «richiesta» (tabella `richieste_gestione`, 0036):
 *  1. chi chiede conferma che è lui (passkey se ce l'ha; altrimenti codice alla sua email);
 *  2. se ci sono altri responsabili, uno di loro conferma (mai chi ha chiesto: lo vieta il database), e deve
 *     esserlo da almeno 7 giorni;
 *  3. poi 7 giorni in cui ogni responsabile può fermarla e chi l'ha chiesta può annullarla;
 *  4. il lavoro programmato la esegue.
 * Senza conferma entro 30 giorni scade senza fare niente. Uscire da una famiglia resta sempre immediato.
 * La persona assistita che chiede di cancellare i suoi dati, con il codice alla sua email del consenso, non passa
 * da qui: la sua scheda si elimina subito e nessuno può fermarlo.
 * Nelle email mai nomi né dati sanitari.
 */
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { Contesto, Env } from './env';
import { CODICE_MINUTI, MAX_CODICI_EMAIL_ORA, MAX_CODICI_IP_ORA, MAX_TENTATIVI, richiediUtente } from './accesso';
import { codiceSeiCifre, impronta, nuovoId } from './cripto';
import { leggiJson, NON_TROVATO, primoErrore } from './comuni';
import { inviaEmail } from './email';
import { haPasskey, opzioniConferma, verificaConferma } from './passkey';
import { decideLei, ruoloNelloSpazio, titolareDelloSpazio } from './permessi';
import { registra, voceRegistro } from './registro';
import { eliminaPersona, eseguiCancellaAccount } from './cancellazioni';

export const GIORNI_ATTESA = 7;          // per ripensarci, dopo la conferma
export const GIORNI_SCADENZA = 30;       // senza conferma entro questi giorni la richiesta scade
export const GIORNI_NUOVO_RESPONSABILE = 7;
const GIORNO = 86_400_000;
const iso = (t: number) => new Date(t).toISOString();

type Tipo = 'elimina_persona' | 'ruolo' | 'sposta_persona' | 'account';
type Stato = 'attesa_conferma' | 'in_attesa' | 'fermata' | 'annullata' | 'scaduta' | 'eseguita';
export interface RigaRichiesta {
  id: string; tipo: Tipo; spazio_id: string | null; persona_id: string | null; bersaglio_id: string | null; dati: string;
  richiesto_da: string; creato: string; serve_conferma: number; confermato_da: string | null; confermato: string | null;
  esegui_dopo: string | null; scade: string; stato: Stato; chiuso_da: string | null; chiuso: string | null;
}

/* ===================================================== confermare chi sei */

export const Prova = z.union([
  z.object({ sfida: z.string().min(1).max(100), risposta: z.unknown() }),
  z.object({ codice: z.string().regex(/^\d{6}$/, 'Il codice ha 6 cifre') }),
]).optional();
export type Prova = z.infer<typeof Prova>;

const PERCHE: Record<string, string> = {
  elimina: 'chiedere di eliminare una scheda', conferma: 'confermare una richiesta', ruolo: 'cambiare il ruolo di un responsabile',
  sposta: 'spostare una scheda in un altro gruppo', account: 'cancellare il tuo account',
};

/** Null se va bene; altrimenti il messaggio da mostrare. Con una passkey attiva il codice email non basta. */
export async function chiSei(c: Context<Contesto>, prova: Prova): Promise<string | null> {
  const env = c.env;
  const io = c.get('utente');
  if (await haPasskey(env.DB, io.id)) {
    if (!prova || !('sfida' in prova)) return 'Conferma con la passkey (Face ID, impronta o codice del telefono)';
    return (await verificaConferma(c, io.id, prova)) ? null : 'Passkey non riconosciuta: riprova';
  }
  if (!prova || !('codice' in prova)) return 'Serve il codice che ti abbiamo mandato per email';
  if (!env.AUTH_SEGRETO) return 'Non configurato';
  const r = await env.DB.prepare("SELECT id, codice_hash, tentativi FROM codici_accesso WHERE email = ? AND scopo = 'conferma' AND usato = 0 AND scade > ? ORDER BY creato DESC LIMIT 1")
    .bind(io.email, iso(Date.now())).first<{ id: string; codice_hash: string; tentativi: number }>();
  if (!r) return 'Codice scaduto: chiedine un altro';
  if ((await impronta(env.AUTH_SEGRETO, `conferma:${io.email}:${prova.codice}`)) !== r.codice_hash) {
    const t = r.tentativi + 1;
    await env.DB.prepare('UPDATE codici_accesso SET tentativi = ?, usato = ? WHERE id = ?').bind(t, t >= MAX_TENTATIVI ? 1 : 0, r.id).run();
    return 'Codice sbagliato';
  }
  await env.DB.prepare('UPDATE codici_accesso SET usato = 1 WHERE id = ?').bind(r.id).run();
  return null;
}

async function mandaEmail(env: Env, a: string, oggetto: string, testo: string) {
  if (!env.RESEND_API_KEY) return;
  try { await inviaEmail(env.RESEND_API_KEY, env.MITTENTE_EMAIL ?? 'Quadro <onboarding@resend.dev>', { a, oggetto, testo }, env.RISPONDI_A_EMAIL); }
  catch { /* un avviso perso non ferma la decisione: la richiesta si vede comunque nell'app */ }
}

/* ======================================================== chi avvisare */

async function membri(db: D1Database, spazioId: string) {
  return (await db.prepare(`SELECT m.utente_id, m.ruolo, m.titolare_dal, u.email FROM membri m JOIN utenti u ON u.id = m.utente_id
    WHERE m.spazio_id = ? AND m.solo_emergenze = 0 AND u.stato = 'attivo'`).bind(spazioId).all<{ utente_id: string; ruolo: string; titolare_dal: string | null; email: string }>()).results;
}

const AVVISO_RICHIESTA = 'Una richiesta da vedere su Quadro Clinico';
const TESTO_RICHIESTA = 'C’è una richiesta da vedere su Quadro Clinico. Riguarda una scheda o una famiglia che segui.\n\nAprila dall’app, in «Famiglie, persone e inviti» › «Richieste».\n';

/** Avvisa i membri di uno spazio (tranne chi ha agito). Senza nomi né dati. */
export async function avvisa(env: Env, spazioId: string, tranne: string, soloResponsabili: boolean, oggetto = AVVISO_RICHIESTA, testo = TESTO_RICHIESTA, e = '') {
  for (const m of await membri(env.DB, spazioId)) {
    if (m.utente_id === tranne || m.utente_id === e || (soloResponsabili && m.ruolo !== 'titolare')) continue;
    await mandaEmail(env, m.email, oggetto, testo);
  }
}

/* ======================================================== le richieste */

async function leggi(db: D1Database, id: string) {
  return db.prepare('SELECT * FROM richieste_gestione WHERE id = ?').bind(id).first<RigaRichiesta>();
}

/** Ci sono altri responsabili oltre a me in questo spazio? */
async function altriResponsabili(db: D1Database, spazioId: string, io: string) {
  return (await db.prepare("SELECT COUNT(*) AS n FROM membri WHERE spazio_id = ? AND ruolo = 'titolare' AND utente_id <> ?").bind(spazioId, io).first<{ n: number }>())?.n ?? 0;
}

/** C'è una richiesta aperta in questo spazio? (mentre c'è, i ruoli dei responsabili non si toccano) */
export async function richiestaApertaNelloSpazio(db: D1Database, spazioId: string) {
  return db.prepare("SELECT id, tipo FROM richieste_gestione WHERE spazio_id = ? AND stato IN ('attesa_conferma','in_attesa') LIMIT 1").bind(spazioId).first<{ id: string; tipo: Tipo }>();
}

/**
 * Crea una richiesta. Se ci sono altri responsabili aspetta la conferma; altrimenti partono subito i 7 giorni.
 * Ritorna la riga salvata, o una risposta d'errore (409 se ce n'è già una aperta sulla stessa cosa).
 */
export async function nuovaRichiesta(c: Context<Contesto>, r: { tipo: Tipo; spazioId: string | null; personaId?: string | null; bersaglioId?: string | null; dati?: Record<string, unknown> }): Promise<RigaRichiesta | Response> {
  const env = c.env;
  const io = c.get('utente');
  const adesso = Date.now();
  const serve = r.tipo !== 'account' && r.spazioId ? (await altriResponsabili(env.DB, r.spazioId, io.id)) > 0
    && !(r.tipo === 'elimina_persona' && (await decideLei(env.DB, r.spazioId, io.id))) : false;   // la sua scheda la elimina lei: restano i 7 giorni per ripensarci
  const id = nuovoId('rg');
  try {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO richieste_gestione (id, tipo, spazio_id, persona_id, bersaglio_id, dati, richiesto_da, creato, serve_conferma, esegui_dopo, scade, stato)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, r.tipo, r.spazioId, r.personaId ?? null, r.bersaglioId ?? null, JSON.stringify(r.dati ?? {}),
        io.id, iso(adesso), serve ? 1 : 0, serve ? null : iso(adesso + GIORNI_ATTESA * GIORNO), iso(adesso + GIORNI_SCADENZA * GIORNO), serve ? 'attesa_conferma' : 'in_attesa'),
      voceRegistro(env.DB, { utenteId: io.id, spazioId: r.spazioId, personaId: r.personaId ?? null, azione: 'modifica', risorsa: 'richieste_gestione/' + id, dettaglio: { tipo: r.tipo, fase: 'chiesta' } }),
    ]);
  } catch (e) {
    if (/UNIQUE/.test(String(e))) return c.json({ errore: 'C’è già una richiesta aperta su questo: guardala in «Richieste»' }, 409);
    throw e;
  }
  if (r.spazioId) await avvisa(env, r.spazioId, io.id, serve);
  return (await leggi(env.DB, id))!;
}

/** Esegue una richiesta arrivata alla fine dei 7 giorni. Ogni passo si può ripetere senza danni. */
export async function eseguiRichiesta(env: Env, r: RigaRichiesta): Promise<void> {
  const db = env.DB;
  const dati = JSON.parse(r.dati) as { ruolo?: 'caregiver' | 'lettore' | 'fuori'; verso?: string };
  if (r.tipo === 'elimina_persona' && r.persona_id && r.spazio_id) {
    const p = await db.prepare('SELECT spazio_id FROM persone WHERE id = ?').bind(r.persona_id).first<{ spazio_id: string }>();
    if (p) {
      const chi = await membri(db, p.spazio_id);
      await eliminaPersona(env, r.persona_id, r.richiesto_da, p.spazio_id);
      for (const m of chi) await mandaEmail(env, m.email, 'Una scheda su Quadro Clinico è stata eliminata',
        'Una scheda che seguivi su Quadro Clinico è stata eliminata, come era stato chiesto e confermato nei giorni scorsi.\n');
    }
  } else if (r.tipo === 'ruolo' && r.spazio_id && r.bersaglio_id) {
    /* mai la persona della scheda, se intanto è entrata con il suo account */
    const nessunoSenza = `AND NOT EXISTS (SELECT 1 FROM persone WHERE spazio_id = ?1 AND di_utente = ?2) AND NOT ((SELECT COUNT(*) FROM membri WHERE spazio_id = ?1 AND ruolo = 'titolare') <= 1)`;
    if (dati.ruolo === 'fuori') {
      await db.batch([
        db.prepare(`DELETE FROM membri WHERE spazio_id = ?1 AND utente_id = ?2 ${nessunoSenza}`).bind(r.spazio_id, r.bersaglio_id),
        db.prepare('DELETE FROM parentele WHERE utente_id = ? AND persona_id IN (SELECT id FROM persone WHERE spazio_id = ?) AND NOT EXISTS (SELECT 1 FROM membri WHERE spazio_id = ? AND utente_id = ?)')
          .bind(r.bersaglio_id, r.spazio_id, r.spazio_id, r.bersaglio_id),
      ]);
    } else if (dati.ruolo) {
      await db.prepare(`UPDATE membri SET ruolo = ?3, titolare_dal = NULL WHERE spazio_id = ?1 AND utente_id = ?2 ${nessunoSenza}`).bind(r.spazio_id, r.bersaglio_id, dati.ruolo).run();
    }
  } else if (r.tipo === 'sposta_persona' && r.persona_id && r.spazio_id && dati.verso) {
    /* 0049: richieste di prima. Il gruppo era `verso`, adesso è la famiglia con lo stesso nome: cambia solo l'etichetta, non chi vede la scheda */
    await db.prepare("UPDATE spazi SET famiglia_id = 'fam_' || ?1 WHERE id = ?2 AND EXISTS (SELECT 1 FROM famiglie WHERE id = 'fam_' || ?1)").bind(dati.verso, r.spazio_id).run();
  } else if (r.tipo === 'account') {
    await eseguiCancellaAccount(env, r.richiesto_da);
  }
  await db.batch([
    db.prepare("UPDATE richieste_gestione SET stato = 'eseguita', chiuso = ? WHERE id = ? AND stato = 'in_attesa'").bind(iso(Date.now()), r.id),
    voceRegistro(db, { utenteId: null, spazioId: r.spazio_id, personaId: r.persona_id, azione: 'modifica', risorsa: 'richieste_gestione/' + r.id, dettaglio: { tipo: r.tipo, fase: 'eseguita' } }),
  ]);
}

/** Il lavoro programmato (Cron): scadenze, richieste da eseguire, cestino. Pochi per volta (piano Free). */
export async function lavoriProgrammati(env: Env, ora = Date.now(), max = 2): Promise<{ scadute: number; eseguite: number; cestino: number; copia: string | null; sigilli: number; pulite: Record<string, number>; inattivi: { avvisati: number; cancellati: number }; controlli: { verifica?: string[]; promemoria?: boolean } }> {
  const db = env.DB;
  const scadute = (await db.prepare("UPDATE richieste_gestione SET stato = 'scaduta', chiuso = ?1 WHERE stato = 'attesa_conferma' AND scade <= ?1").bind(iso(ora)).run()).meta.changes;
  const pronte = (await db.prepare("SELECT * FROM richieste_gestione WHERE stato = 'in_attesa' AND esegui_dopo <= ? AND (persona_id IS NULL OR persona_id NOT IN (SELECT persona_id FROM sospensioni WHERE chiusa IS NULL)) ORDER BY esegui_dopo LIMIT ?").bind(iso(ora), max).all<RigaRichiesta>()).results;
  for (const r of pronte) await eseguiRichiesta(env, r);
  const { svuotaCestino } = await import('./cestino');
  const cestino = await svuotaCestino(env, ora);
  /* 19 · blocco 6: una copia cifrata del database al giorno */
  let copia: string | null = null;
  let recuperate = 0;
  try { const cp = await import('./copie'); copia = await cp.copiaDatabase(env, ora); recuperate = await cp.recuperaCopie(env); }
  catch { await registra(db, { utenteId: null, azione: 'modifica', risorsa: 'lavori_programmati', esito: 'errore', dettaglio: { fase: 'copia_database' } }); }
  /* 19 · blocco 5: conservazione automatica e sigilli del registro (prima il sigillo: la pulizia del registro viene dopo) */
  const cons = await import('./conservazione');
  const sigilli = await cons.sigilla(env, ora);
  const pulite = await cons.pulizia(env, ora);
  const inattivi = await cons.inattivi(env, ora);
  const prove = await (await import('./prova')).togliProveVecchie(env, ora);   // 0047: le famiglie inventate dimenticate
  const controlli = await cons.controlliPeriodici(env, ora);
  if (scadute || pronte.length || cestino || copia || recuperate || sigilli || Object.keys(pulite).length || inattivi.avvisati || inattivi.cancellati || prove || controlli.verifica?.length) {
    await registra(db, { utenteId: null, azione: 'modifica', risorsa: 'lavori_programmati',
      dettaglio: { scadute, eseguite: pronte.length, cestino, copia: Boolean(copia), recuperate, sigilli, pulite, ...(prove ? { prove_tolte: prove } : {}), ...inattivi, ...(controlli.verifica?.length ? { registro_non_torna: controlli.verifica.join(',') } : {}) } });
  }
  return { scadute, eseguite: pronte.length, cestino, copia, sigilli, pulite, inattivi, controlli };
}

/* ============================================================== le rotte */

export const decisioni = new Hono<Contesto>();
for (const p of ['/auth/conferma/*', '/richieste-gestione', '/richieste-gestione/*']) {
  decisioni.use(p, bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ errore: 'Richiesta troppo grande' }, 413) }));
  decisioni.use(p, richiediUtente);
}
decisioni.use('/assistito/*', bodyLimit({ maxSize: 4 * 1024, onError: (c) => c.json({ errore: 'Richiesta troppo grande' }, 413) }));

/** Come confermare: la passkey se c'è (con la sfida), altrimenti parte un codice per email. */
decisioni.post('/auth/conferma/opzioni', async (c) => {
  const env = c.env;
  const io = c.get('utente');
  if (await haPasskey(env.DB, io.id)) return c.json({ modo: 'passkey', ...(await opzioniConferma(c, io.id)) });
  if (!env.RESEND_API_KEY || !env.AUTH_SEGRETO) return c.json({ errore: 'L’invio dei codici non è ancora configurato' }, 503);
  const corpo = (await leggiJson(c.req.raw)) as { perche?: string } | null;
  const perche = PERCHE[corpo?.perche ?? ''] ?? 'confermare un’azione importante';
  const adesso = Date.now();
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM codici_accesso WHERE email = ? AND scopo = 'conferma' AND creato > ?").bind(io.email, iso(adesso - 3_600_000)).first<{ n: number }>();
  if ((n?.n ?? 0) >= MAX_CODICI_EMAIL_ORA) return c.json({ errore: 'Troppe richieste: riprova fra un po’' }, 429);
  const codice = codiceSeiCifre();
  await env.DB.batch([
    env.DB.prepare("UPDATE codici_accesso SET usato = 1 WHERE email = ? AND scopo = 'conferma' AND usato = 0").bind(io.email),
    env.DB.prepare("INSERT INTO codici_accesso (id, email, codice_hash, scopo, creato, scade) VALUES (?, ?, ?, 'conferma', ?, ?)")
      .bind(nuovoId('cod'), io.email, await impronta(env.AUTH_SEGRETO, `conferma:${io.email}:${codice}`), iso(adesso), iso(adesso + CODICE_MINUTI * 60_000)),
  ]);
  try {
    await inviaEmail(env.RESEND_API_KEY, env.MITTENTE_EMAIL ?? 'Quadro <onboarding@resend.dev>', {
      a: io.email, oggetto: `Codice di conferma: ${codice}`,
      testo: `Il codice per ${perche} su Quadro Clinico è ${codice}.\n\nVale ${CODICE_MINUTI} minuti. Se non l'hai chiesto tu, ignora questa email e cambia il modo in cui entri.\n`,
    }, env.RISPONDI_A_EMAIL);
  } catch { return c.json({ errore: 'Non sono riuscito a inviare l’email: riprova' }, 502); }
  return c.json({ modo: 'codice' });
});

/** Le richieste che mi riguardano: quelle delle mie famiglie (aperte, e chiuse negli ultimi 30 giorni) e il mio account. */
decisioni.get('/richieste-gestione', async (c) => {
  const db = c.env.DB;
  const io = c.get('utente');
  const adesso = Date.now();
  const r = (await db.prepare(`SELECT r.*, COALESCE(f.nome, '') AS spazio_nome, p.di_utente, p.nome AS persona_nome, p.cognome AS persona_cognome,
      ur.nome AS richiesto_nome, ub.nome AS bersaglio_nome, uc.nome AS confermato_nome, uh.nome AS chiuso_nome,
      m.ruolo AS mio_ruolo, m.titolare_dal AS mio_titolare_dal
    FROM richieste_gestione r
    LEFT JOIN membri m ON m.spazio_id = r.spazio_id AND m.utente_id = ?1 AND m.solo_emergenze = 0
    LEFT JOIN spazi s ON s.id = r.spazio_id
    LEFT JOIN famiglie f ON f.id = s.famiglia_id
    LEFT JOIN persone p ON p.id = COALESCE(r.persona_id, (SELECT q.id FROM persone q WHERE q.spazio_id = r.spazio_id ORDER BY q.creato LIMIT 1))
    LEFT JOIN utenti ur ON ur.id = r.richiesto_da
    LEFT JOIN utenti ub ON ub.id = r.bersaglio_id
    LEFT JOIN utenti uc ON uc.id = r.confermato_da
    LEFT JOIN utenti uh ON uh.id = r.chiuso_da
    WHERE (m.utente_id IS NOT NULL OR (r.tipo = 'account' AND r.richiesto_da = ?1))
      AND (r.stato IN ('attesa_conferma','in_attesa') OR r.chiuso > ?2)
    ORDER BY r.creato DESC LIMIT 50`).bind(io.id, iso(adesso - GIORNI_SCADENZA * GIORNO))
    .all<RigaRichiesta & Record<string, string | null>>()).results;
  return c.json(r.map((x) => {
    const aperta = x.stato === 'attesa_conferma' || x.stato === 'in_attesa';
    const resp = x.mio_ruolo === 'titolare';
    const mia = x.richiesto_da === io.id;
    const sua = x.di_utente === io.id, leiDecide = x.tipo === 'elimina_persona' && x.di_utente && !sua;
    const nuovo = resp && !sua && Date.parse(x.mio_titolare_dal ?? '') > adesso - GIORNI_NUOVO_RESPONSABILE * GIORNO;
    const perche_no = x.stato !== 'attesa_conferma' ? '' : mia ? 'l’hai chiesta tu' : !resp ? 'serve un delegato' : leiDecide ? 'decide la persona della scheda'
      : nuovo ? `sei delegato da meno di ${GIORNI_NUOVO_RESPONSABILE} giorni` : '';
    return {
      id: x.id, tipo: x.tipo, stato: x.stato, spazio_id: x.spazio_id, spazio_nome: x.spazio_nome ?? '',
      persona_id: x.persona_id, persona_nome: [x.persona_nome, x.persona_cognome].filter(Boolean).join(' '),
      dati: JSON.parse(x.dati) as Record<string, string>, bersaglio_nome: x.bersaglio_nome ?? '',
      richiesto_nome: mia ? 'tu' : (x.richiesto_nome || 'un delegato'), confermato_nome: x.confermato_nome ?? '', chiuso_nome: x.chiuso_nome ?? '',
      creato: x.creato, confermato: x.confermato, esegui_dopo: x.esegui_dopo, scade: x.scade, chiuso: x.chiuso,
      serve_conferma: x.serve_conferma === 1, mia, posso_confermare: x.stato === 'attesa_conferma' && !perche_no, perche_no,
      posso_fermare: aperta && resp && !mia && !(x.di_utente && x.di_utente === x.richiesto_da), posso_annullare: aperta && mia,
    };
  }));
});

async function richiestaPerMe(c: Context<Contesto>) {
  const r = await leggi(c.env.DB, c.req.param('id')!);
  if (!r) return null;
  const io = c.get('utente');
  const ruolo = r.spazio_id ? await ruoloNelloSpazio(c.env.DB, r.spazio_id, io.id) : null;
  if (!ruolo && !(r.tipo === 'account' && r.richiesto_da === io.id)) return null;
  return { r, ruolo };
}

decisioni.post('/richieste-gestione/:id/conferma', async (c) => {
  const env = c.env;
  const io = c.get('utente');
  const x = await richiestaPerMe(c);
  if (!x) return c.json(NON_TROVATO, 404);
  const { r, ruolo } = x;
  if (r.stato !== 'attesa_conferma' || Date.parse(r.scade) <= Date.now()) return c.json({ errore: 'Questa richiesta non aspetta più una conferma' }, 409);
  if (r.richiesto_da === io.id) return c.json({ errore: 'Chi chiede non può confermare da sé: serve un altro delegato' }, 403);
  const lei = r.spazio_id ? await titolareDelloSpazio(env.DB, r.spazio_id) : null;
  if (r.tipo === 'elimina_persona' && lei && lei !== io.id) return c.json({ errore: 'Decide la persona della scheda' }, 403);
  if (ruolo !== 'titolare') return c.json({ errore: 'Conferma solo un delegato' }, 403);
  const dal = (await env.DB.prepare('SELECT titolare_dal FROM membri WHERE spazio_id = ? AND utente_id = ?').bind(r.spazio_id, io.id).first<{ titolare_dal: string | null }>())?.titolare_dal;
  if (!(r.spazio_id && (await decideLei(env.DB, r.spazio_id, io.id))) && (!dal || Date.parse(dal) > Date.now() - GIORNI_NUOVO_RESPONSABILE * GIORNO)) {
    return c.json({ errore: `Sei delegato da meno di ${GIORNI_NUOVO_RESPONSABILE} giorni: non puoi ancora confermare. Puoi fermarla.` }, 403);
  }
  const d = z.object({ prova: Prova }).safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const no = await chiSei(c, d.data.prova);
  if (no) return c.json({ errore: no }, 403);
  const adesso = Date.now();
  const fatto = await env.DB.batch([
    env.DB.prepare("UPDATE richieste_gestione SET stato = 'in_attesa', confermato_da = ?, confermato = ?, esegui_dopo = ? WHERE id = ? AND stato = 'attesa_conferma'")
      .bind(io.id, iso(adesso), iso(adesso + GIORNI_ATTESA * GIORNO), r.id),
    voceRegistro(env.DB, { utenteId: io.id, spazioId: r.spazio_id, personaId: r.persona_id, azione: 'modifica', risorsa: 'richieste_gestione/' + r.id, dettaglio: { fase: 'confermata' } }),
  ]);
  if (!fatto[0]!.meta.changes) return c.json({ errore: 'Questa richiesta non aspetta più una conferma' }, 409);
  if (r.spazio_id) await avvisa(env, r.spazio_id, io.id, false);
  return c.json(await leggi(env.DB, r.id));
});

/** Fermare: ogni responsabile (non chi l'ha chiesta, che la annulla). Non serve conferma: fermare protegge. */
decisioni.post('/richieste-gestione/:id/ferma', async (c) => {
  const env = c.env;
  const io = c.get('utente');
  const x = await richiestaPerMe(c);
  if (!x) return c.json(NON_TROVATO, 404);
  const { r, ruolo } = x;
  if (r.richiesto_da === io.id) return c.json({ errore: 'L’hai chiesta tu: puoi annullarla' }, 409);
  if (ruolo !== 'titolare') return c.json({ errore: 'La ferma solo un delegato' }, 403);
  if (r.spazio_id && (await decideLei(env.DB, r.spazio_id, r.richiesto_da))) return c.json({ errore: 'L’ha chiesta la persona della scheda: decide lei' }, 403);
  const fatto = await env.DB.batch([
    env.DB.prepare("UPDATE richieste_gestione SET stato = 'fermata', chiuso_da = ?, chiuso = ? WHERE id = ? AND stato IN ('attesa_conferma','in_attesa')").bind(io.id, iso(Date.now()), r.id),
    voceRegistro(env.DB, { utenteId: io.id, spazioId: r.spazio_id, personaId: r.persona_id, azione: 'modifica', risorsa: 'richieste_gestione/' + r.id, dettaglio: { fase: 'fermata' } }),
  ]);
  if (!fatto[0]!.meta.changes) return c.json({ errore: 'Questa richiesta è già chiusa' }, 409);
  if (r.spazio_id) await avvisa(env, r.spazio_id, io.id, false);
  return c.json(await leggi(env.DB, r.id));
});

decisioni.post('/richieste-gestione/:id/annulla', async (c) => {
  const env = c.env;
  const io = c.get('utente');
  const x = await richiestaPerMe(c);
  if (!x) return c.json(NON_TROVATO, 404);
  const { r } = x;
  if (r.richiesto_da !== io.id) return c.json({ errore: 'La annulla solo chi l’ha chiesta; tu puoi fermarla' }, 403);
  const fatto = await env.DB.batch([
    env.DB.prepare("UPDATE richieste_gestione SET stato = 'annullata', chiuso_da = ?, chiuso = ? WHERE id = ? AND stato IN ('attesa_conferma','in_attesa')").bind(io.id, iso(Date.now()), r.id),
    voceRegistro(env.DB, { utenteId: io.id, spazioId: r.spazio_id, personaId: r.persona_id, azione: 'modifica', risorsa: 'richieste_gestione/' + r.id, dettaglio: { fase: 'annullata' } }),
  ]);
  if (!fatto[0]!.meta.changes) return c.json({ errore: 'Questa richiesta è già chiusa' }, 409);
  if (r.spazio_id) await avvisa(env, r.spazio_id, io.id, false);
  return c.json(await leggi(env.DB, r.id));
});

/* ===================================== la persona assistita chiede lei */
/* Rotte pubbliche (la persona non ha un account): vedi PUBBLICHE in test/rotte.test.ts. Risposta sempre uguale,
   che l'email corrisponda o no: non si rivela chi è seguito su Quadro. */

const EmailPersona = z.object({ email: z.string().trim().toLowerCase().email('Email non valida').max(200) });

async function schedeDellaPersona(env: Env, email: string) {
  const hmac = await impronta(env.AUTH_SEGRETO!, 'consenso:' + email);
  return (await env.DB.prepare(`SELECT DISTINCT c.persona_id, p.spazio_id FROM consensi c JOIN persone p ON p.id = c.persona_id
    WHERE c.prova = 'otp_email' AND c.destinatario_hmac = ? AND c.revocato IS NULL`).bind(hmac).all<{ persona_id: string; spazio_id: string }>()).results;
}

decisioni.post('/assistito/cancella/codice', async (c) => {
  const env = c.env;
  if (!env.RESEND_API_KEY || !env.AUTH_SEGRETO) return c.json({ errore: 'Non ancora configurato' }, 503);
  const d = EmailPersona.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const email = d.data.email;
  const adesso = Date.now();
  const ipHash = await impronta(env.AUTH_SEGRETO, 'ip:' + (c.req.header('CF-Connecting-IP') ?? ''));
  const [perEmail, perIp] = await env.DB.batch([
    env.DB.prepare("SELECT COUNT(*) AS n FROM codici_accesso WHERE email = ? AND scopo = 'conferma' AND creato > ?").bind(email, iso(adesso - 3_600_000)),
    env.DB.prepare('SELECT COUNT(*) AS n FROM codici_accesso WHERE ip_hash = ? AND creato > ?').bind(ipHash, iso(adesso - 3_600_000)),
  ]);
  if (((perEmail!.results[0] as { n: number }).n >= MAX_CODICI_EMAIL_ORA) || ((perIp!.results[0] as { n: number }).n >= MAX_CODICI_IP_ORA)) {
    return c.json({ errore: 'Troppe richieste: riprova fra un po’' }, 429);
  }
  if ((await schedeDellaPersona(env, email)).length) {
    const codice = codiceSeiCifre();
    await env.DB.prepare("INSERT INTO codici_accesso (id, email, codice_hash, scopo, creato, scade, ip_hash) VALUES (?, ?, ?, 'conferma', ?, ?, ?)")
      .bind(nuovoId('cod'), email, await impronta(env.AUTH_SEGRETO, `assistito:${email}:${codice}`), iso(adesso), iso(adesso + CODICE_MINUTI * 60_000), ipHash).run();
    await mandaEmail(env, email, `Codice per cancellare i tuoi dati: ${codice}`,
      `Hai chiesto di cancellare i tuoi dati da Quadro Clinico. Il codice è ${codice}, vale ${CODICE_MINUTI} minuti.\n\n` +
      'Confermando, la tua scheda viene eliminata subito, con tutti i documenti. Chi la seguiva riceve un avviso.\nSe non l’hai chiesto tu, ignora questa email.\n');
  }
  return c.json({ ok: true });
});

decisioni.post('/assistito/cancella', async (c) => {
  const env = c.env;
  if (!env.AUTH_SEGRETO) return c.json({ errore: 'Non ancora configurato' }, 503);
  const d = EmailPersona.extend({ codice: z.string().regex(/^\d{6}$/, 'Il codice ha 6 cifre') }).safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const { email, codice } = d.data;
  const r = await env.DB.prepare("SELECT id, codice_hash, tentativi FROM codici_accesso WHERE email = ? AND scopo = 'conferma' AND usato = 0 AND scade > ? ORDER BY creato DESC LIMIT 1")
    .bind(email, iso(Date.now())).first<{ id: string; codice_hash: string; tentativi: number }>();
  if (!r) return c.json({ errore: 'Codice scaduto o sbagliato: chiedine un altro' }, 400);
  if ((await impronta(env.AUTH_SEGRETO, `assistito:${email}:${codice}`)) !== r.codice_hash) {
    const t = r.tentativi + 1;
    await env.DB.prepare('UPDATE codici_accesso SET tentativi = ?, usato = ? WHERE id = ?').bind(t, t >= MAX_TENTATIVI ? 1 : 0, r.id).run();
    return c.json({ errore: 'Codice scaduto o sbagliato: chiedine un altro' }, 400);
  }
  await env.DB.prepare('UPDATE codici_accesso SET usato = 1 WHERE id = ?').bind(r.id).run();
  let n = 0;
  for (const s of await schedeDellaPersona(env, email)) {
    const chi = (await membri(env.DB, s.spazio_id)).filter((m) => m.ruolo === 'titolare');
    await eliminaPersona(env, s.persona_id, null, s.spazio_id, 'richiesta della persona');
    n++;
    for (const m of chi) await mandaEmail(env, m.email, 'Una persona ha chiesto di cancellare i suoi dati',
      'Una persona che seguivi su Quadro Clinico ha chiesto, con il codice arrivato alla sua email, di cancellare i suoi dati. La sua scheda è stata eliminata.\n');
  }
  await mandaEmail(env, email, 'I tuoi dati sono stati cancellati', `Fatto: ${n === 1 ? 'la tua scheda è stata eliminata' : `${n} schede sono state eliminate`} da Quadro Clinico, con tutti i documenti.\n`);
  return c.json({ eliminate: n });
});
