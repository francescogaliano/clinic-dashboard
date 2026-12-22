/*
 * Cancellazione vera (doc 19, blocco 2).
 *
 * Eliminare una persona: si tolgono TUTTE le sue righe (le tabelle collegate a `persone` cancellano a cascata; le
 * altre con `persona_id` si svuotano qui) e TUTTI i file in R2 sotto `persone/<id>/`, letti dall'elenco del bucket e
 * non solo dalle righe degli allegati. Restano soltanto:
 *  - i consensi, come prova (nessun dato sanitario; la revoca viene segnata);
 *  - il registro degli accessi, con il solo identificativo opaco della persona (nessun contenuto).
 *
 * Cancellare l'account: negli spazi in cui sei l'unico responsabile si eliminano le persone e lo spazio; negli altri
 * esci soltanto. Poi sessioni, passkey, inviti creati, richieste, parentele, codici e l'utente stesso. Al posto
 * dell'utente resta un identificativo pseudonimo (nessuna email, nessun nome), perché consensi e registro sono prove.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { Contesto, Env } from './env';
import { richiediUtente } from './accesso';
import { leggiJson, primoErrore } from './comuni';
import { registra, voceRegistro } from './registro';
import { togliCopiePersona } from './copie';
import { avvisa, chiSei, nuovaRichiesta, Prova } from './decisioni';

/** Tabelle con `persona_id` senza cascata da `persone`: si svuotano a mano. Consensi e registro restano di proposito. */
const SENZA_CASCATA = ['chiamate_ai', 'discipline_extra', 'eventi_aree', 'scadenze_aree', 'farmaci_aree', 'analiti_aree'] as const;

export async function eliminaPersona(env: Env, personaId: string, utenteId: string | null, spazioId: string, motivo = ''): Promise<{ file: number }> {
  const db = env.DB;
  const ora = new Date().toISOString();
  await db.batch([
    ...SENZA_CASCATA.map((t) => db.prepare(`DELETE FROM ${t} WHERE persona_id = ?`).bind(personaId)),
    /* i consensi restano come prova, revocati: il consenso finisce con la scheda */
    db.prepare('UPDATE consensi SET revocato = ? WHERE persona_id = ? AND revocato IS NULL').bind(ora, personaId),
    /* una sospensione aperta si chiude: la scheda non c'è più (la riga resta come prova) */
    db.prepare("UPDATE sospensioni SET chiusa = ?, esito = 'cancellata', riferimento_chiusura = ? WHERE persona_id = ? AND chiusa IS NULL").bind(ora, 'cancellazione: ' + (motivo || 'richiesta'), personaId),
    /* i file si tolgono dopo: se il magazzino non risponde, questa riga lo ricorda e il lavoro programmato riprova */
    db.prepare('INSERT INTO file_da_togliere (persona_id, chiesto) VALUES (?, ?) ON CONFLICT DO NOTHING').bind(personaId, ora),
    db.prepare('DELETE FROM persone WHERE id = ?').bind(personaId),
    voceRegistro(db, { utenteId, spazioId, personaId, azione: 'eliminazione', risorsa: 'persone/' + personaId, ...(motivo ? { dettaglio: { motivo } } : {}) }),
  ]);
  let file = 0;
  try { file = await togliFile(env, personaId); }
  catch { await registra(db, { utenteId, spazioId, personaId, azione: 'eliminazione', risorsa: 'persone/' + personaId, esito: 'errore', dettaglio: { fase: 'file_da_togliere' } }); }
  return { file };
}

