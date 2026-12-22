/*
 * Medicine: terapie, fasi di dosaggio, dosi prese.
 *
 * Regola 5: si registra cio' che ha prescritto il medico e cio' che è stato
 * preso. Nessun calcolo di dosi, nessun controllo di interazioni, nessun consiglio.
 */
import { Hono, type Context } from 'hono';
import {
  leggiDaCompletare, ModificaFarmaco, ModificaFase, NuovaDose, NuovaFase, ProgrammaDose, NuovoFarmaco, Sospensione,
  type Dose, type Farmaco, type Fase,
} from '@quadro/shared';
import type { z } from 'zod';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { nuovoId } from './cripto';
import type { Capacita } from './permessi';
import { NON_TROVATO, oggiRoma, accessoPersona, accessoRiga, dellaPersona, leggiJson, limiteJson, primoErrore, type Accesso } from './comuni';
import { registra, voceRegistro } from './registro';
import { faseNelCestino, forseAvvisa, nelCestino } from './cestino';
import { terapiaDelleMedicine } from './terapie';

export const farmaci = new Hono<Contesto>();
for (const p of ['/persone/:id/farmaci', '/persone/:id/dosi', '/farmaci/*', '/fasi/*']) farmaci.use(p, richiediUtente);

export const erroreUnico = (e: unknown) => e instanceof Error && /UNIQUE constraint failed|PRIMARY KEY/i.test(e.message);

async function areeValide(db: D1Database, personaId: string, aree: string[]): Promise<boolean> {
  const u = [...new Set(aree)];
  if (!u.length) return true;
  const r = await db.prepare(`SELECT COUNT(*) AS n FROM aree WHERE persona_id = ? AND id IN (${u.map(() => '?').join(',')})`).bind(personaId, ...u).first<{ n: number }>();
  return r?.n === u.length;
}

/* ------------------------------------------------------------ lettura */

type RigaFarmaco = {
  id: string; nome: string; principio: string; perche: string; dose: string; freq: string; orari_json: string; sett: string;
  nota: string; dal: string; fine: string; trattamento: string; unita: string; font_id: string | null;
  conteggio_q: number | null; conteggio_data: string | null; problema_id: string | null; problema_da_chiedere: number; sospeso_data: string | null; sospeso_motivo: string;
  modo: Farmaco['modo']; giorni: string; giorno_mese: number | null; ogni: number | null; ciclo_si: number | null; ciclo_no: number | null; dopo_id: string | null; dopo_giorni: number;
  bisogno_se: string; bisogno_max: number | null; bisogno_per: Farmaco['bisogno_per']; bisogno_ore: number | null; quantita: string; da_completare: string; deciso_da: string | null;
};
type RigaFase = { id: string; farmaco_id: string; dal: string; dose: string; freq: string; nota: string; font_id: string | null; sospesa: number; causa: string; come: string; deciso_da: string | null };

