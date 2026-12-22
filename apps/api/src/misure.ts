/*
 * Parametri (analiti) e misure di una persona seguita.
 *
 * Regola 5: qui non si giudica nessun valore. Si conservano il numero o
 * l'esito, l'unita' e, se c'è, l'intervallo di riferimento stampato sul
 * referto. Niente «alto/basso», niente allerte: quello è il medico.
 *
 * Un parametro ha un id: rinominarlo tocca una riga sola e le misure restano
 * collegate (nella vecchia app il nome era la chiave, e rinominare voleva dire
 * propagare il nome ovunque).
 */
import { Hono } from 'hono';
import {
  Collega, Fusione, GIORNI_ANNULLA_FUSIONE, ModificaAnalita, ModificaMisura, NuoveMisure, NuovoAlias, NuovoAnalita, Separa, VOCI,
  grandezzaDi, normalizzaNome, risolviValore, vociPerNome,
  type Analita, type DaSistemare, type FusioneFatta, type Grandezza, type Misura, type NuovaMisura, type Risoluzione,
} from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { nuovoId } from './cripto';
import { accessoPersona, accessoRiga, dellaPersona, leggiJson, limiteJson, primoErrore } from './comuni';
import { registra, voceRegistro } from './registro';
import { forseAvvisa, nelCestino } from './cestino';

export const misure = new Hono<Contesto>();
for (const p of ['/persone/:id/analiti', '/persone/:id/analiti/*', '/persone/:id/misure', '/analiti/*', '/misure/*', '/persone/:id/fusioni', '/fusioni/*']) misure.use(p, richiediUtente);

const erroreVincolo = (e: unknown) => e instanceof Error && /constraint failed/i.test(e.message);
const erroreUnico = (e: unknown) => e instanceof Error && /UNIQUE constraint failed/i.test(e.message);
const erroreCatalogo = (e: unknown) => erroreUnico(e) && /catalogo/.test((e as Error).message);
const DOPPIONE_CATALOGO = 'Un altro parametro è già collegato a questa voce del catalogo: sono lo stesso, vanno fusi';


/* ================================================================ parametri */

async function areeDellaPersona(db: D1Database, personaId: string, aree: string[]): Promise<boolean> {
  const uniche = [...new Set(aree)];
  const r = await db.prepare(`SELECT COUNT(*) AS n FROM aree WHERE persona_id = ? AND id IN (${uniche.map(() => '?').join(',')})`)
    .bind(personaId, ...uniche).first<{ n: number }>();
  return r?.n === uniche.length;
}

/** Carica i parametri con aree, unità usate e sinonimi (una query per tipo, poi si ricompone). */
async function caricaAnaliti(db: D1Database, personaId: string, soloId?: string): Promise<Analita[]> {
  const f = soloId ? ' AND a.id = ?' : '';
  const v = soloId ? [personaId, soloId] : [personaId];
  const [base, aree, unita, alias] = await db.batch([
    db.prepare(`SELECT a.id, a.nome, a.comune, a.spiega, a.disciplina, a.tipo, a.um, a.loinc, a.catalogo, a.seguito,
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
  return ((base?.results ?? []) as (Omit<Analita, 'aree' | 'unita' | 'alias' | 'seguito'> & { seguito: number })[]).map((a) => ({
    ...a, seguito: a.seguito === 1, aree: ar.get(a.id) ?? [], unita: un.get(a.id) ?? [], alias: al.get(a.id) ?? [],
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
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: `persone/${acc.personaId}/analiti` });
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
  /* dalla voce del catalogo: LOINC e unità se non indicati */
  const voce = a.catalogo ? VOCI.get(a.catalogo) : undefined;
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO analiti (id, persona_id, nome, comune, spiega, area_id, disciplina, tipo, um, loinc, catalogo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(id, acc.personaId, a.nome, a.comune, a.spiega, a.aree[0], a.disciplina, a.tipo, a.um || voce?.um || '', a.loinc ?? voce?.loinc[0] ?? null, a.catalogo),
      ...righeAree(c.env.DB, id, acc.personaId, a.aree),
      voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: 'analiti/' + id }),
    ]);
  } catch (e) {
    if (erroreCatalogo(e)) return c.json({ errore: DOPPIONE_CATALOGO }, 409);
    if (erroreUnico(e)) return c.json({ errore: 'Esiste già un parametro con questo nome' }, 409);
    throw e;
  }
  const [creato] = await caricaAnaliti(c.env.DB, acc.personaId, id);
  return c.json(creato, 201);
});

const COLONNE_ANALITA = ['nome', 'comune', 'spiega', 'disciplina', 'tipo', 'um', 'loinc', 'catalogo', 'seguito'] as const;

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
  if (m.catalogo) {
    const fuori = await grandezzeEstranee(c.env.DB, id, m.catalogo);
    if (fuori) return c.json({ errore: fuori }, 409);
  }
  const campi = COLONNE_ANALITA.filter((k) => m[k] !== undefined);
  const istruzioni: D1PreparedStatement[] = [];
  if (campi.length) istruzioni.push(c.env.DB.prepare(`UPDATE analiti SET ${campi.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...campi.map((k) => (typeof m[k] === 'boolean' ? (m[k] ? 1 : 0) : m[k] ?? null)), id));
  if (m.aree) {
    istruzioni.push(c.env.DB.prepare('UPDATE analiti SET area_id = ? WHERE id = ?').bind(m.aree[0]!, id));
    istruzioni.push(...righeAree(c.env.DB, id, acc.personaId, m.aree));
  }
  istruzioni.push(voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'analiti/' + id, dettaglio: { campi: [...campi, ...(m.aree ? ['aree'] : [])].join(',') } }));
  try {
    await c.env.DB.batch(istruzioni);
  } catch (e) {
    if (erroreCatalogo(e)) return c.json({ errore: DOPPIONE_CATALOGO }, 409);
    if (erroreUnico(e)) return c.json({ errore: 'Esiste già un parametro con questo nome' }, 409);
    throw e;
  }
  const [agg] = await caricaAnaliti(c.env.DB, acc.personaId, id);
  return c.json(agg);
});

