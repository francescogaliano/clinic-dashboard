/*
 * Parametri (analiti) e misure di una persona seguita.
 *
 * Regola 5: qui non si giudica nessun valore. Si conservano il numero o
 * l'esito, l'unita' e, se c'e', l'intervallo di riferimento stampato sul
 * referto. Niente «alto/basso», niente allerte: quello e' il medico.
 *
 * Un parametro ha un id: rinominarlo tocca una riga sola e le misure restano
 * collegate (nella vecchia app il nome era la chiave, e rinominare voleva dire
 * propagare il nome ovunque).
 */
import { Hono } from 'hono';
import {
  Fusione, ModificaAnalita, ModificaMisura, NuoveMisure, NuovoAlias, NuovoAnalita, normalizzaNome,
  type Analita, type Misura, type NuovaMisura, type Risoluzione,
} from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { nuovoId } from './cripto';
import { accessoPersona, accessoRiga, dellaPersona, leggiJson, limiteJson, primoErrore } from './comuni';
import { registra, voceRegistro } from './registro';

export const misure = new Hono<Contesto>();
for (const p of ['/persone/:id/analiti', '/persone/:id/analiti/*', '/persone/:id/misure', '/analiti/*', '/misure/*']) misure.use(p, richiediUtente);

const erroreVincolo = (e: unknown) => e instanceof Error && /constraint failed/i.test(e.message);
const erroreUnico = (e: unknown) => e instanceof Error && /UNIQUE constraint failed/i.test(e.message);


/* ================================================================ parametri */

async function areeDellaPersona(db: D1Database, personaId: string, aree: string[]): Promise<boolean> {
  const uniche = [...new Set(aree)];
  const r = await db.prepare(`SELECT COUNT(*) AS n FROM aree WHERE persona_id = ? AND id IN (${uniche.map(() => '?').join(',')})`)
    .bind(personaId, ...uniche).first<{ n: number }>();
  return r?.n === uniche.length;
}

/** Carica i parametri con aree, unita' usate e sinonimi (una query per tipo, poi si ricompone). */
async function caricaAnaliti(db: D1Database, personaId: string, soloId?: string): Promise<Analita[]> {
  const f = soloId ? ' AND a.id = ?' : '';
  const v = soloId ? [personaId, soloId] : [personaId];
  const [base, aree, unita, alias] = await db.batch([
    db.prepare(`SELECT a.id, a.nome, a.comune, a.spiega, a.disciplina, a.tipo, a.um, a.loinc,
                (SELECT COUNT(*) FROM misure m WHERE m.analita_id = a.id) AS misure
                FROM analiti a WHERE a.persona_id = ?${f} ORDER BY a.nome`).bind(...v),
    db.prepare(`SELECT x.analita_id AS id, x.area_id AS v FROM analiti_aree x JOIN analiti a ON a.id = x.analita_id
                WHERE a.persona_id = ?${f} ORDER BY x.ordine`).bind(...v),
    db.prepare(`SELECT DISTINCT m.analita_id AS id, m.um AS v FROM misure m JOIN analiti a ON a.id = m.analita_id
                WHERE a.persona_id = ?${f} AND m.um <> '' ORDER BY m.um`).bind(...v),
    db.prepare(`SELECT x.analita_id AS id, x.alias AS v FROM alias_analiti x JOIN analiti a ON a.id = x.analita_id
                WHERE a.persona_id = ?${f} ORDER BY x.alias`).bind(...v),
  ]);
  const raggruppa = (r: D1Result | undefined) => {
    const m = new Map<string, string[]>();
    for (const x of (r?.results ?? []) as { id: string; v: string }[]) m.set(x.id, [...(m.get(x.id) ?? []), x.v]);
    return m;
  };
  const [ar, un, al] = [raggruppa(aree), raggruppa(unita), raggruppa(alias)];
  return ((base?.results ?? []) as Omit<Analita, 'aree' | 'unita' | 'alias'>[]).map((a) => ({
    ...a, aree: ar.get(a.id) ?? [], unita: un.get(a.id) ?? [], alias: al.get(a.id) ?? [],
  }));
}

