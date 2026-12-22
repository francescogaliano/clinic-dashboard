/*
 * Percorsi, secondo rilascio (0017).
 *
 * - Richieste: un esame chiesto da più medici è un esame solo, con più origini («nasce da»).
 *   Per ogni origine si può dire quali parametri chiedeva quel medico.
 * - Collegamenti: un passo (evento o impegno) collegato a qualcosa di già registrato
 *   (un impegno, anche fatto; un documento; una medicina). Non è «nasce da»: dice solo che
 *   le cose vanno insieme. Evento con evento resta in eventi_collegati (/eventi/:id/collegati).
 *
 * Tutto cio' che si collega deve essere della STESSA persona: il database controlla che esista,
 * qui si controlla a chi appartiene.
 */
import { Hono } from 'hono';
import { NuovoCollegamento, NuoveRichieste, type Collegamento, type RichiestaValore } from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { nuovoId } from './cripto';
import { NON_TROVATO, accessoPersona, accessoRiga, dellaPersona, leggiJson, limiteJson, primoErrore } from './comuni';
import { registra, voceRegistro } from './registro';

export const legami = new Hono<Contesto>();
for (const p of ['/persone/:id/richieste', '/eventi/:id/richieste/*', '/persone/:id/collegamenti', '/collegamenti/*']) legami.use(p, richiediUtente);

/* ---------------------------------------------------------------- richieste */

legami.get('/persone/:id/richieste', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const r = await c.env.DB.prepare('SELECT evento_id, da_id, analita_id FROM richieste_valori WHERE persona_id = ? ORDER BY evento_id, da_id, analita_id')
    .bind(acc.personaId).all<RichiestaValore>();
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: `persone/${acc.personaId}/richieste` });
  return c.json(r.results);
});

/** Cosa chiedeva la richiesta `da` per l'esame `id`: sostituisce l'elenco (vuoto = niente). */
legami.put('/eventi/:id/richieste/:da', limiteJson, async (c) => {
  const id = c.req.param('id'), da = c.req.param('da');
  const acc = await accessoRiga(c, 'eventi', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuoveRichieste.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const db = c.env.DB;
  // la richiesta è un'origine di questo esame (principale o «nasce anche da»)
  const origine = await db.prepare(`SELECT 1 AS si FROM eventi WHERE id = ? AND origine_id = ?
    UNION SELECT 1 FROM provenienze WHERE evento_id = ? AND da_id = ?`).bind(id, da, id, da).first();
  if (!origine) return c.json({ errore: "Questa richiesta non è un'origine dell'esame" }, 400);
  const analiti = [...new Set(d.data.analiti)];
  for (const a of analiti) if (!(await dellaPersona(db, 'analiti', a, acc.personaId))) return c.json({ errore: 'Parametro non valido' }, 400);
  await db.batch([
    db.prepare('DELETE FROM richieste_valori WHERE evento_id = ? AND da_id = ?').bind(id, da),
    ...analiti.map((a) => db.prepare('INSERT INTO richieste_valori (persona_id, evento_id, da_id, analita_id) VALUES (?, ?, ?, ?)').bind(acc.personaId, id, da, a)),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: `eventi/${id}/richieste/${da}` }),
  ]);
  const r = await db.prepare('SELECT evento_id, da_id, analita_id FROM richieste_valori WHERE evento_id = ? AND da_id = ? ORDER BY analita_id')
    .bind(id, da).all<RichiestaValore>();
  return c.json(r.results);
});

/* ---------------------------------------------------------------- collegamenti */

type Riga = { id: string; da_evento: string | null; da_scadenza: string | null; a_scadenza: string | null; a_allegato: string | null; a_farmaco: string | null };
const COLONNE = 'id, da_evento, da_scadenza, a_scadenza, a_allegato, a_farmaco';
function forma(r: Riga): Collegamento {
  return {
    id: r.id,
    da: r.da_evento ? { tipo: 'evento', id: r.da_evento } : { tipo: 'impegno', id: r.da_scadenza! },
    a: r.a_scadenza ? { tipo: 'impegno', id: r.a_scadenza } : r.a_allegato ? { tipo: 'documento', id: r.a_allegato } : { tipo: 'medicina', id: r.a_farmaco! },
  };
}
const TABELLA = { evento: 'eventi', impegno: 'scadenze', documento: 'allegati', medicina: 'farmaci' } as const;