/** Unita' delle misure di un parametro, con quante misure per unità. */
async function unitaMisure(db: D1Database, personaId: string, analitaId?: string) {
  const f = analitaId ? ' AND analita_id = ?' : '';
  const r = await db.prepare(`SELECT analita_id, um, COUNT(*) AS n FROM misure WHERE persona_id = ?${f} GROUP BY analita_id, um`)
    .bind(...(analitaId ? [personaId, analitaId] : [personaId])).all<{ analita_id: string; um: string; n: number }>();
  const m = new Map<string, { um: string; n: number }[]>();
  for (const x of r.results) m.set(x.analita_id, [...(m.get(x.analita_id) ?? []), { um: x.um, n: x.n }]);
  return m;
}

/**
 * Collegare un parametro a una voce di un'altra grandezza mescolerebbe misure
 * che non si possono confrontare: prima si separano.
 */
async function grandezzeEstranee(db: D1Database, analitaId: string, catalogo: string): Promise<string | null> {
  const voce = VOCI.get(catalogo)!;
  const r = await db.prepare('SELECT DISTINCT um FROM misure WHERE analita_id = ?').bind(analitaId).all<{ um: string }>();
  const altre = r.results.map((x) => x.um).filter((u) => { const g = grandezzaDi(u); return g && g !== voce.grandezza; });
  return altre.length ? `Il parametro ha misure in ${altre.join(', ')}, che non sono ${voce.um || voce.nome}: prima vanno separate` : null;
}

/** Un parametro con misure non si elimina: si perderebbe la storia. Si fonde, oppure si eliminano prima le misure. */
misure.delete('/analiti/:id', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'analiti', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM misure WHERE analita_id = ?').bind(id).first<{ n: number }>();
  if ((n?.n ?? 0) > 0) return c.json({ errore: `Il parametro ha ${n!.n} misure: non si può eliminare (si può fondere con un altro)` }, 409);
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM analiti WHERE id = ?').bind(id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'eliminazione', risorsa: 'analiti/' + id }),
  ]);
  return c.json({ eliminato: true });
});

/* ------------------------------------------------------------ risolutore */

/**
 * Dato il nome di un valore come compare su un referto (e, se ci sono, unità e
 * codice LOINC), trova il parametro della persona: LOINC, nome, sinonimo,
 * catalogo (nome + grandezza). Deterministico, la logica è in
 * packages/shared/src/risolvi.ts ed è la stessa che usa l'app. Con più
 * candidati non sceglie: decide l'utente.
 */