function righeAree(db: D1Database, analitaId: string, personaId: string, aree: string[]): D1PreparedStatement[] {
  return [
    db.prepare('DELETE FROM analiti_aree WHERE analita_id = ?').bind(analitaId),
    ...[...new Set(aree)].map((a, i) =>
      db.prepare('INSERT INTO analiti_aree (analita_id, persona_id, area_id, ordine) VALUES (?, ?, ?, ?)').bind(analitaId, personaId, a, i)),
  ];
}

misure.get('/persone/:id/analiti', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  return c.json(await caricaAnaliti(c.env.DB, acc.personaId));
});

misure.post('/persone/:id/analiti', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuovoAnalita.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const a = d.data;
  if (!(await areeDellaPersona(c.env.DB, acc.personaId, a.aree))) return c.json({ errore: 'Area non valida' }, 400);
  const conflitto = await nomeInUso(c.env.DB, acc.personaId, a.nome);
  if (conflitto) return c.json({ errore: conflitto }, 409);
  const id = nuovoId('an');
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO analiti (id, persona_id, nome, comune, spiega, area_id, disciplina, tipo, um, loinc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(id, acc.personaId, a.nome, a.comune, a.spiega, a.aree[0], a.disciplina, a.tipo, a.um, a.loinc),
      ...righeAree(c.env.DB, id, acc.personaId, a.aree),
      voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: 'analiti/' + id }),
    ]);
  } catch (e) {
    if (erroreUnico(e)) return c.json({ errore: 'Esiste gia\' un parametro con questo nome' }, 409);
    throw e;
  }
  const [creato] = await caricaAnaliti(c.env.DB, acc.personaId, id);
  return c.json(creato, 201);
});

const COLONNE_ANALITA = ['nome', 'comune', 'spiega', 'disciplina', 'tipo', 'um', 'loinc'] as const;

