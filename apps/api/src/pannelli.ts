/*
 * Pannelli: modelli riusabili di esame (l'elenco ordinato dei parametri).
 * Vedi il commento su NuovoPannello in packages/shared.
 */
import { Hono } from 'hono';
import { ModificaPannello, NuovoPannello, normalizzaNome, type Pannello } from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { nuovoId } from './cripto';
import { accessoPersona, accessoRiga, leggiJson, limiteJson, primoErrore } from './comuni';
import { registra, voceRegistro } from './registro';

export const pannelli = new Hono<Contesto>();
for (const p of ['/persone/:id/pannelli', '/pannelli/*']) pannelli.use(p, richiediUtente);

async function caricaPannelli(db: D1Database, personaId: string, soloId?: string): Promise<Pannello[]> {
  const f = soloId ? ' AND p.id = ?' : '';
  const v = soloId ? [personaId, soloId] : [personaId];
  const [base, righe] = await db.batch([
    db.prepare(`SELECT p.id, p.nome, p.umano, p.area_id AS area, p.disciplina FROM pannelli p WHERE p.persona_id = ?${f} ORDER BY p.nome`).bind(...v),
    db.prepare(`SELECT r.pannello_id, r.analita_id, r.spec FROM pannelli_righe r JOIN pannelli p ON p.id = r.pannello_id
                WHERE p.persona_id = ?${f} ORDER BY r.ordine`).bind(...v),
  ]);
  const per = new Map<string, Pannello['righe']>();
  for (const r of (righe?.results ?? []) as { pannello_id: string; analita_id: string; spec: string }[]) {
    per.set(r.pannello_id, [...(per.get(r.pannello_id) ?? []), { analita_id: r.analita_id, spec: r.spec }]);
  }
  return ((base?.results ?? []) as Omit<Pannello, 'righe'>[]).map((p) => ({ ...p, righe: per.get(p.id) ?? [] }));
}

/** Area e parametri devono essere della stessa persona; il nome non deve ripetersi (a meno di maiuscole e spazi). */
async function verifica(db: D1Database, personaId: string, m: { nome?: string | undefined; area?: string | undefined; righe?: { analita_id: string }[] | undefined }, escludi?: string): Promise<{ stato: 400 | 409; errore: string } | null> {
  if (m.area !== undefined) {
    const ok = await db.prepare('SELECT 1 AS si FROM aree WHERE persona_id = ? AND id = ?').bind(personaId, m.area).first();
    if (!ok) return { stato: 400, errore: 'Area non valida' };
  }
  if (m.righe) {
    const ids = [...new Set(m.righe.map((r) => r.analita_id))];
    const r = await db.prepare(`SELECT COUNT(*) AS n FROM analiti WHERE persona_id = ? AND id IN (${ids.map(() => '?').join(',')})`)
      .bind(personaId, ...ids).first<{ n: number }>();
    if (r?.n !== ids.length) return { stato: 400, errore: 'Parametro non valido' };
  }
  if (m.nome !== undefined) {
    const n = normalizzaNome(m.nome);
    const altri = (await db.prepare('SELECT id, nome FROM pannelli WHERE persona_id = ?').bind(personaId).all<{ id: string; nome: string }>()).results;
    if (altri.some((p) => p.id !== escludi && normalizzaNome(p.nome) === n)) return { stato: 409, errore: 'Esiste già un pannello con questo nome' };
  }
  return null;
}

function righe(db: D1Database, pannelloId: string, r: { analita_id: string; spec: string }[]): D1PreparedStatement[] {
  return [
    db.prepare('DELETE FROM pannelli_righe WHERE pannello_id = ?').bind(pannelloId),
    ...r.map((x, i) => db.prepare('INSERT INTO pannelli_righe (pannello_id, ordine, analita_id, spec) VALUES (?, ?, ?, ?)').bind(pannelloId, i, x.analita_id, x.spec)),
  ];
}

pannelli.get('/persone/:id/pannelli', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: `persone/${acc.personaId}/pannelli` });
  return c.json(await caricaPannelli(c.env.DB, acc.personaId));
});

pannelli.post('/persone/:id/pannelli', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuovoPannello.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const p = d.data;
  const e = await verifica(c.env.DB, acc.personaId, p);
  if (e) return c.json({ errore: e.errore }, e.stato);
  const id = nuovoId('pan');
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO pannelli (id, persona_id, nome, umano, area_id, disciplina) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, acc.personaId, p.nome, p.umano, p.area, p.disciplina),
    ...righe(c.env.DB, id, p.righe),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: 'pannelli/' + id }),
  ]);
  const [creato] = await caricaPannelli(c.env.DB, acc.personaId, id);
  return c.json(creato, 201);
});

pannelli.patch('/pannelli/:id', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'pannelli', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = ModificaPannello.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const m = d.data;
  const e = await verifica(c.env.DB, acc.personaId, m, id);
  if (e) return c.json({ errore: e.errore }, e.stato);
  const colonne = { nome: 'nome', umano: 'umano', area: 'area_id', disciplina: 'disciplina' } as const;
  const campi = (Object.keys(colonne) as (keyof typeof colonne)[]).filter((k) => m[k] !== undefined);
  const istruzioni: D1PreparedStatement[] = [];
  if (campi.length) istruzioni.push(c.env.DB.prepare(`UPDATE pannelli SET ${campi.map((k) => `${colonne[k]} = ?`).join(', ')} WHERE id = ?`).bind(...campi.map((k) => m[k]!), id));
  if (m.righe) istruzioni.push(...righe(c.env.DB, id, m.righe));
  istruzioni.push(voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'pannelli/' + id }));
  await c.env.DB.batch(istruzioni);
  const [agg] = await caricaPannelli(c.env.DB, acc.personaId, id);
  return c.json(agg);
});

/** Eliminare un pannello toglie solo il modello: parametri e misure restano. */
pannelli.delete('/pannelli/:id', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'pannelli', id, 'scrivere');
  if (acc instanceof Response) return acc;
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM pannelli WHERE id = ?').bind(id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'eliminazione', risorsa: 'pannelli/' + id }),
  ]);
  return c.json({ eliminato: true });
});