misure.get('/persone/:id/analiti/risolvi', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const nome = c.req.query('nome') ?? '';
  if (nome.length > 200) return c.json({ errore: 'Nome troppo lungo' }, 400);
  const loinc = c.req.query('loinc') ?? '';
  if (!normalizzaNome(nome) && !loinc) return c.json({ errore: 'Serve un nome o un codice LOINC' }, 400);
  const e = risolviValore(await caricaAnaliti(c.env.DB, acc.personaId), { nome, um: c.req.query('um') ?? '', loinc: loinc || null });
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: `persone/${acc.personaId}/analiti/risolvi` });
  const r: Risoluzione = e.tipo === 'trovato' ? { analita_id: e.analita_id, tramite: e.tramite, proposta: null, ambiguo: false }
    : { analita_id: null, tramite: null, proposta: e.tipo === 'catalogo' ? e.voce.id : null, ambiguo: e.tipo === 'ambiguo' };
  return c.json(r);
});

/* ------------------------------------------------------- da sistemare */

/** La voce di catalogo dei nomi di un parametro in una grandezza, se è UNA sola. */
function voceUnica(nomi: string[], g: Grandezza | null): string | null {
  const ids = new Set(nomi.flatMap((n) => vociPerNome(n)).filter((x) => !g || x.grandezza === g).map((x) => x.id));
  return ids.size === 1 ? [...ids][0]! : null;
}

/**
 * Le proposte del catalogo per i parametri della persona. Calcolate ogni volta
 * (niente stato da tenere allineato), deterministiche, mai applicate da sole.
 */
misure.get('/persone/:id/analiti/da-sistemare', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: `persone/${acc.personaId}/analiti/da-sistemare` });
  const analiti = await caricaAnaliti(c.env.DB, acc.personaId);
  const unita = await unitaMisure(c.env.DB, acc.personaId);
  const collegati = new Map(analiti.filter((a) => a.catalogo).map((a) => [a.catalogo!, a.id]));
  const proposte = new Map<string, string[]>();
  const out: DaSistemare[] = [];
  for (const a of analiti) {
    const nomi = [a.nome, ...a.alias];
    /* misure per grandezza; le unità non riconosciute restano dove sono */
    const gruppi = new Map<Grandezza, { unita: string[]; misure: number }>();
    for (const u of unita.get(a.id) ?? []) {
      const g = grandezzaDi(u.um);
      if (!g) continue;
      const x = gruppi.get(g) ?? { unita: [], misure: 0 };
      x.unita.push(u.um); x.misure += u.n;
      gruppi.set(g, x);
    }
    const propria = a.catalogo ? VOCI.get(a.catalogo)!.grandezza : null;
    if (gruppi.size > 1 || (propria && gruppi.size === 1 && !gruppi.has(propria))) {
      out.push({ tipo: 'separa', analita_id: a.id, gruppi: [...gruppi].map(([g, x]) => ({
        grandezza: g, unita: x.unita, misure: x.misure, catalogo: g === propria ? a.catalogo : voceUnica(nomi, g),
      })) });
      continue;
    }
    if (a.catalogo) continue;
    const voce = voceUnica(nomi, [...gruppi.keys()][0] ?? grandezzaDi(a.um));
    if (voce) proposte.set(voce, [...(proposte.get(voce) ?? []), a.id]);
  }
  /* due nomi nello stesso referto sono per forza esami diversi: quella coppia non si propone mai */
  const referti = new Map<string, Set<string>>();
  for (const r of (await c.env.DB.prepare('SELECT DISTINCT analita_id, evento_id FROM misure WHERE persona_id = ? AND evento_id IS NOT NULL').bind(acc.personaId)
    .all<{ analita_id: string; evento_id: string }>()).results) referti.set(r.analita_id, (referti.get(r.analita_id) ?? new Set()).add(r.evento_id));
  const insieme = (ids: string[]) => ids.some((x, i) => ids.slice(i + 1).some((y) => [...(referti.get(x) ?? [])].some((e) => referti.get(y)?.has(e))));
  const misureDi = new Map(analiti.map((a) => [a.id, a.misure]));
  for (const [voce, ids] of proposte) {
    const gia = collegati.get(voce);
    const tutti = [...(gia ? [gia] : []), ...ids];
    if (tutti.length > 1 && insieme(tutti)) continue;
    if (gia || ids.length > 1) out.push({ tipo: 'fondi', analiti: tutti, catalogo: voce, sicuro: tutti.filter((x) => (misureDi.get(x) ?? 0) > 0).length <= 1 });
    else out.push({ tipo: 'collega', analita_id: ids[0]!, catalogo: voce });
  }
  return c.json(out);
});

