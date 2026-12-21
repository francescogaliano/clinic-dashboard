/*
 * Passaggi burocratici degli impegni (migrazione 0009).
 *
 * - Un impegno nuovo (visita, esame, imaging) nasce con i passaggi del modello del suo canale.
 * - Il canale non indicato si prende dalle abitudini: l'ultimo impegno dello stesso tipo e disciplina.
 * - Dalle abitudini si prende anche cosa si salta o si aggiunge sempre: se negli ultimi due impegni
 *   simili un passaggio è stato saltato, nasce già saltato (visibile, barrato); se è stato aggiunto,
 *   nasce già aggiunto. Una proposta di partenza, mai un vincolo.
 * - Alcuni passaggi si spuntano da soli: prenotazione con «fissa», fatto con «fatto», impegnativa,
 *   referto e fattura caricando il documento. Mai il contrario: niente si «sfa» da solo.
 */
import { Hono } from 'hono';
import {
  CHIAVI_PASSAGGIO, MODELLI_PASSAGGI, ModificaPassaggio, NuovoPassaggio, TIPI_CON_PASSAGGI,
  type Canale, type ChiavePassaggio, type Passaggio,
} from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { nuovoId } from './cripto';
import { accessoRiga, dellaPersona, leggiJson, limiteJson, oggiRoma, primoErrore } from './comuni';
import { voceRegistro } from './registro';

export const passaggi = new Hono<Contesto>();
for (const p of ['/passaggi/*', '/agenda/:id/passaggi']) passaggi.use(p, richiediUtente);

const PASSO = 10;
const oggi = () => oggiRoma();

/** Canale scelto l'ultima volta per lo stesso tipo (e disciplina, se c'è); altrimenti il servizio pubblico. */
export async function canaleAbituale(db: D1Database, personaId: string, tipo: string, disciplina: string): Promise<Canale> {
  const r = await db.prepare(
    `SELECT canale FROM scadenze WHERE persona_id = ? AND tipo = ? AND disciplina = ? AND canale <> '' ORDER BY creato DESC, id DESC LIMIT 1`,
  ).bind(personaId, tipo, disciplina).first<{ canale: Canale }>();
  return r?.canale ?? 'pubblico';
}