export async function caricaFarmaci(db: D1Database, personaId: string, soloId?: string): Promise<Farmaco[]> {
  const legate = await terapiaDelleMedicine(db, personaId);
  const f = soloId ? ' AND f.id = ?' : '';
  const v = soloId ? [personaId, soloId] : [personaId];
  const [base, aree, fasi] = await db.batch([
    db.prepare(`SELECT f.* FROM farmaci f WHERE f.persona_id = ?${f} ORDER BY f.sospeso_data IS NOT NULL, f.nome`).bind(...v),
    db.prepare(`SELECT x.farmaco_id AS id, x.area_id AS v FROM farmaci_aree x JOIN farmaci f ON f.id = x.farmaco_id WHERE f.persona_id = ?${f} ORDER BY x.ordine`).bind(...v),
    db.prepare(`SELECT x.* FROM farmaci_fasi x JOIN farmaci f ON f.id = x.farmaco_id WHERE f.persona_id = ?${f} ORDER BY x.dal`).bind(...v),
  ]);
  const areeDi = new Map<string, string[]>();
  for (const r of (aree?.results ?? []) as { id: string; v: string }[]) areeDi.set(r.id, [...(areeDi.get(r.id) ?? []), r.v]);
  const fasiDi = new Map<string, Fase[]>();
  for (const r of (fasi?.results ?? []) as RigaFase[]) {
    fasiDi.set(r.farmaco_id, [...(fasiDi.get(r.farmaco_id) ?? []), {
      id: r.id, dal: r.dal, dose: r.dose, freq: r.freq, nota: r.nota, origine_id: r.font_id, sospesa: Boolean(r.sospesa), causa: r.causa, deciso_da: r.deciso_da,
      come: r.come ? ({ quantita: {}, ...JSON.parse(r.come) } as Fase['come']) : null,
    }]);
  }
  return ((base?.results ?? []) as RigaFarmaco[]).map((r) => ({
    id: r.id, nome: r.nome, principio: r.principio, perche: r.perche, dose: r.dose, freq: r.freq,
    orari: JSON.parse(r.orari_json) as string[], sett: r.sett, nota: r.nota, dal: r.dal, fine: r.fine,
    trattamento: r.trattamento, unita: r.unita, aree: areeDi.get(r.id) ?? [], origine_id: r.font_id,
    scorta_quantita: r.conteggio_q, scorta_data: r.conteggio_data ?? '',
    condizione_id: r.problema_id, condizione_da_chiedere: Boolean(r.problema_da_chiedere),
    sospeso: r.sospeso_data ? { data: r.sospeso_data, motivo: r.sospeso_motivo } : null,
    fasi: fasiDi.get(r.id) ?? [],
    modo: r.modo, giorni: r.giorni ? r.giorni.split(',') : [], giorno_mese: r.giorno_mese, ogni: r.ogni, ciclo_si: r.ciclo_si, ciclo_no: r.ciclo_no,
    dopo_id: r.dopo_id, dopo_giorni: r.dopo_giorni, bisogno_se: r.bisogno_se, bisogno_max: r.bisogno_max, bisogno_per: r.bisogno_per, bisogno_ore: r.bisogno_ore,
    quantita: JSON.parse(r.quantita || '{}') as Record<string, number>,
    da_completare: leggiDaCompletare(r.da_completare), deciso_da: r.deciso_da, terapia: legate.get(r.id) ?? null,
  }));
}

farmaci.get('/persone/:id/farmaci', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const lista = await caricaFarmaci(c.env.DB, acc.personaId);
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: `persone/${acc.personaId}/farmaci`, dettaglio: { righe: lista.length } });
  return c.json(lista);
});

/* ---------------------------------------------------------- scrittura */

/** La condizione di una cura: della STESSA persona, e mai insieme a «non lo so». */
async function verificaPerCondizione(db: D1Database, personaId: string, m: { condizione_id?: string | null | undefined; condizione_da_chiedere?: boolean | undefined }): Promise<string | null> {
  if (m.condizione_id && m.condizione_da_chiedere) return 'O una condizione o «non lo so»: non tutte e due';
  if (m.condizione_id && !(await dellaPersona(db, 'problemi', m.condizione_id, personaId))) return 'Condizione non valida';
  return null;
}

/** Campi API -> colonne. Elenco chiuso: nessun nome di colonna arriva dalla richiesta. */
const COLONNE = {
  nome: 'nome', principio: 'principio', perche: 'perche', dose: 'dose', freq: 'freq', sett: 'sett', nota: 'nota',
  dal: 'dal', fine: 'fine', trattamento: 'trattamento', unita: 'unita', origine_id: 'font_id',
  scorta_quantita: 'conteggio_q', scorta_data: 'conteggio_data',
  condizione_id: 'problema_id', condizione_da_chiedere: 'problema_da_chiedere',
  modo: 'modo', giorni: 'giorni', giorno_mese: 'giorno_mese', ogni: 'ogni', ciclo_si: 'ciclo_si', ciclo_no: 'ciclo_no', dopo_id: 'dopo_id', dopo_giorni: 'dopo_giorni',
  bisogno_se: 'bisogno_se', bisogno_max: 'bisogno_max', bisogno_per: 'bisogno_per', bisogno_ore: 'bisogno_ore', quantita: 'quantita',
  da_completare: 'da_completare', deciso_da: 'deciso_da',
} as const;

/** Le regole di come si prende rifiutate dal database (0027): un messaggio comprensibile. */
export const erroreModo = (e: unknown) => e instanceof Error && /CHECK constraint failed/i.test(e.message);
export const ERRORE_MODO = { errore: 'Manca qualcosa su come si prende: i giorni, il giorno del mese, ogni quanti giorni, i giorni del ciclo, o il giorno per «una volta sola»' };

/** «Il giorno dopo un'altra medicina»: della STESSA persona, e non se stessa. */
async function verificaDopo(db: D1Database, personaId: string, dopo: string | null | undefined, id?: string): Promise<string | null> {
  if (!dopo) return null;
  if (dopo === id) return 'Una medicina non può venire il giorno dopo se stessa';
  return (await dellaPersona(db, 'farmaci', dopo, personaId)) ? null : 'L\'altra medicina non è valida';
}