/** Collega uno o più parametri alle voci del catalogo (la conferma della coda «Da sistemare»). Tutti o nessuno. */
misure.post('/persone/:id/analiti/collega', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = Collega.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const db = c.env.DB;
  for (const x of d.data.coppie) {
    if (!(await dellaPersona(db, 'analiti', x.analita_id, acc.personaId))) return c.json({ errore: 'Parametro non valido' }, 400);
    const fuori = await grandezzeEstranee(db, x.analita_id, x.catalogo);
    if (fuori) return c.json({ errore: fuori }, 409);
  }
  try {
    await db.batch([
      ...d.data.coppie.map((x) => {
        const voce = VOCI.get(x.catalogo)!;
        return db.prepare(`UPDATE analiti SET catalogo = ?, loinc = COALESCE(loinc, ?), um = CASE WHEN um = '' THEN ? ELSE um END
                           WHERE id = ? AND persona_id = ?`).bind(x.catalogo, voce.loinc[0] ?? null, voce.um, x.analita_id, acc.personaId);
      }),
      voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: `persone/${acc.personaId}/analiti`, dettaglio: { collegati: d.data.coppie.length } }),
    ]);
  } catch (e) {
    if (erroreCatalogo(e)) return c.json({ errore: DOPPIONE_CATALOGO }, 409);
    throw e;
  }
  const ids = new Set(d.data.coppie.map((x) => x.analita_id));
  return c.json((await caricaAnaliti(db, acc.personaId)).filter((a) => ids.has(a.id)));
});

/**
 * Separare: le misure di una grandezza (es. i neutrofili in 10^3/µL finiti
 * insieme a quelli in %) passano al parametro della voce di catalogo, che si
 * crea se non c'è, o a un parametro nuovo con il nome indicato.
 */
misure.post('/analiti/:id/separa', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'analiti', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = Separa.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const { grandezza, catalogo, nome } = d.data;
  const db = c.env.DB;
  const [sorgente] = await caricaAnaliti(db, acc.personaId, id);
  const voce = catalogo ? VOCI.get(catalogo)! : null;
  if (voce && voce.grandezza !== grandezza) return c.json({ errore: 'La voce del catalogo è di un\'altra grandezza' }, 400);
  if (sorgente!.catalogo && VOCI.get(sorgente!.catalogo)!.grandezza === grandezza) return c.json({ errore: 'Queste misure sono già nel parametro giusto' }, 400);
  const tutte = (await db.prepare('SELECT id, um FROM misure WHERE analita_id = ?').bind(id).all<{ id: string; um: string }>()).results;
  const da = tutte.filter((m) => grandezzaDi(m.um) === grandezza).map((m) => m.id);
  if (!da.length) return c.json({ errore: 'Nessuna misura di questa grandezza' }, 400);

  let verso = voce ? (await db.prepare('SELECT id FROM analiti WHERE persona_id = ? AND catalogo = ?').bind(acc.personaId, voce.id).first<{ id: string }>())?.id : undefined;
  const istruzioni: D1PreparedStatement[] = [];
  if (!verso) {
    const nuovoNome = voce ? voce.nome : nome;
    const conflitto = await nomeInUso(db, acc.personaId, nuovoNome);
    if (conflitto) return c.json({ errore: conflitto }, 409);
    verso = nuovoId('an');
    istruzioni.push(
      db.prepare(`INSERT INTO analiti (id, persona_id, nome, area_id, disciplina, tipo, um, loinc, catalogo) VALUES (?, ?, ?, ?, ?, 'numero', ?, ?, ?)`)
        .bind(verso, acc.personaId, nuovoNome, sorgente!.aree[0], sorgente!.disciplina, voce?.um ?? tutte.find((m) => da.includes(m.id))!.um, voce?.loinc[0] ?? null, voce?.id ?? null),
      ...righeAree(db, verso, acc.personaId, sorgente!.aree),
    );
  }
  istruzioni.push(
    db.prepare(`UPDATE misure SET analita_id = ? WHERE id IN (${da.map(() => '?').join(',')})`).bind(verso, ...da),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'analiti/' + id, dettaglio: { separate: da.length, verso } }),
  );
  await db.batch(istruzioni);
  const [dopo] = await caricaAnaliti(db, acc.personaId, id);
  const [nuovo] = await caricaAnaliti(db, acc.personaId, verso);
  return c.json({ da: dopo, a: nuovo });
});

/* ------------------------------------------------------------- sinonimi */

