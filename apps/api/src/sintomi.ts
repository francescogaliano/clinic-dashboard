/*
 * Il sintomo come dati (0056, 20/12/2026; doc 38, mockup SI1–SI3).
 *
 * - Medicine prese per un sintomo: ognuna con la SUA dose e il SUO periodo (possono essere diversi da quelli della cura),
 *   collegate a una medicina della lista delle cure. Se la medicina non c'era, entra in lista «al bisogno», nata dal sintomo.
 * - Decorso («Come va»): punti nel tempo (meglio, uguale, peggio, è finito), con il fastidio raccontato (0–10, mai giudicato:
 *   regola 5), un rimedio, una nota e le prese di quel momento. «È finito» chiude il sintomo: data di fine e durata.
 */
import { Hono, type Context } from 'hono';
import { ModificaDecorso, ModificaUsoSintomo, NuovoDecorso, NuovoUsoSintomo } from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { NON_TROVATO, accessoRiga, dellaPersona, leggiJson, limiteJson, oggiRoma, primoErrore } from './comuni';
import { nuovoId } from './cripto';
import { voceRegistro } from './registro';

export const sintomi = new Hono<Contesto>();
for (const p of ['/eventi/:id/medicine', '/eventi/:id/decorso', '/medicine-sintomo/:id', '/decorso/:id']) sintomi.use(p, richiediUtente);

type Ev = { id: string; persona_id: string; tipo: string; tit: string; data: string; durata: string };
/** Il sintomo, se chi chiede può scriverci. */
async function sintomo(c: Context<Contesto>, id: string) {
  const acc = await accessoRiga(c, 'eventi', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const e = await c.env.DB.prepare('SELECT id, persona_id, tipo, tit, data, durata FROM eventi WHERE id = ?').bind(id).first<Ev>();
  if (!e) return c.json(NON_TROVATO, 404);
  if (e.tipo !== 'nota') return c.json({ errore: 'Medicine e decorso si scrivono su un sintomo o un episodio' }, 400);
  return { acc, e };
}
const registro = (c: Context<Contesto>, acc: { spazioId: string; personaId: string }, azione: 'creazione' | 'modifica' | 'eliminazione', risorsa: string) =>
  voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione, risorsa });