function valoreColonna(k: keyof typeof COLONNE, v: unknown): unknown {
  if (k === 'scorta_data') return v === '' ? null : v;
  if (k === 'condizione_da_chiedere') return v ? 1 : 0;
  if (k === 'giorni') return (v as string[]).join(',');
  if (k === 'da_completare') return (v as string[]).join(' ');
  if (k === 'quantita') return JSON.stringify(v ?? {});
  return v ?? null;
}

function righeAree(db: D1Database, farmacoId: string, personaId: string, aree: string[]): D1PreparedStatement[] {
  return [
    db.prepare('DELETE FROM farmaci_aree WHERE farmaco_id = ?').bind(farmacoId),
    ...[...new Set(aree)].map((a, i) => db.prepare('INSERT INTO farmaci_aree (farmaco_id, persona_id, area_id, ordine) VALUES (?, ?, ?, ?)').bind(farmacoId, personaId, a, i)),
  ];
}

/** Chi l'ha deciso, con più medici in visita: un medico della STESSA persona. */
const decisoValido = async (db: D1Database, personaId: string, medico: string | null | undefined) => !medico || dellaPersona(db, 'medici', medico, personaId);

/** Le istruzioni che creano una medicina: le usano la rotta semplice e il racconto di una visita (visite.ts). */
export function inserisciFarmaco(db: D1Database, personaId: string, id: string, f: z.output<typeof NuovoFarmaco>): D1PreparedStatement[] {
  return [
    db.prepare(
      `INSERT INTO farmaci (id, persona_id, nome, principio, perche, dose, freq, orari_json, sett, nota, dal, fine, trattamento, unita, font_id, conteggio_q, conteggio_data, problema_id, problema_da_chiedere,
         giorni, giorno_mese, ogni, ciclo_si, ciclo_no, dopo_id, dopo_giorni, bisogno_se, bisogno_max, bisogno_per, bisogno_ore, modo, quantita, da_completare, deciso_da)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, personaId, f.nome, f.principio, f.perche, f.dose, f.freq, JSON.stringify(f.orari), f.sett, f.nota, f.dal, f.fine,
      f.trattamento, f.unita, f.origine_id, f.scorta_quantita, f.scorta_data || null, f.condizione_id, f.condizione_da_chiedere ? 1 : 0,
      f.giorni.join(','), f.giorno_mese, f.ogni, f.ciclo_si, f.ciclo_no, f.dopo_id, f.dopo_giorni, f.bisogno_se, f.bisogno_max, f.bisogno_per, f.bisogno_ore, f.modo, JSON.stringify(f.quantita),
      f.da_completare.join(' '), f.deciso_da),
    ...righeAree(db, id, personaId, f.aree),
  ];
}
export function inserisciFase(db: D1Database, farmacoId: string, id: string, f: z.output<typeof NuovaFase>): D1PreparedStatement {
  return db.prepare('INSERT INTO farmaci_fasi (id, farmaco_id, dal, dose, freq, nota, font_id, sospesa, causa, come, deciso_da) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, farmacoId, f.dal, f.dose, f.freq, f.nota, f.origine_id, f.sospesa ? 1 : 0, f.causa, f.come ? JSON.stringify(f.come) : '', f.deciso_da);
}

farmaci.post('/persone/:id/farmaci', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuovoFarmaco.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const f = d.data;
  if (!(await areeValide(c.env.DB, acc.personaId, f.aree))) return c.json({ errore: 'Area non valida' }, 400);
  if (f.origine_id && !(await dellaPersona(c.env.DB, 'eventi', f.origine_id, acc.personaId))) return c.json({ errore: 'Visita di prescrizione non valida' }, 400);
  const errC = await verificaPerCondizione(c.env.DB, acc.personaId, f);
  if (errC) return c.json({ errore: errC }, 400);
  const errD = await verificaDopo(c.env.DB, acc.personaId, f.dopo_id);
  if (errD) return c.json({ errore: errD }, 400);
  if (!(await decisoValido(c.env.DB, acc.personaId, f.deciso_da))) return c.json({ errore: 'Medico non valido' }, 400);
  const id = nuovoId('fa');
  try {
    await c.env.DB.batch([
      ...inserisciFarmaco(c.env.DB, acc.personaId, id, f),
      voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: 'farmaci/' + id }),
    ]);
  } catch (e) { if (erroreModo(e)) return c.json(ERRORE_MODO, 400); throw e; }
  const [creato] = await caricaFarmaci(c.env.DB, acc.personaId, id);
  return c.json(creato, 201);
});

farmaci.patch('/farmaci/:id', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'farmaci', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = ModificaFarmaco.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const m = d.data;
  if (m.aree && !(await areeValide(c.env.DB, acc.personaId, m.aree))) return c.json({ errore: 'Area non valida' }, 400);
  if (m.origine_id && !(await dellaPersona(c.env.DB, 'eventi', m.origine_id, acc.personaId))) return c.json({ errore: 'Visita di prescrizione non valida' }, 400);
  const errC = await verificaPerCondizione(c.env.DB, acc.personaId, m);
  if (errC) return c.json({ errore: errC }, 400);
  const errD = await verificaDopo(c.env.DB, acc.personaId, m.dopo_id, id);
  if (errD) return c.json({ errore: errD }, 400);
  if (!(await decisoValido(c.env.DB, acc.personaId, m.deciso_da))) return c.json({ errore: 'Medico non valido' }, 400);
  // scegliere la condizione chiude la domanda; «non lo so» toglie la scelta
  if (m.condizione_id && m.condizione_da_chiedere === undefined) m.condizione_da_chiedere = false;
  if (m.condizione_da_chiedere && m.condizione_id === undefined) m.condizione_id = null;
  const campi = (Object.keys(COLONNE) as (keyof typeof COLONNE)[]).filter((k) => m[k] !== undefined);
  const istruzioni: D1PreparedStatement[] = [];
  if (campi.length || m.orari) {
    const set = [...campi.map((k) => `${COLONNE[k]} = ?`), ...(m.orari ? ['orari_json = ?'] : [])];
    const val = [...campi.map((k) => valoreColonna(k, m[k])), ...(m.orari ? [JSON.stringify(m.orari)] : [])];
    istruzioni.push(c.env.DB.prepare(`UPDATE farmaci SET ${set.join(', ')} WHERE id = ?`).bind(...val, id));
  }
  if (m.aree) istruzioni.push(...righeAree(c.env.DB, id, acc.personaId, m.aree));
  istruzioni.push(voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'farmaci/' + id }));
  try { await c.env.DB.batch(istruzioni); } catch (e) { if (erroreModo(e)) return c.json(ERRORE_MODO, 400); throw e; }
  const [agg] = await caricaFarmaci(c.env.DB, acc.personaId, id);
  return c.json(agg);
});

/** Chiusura definitiva della terapia; «riprendi» la annulla. Le pause temporanee sono fasi. */
farmaci.post('/farmaci/:id/sospendi', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'farmaci', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = Sospensione.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE farmaci SET sospeso_data = ?, sospeso_motivo = ? WHERE id = ?').bind(d.data.data, d.data.motivo, id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'farmaci/' + id, dettaglio: { sospeso: true } }),
  ]);
  const [agg] = await caricaFarmaci(c.env.DB, acc.personaId, id);
  return c.json(agg);
});

farmaci.post('/farmaci/:id/riprendi', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'farmaci', id, 'scrivere');
  if (acc instanceof Response) return acc;
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE farmaci SET sospeso_data = NULL, sospeso_motivo = '' WHERE id = ?").bind(id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'farmaci/' + id, dettaglio: { ripreso: true } }),
  ]);
  const [agg] = await caricaFarmaci(c.env.DB, acc.personaId, id);
  return c.json(agg);
});

/** Eliminare una medicina elimina anche fasi e dosi registrate (vincoli a cascata). */
farmaci.delete('/farmaci/:id', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'farmaci', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const f = await c.env.DB.prepare('SELECT nome FROM farmaci WHERE id = ?').bind(id).first<{ nome: string }>();
  const ces = await nelCestino(c, { personaId: acc.personaId, tabella: 'farmaci', id, titolo: f?.nome ?? '' });
  await c.env.DB.batch([
    ces.istruzione,
    c.env.DB.prepare('DELETE FROM farmaci WHERE id = ?').bind(id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'eliminazione', risorsa: 'farmaci/' + id, dettaglio: { cestino: ces.id } }),
  ]);
  await forseAvvisa(c, acc.personaId, acc.spazioId);
  return c.json({ eliminato: true, cestino: ces.id });
});

/* --------------------------------------------------------------- fasi */

export const DOPPIA_FASE = { errore: 'Esiste già una fase con questa data: modifica quella invece di aggiungerne un\'altra' };

async function accessoFase(c: Context<Contesto>, faseId: string, serve: Capacita): Promise<Accesso & ({ farmacoId?: string })> {
  const r = await c.env.DB.prepare('SELECT f.persona_id, f.id AS farmaco_id FROM farmaci_fasi x JOIN farmaci f ON f.id = x.farmaco_id WHERE x.id = ?')
    .bind(faseId).first<{ persona_id: string; farmaco_id: string }>();
  if (!r) return c.json(NON_TROVATO, 404);
  const acc = await accessoPersona(c, r.persona_id, serve);
  return acc instanceof Response ? acc : { ...acc, farmacoId: r.farmaco_id };
}

farmaci.post('/farmaci/:id/fasi', limiteJson, async (c) => {
  const farmacoId = c.req.param('id');
  const acc = await accessoRiga(c, 'farmaci', farmacoId, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuovaFase.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const f = d.data;
  if (f.origine_id && !(await dellaPersona(c.env.DB, 'eventi', f.origine_id, acc.personaId))) return c.json({ errore: 'Visita non valida' }, 400);
  if (f.come?.dopo_id && (f.come.dopo_id === farmacoId || !(await dellaPersona(c.env.DB, 'farmaci', f.come.dopo_id, acc.personaId)))) return c.json({ errore: 'Medicina collegata non valida' }, 400);
  if (!(await decisoValido(c.env.DB, acc.personaId, f.deciso_da))) return c.json({ errore: 'Medico non valido' }, 400);
  const id = nuovoId('fs');
  try {
    await c.env.DB.batch([
      inserisciFase(c.env.DB, farmacoId, id, f),
      voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: 'fasi/' + id }),
    ]);
  } catch (e) {
    if (erroreUnico(e)) return c.json(DOPPIA_FASE, 409);
    throw e;
  }
  const [agg] = await caricaFarmaci(c.env.DB, acc.personaId, farmacoId);
  return c.json(agg, 201);
});

/** Programma a scalare: gli scalini tutti insieme (una sola istruzione per il database) e la fine programmata. */
farmaci.post('/farmaci/:id/programma', limiteJson, async (c) => {
  const farmacoId = c.req.param('id');
  const acc = await accessoRiga(c, 'farmaci', farmacoId, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = ProgrammaDose.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const p = d.data;
  if (p.origine_id && !(await dellaPersona(c.env.DB, 'eventi', p.origine_id, acc.personaId))) return c.json({ errore: 'Visita non valida' }, 400);
  try {
    await c.env.DB.batch([
      ...p.passi.map((x) => c.env.DB.prepare('INSERT INTO farmaci_fasi (id, farmaco_id, dal, dose, freq, nota, font_id, sospesa, causa) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)')
        .bind(nuovoId('fs'), farmacoId, x.dal, x.dose, x.freq, x.nota, p.origine_id, 'programma a scalare')),
      ...(p.fine ? [c.env.DB.prepare('UPDATE farmaci SET fine = ? WHERE id = ?').bind(p.fine, farmacoId)] : []),
      voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'farmaci/' + farmacoId, dettaglio: { programma: p.passi.length } }),
    ]);
  } catch (e) {
    if (erroreUnico(e)) return c.json(DOPPIA_FASE, 409);
    if (erroreModo(e)) return c.json(ERRORE_MODO, 400);
    throw e;
  }
  const [agg] = await caricaFarmaci(c.env.DB, acc.personaId, farmacoId);
  return c.json(agg, 201);
});

const COLONNE_FASE = { dal: 'dal', dose: 'dose', freq: 'freq', nota: 'nota', origine_id: 'font_id', sospesa: 'sospesa', causa: 'causa', come: 'come', deciso_da: 'deciso_da' } as const;

farmaci.patch('/fasi/:id', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoFase(c, id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = ModificaFase.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const m = d.data;
  if (m.origine_id && !(await dellaPersona(c.env.DB, 'eventi', m.origine_id, acc.personaId))) return c.json({ errore: 'Visita non valida' }, 400);
  if (m.come?.dopo_id && (m.come.dopo_id === acc.farmacoId || !(await dellaPersona(c.env.DB, 'farmaci', m.come.dopo_id, acc.personaId)))) return c.json({ errore: 'Medicina collegata non valida' }, 400);
  if (!(await decisoValido(c.env.DB, acc.personaId, m.deciso_da))) return c.json({ errore: 'Medico non valido' }, 400);
  const campi = (Object.keys(COLONNE_FASE) as (keyof typeof COLONNE_FASE)[]).filter((k) => m[k] !== undefined);
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE farmaci_fasi SET ${campi.map((k) => `${COLONNE_FASE[k]} = ?`).join(', ')} WHERE id = ?`)
        .bind(...campi.map((k) => (k === 'sospesa' ? (m.sospesa ? 1 : 0) : k === 'come' ? (m.come ? JSON.stringify(m.come) : '') : (m[k] ?? null))), id),
      voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'fasi/' + id }),
    ]);
  } catch (e) {
    if (erroreUnico(e)) return c.json(DOPPIA_FASE, 409);
    throw e;
  }
  const [agg] = await caricaFarmaci(c.env.DB, acc.personaId, acc.farmacoId!);
  return c.json(agg);
});