/** I file di una persona eliminata e le loro copie; tolti tutti, non c'è più niente da ricordare. */
async function togliFile(env: Env, personaId: string): Promise<number> {
  /* tutti i file sotto la persona, anche quelli senza riga (caricamenti interrotti, prove del consenso) */
  let file = 0;
  let cursore: string | undefined;
  do {
    const l = await env.FILES.list({ prefix: `persone/${personaId}/`, limit: 1000, ...(cursore ? { cursor: cursore } : {}) });
    const chiavi = l.objects.map((o) => o.key);
    if (chiavi.length) { await env.FILES.delete(chiavi); file += chiavi.length; }
    cursore = l.truncated ? l.cursor : undefined;
  } while (cursore);
  await togliCopiePersona(env, personaId);   // 19 · blocco 6: anche le copie dei suoi file, subito
  await env.DB.prepare('DELETE FROM file_da_togliere WHERE persona_id = ?').bind(personaId).run();
  return file;
}
/** Il lavoro programmato: riprova con ciò che non si era riuscito a togliere. */
export async function riprovaFile(env: Env, max = 5): Promise<number> {
  const r = (await env.DB.prepare('SELECT persona_id FROM file_da_togliere ORDER BY chiesto LIMIT ?').bind(max).all<{ persona_id: string }>()).results;
  let n = 0;
  for (const x of r) { try { await togliFile(env, x.persona_id); n++; } catch { /* al giro dopo */ } }
  return n;
}

/** È l'unico delegato di una scheda sospesa? Finché non è chiarita non si cancella niente: nemmeno passando dall'account. */
const TIENE_UNA_SOSPESA = `SELECT m.utente_id FROM membri m JOIN persone p ON p.spazio_id = m.spazio_id JOIN sospensioni so ON so.persona_id = p.id AND so.chiusa IS NULL
  WHERE m.ruolo = 'titolare' AND NOT EXISTS (SELECT 1 FROM membri x WHERE x.spazio_id = m.spazio_id AND x.ruolo = 'titolare' AND x.utente_id <> m.utente_id)`;

export const cancellazioni = new Hono<Contesto>();
cancellazioni.use('/auth/cancella/*', richiediUtente);
cancellazioni.use('/auth/cancella', richiediUtente);

/** Cosa succederebbe: gli spazi in cui sei l'unico responsabile (si eliminano, con le persone) e quelli da cui esci. */
async function piano(db: D1Database, utenteId: string) {
  const r = (await db.prepare(`SELECT m.spazio_id, m.ruolo, COALESCE((SELECT trim(p.nome || ' ' || p.cognome) FROM persone p WHERE p.spazio_id = m.spazio_id AND s.prova = 0 ORDER BY p.creato LIMIT 1), s.nome) AS nome,
      (SELECT COUNT(*) FROM membri x WHERE x.spazio_id = m.spazio_id AND x.ruolo = 'titolare' AND x.utente_id <> m.utente_id) AS altri_titolari,
      (SELECT COUNT(*) FROM membri x WHERE x.spazio_id = m.spazio_id AND x.utente_id <> m.utente_id) AS altri_membri,
      (SELECT COUNT(*) FROM persone p WHERE p.spazio_id = m.spazio_id) AS persone
    FROM membri m JOIN spazi s ON s.id = m.spazio_id WHERE m.utente_id = ?`).bind(utenteId)
    .all<{ spazio_id: string; ruolo: string; nome: string; altri_titolari: number; altri_membri: number; persone: number }>()).results;
  return {
    vuoti: r.filter((x) => !x.persone && x.ruolo === 'titolare' && x.altri_titolari === 0).map((x) => x.spazio_id),
    elimina: r.filter((x) => x.persone && x.ruolo === 'titolare' && x.altri_titolari === 0).map((x) => ({ id: x.spazio_id, nome: x.nome, persone: x.persone, altri_membri: x.altri_membri })),
    esci: r.filter((x) => x.persone && !(x.ruolo === 'titolare' && x.altri_titolari === 0)).map((x) => ({ id: x.spazio_id, nome: x.nome })),
  };
}

async function richiestaAccount(db: D1Database, utenteId: string) {
  return db.prepare("SELECT id, stato, creato, esegui_dopo FROM richieste_gestione WHERE tipo = 'account' AND richiesto_da = ? AND stato = 'in_attesa'")
    .bind(utenteId).first<{ id: string; stato: string; creato: string; esegui_dopo: string }>();
}

