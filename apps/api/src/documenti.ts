/*
 * Documenti: tutti i file della persona, con tipo, titolo, data del documento,
 * chi l'ha emesso e scadenza, per ritrovarli quando servono. Un documento sta
 * sotto un evento, sotto un impegno o da solo (tessera, esenzione).
 * Il salvataggio del file è quello unico di eventi.ts (salvaAllegato).
 */
import { Hono } from 'hono';
import { ModificaDocumento, TipoDocumento, type Documento } from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { accessoPersona, dellaPersona, leggiJson, limiteJson, primoErrore } from './comuni';
import { COLONNE_ALLEGATO, allegatoConAccesso, comeAllegato, limiteAllegato, salvaAllegato } from './eventi';
import { registra, voceRegistro } from './registro';

export const documenti = new Hono<Contesto>();
for (const p of ['/persone/:id/documenti', '/allegati/*']) documenti.use(p, richiediUtente);

type Riga = Omit<Documento, 'disponibile'> & { chiave: string | null };
const QUANDO = 'COALESCE(a.data_doc, substr(a.caricato, 1, 10))';

/** Il modulo, la firma o il documento d'identità che provano un consenso: si vedono in «Il permesso», non fra i documenti, e non si toccano. */
export const PROVA_DI_CONSENSO = `EXISTS (SELECT 1 FROM consensi k WHERE k.persona_id = a.persona_id AND k.allegati LIKE '%"' || a.id || '"%')`;

async function carica(db: D1Database, personaId: string, f: { id?: string; tipo?: string; anno?: string; q?: string; scadenza?: boolean } = {}): Promise<Documento[]> {
  const cond = ['a.persona_id = ?'];
  if (!f.id) cond.push('a.sostituito_da IS NULL', `NOT ${PROVA_DI_CONSENSO}`); // negli elenchi solo la versione in uso, e mai le prove del consenso
  const val: (string | number)[] = [personaId];
  if (f.id) { cond.push('a.id = ?'); val.push(f.id); }
  if (f.tipo) { cond.push('a.tipo_doc = ?'); val.push(f.tipo); }
  if (f.anno) { cond.push(`substr(${QUANDO}, 1, 4) = ?`); val.push(f.anno); }
  if (f.scadenza) cond.push('a.valido_fino IS NOT NULL');
  if (f.q) {
    // ricerca semplice su titolo, chi l'ha emesso, note, nome del file e titolo di cio' a cui è attaccato
    cond.push(`lower(a.etichetta || ' ' || a.emesso_da || ' ' || a.note || ' ' || a.nome_file || ' ' || COALESCE(e.tit, '') || ' ' || COALESCE(s.tit, '')) LIKE ?`);
    val.push(`%${f.q.toLowerCase().replace(/[%_]/g, '')}%`);
  }
  const r = await db.prepare(
    `SELECT a.evento_id, a.scadenza_id, ${COLONNE_ALLEGATO} FROM allegati a
     LEFT JOIN eventi e ON e.id = a.evento_id LEFT JOIN scadenze s ON s.id = a.scadenza_id
     WHERE ${cond.join(' AND ')}
     ORDER BY ${f.scadenza ? 'a.valido_fino' : `${QUANDO} DESC`}, a.id`,
  ).bind(...val).all<Riga>();
  return r.results.map(comeAllegato);
}

/** ?q=testo  ?tipo=referto  ?anno=2026  ?scadenza=1 (solo con «valido fino al», dalla più vicina) */
documenti.get('/persone/:id/documenti', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const tipo = c.req.query('tipo'), anno = c.req.query('anno');
  if (tipo !== undefined && !TipoDocumento.safeParse(tipo).success) return c.json({ errore: 'Tipo di documento non valido' }, 400);
  if (anno !== undefined && !/^\d{4}$/.test(anno)) return c.json({ errore: 'Anno nel formato AAAA' }, 400);
  const lista = await carica(c.env.DB, acc.personaId, {
    ...(tipo ? { tipo } : {}), ...(anno ? { anno } : {}), ...(c.req.query('q') ? { q: c.req.query('q')!.slice(0, 100) } : {}), scadenza: c.req.query('scadenza') === '1',
  });
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: `persone/${acc.personaId}/documenti`, dettaglio: { righe: lista.length } });
  return c.json(lista);
});

/** Documento autonomo: il corpo è il file, la descrizione nei parametri (come per eventi e impegni). */
documenti.post('/persone/:id/documenti', limiteAllegato, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  return salvaAllegato(c, acc, null);
});