/** Istruzioni per dare a un impegno i passaggi del suo modello, adattati alle abitudini. */
export async function istruzioniModello(db: D1Database, personaId: string, scadenzaId: string, tipo: string, disciplina: string, canale: Canale, giaPrenotato = false): Promise<D1PreparedStatement[]> {
  if (!(TIPI_CON_PASSAGGI as readonly string[]).includes(tipo)) return [];
  // gli ultimi due impegni simili (stesso tipo, disciplina e canale) che hanno passaggi
  const simili = (await db.prepare(
    `SELECT s.id FROM scadenze s WHERE s.persona_id = ? AND s.tipo = ? AND s.disciplina = ? AND s.canale = ? AND s.id <> ?
       AND EXISTS (SELECT 1 FROM passaggi p WHERE p.scadenza_id = s.id) ORDER BY s.creato DESC, s.id DESC LIMIT 2`,
  ).bind(personaId, tipo, disciplina, canale, scadenzaId).all<{ id: string }>()).results.map((r) => r.id);
  let saltati = new Set<ChiavePassaggio>(), aggiunti: ChiavePassaggio[] = [];
  if (simili.length === 2) {
    const righe = (await db.prepare(
      `SELECT scadenza_id, chiave, stato, aggiunto FROM passaggi WHERE scadenza_id IN (?, ?) AND chiave <> 'altro'`,
    ).bind(simili[0], simili[1]).all<{ scadenza_id: string; chiave: ChiavePassaggio; stato: string; aggiunto: number }>()).results;
    const inEntrambi = (f: (r: (typeof righe)[number]) => boolean) =>
      new Set([...new Set(righe.filter(f).map((r) => r.chiave))].filter((k) => simili.every((id) => righe.some((r) => r.scadenza_id === id && r.chiave === k && f(r)))));
    saltati = inEntrambi((r) => r.stato === 'saltato');
    // senza disciplina «simile» vuol dire solo «un'altra visita»: due dal ginecologo senza ricetta non dicono niente del cardiologo
    if (!disciplina) saltati.delete('impegnativa');
    aggiunti = [...inEntrambi((r) => r.aggiunto === 1)].filter((k) => !MODELLI_PASSAGGI[canale].includes(k));
  }
  // il referto si ritira per esami e immagini; per una visita cosa ha detto il medico si scrive nella visita
  const conReferto = tipo === 'esame' || tipo === 'imaging';
  const ordine = [...MODELLI_PASSAGGI[canale], ...aggiunti].filter((k) => k !== 'referto' || conReferto)
    .sort((a, b) => CHIAVI_PASSAGGIO.indexOf(a) - CHIAVI_PASSAGGIO.indexOf(b));
  // scritto con la data già fissata: la prenotazione c'è, e con lei cio' che la precede (impegnativa, ticket)
  const finoA = giaPrenotato ? ordine.indexOf('prenotazione') : -1;
  return ordine.map((k, i) => {
    const st = saltati.has(k) ? 'saltato' : i <= finoA ? 'fatto' : 'da_fare';
    return db.prepare(
      `INSERT INTO passaggi (id, persona_id, scadenza_id, ordine, chiave, stato, fatto_il, aggiunto) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    // già prenotato quando lo scrivi: fatto, ma non sappiamo quando (non oggi)
    ).bind(nuovoId('pas'), personaId, scadenzaId, (i + 1) * PASSO, k, st, null, aggiunti.includes(k) ? 1 : 0);
  });
}

/** Cambio di canale: i passaggi del modello non ancora fatti lasciano il posto a quelli del nuovo modello. */
export async function istruzioniCambioCanale(db: D1Database, personaId: string, scadenzaId: string, tipo: string, canale: Canale): Promise<D1PreparedStatement[]> {
  if (!(TIPI_CON_PASSAGGI as readonly string[]).includes(tipo)) return [];
  const modello = MODELLI_PASSAGGI[canale].filter((k) => k !== 'referto' || tipo === 'esame' || tipo === 'imaging');
  const esistenti = (await db.prepare('SELECT chiave FROM passaggi WHERE scadenza_id = ?').bind(scadenzaId).all<{ chiave: ChiavePassaggio }>()).results.map((r) => r.chiave);
  return [
    db.prepare(`DELETE FROM passaggi WHERE scadenza_id = ? AND aggiunto = 0 AND stato = 'da_fare' AND chiave NOT IN (${modello.map(() => '?').join(', ')})`).bind(scadenzaId, ...modello),
    ...modello.filter((k) => !esistenti.includes(k)).map((k) => db.prepare(
      `INSERT INTO passaggi (id, persona_id, scadenza_id, ordine, chiave) VALUES (?, ?, ?, ?, ?)`,
    ).bind(nuovoId('pas'), personaId, scadenzaId, (CHIAVI_PASSAGGIO.indexOf(k) + 1) * PASSO, k)),
  ];
}

/**
 * Spunta automatica: solo cio' che è ancora da fare; non tocca cio' che l'utente ha già deciso.
 * Con un documento (l'impegnativa caricata, il referto) il passaggio diventa anche «deciso»: se era
 * stato chiuso in automatico insieme al «fatto», ora ha la sua prova e non torna più da fare da solo.
 */
export function istruzioneSpunta(db: D1Database, dove: { scadenzaId: string } | { eventoId: string }, chiave: ChiavePassaggio, data: string | null, allegatoId: string | null = null): D1PreparedStatement {
  const filtro = 'scadenzaId' in dove ? 'scadenza_id = ?3' : 'scadenza_id IN (SELECT id FROM scadenze WHERE evento_id = ?3)';
  return db.prepare(
    `UPDATE passaggi SET fatto_il = CASE WHEN stato = 'da_fare' THEN ?1 ELSE fatto_il END, stato = 'fatto',
       allegato_id = COALESCE(allegato_id, ?2), automatico = CASE WHEN ?2 IS NULL THEN automatico ELSE 0 END
     WHERE ${filtro} AND chiave = ?4 AND (stato = 'da_fare' OR (?2 IS NOT NULL AND stato = 'fatto' AND automatico = 1))`,
  ).bind(data ?? oggi(), allegatoId, 'scadenzaId' in dove ? dove.scadenzaId : dove.eventoId, chiave);
}

/** Quale passaggio un documento fa avanzare (sotto l'impegno o sotto l'evento che l'ha chiuso). */
export const PASSAGGIO_DEL_DOCUMENTO: Partial<Record<string, ChiavePassaggio>> = { impegnativa: 'impegnativa', referto: 'referto', lettera_dimissione: 'referto', fattura: 'fattura' };

export async function caricaPassaggi(db: D1Database, ids: string[]): Promise<Map<string, Passaggio[]>> {
  const out = new Map<string, Passaggio[]>();
  for (let i = 0; i < ids.length; i += 90) {
    const parte = ids.slice(i, i + 90);
    const r = await db.prepare(
      `SELECT id, scadenza_id, chiave, etichetta, stato, fatto_il, allegato_id, ordine, aggiunto, medico_id, modalita, nota, chiesto_il FROM passaggi
       WHERE scadenza_id IN (${parte.map(() => '?').join(', ')}) ORDER BY ordine, id`,
    ).bind(...parte).all<Omit<Passaggio, 'aggiunto'> & { scadenza_id: string; aggiunto: number }>();
    for (const { scadenza_id, aggiunto, ...p } of r.results) out.set(scadenza_id, [...(out.get(scadenza_id) ?? []), { ...p, aggiunto: Boolean(aggiunto) }]);
  }
  return out;
}

async function rileggi(db: D1Database, id: string): Promise<Passaggio | null> {
  const p = await db.prepare('SELECT id, chiave, etichetta, stato, fatto_il, allegato_id, ordine, aggiunto, medico_id, modalita, nota, chiesto_il FROM passaggi WHERE id = ?')
    .bind(id).first<Omit<Passaggio, 'aggiunto'> & { aggiunto: number }>();
  return p ? { ...p, aggiunto: Boolean(p.aggiunto) } : null;
}

/* ---------------------------------------------------------------- rotte */

/** Fare, saltare, riaprire un passaggio; collegarlo a un documento (della stessa persona). */
passaggi.patch('/passaggi/:id', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'passaggi', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = ModificaPassaggio.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const m = d.data;
  if (m.fatto_il && m.fatto_il > oggiRoma()) return c.json({ errore: "Un passo fatto ha una data di oggi o passata" }, 400);
  if (m.stato !== undefined) {
    /* «fatto» è lo stato dell'impegno: si cambia segnandolo fatto (o rimettendolo da fare), non spuntando il passaggio */
    const p = await c.env.DB.prepare('SELECT chiave FROM passaggi WHERE id = ?').bind(id).first<{ chiave: string }>();
    if (p?.chiave === 'prenotazione' && m.stato === 'da_fare') {
      const s = await c.env.DB.prepare('SELECT s.data FROM scadenze s JOIN passaggi p ON p.scadenza_id = s.id WHERE p.id = ?').bind(id).first<{ data: string | null }>();
      if (s?.data) return c.json({ errore: "C'è un giorno fissato: se l'appuntamento è saltato, usa «l'appuntamento è saltato»" }, 400);
    }
    if (p?.chiave === 'fatto') return c.json({ errore: "Per dire che è stato fatto (o no) usa «segna fatto» o «non è stato fatto»" }, 400);
  }
  if (m.chiesto_il) {
    if (m.chiesto_il > oggiRoma()) return c.json({ errore: 'La ricetta chiesta ha una data di oggi o passata' }, 400);
    const p = await c.env.DB.prepare('SELECT chiave FROM passaggi WHERE id = ?').bind(id).first<{ chiave: string }>();
    if (p?.chiave !== 'impegnativa') return c.json({ errore: 'Solo una ricetta si chiede' }, 400);
    if (m.fatto_il && m.fatto_il < m.chiesto_il) return c.json({ errore: 'La ricetta non può essere arrivata prima di essere stata chiesta' }, 400);
  }
  if (m.allegato_id && !(await dellaPersona(c.env.DB, 'allegati', m.allegato_id, acc.personaId))) return c.json({ errore: 'Documento non valido' }, 400);
  if (m.medico_id && !(await dellaPersona(c.env.DB, 'medici', m.medico_id, acc.personaId))) return c.json({ errore: 'Medico non valido' }, 400);
  const set: string[] = [], val: (string | null)[] = [];
  if (m.stato !== undefined) {
    set.push('stato = ?', 'fatto_il = ?', 'automatico = 0'); // deciso a mano: non torna indietro da solo
    val.push(m.stato, m.stato === 'fatto' ? m.fatto_il ?? oggi() : null);
  } else if (m.fatto_il !== undefined) { set.push("fatto_il = CASE WHEN stato = 'fatto' THEN ? ELSE NULL END", 'automatico = 0'); val.push(m.fatto_il); }
  if (m.etichetta !== undefined) { set.push('etichetta = ?'); val.push(m.etichetta); }
  if (m.allegato_id !== undefined) { set.push('allegato_id = ?'); val.push(m.allegato_id); }
  if (m.medico_id !== undefined) { set.push('medico_id = ?'); val.push(m.medico_id); }
  if (m.modalita !== undefined) { set.push('modalita = ?'); val.push(m.modalita); }
  if (m.nota !== undefined) { set.push('nota = ?'); val.push(m.nota); }
  if (m.chiesto_il !== undefined) { set.push('chiesto_il = ?'); val.push(m.chiesto_il); }
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE passaggi SET ${set.join(', ')} WHERE id = ?`).bind(...val, id),
      voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'passaggi/' + id }),
    ]);
  } catch (e) {
    if (e instanceof Error && /constraint failed/i.test(e.message)) return c.json({ errore: 'Un passaggio scritto a mano ha bisogno di un nome' }, 400);
    throw e;
  }
  return c.json(await rileggi(c.env.DB, id));
});