cancellazioni.get('/auth/cancella', async (c) => { const { vuoti: _, ...p } = await piano(c.env.DB, c.get('utente').id); return c.json({ ...p, richiesta: await richiestaAccount(c.env.DB, c.get('utente').id) }); });

/**
 * Chiedere di cancellare l'account: conferma chi sei (passkey o codice), poi 7 giorni per ripensarci. Fino ad allora
 * si entra ancora (per annullare). Chi è nelle famiglie che si chiuderebbero riceve un avviso, senza nomi.
 */
cancellazioni.post('/auth/cancella', async (c) => {
  const env = c.env;
  const io = c.get('utente');
  const d = z.object({ prova: Prova }).safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const no = await chiSei(c, d.data.prova);
  if (no) return c.json({ errore: no }, 403);
  const r = await nuovaRichiesta(c, { tipo: 'account', spazioId: null, bersaglioId: io.id });
  if (r instanceof Response) return r;
  for (const s of (await piano(env.DB, io.id)).elimina) {
    await avvisa(env, s.id, io.id, false, 'Una scheda su Quadro Clinico sta per essere eliminata',
      'Chi è l’unico delegato di una scheda che segui su Quadro Clinico ha chiesto di cancellare il suo account. ' +
      'Tra 7 giorni la scheda sarà eliminata.\n\nSe vuoi continuare a seguirla, chiedigli di nominarti delegato prima di allora.\n');
  }
  return c.json(await richiestaAccount(env.DB, io.id), 202);
});

cancellazioni.post('/auth/cancella/annulla', async (c) => {
  const env = c.env;
  const io = c.get('utente');
  const fatto = await env.DB.batch([
    env.DB.prepare("UPDATE richieste_gestione SET stato = 'annullata', chiuso_da = ?1, chiuso = ?2 WHERE tipo = 'account' AND richiesto_da = ?1 AND stato = 'in_attesa'").bind(io.id, new Date().toISOString()),
    voceRegistro(env.DB, { utenteId: io.id, azione: 'modifica', risorsa: 'utenti/' + io.id, dettaglio: { fase: 'cancellazione_annullata' } }),
  ]);
  if (!fatto[0]!.meta.changes) return c.json({ errore: 'Non c’è una cancellazione da annullare' }, 409);
  return c.json({ annullata: true });
});