misure.patch('/analiti/:id', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'analiti', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = ModificaAnalita.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const m = d.data;
  if (m.aree && !(await areeDellaPersona(c.env.DB, acc.personaId, m.aree))) return c.json({ errore: 'Area non valida' }, 400);
  const conflitto = m.nome ? await nomeInUso(c.env.DB, acc.personaId, m.nome, id) : null;
  if (conflitto) return c.json({ errore: conflitto }, 409);
  const campi = COLONNE_ANALITA.filter((k) => m[k] !== undefined);
  const istruzioni: D1PreparedStatement[] = [];
  if (campi.length) istruzioni.push(c.env.DB.prepare(`UPDATE analiti SET ${campi.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...campi.map((k) => m[k] ?? null), id));
  if (m.aree) {
    istruzioni.push(c.env.DB.prepare('UPDATE analiti SET area_id = ? WHERE id = ?').bind(m.aree[0]!, id));
    istruzioni.push(...righeAree(c.env.DB, id, acc.personaId, m.aree));
  }
  istruzioni.push(voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'analiti/' + id, dettaglio: { campi: [...campi, ...(m.aree ? ['aree'] : [])].join(',') } }));
  try {
    await c.env.DB.batch(istruzioni);
  } catch (e) {
    if (erroreUnico(e)) return c.json({ errore: 'Esiste gia\' un parametro con questo nome' }, 409);
    throw e;
  }
  const [agg] = await caricaAnaliti(c.env.DB, acc.personaId, id);
  return c.json(agg);
});

/** Un parametro con misure non si elimina: si perderebbe la storia. Si fonde, oppure si eliminano prima le misure. */
misure.delete('/analiti/:id', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'analiti', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM misure WHERE analita_id = ?').bind(id).first<{ n: number }>();
  if ((n?.n ?? 0) > 0) return c.json({ errore: `Il parametro ha ${n!.n} misure: non si puo' eliminare (si puo' fondere con un altro)` }, 409);
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM analiti WHERE id = ?').bind(id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'eliminazione', risorsa: 'analiti/' + id }),
  ]);
  return c.json({ eliminato: true });
});

/* ------------------------------------------------------------ risolutore */

/**
 * Dato il nome di un valore come compare su un referto (e, se c'e', il codice
 * LOINC), trova il parametro della persona. Ordine: LOINC, nome, sinonimo.
 * Deterministico: nessuna somiglianza «approssimata». Se due parametri
 * rispondono allo stesso modo non sceglie: decide l'utente. E' il passo su cui
 * domani l'AI fara' solo proposte, sempre da confermare.
 */
misure.get('/persone/:id/analiti/risolvi', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const nome = normalizzaNome(c.req.query('nome') ?? '');
  const loinc = c.req.query('loinc') ?? '';
  const nessuno: Risoluzione = { analita_id: null, tramite: null };
  if (!nome && !loinc) return c.json({ errore: 'Serve un nome o un codice LOINC' }, 400);
  const db = c.env.DB;
  if (loinc) {
    const r = (await db.prepare('SELECT id FROM analiti WHERE persona_id = ? AND loinc = ?').bind(acc.personaId, loinc).all<{ id: string }>()).results;
    if (r.length === 1) return c.json({ analita_id: r[0]!.id, tramite: 'loinc' } satisfies Risoluzione);
    if (r.length > 1) return c.json(nessuno);
  }
  if (!nome) return c.json(nessuno);
  const [nomi, alias] = await db.batch([
    db.prepare('SELECT id, nome AS v FROM analiti WHERE persona_id = ?').bind(acc.personaId),
    db.prepare('SELECT analita_id AS id, alias AS v FROM alias_analiti WHERE persona_id = ?').bind(acc.personaId),
  ]);
  for (const [r, tramite] of [[nomi, 'nome'], [alias, 'sinonimo']] as const) {
    const trovati = new Set(((r?.results ?? []) as { id: string; v: string }[]).filter((x) => normalizzaNome(x.v) === nome).map((x) => x.id));
    if (trovati.size === 1) return c.json({ analita_id: [...trovati][0]!, tramite } satisfies Risoluzione);
    if (trovati.size > 1) return c.json(nessuno);
  }
  return c.json(nessuno);
});

/* ------------------------------------------------------------- sinonimi */

/**
 * Un nome (o sinonimo) e' gia' in uso, a meno di maiuscole e spazi, da un
 * ALTRO parametro della persona? «LDL» e «ldl» non possono convivere come due
 * parametri diversi, ne' un nome essere sinonimo di un altro parametro.
 */
async function nomeInUso(db: D1Database, personaId: string, nome: string, escludi?: string): Promise<string | null> {
  const n = normalizzaNome(nome);
  const [nomi, alias] = await db.batch([
    db.prepare('SELECT id, nome AS v FROM analiti WHERE persona_id = ?').bind(personaId),
    db.prepare('SELECT analita_id AS id, alias AS v FROM alias_analiti WHERE persona_id = ?').bind(personaId),
  ]);
  const trova = (r: D1Result | undefined) => ((r?.results ?? []) as { id: string; v: string }[]).find((x) => x.id !== escludi && normalizzaNome(x.v) === n);
  if (trova(nomi)) return 'Esiste gia\' un parametro con questo nome: se sono lo stesso, fondili';
  if (trova(alias)) return 'Questo nome e\' gia\' un sinonimo di un altro parametro';
  return null;
}

misure.post('/analiti/:id/alias', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'analiti', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuovoAlias.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const conflitto = await nomeInUso(c.env.DB, acc.personaId, d.data.alias, id);
  if (conflitto) return c.json({ errore: conflitto }, 409);
  const proprioNome = await c.env.DB.prepare('SELECT nome FROM analiti WHERE id = ?').bind(id).first<{ nome: string }>();
  if (proprioNome && normalizzaNome(proprioNome.nome) === normalizzaNome(d.data.alias)) return c.json({ errore: 'E\' gia\' il nome del parametro' }, 409);
  try {
    await c.env.DB.prepare('INSERT INTO alias_analiti (persona_id, alias, analita_id) VALUES (?, ?, ?)').bind(acc.personaId, d.data.alias, id).run();
  } catch (e) {
    if (erroreUnico(e)) return c.json({ errore: 'Questo sinonimo e\' gia\' usato' }, 409);
    throw e;
  }
  const [agg] = await caricaAnaliti(c.env.DB, acc.personaId, id);
  return c.json(agg, 201);
});

misure.delete('/analiti/:id/alias/:alias', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'analiti', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const r = await c.env.DB.prepare('DELETE FROM alias_analiti WHERE analita_id = ? AND alias = ?').bind(id, c.req.param('alias')).run();
  if (r.meta.changes !== 1) return c.json({ errore: 'Non trovato' }, 404);
  return c.json({ eliminato: true });
});

/* ---------------------------------------------------------------- fusione */

/**
 * Due parametri che si sono rivelati lo stesso (lo decide l'utente, mai il
 * sistema): misure, righe dei pannelli, monitoraggi e sinonimi passano alla
 * destinazione; il nome dell'origine diventa un sinonimo; l'origine sparisce.
 * Le unita' delle misure restano quelle originali: nessuna conversione.
 * Tutto in una transazione.
 */
misure.post('/analiti/:id/fondi', limiteJson, async (c) => {
  const da = c.req.param('id');
  const acc = await accessoRiga(c, 'analiti', da, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = Fusione.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const verso = d.data.in;
  if (verso === da || !(await dellaPersona(c.env.DB, 'analiti', verso, acc.personaId))) return c.json({ errore: 'Parametro di destinazione non valido' }, 400);
  const origine = await c.env.DB.prepare('SELECT nome FROM analiti WHERE id = ?').bind(da).first<{ nome: string }>();
  const db = c.env.DB;
  await db.batch([
    db.prepare('UPDATE misure SET analita_id = ? WHERE analita_id = ?').bind(verso, da),
    db.prepare('UPDATE pannelli_righe SET analita_id = ? WHERE analita_id = ?').bind(verso, da),
    db.prepare('UPDATE monitoraggi SET analita_id = ? WHERE analita_id = ?').bind(verso, da),
    db.prepare('UPDATE alias_analiti SET analita_id = ? WHERE analita_id = ?').bind(verso, da),
    // le aree dell'origine si aggiungono a quelle della destinazione
    db.prepare(`INSERT INTO analiti_aree (analita_id, persona_id, area_id, ordine)
                SELECT ?, persona_id, area_id, 100 + ordine FROM analiti_aree WHERE analita_id = ? AND true
                ON CONFLICT (analita_id, area_id) DO NOTHING`).bind(verso, da),
    db.prepare('DELETE FROM analiti WHERE id = ?').bind(da),
    db.prepare('INSERT INTO alias_analiti (persona_id, alias, analita_id) VALUES (?, ?, ?) ON CONFLICT (persona_id, alias) DO NOTHING')
      .bind(acc.personaId, origine!.nome, verso),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'analiti/' + verso, dettaglio: { fuso: da } }),
  ]);
  const [agg] = await caricaAnaliti(c.env.DB, acc.personaId, verso);
  return c.json(agg);
});

/* =================================================================== misure */

const SELECT_MISURE = 'SELECT id, analita_id, evento_id, data, spec, valore, testo, um, min, max, lab, nome_referto FROM misure';

/** Elenco, con filtri facoltativi: ?analita=<id>&evento=<id>&dal=AAAA-MM-GG&al=AAAA-MM-GG. Ordine cronologico. */
misure.get('/persone/:id/misure', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const data = /^\d{4}-\d{2}-\d{2}$/;
  const analita = c.req.query('analita');
  const dal = c.req.query('dal');
  const al = c.req.query('al');
  if ((dal && !data.test(dal)) || (al && !data.test(al))) return c.json({ errore: 'Date nel formato AAAA-MM-GG' }, 400);
  const condizioni = ['persona_id = ?'];
  const valori: string[] = [acc.personaId];
  if (analita) { condizioni.push('analita_id = ?'); valori.push(analita); }
  const evento = c.req.query('evento');
  if (evento) { condizioni.push('evento_id = ?'); valori.push(evento); }
  if (dal) { condizioni.push('data >= ?'); valori.push(dal); }
  if (al) { condizioni.push('data <= ?'); valori.push(al); }
  const r = await c.env.DB.prepare(`${SELECT_MISURE} WHERE ${condizioni.join(' AND ')} ORDER BY data, id`).bind(...valori).all<Misura>();
  await registra(c.env.DB, {
    utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura',
    risorsa: `persone/${acc.personaId}/misure`, dettaglio: { righe: r.results.length },
  });
  return c.json(r.results);
});

/** Controlla che parametro ed evento di ogni misura appartengano alla persona. */
async function riferimentiValidi(db: D1Database, personaId: string, m: Partial<Pick<NuovaMisura, 'analita_id' | 'evento_id'>>): Promise<string | null> {
  if (m.analita_id !== undefined && !(await dellaPersona(db, 'analiti', m.analita_id, personaId))) return 'Parametro non valido';
  if (m.evento_id && !(await dellaPersona(db, 'eventi', m.evento_id, personaId))) return 'Evento non valido';
  return null;
}

/** Inserisce una o piu' misure (per esempio tutti i valori di un referto): tutte o nessuna. */
misure.post('/persone/:id/misure', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuoveMisure.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  for (const m of d.data.misure) {
    const err = await riferimentiValidi(c.env.DB, acc.personaId, m);
    if (err) return c.json({ errore: err }, 400);
  }
  const create: Misura[] = d.data.misure.map((m) => ({
    id: nuovoId('mi'), analita_id: m.analita_id, evento_id: m.evento_id, data: m.data, spec: m.spec,
    valore: m.valore, testo: m.testo, um: m.um, min: m.min, max: m.max, lab: m.lab, nome_referto: m.nome_referto,
  }));
  await c.env.DB.batch([
    ...create.map((m) =>
      c.env.DB.prepare(
        `INSERT INTO misure (id, persona_id, evento_id, data, analita_id, spec, valore, testo, um, min, max, lab, nome_referto)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(m.id, acc.personaId, m.evento_id, m.data, m.analita_id, m.spec, m.valore, m.testo, m.um, m.min, m.max, m.lab, m.nome_referto)),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: `persone/${acc.personaId}/misure`, dettaglio: { righe: create.length } }),
  ]);
  // si restituisce cio' che e' stato SALVATO, riletto dal database, non cio' che e' arrivato
  const salvate = await c.env.DB.prepare(`${SELECT_MISURE} WHERE id IN (${create.map(() => '?').join(',')}) ORDER BY data, id`)
    .bind(...create.map((m) => m.id)).all<Misura>();
  const ordine = new Map(create.map((m, i) => [m.id, i]));
  return c.json(salvate.results.sort((a, b) => ordine.get(a.id)! - ordine.get(b.id)!), 201);
});