const COLONNE = ['tipo_doc', 'etichetta', 'data_doc', 'emesso_da', 'medico_id', 'valido_fino', 'note', 'evento_id', 'scadenza_id'] as const;

/** Descrizione e collocazione del documento. Spostarlo sotto un evento lo toglie dall'impegno, e viceversa. */
documenti.patch('/allegati/:id', limiteJson, async (c) => {
  const r = await allegatoConAccesso(c, c.req.param('id'), 'scrivere');
  if ('risposta' in r) return r.risposta;
  const { a, acc } = r;
  const d = ModificaDocumento.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const m: Record<string, unknown> = { ...d.data };
  const db = c.env.DB;
  if (d.data.medico_id && !(await dellaPersona(db, 'medici', d.data.medico_id, acc.personaId))) return c.json({ errore: 'Medico non valido' }, 400);
  if (d.data.evento_id && !(await dellaPersona(db, 'eventi', d.data.evento_id, acc.personaId))) return c.json({ errore: 'Evento non valido' }, 400);
  if (d.data.scadenza_id && !(await dellaPersona(db, 'scadenze', d.data.scadenza_id, acc.personaId))) return c.json({ errore: 'Impegno non valido' }, 400);
  if (d.data.evento_id && d.data.scadenza_id === undefined) m.scadenza_id = null;
  if (d.data.scadenza_id && d.data.evento_id === undefined) m.evento_id = null;
  const campi = COLONNE.filter((k) => m[k] !== undefined);
  await db.batch([
    db.prepare(`UPDATE allegati SET ${campi.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...campi.map((k) => m[k] ?? null), a.id),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'allegati/' + a.id, dettaglio: { campi: campi.join(',') } }),
  ]);
  const [doc] = await carica(db, acc.personaId, { id: a.id });
  return c.json(doc);
});

/** 0041 · Versione nuova: il corpo è il file (come un caricamento), descrizione nell'intestazione; eredita tipo, titolo, chi l'ha emesso. */
documenti.post('/allegati/:id/versione', limiteAllegato, async (c) => {
  const r = await allegatoConAccesso(c, c.req.param('id'), 'scrivere');
  if ('risposta' in r) return r.risposta;
  const db = c.env.DB;
  const v = await db.prepare('SELECT id, evento_id, scadenza_id, versione, tipo_doc, etichetta, emesso_da, medico_id, sostituito_da FROM allegati WHERE id = ?').bind(r.a.id)
    .first<{ id: string; evento_id: string | null; scadenza_id: string | null; versione: number; tipo_doc: TipoDocumento; etichetta: string; emesso_da: string; medico_id: string | null; sostituito_da: string | null }>();
  if (v!.sostituito_da) return c.json({ errore: 'Questa non è la versione in uso: carica la nuova da quella più recente' }, 409);
  const padre = v!.evento_id ? { colonna: 'evento_id' as const, id: v!.evento_id } : v!.scadenza_id ? { colonna: 'scadenza_id' as const, id: v!.scadenza_id } : null;
  return salvaAllegato(c, r.acc, padre, { id: v!.id, versione: v!.versione, tipo_doc: v!.tipo_doc, etichetta: v!.etichetta, emesso_da: v!.emesso_da, medico_id: v!.medico_id });
});

/** 0041 · Le versioni precedenti di un documento, dalla più recente. */
documenti.get('/allegati/:id/versioni', async (c) => {
  const r = await allegatoConAccesso(c, c.req.param('id'), 'leggere');
  if ('risposta' in r) return r.risposta;
  const db = c.env.DB;
  const prima: Documento[] = [];
  let cerca: string = r.a.id;
  for (let i = 0; i < 100; i++) { // la fila è lineare (indice unico): si risale una versione alla volta
    const p = await db.prepare(`SELECT a.evento_id, a.scadenza_id, ${COLONNE_ALLEGATO} FROM allegati a WHERE a.sostituito_da = ? AND a.persona_id = ?`)
      .bind(cerca, r.acc.personaId).first<Riga>();
    if (!p) break;
    prima.push(comeAllegato(p)); cerca = p.id;
  }
  await registra(db, { utenteId: c.get('utente').id, spazioId: r.acc.spazioId, personaId: r.acc.personaId, azione: 'lettura', risorsa: `allegati/${r.a.id}/versioni`, dettaglio: { righe: prima.length } });
  return c.json(prima);
});