/**
 * Un nome (o sinonimo) è già in uso, a meno di maiuscole e spazi, da un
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
  if (trova(nomi)) return 'Esiste già un parametro con questo nome: se sono lo stesso, fondili';
  if (trova(alias)) return 'Questo nome è già un sinonimo di un altro parametro';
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
  if (proprioNome && normalizzaNome(proprioNome.nome) === normalizzaNome(d.data.alias)) return c.json({ errore: 'È già il nome del parametro' }, 409);
  try {
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO alias_analiti (persona_id, alias, analita_id) VALUES (?, ?, ?)').bind(acc.personaId, d.data.alias, id),
      voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'analiti/' + id, dettaglio: { sinonimo: 'aggiunto' } }),
    ]);
  } catch (e) {
    if (erroreUnico(e)) return c.json({ errore: 'Questo sinonimo è già usato' }, 409);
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
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'analiti/' + id, dettaglio: { sinonimo: 'tolto' } });
  return c.json({ eliminato: true });
});

/* ---------------------------------------------------------------- fusione */

/**
 * Due parametri che si sono rivelati lo stesso (lo decide l'utente, mai il
 * sistema): misure, righe dei pannelli, monitoraggi e sinonimi passano alla
 * destinazione; il nome dell'origine diventa un sinonimo; l'origine sparisce.
 * Le unità delle misure restano quelle originali (la conversione è solo in lettura).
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
  const db = c.env.DB;
  const origine = await db.prepare('SELECT id, nome, comune, spiega, area_id, disciplina, tipo, um, loinc, catalogo FROM analiti WHERE id = ?').bind(da)
    .first<{ id: string; nome: string; comune: string; spiega: string; area_id: string; disciplina: string; tipo: string; um: string; loinc: string | null; catalogo: string | null }>();
  const destinazione = await db.prepare('SELECT loinc, catalogo FROM analiti WHERE id = ?').bind(verso).first<{ loinc: string | null; catalogo: string | null }>();
  /* cosa si sposta, per poterlo rimettere a posto («separa di nuovo») */
  const ids = async (sql: string) => (await db.prepare(sql).bind(da).all<{ k: string }>()).results.map((r) => r.k);
  const istantanea = {
    ...origine!,
    aree: (await db.prepare('SELECT area_id, ordine FROM analiti_aree WHERE analita_id = ?').bind(da).all<{ area_id: string; ordine: number }>()).results,
    aree_verso: await (async () => (await db.prepare('SELECT area_id AS k FROM analiti_aree WHERE analita_id = ?').bind(verso).all<{ k: string }>()).results.map((r) => r.k))(),
    alias: await ids('SELECT alias AS k FROM alias_analiti WHERE analita_id = ?'),
    misure: await ids('SELECT id AS k FROM misure WHERE analita_id = ?'),
    monitoraggi: await ids('SELECT id AS k FROM monitoraggi WHERE analita_id = ?'),
    /* 0023: le condizioni che seguivano questo parametro */
    condizioni: await ids('SELECT id AS k FROM problemi WHERE analita_id = ?'),
    /* 0043: le cartelline in cui c'era questo andamento */
    cartelline: (await db.prepare('SELECT id, persona_id, scadenza_id, preso, ordine FROM cartellina WHERE analita_id = ?').bind(da).all<{ id: string; persona_id: string; scadenza_id: string; preso: number; ordine: number }>()).results,
    pannelli: (await db.prepare('SELECT pannello_id, ordine FROM pannelli_righe WHERE analita_id = ?').bind(da).all<{ pannello_id: string; ordine: number }>()).results,
    verso_prima: destinazione,
    /* chi aveva chiesto questo parametro (0017); «spostate» = le richieste che la destinazione non aveva già */
    richieste: (await db.prepare('SELECT evento_id, da_id FROM richieste_valori WHERE analita_id = ?').bind(da).all<{ evento_id: string; da_id: string }>()).results,
    richieste_spostate: (await db.prepare(`SELECT r.evento_id, r.da_id FROM richieste_valori r WHERE r.analita_id = ? AND NOT EXISTS
      (SELECT 1 FROM richieste_valori v WHERE v.evento_id = r.evento_id AND v.da_id = r.da_id AND v.analita_id = ?)`).bind(da, verso).all<{ evento_id: string; da_id: string }>()).results,
  };
  await db.batch([
    db.prepare('UPDATE misure SET analita_id = ? WHERE analita_id = ?').bind(verso, da),
    db.prepare('UPDATE pannelli_righe SET analita_id = ? WHERE analita_id = ?').bind(verso, da),
    db.prepare('UPDATE monitoraggi SET analita_id = ? WHERE analita_id = ?').bind(verso, da),
    db.prepare('UPDATE problemi SET analita_id = ? WHERE analita_id = ?').bind(verso, da),
    db.prepare('UPDATE alias_analiti SET analita_id = ? WHERE analita_id = ?').bind(verso, da),
    db.prepare('UPDATE cartellina SET analita_id = ?1 WHERE analita_id = ?2 AND NOT EXISTS (SELECT 1 FROM cartellina k WHERE k.scadenza_id = cartellina.scadenza_id AND k.analita_id = ?1)').bind(verso, da),
    // le richieste passano alla destinazione (quelle doppie se ne vanno con l'origine)
    db.prepare(`UPDATE richieste_valori SET analita_id = ? WHERE analita_id = ? AND NOT EXISTS
      (SELECT 1 FROM richieste_valori v WHERE v.evento_id = richieste_valori.evento_id AND v.da_id = richieste_valori.da_id AND v.analita_id = ?)`).bind(verso, da, verso),
    // le aree dell'origine si aggiungono a quelle della destinazione
    db.prepare(`INSERT INTO analiti_aree (analita_id, persona_id, area_id, ordine)
                SELECT ?, persona_id, area_id, 100 + ordine FROM analiti_aree WHERE analita_id = ? AND true
                ON CONFLICT (analita_id, area_id) DO NOTHING`).bind(verso, da),
    db.prepare('DELETE FROM analiti WHERE id = ?').bind(da),
    db.prepare('INSERT INTO alias_analiti (persona_id, alias, analita_id) VALUES (?, ?, ?) ON CONFLICT (persona_id, alias) DO NOTHING')
      .bind(acc.personaId, origine!.nome, verso),
    // il collegamento al catalogo e il LOINC passano alla destinazione se non ne ha (dopo aver tolto l'origine: la voce è unica)
    db.prepare('UPDATE analiti SET catalogo = COALESCE(catalogo, ?), loinc = COALESCE(loinc, ?) WHERE id = ?').bind(origine!.catalogo, origine!.loinc, verso),
    db.prepare('INSERT INTO fusioni (id, persona_id, verso_id, origine_id, origine, creato) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(nuovoId('fu'), acc.personaId, verso, da, JSON.stringify(istantanea), new Date().toISOString()),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'analiti/' + verso, dettaglio: { fuso: da } }),
  ]);
  const [agg] = await caricaAnaliti(c.env.DB, acc.personaId, verso);
  return c.json(agg);
});