/* ------------------------------------------------------------------ medicine del sintomo */
sintomi.post('/eventi/:id/medicine', limiteJson, async (c) => {
  const s = await sintomo(c, c.req.param('id'));
  if (s instanceof Response) return s;
  const { acc, e } = s, db = c.env.DB;
  const d = NuovoUsoSintomo.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  if (d.data.dal < e.data) return c.json({ errore: 'La medicina non può cominciare prima del sintomo' }, 400);
  if (d.data.dal > oggiRoma()) return c.json({ errore: 'È nel futuro: qui si scrive quello che è stato preso' }, 400);
  const ora = new Date().toISOString(), lista: D1PreparedStatement[] = [];
  let farmacoId = d.data.farmaco_id;
  if (farmacoId) {
    if (!(await dellaPersona(db, 'farmaci', farmacoId, acc.personaId))) return c.json({ errore: 'Medicina non valida' }, 400);
    if (await db.prepare('SELECT 1 FROM sintomo_medicine WHERE evento_id = ? AND farmaco_id = ?').bind(e.id, farmacoId).first()) return c.json({ errore: 'Questa medicina c’è già per questo sintomo: cambiane la dose o il periodo' }, 409);
  } else {
    /* una medicina nuova entra nella lista delle cure: al bisogno, nata da questo sintomo */
    farmacoId = nuovoId('f');
    lista.push(db.prepare("INSERT INTO farmaci (id, persona_id, nome, unita, perche, modo, dal, fine, font_id) VALUES (?, ?, ?, ?, ?, 'bisogno', ?, ?, ?)")
      .bind(farmacoId, acc.personaId, d.data.nuova!.nome, d.data.nuova!.unita, `per «${e.tit}»`.slice(0, 200), d.data.dal, d.data.al ?? '', e.id),
      registro(c, acc, 'creazione', 'farmaci/' + farmacoId));
  }
  const id = nuovoId('sm');
  lista.push(db.prepare('INSERT INTO sintomo_medicine (id, persona_id, evento_id, farmaco_id, dose, quanto, dal, al, creato) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, acc.personaId, e.id, farmacoId, d.data.dose, d.data.quanto, d.data.dal, d.data.al, ora), registro(c, acc, 'creazione', 'medicine-sintomo/' + id));
  await db.batch(lista);
  return c.json(await db.prepare('SELECT id, farmaco_id, dose, quanto, dal, al FROM sintomo_medicine WHERE id = ?').bind(id).first(), 201);
});

sintomi.patch('/medicine-sintomo/:id', limiteJson, async (c) => {
  const acc = await accessoRiga(c, 'sintomo_medicine', c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = ModificaUsoSintomo.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const db = c.env.DB, id = c.req.param('id');
  const u = await db.prepare('SELECT s.dal, s.al, e.data FROM sintomo_medicine s JOIN eventi e ON e.id = s.evento_id WHERE s.id = ?').bind(id).first<{ dal: string; al: string | null; data: string }>();
  if (!u) return c.json(NON_TROVATO, 404);
  const dal = d.data.dal ?? u.dal, al = d.data.al === undefined ? u.al : d.data.al;
  if (dal < u.data) return c.json({ errore: 'La medicina non può cominciare prima del sintomo' }, 400);
  if (al && al < dal) return c.json({ errore: 'Finisce prima di cominciare' }, 400);
  const campi = Object.keys(d.data) as (keyof typeof d.data)[];
  if (!campi.length) return c.json({ errore: 'Niente da cambiare' }, 400);
  await db.batch([db.prepare(`UPDATE sintomo_medicine SET ${campi.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...campi.map((k) => d.data[k] ?? null), id), registro(c, acc, 'modifica', 'medicine-sintomo/' + id)]);
  return c.json(await db.prepare('SELECT id, farmaco_id, dose, quanto, dal, al FROM sintomo_medicine WHERE id = ?').bind(id).first());
});

/** Togliere una medicina dal sintomo non la toglie dalla lista delle cure: lì resta (si toglie da lì, se si vuole). */
sintomi.delete('/medicine-sintomo/:id', async (c) => {
  const acc = await accessoRiga(c, 'sintomo_medicine', c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  await c.env.DB.batch([c.env.DB.prepare('DELETE FROM sintomo_medicine WHERE id = ?').bind(c.req.param('id')), registro(c, acc, 'eliminazione', 'medicine-sintomo/' + c.req.param('id'))]);
  return c.body(null, 204);
});

/* ------------------------------------------------------------------ decorso */
/** Durata e data di fine che seguono dal punto «finito» (o la sua assenza). */
function chiusura(db: D1Database, e: Ev, finito: string | null) {
  if (!finito) return db.prepare("UPDATE eventi SET data_fine = NULL, durata = 'in_corso' WHERE id = ?").bind(e.id);
  const giorno = finito.slice(0, 10);
  return db.prepare('UPDATE eventi SET data_fine = ?, durata = ? WHERE id = ?').bind(giorno === e.data ? null : giorno, giorno === e.data ? 'giorno' : 'giorni', e.id);
}
const quandoValido = (q: string, e: Ev) => (q.slice(0, 10) < e.data ? 'È prima che il sintomo cominciasse' : q.slice(0, 10) > oggiRoma() ? 'È nel futuro' : null);

sintomi.post('/eventi/:id/decorso', limiteJson, async (c) => {
  const s = await sintomo(c, c.req.param('id'));
  if (s instanceof Response) return s;
  const { acc, e } = s, db = c.env.DB;
  const d = NuovoDecorso.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const err = quandoValido(d.data.quando, e);
  if (err) return c.json({ errore: err }, 400);
  if (d.data.andamento === 'finito' && await db.prepare("SELECT 1 FROM decorso WHERE evento_id = ? AND andamento = 'finito'").bind(e.id).first())
    return c.json({ errore: 'È già segnato come finito: cambia quel giorno, o toglilo se è ricominciato' }, 409);
  const prese = [...new Set(d.data.prese)];
  if (prese.length) {
    const r = await db.prepare(`SELECT count(*) AS n FROM sintomo_medicine WHERE evento_id = ? AND id IN (${prese.map(() => '?').join(',')})`).bind(e.id, ...prese).first<{ n: number }>();
    if (r?.n !== prese.length) return c.json({ errore: 'Medicina non valida per questo sintomo' }, 400);
  }
  const id = nuovoId('dc');
  await db.batch([
    db.prepare('INSERT INTO decorso (id, persona_id, evento_id, quando, andamento, fastidio, rimedio, nota, creato, da_utente) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, acc.personaId, e.id, d.data.quando, d.data.andamento, d.data.fastidio, d.data.rimedio, d.data.nota, new Date().toISOString(), c.get('utente').id),
    ...prese.map((u) => db.prepare('INSERT INTO decorso_prese (decorso_id, uso_id) VALUES (?, ?)').bind(id, u)),
    ...(d.data.andamento === 'finito' ? [chiusura(db, e, d.data.quando)] : e.durata === '' ? [db.prepare("UPDATE eventi SET durata = 'in_corso' WHERE id = ? AND durata = ''").bind(e.id)] : []),
    registro(c, acc, 'creazione', 'decorso/' + id),
  ]);
  return c.json({ id }, 201);
});

sintomi.patch('/decorso/:id', limiteJson, async (c) => {
  const acc = await accessoRiga(c, 'decorso', c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = ModificaDecorso.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const db = c.env.DB, id = c.req.param('id');
  const x = await db.prepare('SELECT x.andamento, e.id, e.persona_id, e.tipo, e.tit, e.data, e.durata FROM decorso x JOIN eventi e ON e.id = x.evento_id WHERE x.id = ?').bind(id).first<Ev & { andamento: string }>();
  if (!x) return c.json(NON_TROVATO, 404);
  if (d.data.quando) { const err = quandoValido(d.data.quando, x); if (err) return c.json({ errore: err }, 400); }
  const campi = Object.keys(d.data) as (keyof typeof d.data)[];
  if (!campi.length) return c.json({ errore: 'Niente da cambiare' }, 400);
  await db.batch([
    db.prepare(`UPDATE decorso SET ${campi.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...campi.map((k) => d.data[k] ?? null), id),
    ...(x.andamento === 'finito' && d.data.quando ? [chiusura(db, x, d.data.quando)] : []),
    registro(c, acc, 'modifica', 'decorso/' + id),
  ]);
  return c.json({ id });
});

/** Togliere «è finito» riapre il sintomo. Il punto «inizio» non si toglie: è il sintomo stesso. */
sintomi.delete('/decorso/:id', async (c) => {
  const acc = await accessoRiga(c, 'decorso', c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const db = c.env.DB, id = c.req.param('id');
  const x = await db.prepare('SELECT x.andamento, e.id, e.persona_id, e.tipo, e.tit, e.data, e.durata FROM decorso x JOIN eventi e ON e.id = x.evento_id WHERE x.id = ?').bind(id).first<Ev & { andamento: string }>();
  if (!x) return c.json(NON_TROVATO, 404);
  if (x.andamento === 'inizio') return c.json({ errore: 'È l’inizio del sintomo: per toglierlo si toglie il sintomo' }, 400);
  await db.batch([db.prepare('DELETE FROM decorso WHERE id = ?').bind(id), ...(x.andamento === 'finito' ? [chiusura(db, x, null)] : []), registro(c, acc, 'eliminazione', 'decorso/' + id)]);
  return c.body(null, 204);
});