farmaci.delete('/fasi/:id', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoFase(c, id, 'scrivere');
  if (acc instanceof Response) return acc;
  const ces = await faseNelCestino(c, acc.personaId, id);
  await c.env.DB.batch([
    ces.istruzione,
    c.env.DB.prepare('DELETE FROM farmaci_fasi WHERE id = ?').bind(id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'eliminazione', risorsa: 'fasi/' + id, dettaglio: { cestino: ces.id } }),
  ]);
  await forseAvvisa(c, acc.personaId, acc.spazioId);
  return c.json({ eliminato: true, cestino: ces.id });
});

/* --------------------------------------------------------------- dosi */

/** Si registra una dose presa. Non nel futuro (con un giorno di margine per i fusi orari). */
farmaci.post('/farmaci/:id/dosi', limiteJson, async (c) => {
  const farmacoId = c.req.param('id');
  const acc = await accessoRiga(c, 'farmaci', farmacoId, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuovaDose.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const domani = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  if (d.data.giorno > domani) return c.json({ errore: 'Non si registra una dose nel futuro' }, 400);
  const quando = new Date().toISOString();
  try {
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO dosi_prese (farmaco_id, giorno, slot, ts, chi) VALUES (?, ?, ?, ?, ?)')
        .bind(farmacoId, d.data.giorno, d.data.slot, quando, c.get('utente').id),
      voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: `farmaci/${farmacoId}/dosi` }),
    ]);
  } catch (e) {
    if (erroreUnico(e)) return c.json({ errore: 'Dose già registrata' }, 409);
    throw e;
  }
  const dose: Dose = { farmaco_id: farmacoId, giorno: d.data.giorno, slot: d.data.slot, quando, chi: c.get('utente').id };
  return c.json(dose, 201);
});