/** Le unioni degli ultimi GIORNI_ANNULLA_FUSIONE giorni, non annullate: si possono ancora separare. */
misure.get('/persone/:id/fusioni', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const da = new Date(Date.now() - GIORNI_ANNULLA_FUSIONE * 86400000).toISOString();
  const r = await c.env.DB.prepare(`SELECT id, verso_id, origine_id, origine, creato FROM fusioni
      WHERE persona_id = ? AND annullata IS NULL AND creato >= ? ORDER BY creato DESC`).bind(acc.personaId, da)
    .all<{ id: string; verso_id: string; origine_id: string; origine: string; creato: string }>();
  return c.json(r.results.map((x): FusioneFatta => {
    const o = JSON.parse(x.origine) as { nome: string; misure: string[] };
    return { id: x.id, verso_id: x.verso_id, origine_id: x.origine_id, nome: o.nome, misure: o.misure.length, creato: x.creato };
  }));
});

/**
 * «Separa di nuovo»: annulla un'unione recente. Il parametro tolto torna con il
 * suo id, i suoi campi, le sue aree e i suoi sinonimi; le sue misure (solo
 * quelle che sono ancora dove le aveva messe l'unione) tornano a lui.
 */
misure.post('/fusioni/:id/annulla', async (c) => {
  const db = c.env.DB;
  const f = await db.prepare('SELECT id, persona_id, verso_id, origine_id, origine, creato, annullata FROM fusioni WHERE id = ?').bind(c.req.param('id'))
    .first<{ id: string; persona_id: string; verso_id: string; origine_id: string; origine: string; creato: string; annullata: string | null }>();
  if (!f) return c.json({ errore: 'Non trovato' }, 404);
  const acc = await accessoPersona(c, f.persona_id, 'scrivere');
  if (acc instanceof Response) return acc;
  if (f.annullata) return c.json({ errore: 'Questa unione è già stata annullata' }, 409);
  if (Date.parse(f.creato) < Date.now() - GIORNI_ANNULLA_FUSIONE * 86400000) return c.json({ errore: `Si può annullare solo entro ${GIORNI_ANNULLA_FUSIONE} giorni` }, 409);
  const o = JSON.parse(f.origine) as {
    id: string; nome: string; comune: string; spiega: string; area_id: string; disciplina: string; tipo: string; um: string; loinc: string | null; catalogo: string | null;
    aree: { area_id: string; ordine: number }[]; aree_verso: string[]; alias: string[]; misure: string[]; monitoraggi: string[]; condizioni?: string[]; cartelline?: { id: string; persona_id: string; scadenza_id: string; preso: number; ordine: number }[];
    pannelli: { pannello_id: string; ordine: number }[]; verso_prima: { loinc: string | null; catalogo: string | null };
    richieste?: { evento_id: string; da_id: string }[]; richieste_spostate?: { evento_id: string; da_id: string }[];
  };
  if (await db.prepare('SELECT 1 FROM analiti WHERE id = ?').bind(o.id).first()) return c.json({ errore: 'Il parametro esiste già' }, 409);
  const conflitto = await db.prepare(`SELECT nome FROM analiti WHERE persona_id = ? AND lower(trim(nome)) = lower(trim(?))`).bind(f.persona_id, o.nome).first();
  if (conflitto) return c.json({ errore: `C'è già un altro parametro chiamato «${o.nome}»: rinominalo e riprova` }, 409);
  const v = f.verso_id;
  const lista = (xs: string[]) => xs.map(() => '?').join(',');
  const istruzioni: D1PreparedStatement[] = [
    // la destinazione restituisce catalogo e LOINC solo se li aveva presi dall'unione
    db.prepare(`UPDATE analiti SET catalogo = CASE WHEN catalogo = ? AND ? IS NULL THEN NULL ELSE catalogo END,
                                   loinc = CASE WHEN loinc = ? AND ? IS NULL THEN NULL ELSE loinc END WHERE id = ?`)
      .bind(o.catalogo, o.verso_prima.catalogo, o.loinc, o.verso_prima.loinc, v),
    db.prepare('INSERT INTO analiti (id, persona_id, nome, comune, spiega, area_id, disciplina, tipo, um, loinc, catalogo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(o.id, f.persona_id, o.nome, o.comune, o.spiega, o.area_id, o.disciplina, o.tipo, o.um, o.loinc, o.catalogo),
    ...o.aree.map((a) => db.prepare('INSERT INTO analiti_aree (analita_id, persona_id, area_id, ordine) VALUES (?, ?, ?, ?) ON CONFLICT (analita_id, area_id) DO NOTHING').bind(o.id, f.persona_id, a.area_id, a.ordine)),
    // le aree aggiunte alla destinazione dall'unione se ne vanno
    db.prepare(`DELETE FROM analiti_aree WHERE analita_id = ? AND area_id NOT IN (${o.aree_verso.length ? lista(o.aree_verso) : "''"})`).bind(v, ...o.aree_verso),
    db.prepare('DELETE FROM alias_analiti WHERE persona_id = ? AND analita_id = ? AND lower(alias) = lower(?)').bind(f.persona_id, v, o.nome),
  ];
  if (o.alias.length) istruzioni.push(db.prepare(`UPDATE alias_analiti SET analita_id = ? WHERE persona_id = ? AND analita_id = ? AND alias IN (${lista(o.alias)})`).bind(o.id, f.persona_id, v, ...o.alias));
  if (o.misure.length) istruzioni.push(db.prepare(`UPDATE misure SET analita_id = ? WHERE analita_id = ? AND id IN (${lista(o.misure)})`).bind(o.id, v, ...o.misure));
  if (o.monitoraggi.length) istruzioni.push(db.prepare(`UPDATE monitoraggi SET analita_id = ? WHERE analita_id = ? AND id IN (${lista(o.monitoraggi)})`).bind(o.id, v, ...o.monitoraggi));
  /* fusioni fatte prima della 0023 non hanno l'elenco: le condizioni restano sulla destinazione */
  if (o.condizioni?.length) istruzioni.push(db.prepare(`UPDATE problemi SET analita_id = ? WHERE analita_id = ? AND id IN (${lista(o.condizioni)})`).bind(o.id, v, ...o.condizioni));
  for (const k of o.cartelline ?? []) istruzioni.push(db.prepare('DELETE FROM cartellina WHERE id = ?').bind(k.id),
    db.prepare(`INSERT INTO cartellina (id, persona_id, scadenza_id, genere, analita_id, preso, ordine)
      SELECT ?1, ?2, ?3, 'parametro', ?4, ?5, ?6 WHERE EXISTS (SELECT 1 FROM scadenze WHERE id = ?3)`).bind(k.id, k.persona_id, k.scadenza_id, o.id, k.preso, k.ordine));
  for (const r of o.richieste_spostate ?? []) istruzioni.push(db.prepare('DELETE FROM richieste_valori WHERE evento_id = ? AND da_id = ? AND analita_id = ?').bind(r.evento_id, r.da_id, v));
  // si rimettono solo le richieste i cui passi esistono ancora
  for (const r of o.richieste ?? []) istruzioni.push(db.prepare(`INSERT INTO richieste_valori (persona_id, evento_id, da_id, analita_id)
    SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM eventi WHERE id = ?) AND EXISTS (SELECT 1 FROM eventi WHERE id = ?)
    ON CONFLICT (evento_id, da_id, analita_id) DO NOTHING`).bind(f.persona_id, r.evento_id, r.da_id, o.id, r.evento_id, r.da_id));
  for (const p of o.pannelli) istruzioni.push(db.prepare('UPDATE pannelli_righe SET analita_id = ? WHERE pannello_id = ? AND ordine = ? AND analita_id = ?').bind(o.id, p.pannello_id, p.ordine, v));
  istruzioni.push(
    db.prepare('UPDATE fusioni SET annullata = ? WHERE id = ?').bind(new Date().toISOString(), f.id),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'analiti/' + o.id, dettaglio: { separato_da: v } }),
  );
  try { await db.batch(istruzioni); } catch (e) {
    if (erroreCatalogo(e)) return c.json({ errore: 'La voce del catalogo ora è di un altro parametro: scollegalo e riprova' }, 409);
    throw e;
  }
  const [riavuto] = await caricaAnaliti(db, f.persona_id, o.id);
  const [destinazione] = await caricaAnaliti(db, f.persona_id, v);
  return c.json({ riavuto, destinazione });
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

/** Inserisce una o più misure (per esempio tutti i valori di un referto): tutte o nessuna. */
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
    // valori trascritti sotto un esame: il suo esito è arrivato, il passaggio «referto» dell'impegno si chiude
    ...[...new Set(create.map((m) => m.evento_id).filter((x): x is string => Boolean(x)))].map((ev) =>
      c.env.DB.prepare(`UPDATE passaggi SET stato = 'fatto', fatto_il = ? WHERE chiave = 'referto' AND stato = 'da_fare'
        AND scadenza_id IN (SELECT id FROM scadenze WHERE evento_id = ?)`).bind(m0(create, ev), ev)),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: `persone/${acc.personaId}/misure`, dettaglio: { righe: create.length } }),
  ]);
  // si restituisce cio' che è stato SALVATO, riletto dal database, non cio' che è arrivato
  const salvate = await c.env.DB.prepare(`${SELECT_MISURE} WHERE id IN (${create.map(() => '?').join(',')}) ORDER BY data, id`)
    .bind(...create.map((m) => m.id)).all<Misura>();
  const ordine = new Map(create.map((m, i) => [m.id, i]));
  return c.json(salvate.results.sort((a, b) => ordine.get(a.id)! - ordine.get(b.id)!), 201);
});

/** il giorno del primo valore di quell'esame (quando l'esito è arrivato, al più tardi) */
const m0 = (righe: { evento_id: string | null; data: string }[], ev: string) => righe.filter((r) => r.evento_id === ev).map((r) => r.data).sort()[0] ?? null;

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
  const m = await c.env.DB.prepare('SELECT a.nome, m.data FROM misure m LEFT JOIN analiti a ON a.id = m.analita_id WHERE m.id = ?').bind(id).first<{ nome: string | null; data: string }>();
  const ces = await nelCestino(c, { personaId: acc.personaId, tabella: 'misure', id, titolo: [m?.nome, m?.data].filter(Boolean).join(' · ') });
  await c.env.DB.batch([
    ces.istruzione,
    c.env.DB.prepare('DELETE FROM misure WHERE id = ?').bind(id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'eliminazione', risorsa: 'misure/' + id, dettaglio: { cestino: ces.id } }),
  ]);
  await forseAvvisa(c, acc.personaId, acc.spazioId);
  return c.json({ eliminato: true, cestino: ces.id });
});

