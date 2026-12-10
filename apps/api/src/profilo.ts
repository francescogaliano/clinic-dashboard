/*
 * Profilo della persona seguita (anagrafica, sintesi, medico di base, contatti
 * d'emergenza) e le sue aree. Stesse regole delle altre rotte cliniche.
 */
import { Hono } from 'hono';
import { ModificaProfilo, type Area, type Profilo } from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { nuovoId } from './cripto';
import { accessoPersona, leggiJson, limiteJson, primoErrore } from './comuni';
import { registra, voceRegistro } from './registro';

export const profilo = new Hono<Contesto>();
for (const p of ['/persone/:id/profilo', '/persone/:id/aree']) profilo.use(p, richiediUtente);

const CAMPI = ['nome', 'cognome', 'nato', 'codice_fiscale', 'gruppo_sanguigno', 'allergie', 'indirizzo', 'telefono', 'contatti',
  'riassunto', 'riassunto_paziente', 'mdb_nome', 'mdb_indirizzo', 'mdb_telefono', 'mdb_cellulare'] as const;

async function carica(db: D1Database, personaId: string): Promise<Profilo> {
  const [p, e] = await db.batch([
    db.prepare(`SELECT id, spazio_id, modificato, ${CAMPI.join(', ')} FROM persone WHERE id = ?`).bind(personaId),
    db.prepare('SELECT nome, tel FROM contatti_emergenza WHERE persona_id = ? ORDER BY ordine').bind(personaId),
  ]);
  const base = (p?.results?.[0] ?? {}) as Omit<Profilo, 'emergenza'>;
  return { ...base, emergenza: (e?.results ?? []) as Profilo['emergenza'] };
}

profilo.get('/persone/:id/profilo', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const p = await carica(c.env.DB, acc.personaId);
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: `persone/${acc.personaId}/profilo` });
  return c.json(p);
});

profilo.patch('/persone/:id/profilo', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = ModificaProfilo.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const m = d.data;
  const db = c.env.DB;
  const campi = CAMPI.filter((k) => m[k] !== undefined);
  const istr: D1PreparedStatement[] = [
    db.prepare(`UPDATE persone SET ${[...campi.map((k) => `${k} = ?`), 'modificato = ?'].join(', ')} WHERE id = ?`)
      .bind(...campi.map((k) => m[k] ?? null), new Date().toISOString(), acc.personaId),
  ];
  if (m.emergenza) {
    istr.push(db.prepare('DELETE FROM contatti_emergenza WHERE persona_id = ?').bind(acc.personaId));
    m.emergenza.forEach((x, i) => istr.push(db.prepare('INSERT INTO contatti_emergenza (id, persona_id, ordine, nome, tel) VALUES (?, ?, ?, ?, ?)')
      .bind(nuovoId('em'), acc.personaId, i, x.nome, x.tel)));
  }
  istr.push(voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: `persone/${acc.personaId}/profilo`, dettaglio: { campi: [...campi, ...(m.emergenza ? ['emergenza'] : [])].join(',') } }));
  await db.batch(istr);
  return c.json(await carica(db, acc.personaId));
});

profilo.get('/persone/:id/aree', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const r = await c.env.DB.prepare('SELECT id, nome, colore, gruppo FROM aree WHERE persona_id = ? ORDER BY ordine, nome').bind(acc.personaId).all<Area>();
  return c.json(r.results);
});