/** Annulla una dose registrata per errore. */
farmaci.delete('/farmaci/:id/dosi/:giorno/:slot', async (c) => {
  const farmacoId = c.req.param('id');
  const acc = await accessoRiga(c, 'farmaci', farmacoId, 'scrivere');
  if (acc instanceof Response) return acc;
  const r = await c.env.DB.prepare('DELETE FROM dosi_prese WHERE farmaco_id = ? AND giorno = ? AND slot = ?')
    .bind(farmacoId, c.req.param('giorno'), c.req.param('slot')).run();
  if (r.meta.changes !== 1) return c.json(NON_TROVATO, 404);
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'eliminazione', risorsa: `farmaci/${farmacoId}/dosi` });
  return c.json({ eliminato: true });
});

/** Dosi prese da una persona in un intervallo (?dal=&al=, predefinito: ultimi 7 giorni). */
farmaci.get('/persone/:id/dosi', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const giorno = /^\d{4}-\d{2}-\d{2}$/;
  // il giorno di Roma, non quello UTC: dopo mezzanotte le dosi di oggi devono già comparire
  const al = c.req.query('al') ?? oggiRoma();
  const dal = c.req.query('dal') ?? new Date(Date.parse(al) - 6 * 86_400_000).toISOString().slice(0, 10);
  if (!giorno.test(dal) || !giorno.test(al)) return c.json({ errore: 'Date nel formato AAAA-MM-GG' }, 400);
  const r = await c.env.DB.prepare(
    `SELECT d.farmaco_id, d.giorno, d.slot, d.ts AS quando, d.chi FROM dosi_prese d JOIN farmaci f ON f.id = d.farmaco_id
     WHERE f.persona_id = ? AND d.giorno BETWEEN ? AND ? ORDER BY d.giorno, d.slot`,
  ).bind(acc.personaId, dal, al).all<Dose>();
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: `persone/${acc.personaId}/dosi`, dettaglio: { righe: r.results.length } });
  return c.json(r.results);
});