const COLONNE_MISURA = ['analita_id', 'evento_id', 'data', 'spec', 'valore', 'testo', 'um', 'min', 'max', 'lab', 'nome_referto'] as const;

misure.patch('/misure/:id', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'misure', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = ModificaMisura.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const m = d.data;
  const err = await riferimentiValidi(c.env.DB, acc.personaId, m);
  if (err) return c.json({ errore: err }, 400);
  const campi = COLONNE_MISURA.filter((k) => m[k] !== undefined);
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE misure SET ${campi.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...campi.map((k) => m[k] ?? null), id),
      voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'misure/' + id, dettaglio: { campi: campi.join(',') } }),
    ]);
  } catch (e) {
    // es. togliere il valore senza mettere un esito: lo rifiuta il vincolo del database
    if (erroreVincolo(e)) return c.json({ errore: 'Una misura deve avere un valore o un esito' }, 400);
    throw e;
  }
  return c.json(await c.env.DB.prepare(`${SELECT_MISURE} WHERE id = ?`).bind(id).first<Misura>());
});

misure.delete('/misure/:id', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'misure', id, 'scrivere');
  if (acc instanceof Response) return acc;
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM misure WHERE id = ?').bind(id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'eliminazione', risorsa: 'misure/' + id }),
  ]);
  return c.json({ eliminato: true });
});

