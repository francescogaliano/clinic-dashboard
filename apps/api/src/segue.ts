/*
 * Chi segue la scheda (19/12/2026, doc 34). «Chi segui?» alla prima apertura, «Cosa segui» nella scheda, le risposte alle
 * proposte. Serve solo a mettere prima nel ＋ ciò che serve più spesso: non toglie niente, non giudica (regola 5).
 * È un dato della scheda: si scrive solo con la scheda attiva (accessoPersona rifiuta la bozza), si legge col registro.
 */
import { Hono } from 'hono';
import { CambiaSegue, RispostaProposta, SceltaSegue, Segue } from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { accessoPersona, leggiJson, limiteJson, primoErrore } from './comuni';
import { registra } from './registro';

export const segue = new Hono<Contesto>();
for (const p of ['/persone/:id/segue', '/persone/:id/segue/*']) segue.use(p, richiediUtente);

/** Rilegge dal database ciò che è salvato (mai l'oggetto ricevuto). */
async function leggi(db: D1Database, personaId: string): Promise<Segue> {
  const [voci, risposte, p] = await Promise.all([
    db.prepare('SELECT fenotipo, origine, dal FROM segue WHERE persona_id = ? ORDER BY dal, fenotipo').bind(personaId).all(),
    db.prepare('SELECT fenotipo, risposta, chiave, quando FROM segue_proposte WHERE persona_id = ? ORDER BY fenotipo').bind(personaId).all(),
    db.prepare('SELECT segue_chiesto, segue_proposte FROM persone WHERE id = ?').bind(personaId).first<{ segue_chiesto: string | null; segue_proposte: number }>(),
  ]);
  return Segue.parse({ voci: voci.results, risposte: risposte.results, chiesto: Boolean(p?.segue_chiesto), proposte: p?.segue_proposte !== 0 });
}

segue.get('/persone/:id/segue', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const s = await leggi(c.env.DB, acc.personaId);
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: `persone/${acc.personaId}/segue`, dettaglio: { righe: s.voci.length } });
  return c.json(s);
});

/** «Chi segui?»: l'elenco intero. Vuoto = «nessuna di queste» o «salta»: non si chiede più. Le voci proposte restano. */
segue.put('/persone/:id/segue', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = SceltaSegue.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const db = c.env.DB, ora = new Date().toISOString(), io = c.get('utente').id;
  await db.batch([
    db.prepare("DELETE FROM segue WHERE persona_id = ? AND origine = 'scelto'").bind(acc.personaId),
    ...d.data.voci.map((f) => db.prepare("INSERT OR IGNORE INTO segue (persona_id, fenotipo, origine, dal, da_utente) VALUES (?, ?, 'scelto', ?, ?)").bind(acc.personaId, f, ora, io)),
    db.prepare('UPDATE persone SET segue_chiesto = ? WHERE id = ?').bind(ora, acc.personaId),
  ]);
  await registra(db, { utenteId: io, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: `persone/${acc.personaId}/segue`, dettaglio: { voci: d.data.voci.length } });
  return c.json(await leggi(db, acc.personaId));
});

/** «Cosa segui»: accende o spegne una voce, o le proposte. */
segue.patch('/persone/:id/segue', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = CambiaSegue.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const db = c.env.DB, ora = new Date().toISOString(), io = c.get('utente').id, m = d.data;
  if ('proposte' in m) await db.prepare('UPDATE persone SET segue_proposte = ? WHERE id = ?').bind(m.proposte ? 1 : 0, acc.personaId).run();
  else if (m.attivo) await db.batch([
    db.prepare("INSERT OR IGNORE INTO segue (persona_id, fenotipo, origine, dal, da_utente) VALUES (?, ?, 'scelto', ?, ?)").bind(acc.personaId, m.fenotipo, ora, io),
    db.prepare('UPDATE persone SET segue_chiesto = coalesce(segue_chiesto, ?) WHERE id = ?').bind(ora, acc.personaId),
  ]);
  else await db.prepare('DELETE FROM segue WHERE persona_id = ? AND fenotipo = ?').bind(acc.personaId, m.fenotipo).run();
  await registra(db, { utenteId: io, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: `persone/${acc.personaId}/segue` });
  return c.json(await leggi(db, acc.personaId));
});

/** Risposta a una proposta: «sì» la accende, «non ora» la rimanda al prossimo ciclo, «mai» non la ripropone. */
segue.post('/persone/:id/segue/proposte', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = RispostaProposta.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const db = c.env.DB, ora = new Date().toISOString(), io = c.get('utente').id, r = d.data;
  await db.batch([
    db.prepare(`INSERT INTO segue_proposte (persona_id, fenotipo, risposta, chiave, quando) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (persona_id, fenotipo) DO UPDATE SET risposta = excluded.risposta, chiave = excluded.chiave, quando = excluded.quando`)
      .bind(acc.personaId, r.fenotipo, r.risposta, r.chiave, ora),
    ...(r.risposta === 'si' ? [db.prepare("INSERT OR IGNORE INTO segue (persona_id, fenotipo, origine, dal, da_utente) VALUES (?, ?, 'proposto', ?, ?)").bind(acc.personaId, r.fenotipo, ora, io)] : []),
  ]);
  await registra(db, { utenteId: io, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: `persone/${acc.personaId}/segue/proposte`, dettaglio: { risposta: r.risposta } });
  return c.json(await leggi(db, acc.personaId));
});