legami.get('/persone/:id/collegamenti', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const r = await c.env.DB.prepare(`SELECT ${COLONNE} FROM collegamenti WHERE persona_id = ? ORDER BY creato, id`).bind(acc.personaId).all<Riga>();
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: `persone/${acc.personaId}/collegamenti` });
  return c.json(r.results.map(forma));
});

legami.post('/persone/:id/collegamenti', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuovoCollegamento.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  let { da, a } = d.data;
  const db = c.env.DB;
  for (const x of [da, a]) if (!(await dellaPersona(db, TABELLA[x.tipo], x.id, acc.personaId))) return c.json({ errore: 'Elemento da collegare non valido' }, 400);
  if (da.tipo === a.tipo && da.id === a.id) return c.json({ errore: 'Non si collega una cosa a se stessa' }, 400);
  if (da.tipo === 'evento' && a.tipo === 'evento') return c.json({ errore: 'Due eventi si collegano dalla scheda dell\'evento' }, 400);
  // il verso della riga: da un passo; l'evento prima dell'impegno; due impegni in ordine
  if (da.tipo !== 'evento' && da.tipo !== 'impegno') [da, a] = [a, da];
  if (da.tipo !== 'evento' && da.tipo !== 'impegno') return c.json({ errore: 'Si collega sempre a partire da un passo (evento o impegno)' }, 400);
  if (da.tipo === 'impegno' && a.tipo === 'evento') [da, a] = [a, da];
  if (da.tipo === 'impegno' && a.tipo === 'impegno' && a.id < da.id) [da, a] = [a, da];
  // un documento già attaccato a quel passo è già suo
  if (a.tipo === 'documento') {
    const doc = await db.prepare('SELECT evento_id, scadenza_id FROM allegati WHERE id = ?').bind(a.id).first<{ evento_id: string | null; scadenza_id: string | null }>();
    if ((da.tipo === 'evento' ? doc?.evento_id : doc?.scadenza_id) === da.id) return c.json({ errore: "Il documento è già di questo passo" }, 400);
  }
  const id = nuovoId('col');
  const val = { da_evento: da.tipo === 'evento' ? da.id : null, da_scadenza: da.tipo === 'impegno' ? da.id : null,
    a_scadenza: a.tipo === 'impegno' ? a.id : null, a_allegato: a.tipo === 'documento' ? a.id : null, a_farmaco: a.tipo === 'medicina' ? a.id : null };
  try {
    await db.batch([
      db.prepare(`INSERT INTO collegamenti (id, persona_id, da_evento, da_scadenza, a_scadenza, a_allegato, a_farmaco, creato) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, acc.personaId, val.da_evento, val.da_scadenza, val.a_scadenza, val.a_allegato, val.a_farmaco, new Date().toISOString()),
      voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: 'collegamenti/' + id }),
    ]);
  } catch (e) {
    if (e instanceof Error && /UNIQUE constraint failed/i.test(e.message)) return c.json({ errore: "Sono già collegati" }, 409);
    throw e;
  }
  const r = await db.prepare(`SELECT ${COLONNE} FROM collegamenti WHERE id = ?`).bind(id).first<Riga>();
  return c.json(forma(r!), 201);
});

legami.delete('/collegamenti/:id', async (c) => {
  const id = c.req.param('id');
  const r = await c.env.DB.prepare('SELECT persona_id FROM collegamenti WHERE id = ?').bind(id).first<{ persona_id: string }>();
  if (!r) return c.json(NON_TROVATO, 404);
  const acc = await accessoPersona(c, r.persona_id, 'scrivere');
  if (acc instanceof Response) return acc;
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM collegamenti WHERE id = ?').bind(id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'eliminazione', risorsa: 'collegamenti/' + id }),
  ]);
  return c.json({ eliminato: true });
});