/** Aggiungere un passaggio a un impegno, dopo un altro o in fondo. */
passaggi.post('/agenda/:id/passaggi', limiteJson, async (c) => {
  const sid = c.req.param('id');
  const acc = await accessoRiga(c, 'scadenze', sid, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuovoPassaggio.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const p = d.data;
  if (p.medico_id && !(await dellaPersona(c.env.DB, 'medici', p.medico_id, acc.personaId))) return c.json({ errore: 'Medico non valido' }, 400);
  const tutti = (await c.env.DB.prepare('SELECT id, ordine, chiave FROM passaggi WHERE scadenza_id = ? ORDER BY ordine').bind(sid).all<{ id: string; ordine: number; chiave: string }>()).results;
  if (p.chiave !== 'altro' && tutti.some((x) => x.chiave === p.chiave)) return c.json({ errore: "Questo passaggio c'è già" }, 409);
  let ordine = (tutti.at(-1)?.ordine ?? 0) + PASSO;
  if (p.prima) {
    // prima di un passaggio: si rinumera tutto, lasciando il posto al nuovo
    const i = tutti.findIndex((x) => x.id === p.prima);
    if (i < 0) return c.json({ errore: 'Passaggio di riferimento non valido' }, 400);
    await c.env.DB.batch(tutti.map((x, j) => c.env.DB.prepare('UPDATE passaggi SET ordine = ? WHERE id = ?').bind((j + (j >= i ? 2 : 1)) * PASSO, x.id)));
    ordine = (i + 1) * PASSO;
  } else if (p.dopo) {
    const i = tutti.findIndex((x) => x.id === p.dopo);
    if (i < 0) return c.json({ errore: 'Passaggio di riferimento non valido' }, 400);
    const dopo = tutti[i]!.ordine, prossimo = tutti[i + 1]?.ordine ?? dopo + 2 * PASSO;
    // si fa spazio se fra i due non c'è un intero libero
    if (prossimo - dopo < 2) {
      const ist = tutti.slice(i + 1).map((x, j) => c.env.DB.prepare('UPDATE passaggi SET ordine = ? WHERE id = ?').bind(dopo + (j + 2) * PASSO, x.id));
      if (ist.length) await c.env.DB.batch(ist);
      ordine = dopo + PASSO;
    } else ordine = Math.floor((dopo + prossimo) / 2);
  }
  const id = nuovoId('pas');
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO passaggi (id, persona_id, scadenza_id, ordine, chiave, etichetta, aggiunto, medico_id, modalita, nota) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)')
      .bind(id, acc.personaId, sid, ordine, p.chiave, p.etichetta.trim(), p.medico_id, p.modalita, p.nota),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: 'passaggi/' + id }),
  ]);
  return c.json(await rileggi(c.env.DB, id), 201);
});

