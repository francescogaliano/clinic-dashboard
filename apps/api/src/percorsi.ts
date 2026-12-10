/*
 * Il nome di un percorso. Il percorso in se' si ricava dai «nasce da» fra gli eventi
 * (vedi apps/web/src/clinica/Percorsi.tsx); qui si salva solo il nome facoltativo,
 * attaccato al passo da cui parte (la radice).
 */
import { Hono } from 'hono';
import { NuovoNomePercorso, type NomePercorso } from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { NON_TROVATO, accessoPersona, dellaPersona, leggiJson, limiteJson, primoErrore } from './comuni';
import { voceRegistro } from './registro';

export const percorsi = new Hono<Contesto>();
percorsi.use('/persone/:id/percorsi', richiediUtente);
percorsi.use('/persone/:id/percorsi/*', richiediUtente);

percorsi.get('/persone/:id/percorsi', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const r = await c.env.DB.prepare('SELECT radice_id, nome FROM nomi_percorso WHERE persona_id = ? ORDER BY nome').bind(acc.personaId).all<NomePercorso>();
  return c.json(r.results);
});

percorsi.put('/persone/:id/percorsi/:radice', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const radice = c.req.param('radice');
  // la radice deve essere un evento della STESSA persona
  if (!(await dellaPersona(c.env.DB, 'eventi', radice, acc.personaId))) return c.json(NON_TROVATO, 404);
  const d = NuovoNomePercorso.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const db = c.env.DB;
  await db.batch([
    d.data.nome
      ? db.prepare(`INSERT INTO nomi_percorso (radice_id, persona_id, nome, modificato) VALUES (?, ?, ?, ?)
          ON CONFLICT (radice_id) DO UPDATE SET nome = excluded.nome, modificato = excluded.modificato`).bind(radice, acc.personaId, d.data.nome, new Date().toISOString())
      : db.prepare('DELETE FROM nomi_percorso WHERE radice_id = ? AND persona_id = ?').bind(radice, acc.personaId),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'percorsi/' + radice }),
  ]);
  const r = await db.prepare('SELECT radice_id, nome FROM nomi_percorso WHERE radice_id = ?').bind(radice).first<NomePercorso>();
  return c.json(r ?? { radice_id: radice, nome: '' });
});