/** Alla fine dei 7 giorni (lavoro programmato): si cancella davvero. Il piano si ricalcola adesso. */
export async function eseguiCancellaAccount(env: Env, utenteId: string): Promise<boolean> {
  const db = env.DB;
  if (await db.prepare(`SELECT 1 FROM (${TIENE_UNA_SOSPESA}) WHERE utente_id = ?`).bind(utenteId).first()) return false;   // si riprova quando la sospensione si chiude
  const u = await db.prepare("SELECT email FROM utenti WHERE id = ? AND stato <> 'cancellato'").bind(utenteId).first<{ email: string }>();
  if (!u) return true;
  const p = await piano(db, utenteId);
  let persone = 0, file = 0;
  const rappresentate = (await db.prepare('SELECT p.spazio_id FROM rappresentanti r JOIN persone p ON p.id = r.persona_id WHERE r.utente_id = ? AND r.tolto IS NULL').bind(utenteId).all<{ spazio_id: string }>()).results;
  for (const s of rappresentate) await avvisa(env, s.spazio_id, utenteId, true, 'Chi rappresentava una scheda che segui non c’è più',
    'Chi rappresentava per legge una scheda che segui su Quadro Clinico ha cancellato il suo account. Se non c’è un altro rappresentante, scrivi a supporto@quadroclinico.it per indicarlo.\n');
  for (const s of [...p.elimina, ...p.vuoti.map((id) => ({ id }))]) {
    const ps = (await db.prepare('SELECT id FROM persone WHERE spazio_id = ?').bind(s.id).all<{ id: string }>()).results;
    for (const x of ps) { file += (await eliminaPersona(env, x.id, utenteId, s.id)).file; persone++; }
    await db.batch([
      /* le prove restano, ma non puntano più a uno spazio che non c'è */
      db.prepare('UPDATE consensi SET spazio_id = NULL WHERE spazio_id = ?').bind(s.id),
      db.prepare('DELETE FROM chiamate_ai WHERE spazio_id = ?').bind(s.id),
      db.prepare('DELETE FROM spazi WHERE id = ?').bind(s.id),
      voceRegistro(db, { utenteId, spazioId: s.id, azione: 'eliminazione', risorsa: 'spazi/' + s.id }),
    ]);
  }
  /* l'utente diventa un identificativo pseudonimo: niente email, niente nome. Le righe che servono come prova restano. */
  const pseudonimo = `eliminato-${utenteId.replace(/[^a-zA-Z0-9]/g, '').slice(-12).toLowerCase()}@cancellato.invalid`;
  await db.batch([
    db.prepare('DELETE FROM membri WHERE utente_id = ?').bind(utenteId),
    db.prepare('UPDATE persone SET di_utente = NULL, delega_libera = 1 WHERE di_utente = ?').bind(utenteId),
    db.prepare('DELETE FROM famiglie_membri WHERE utente_id = ?').bind(utenteId),
    db.prepare('DELETE FROM famiglie WHERE id NOT IN (SELECT famiglia_id FROM famiglie_membri)'),
    db.prepare('DELETE FROM sessioni WHERE utente_id = ?').bind(utenteId),
    db.prepare('DELETE FROM passkey WHERE utente_id = ?').bind(utenteId),
    db.prepare('DELETE FROM sfide_passkey WHERE utente_id = ?').bind(utenteId),
    db.prepare('DELETE FROM codici_riserva WHERE utente_id = ?').bind(utenteId),
    db.prepare('DELETE FROM ingressi WHERE utente_id = ?').bind(utenteId),
    db.prepare('DELETE FROM richieste_accesso WHERE utente_id = ?').bind(utenteId),
    db.prepare('DELETE FROM parentele WHERE utente_id = ?').bind(utenteId),
    /* chi rappresentava qualcuno non riceve più richieste e non resta scritto con nome ed email */
    db.prepare("UPDATE decisioni_rappresentante SET deciso = ?2, esito = 'no' WHERE deciso IS NULL AND rappresentante_id IN (SELECT id FROM rappresentanti WHERE utente_id = ?1 OR email = ?3)").bind(utenteId, new Date().toISOString(), u.email.toLowerCase()),
    db.prepare("UPDATE rappresentanti SET tolto = COALESCE(tolto, ?2), nome = 'account eliminato', email = '' WHERE utente_id = ?1").bind(utenteId, new Date().toISOString()),
    db.prepare('DELETE FROM rappresentanti WHERE utente_id IS NULL AND email = ?').bind(u.email.toLowerCase()),
    db.prepare('DELETE FROM ammessi WHERE email = ?').bind(u.email.toLowerCase()),
    db.prepare('DELETE FROM inviti WHERE creato_da = ?').bind(utenteId),
    db.prepare('DELETE FROM inviti WHERE lower(email) = ?').bind(u.email.toLowerCase()),
    db.prepare('DELETE FROM codici_accesso WHERE email = ?').bind(u.email),
    db.prepare('DELETE FROM note_sviluppo WHERE utente_id = ?').bind(utenteId),
    db.prepare("UPDATE utenti SET email = ?, nome = '', stato = 'cancellato', ultimo_accesso = NULL WHERE id = ?").bind(pseudonimo, utenteId),
    voceRegistro(db, { utenteId, azione: 'eliminazione', risorsa: 'utenti/' + utenteId, dettaglio: { spazi_eliminati: p.elimina.length, spazi_lasciati: p.esci.length, persone, file } }),
  ]);
  return true;
}