/** Si toglie solo cio' che si è aggiunto; i passaggi del modello si saltano (restano visibili, barrati). */
passaggi.delete('/passaggi/:id', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'passaggi', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const r = await c.env.DB.prepare('DELETE FROM passaggi WHERE id = ? AND aggiunto = 1').bind(id).run();
  if (!r.meta.changes) return c.json({ errore: 'I passaggi del modello non si tolgono: si saltano' }, 400);
  await c.env.DB.batch([voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'eliminazione', risorsa: 'passaggi/' + id })]);
  return c.json({ eliminato: true });
});

/**
 * Un impegno che torna da fare (riaperto, scollegato, o la sua visita tolta): i passi «fatto» e
 * «referto» tornano da fare; ricetta, prenotazione e ticket chiusi in automatico insieme al «fatto»
 * tornano da fare; il giorno del fatto si toglie. Il giorno prenotato («data») resta com'era: il
 * «fatto» non lo cambia mai. Va eseguito PRIMA di azzerare evento_id. `dove` sceglie gli impegni:
 * 'id = ?' oppure 'evento_id = ?'.
 */
export function annullaFatto(db: D1Database, dove: 'id = ?' | 'evento_id = ?', val: string): D1PreparedStatement[] {
  const impegni = `SELECT id FROM scadenze WHERE ${dove}`;
  return [
    db.prepare(`UPDATE scadenze SET fatto_il = NULL WHERE id IN (${impegni})`).bind(val),
    db.prepare(`UPDATE passaggi SET stato = 'da_fare', fatto_il = NULL, automatico = 0 WHERE automatico = 1 AND scadenza_id IN (${impegni})`).bind(val),
    db.prepare(`UPDATE passaggi SET stato = 'da_fare', fatto_il = NULL, allegato_id = NULL WHERE chiave IN ('fatto', 'referto') AND scadenza_id IN (${impegni})`).bind(val),
  ];
}
