/*
 * Le «schede» della persona: condizioni, medici, presidi. Tre elenchi semplici
 * con le stesse regole delle altre rotte cliniche: permessi per ruolo, letture
 * registrate, riferimenti solo verso dati della stessa persona, risposta riletta
 * dal database.
 *
 * Regola 5: lo stato di una condizione lo sceglie l'utente; il prodotto non lo
 * deduce mai da valori o farmaci.
 */
import { Hono, type Context } from 'hono';
import {
  CondizioneTornata, ModificaCondizione, ModificaMedico, ModificaPresidio, NuovaCondizione, NuovoMedico, NuovoPresidio,
  STATI_CONDIZIONE, type Condizione, type Medico, type Presidio,
} from '@quadro/shared';
import type { z } from 'zod';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { nuovoId } from './cripto';
import { accessoPersona, accessoRiga, dellaPersona, leggiJson, limiteJson, oggiRoma, primoErrore, type Accesso } from './comuni';
import { registra, voceRegistro } from './registro';
import { svuotaTestoBase } from './medicobase';
import { forseAvvisa, nelCestino } from './cestino';

export const schede = new Hono<Contesto>();
for (const p of ['/persone/:id/condizioni', '/condizioni/*', '/persone/:id/medici', '/medici/*', '/persone/:id/presidi', '/presidi/*']) {
  schede.use(p, richiediUtente);
}

const areaDellaPersona = async (db: D1Database, personaId: string, area: string) =>
  Boolean(await db.prepare('SELECT 1 AS si FROM aree WHERE persona_id = ? AND id = ?').bind(personaId, area).first());

/** UPDATE con un elenco CHIUSO di colonne: i nomi non arrivano mai dalla richiesta. */
function aggiorna(db: D1Database, tabella: 'problemi' | 'medici' | 'presidi', id: string, colonne: Record<string, string>, m: Record<string, unknown>) {
  const campi = Object.keys(colonne).filter((k) => m[k] !== undefined);
  if (!campi.length) return [];
  return [db.prepare(`UPDATE ${tabella} SET ${campi.map((k) => `${colonne[k]} = ?`).join(', ')} WHERE id = ?`).bind(...campi.map((k) => m[k] ?? null), id)];
}

const voce = (c: Context<Contesto>, acc: Exclude<Accesso, Response>, azione: 'creazione' | 'modifica' | 'eliminazione', risorsa: string, dettaglio?: Record<string, string | number | boolean>) =>
  voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione, risorsa, ...(dettaglio ? { dettaglio } : {}) });

async function leggiLista(c: Context<Contesto>, acc: Exclude<Accesso, Response>, cosa: string, righe: number) {
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: `persone/${acc.personaId}/${cosa}`, dettaglio: { righe } });
}

/* ============================================================ condizioni */

export async function caricaCondizioni(db: D1Database, personaId: string, opz: { soloId?: string; stato?: string } = {}): Promise<Condizione[]> {
  const cond = ['persona_id = ?'];
  const val = [personaId];
  if (opz.soloId) { cond.push('id = ?'); val.push(opz.soloId); }
  if (opz.stato) { cond.push('stato = ?'); val.push(opz.stato); }
  // in corso prima, risolte in fondo; dentro ogni stato dalla più recente
  const [base, ref, sca, vol] = await db.batch([
    db.prepare(
      `SELECT id, nome, area_id AS area, disciplina, dal, stato, tipo_esito, note, font_id AS origine_id, analita_id, certezza, deciso_da, risolta_il, chiedi_dal FROM problemi
       WHERE ${cond.join(' AND ')}
       ORDER BY CASE stato WHEN 'attivo' THEN 0 WHEN 'cronico' THEN 1 WHEN 'esito' THEN 2 ELSE 3 END, dal DESC, nome, id`,
    ).bind(...val),
    // i referti collegati, dal più recente
    db.prepare(`SELECT x.problema_id AS k, x.evento_id AS v FROM problemi_eventi x JOIN eventi e ON e.id = x.evento_id
      WHERE x.persona_id = ? ORDER BY e.data DESC, e.id`).bind(personaId),
    db.prepare('SELECT problema_id AS k, COALESCE(farmaco_id, evento_id) AS v FROM problemi_scartati WHERE persona_id = ? ORDER BY v').bind(personaId),
    // le volte prima (0029), dalla più recente
    db.prepare('SELECT problema_id, dal, al FROM problemi_volte WHERE persona_id = ? ORDER BY al DESC, id').bind(personaId),
  ]);
  const volte = new Map<string, { dal: string; al: string }[]>();
  for (const x of (vol?.results ?? []) as { problema_id: string; dal: string; al: string }[]) volte.set(x.problema_id, [...(volte.get(x.problema_id) ?? []), { dal: x.dal, al: x.al }]);
  const per = (r: D1Result | undefined) => {
    const m = new Map<string, string[]>();
    for (const x of (r?.results ?? []) as { k: string; v: string }[]) m.set(x.k, [...(m.get(x.k) ?? []), x.v]);
    return m;
  };
  const referti = per(ref), scartati = per(sca);
  return ((base?.results ?? []) as Omit<Condizione, 'referti' | 'scartati' | 'volte'>[]).map((p) => ({ ...p, referti: referti.get(p.id) ?? [], scartati: scartati.get(p.id) ?? [], volte: volte.get(p.id) ?? [] }));
}

/** Il giorno in cui è passata: non nel futuro, non prima che cominciasse. */
const passataMale = (dal: string, il: string) => (il > oggiRoma() ? 'Non può essere passata nel futuro' : dal && il < dal ? 'È passata prima di cominciare: controlla i due giorni' : '');

async function verificaCondizione(db: D1Database, personaId: string, m: { area?: string | undefined; origine_id?: string | null | undefined; analita_id?: string | null | undefined; deciso_da?: string | null | undefined }): Promise<string | null> {
  if (m.area !== undefined && !(await areaDellaPersona(db, personaId, m.area))) return 'Area non valida';
  if (m.origine_id && !(await dellaPersona(db, 'eventi', m.origine_id, personaId))) return 'Referto di origine non valido';
  if (m.analita_id && !(await dellaPersona(db, 'analiti', m.analita_id, personaId))) return 'Parametro non valido';
  if (m.deciso_da && !(await dellaPersona(db, 'medici', m.deciso_da, personaId))) return 'Medico non valido';
  return null;
}

/** ?stato=attivo|cronico|esito|risolto per filtrare; senza, tutte. */
schede.get('/persone/:id/condizioni', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const stato = c.req.query('stato');
  if (stato !== undefined && !(STATI_CONDIZIONE as readonly string[]).includes(stato)) return c.json({ errore: 'Stato non valido' }, 400);
  const lista = await caricaCondizioni(c.env.DB, acc.personaId, stato ? { stato } : {});
  await leggiLista(c, acc, 'condizioni', lista.length);
  return c.json(lista);
});

/** Le istruzioni che creano una diagnosi: le usano la rotta semplice e il racconto di una visita (visite.ts). */
export function inserisciCondizione(db: D1Database, personaId: string, id: string, m: z.output<typeof NuovaCondizione>): D1PreparedStatement[] {
  return [
    db.prepare('INSERT INTO problemi (id, persona_id, nome, area_id, disciplina, dal, stato, tipo_esito, note, font_id, analita_id, certezza, chiedi_dal, risolta_il, deciso_da) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, personaId, m.nome, m.area, m.disciplina, m.dal, m.stato, m.tipo_esito, m.note, m.origine_id, m.analita_id, m.certezza, m.chiedi_dal, m.stato === 'risolto' ? (m.risolta_il === undefined ? oggiRoma() : m.risolta_il) : null, m.deciso_da),
    // la visita in cui è stata indicata è il suo primo referto (0024)
    ...(m.origine_id ? [db.prepare('INSERT INTO problemi_eventi (persona_id, problema_id, evento_id) VALUES (?, ?, ?)').bind(personaId, id, m.origine_id)] : []),
  ];
}
/** «È tornata»: la volta passata resta fra le volte, la diagnosi riapre. Il messaggio d'errore, o le istruzioni. */
export async function istruzioniTornata(db: D1Database, personaId: string, id: string, dal: string): Promise<{ errore: string; stato: 400 | 409 } | D1PreparedStatement[]> {
  const p = await db.prepare('SELECT stato, dal, risolta_il FROM problemi WHERE id = ?').bind(id).first<{ stato: string; dal: string; risolta_il: string | null }>();
  if (p?.stato !== 'risolto') return { errore: 'Può tornare solo una diagnosi risolta', stato: 409 };
  const al = p.risolta_il ?? dal;   // non si sa quando era passata: fino al giorno in cui è tornata
  if (dal < al) return { errore: 'È tornata prima di essere passata: controlla le date', stato: 400 };
  return [
    db.prepare('INSERT INTO problemi_volte (id, problema_id, persona_id, dal, al) VALUES (?, ?, ?, ?, ?)').bind(nuovoId('pv'), id, personaId, p.dal && p.dal <= al ? p.dal : '', al),
    db.prepare("UPDATE problemi SET stato = 'attivo', dal = ?, risolta_il = NULL, chiedi_dal = NULL WHERE id = ?").bind(dal, id),
  ];
}

schede.post('/persone/:id/condizioni', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuovaCondizione.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const m = d.data;
  const err = (m.risolta_il && passataMale(m.dal, m.risolta_il)) || await verificaCondizione(c.env.DB, acc.personaId, m);
  if (err) return c.json({ errore: err }, 400);
  /* «il referto è un documento» (13/12/2026): una diagnosi nuova nasce da una visita, mai da un esame o da un'immagine.
     Solo alla creazione: le diagnosi già nate da un esame restano come sono. */
  if (m.origine_id) {
    const ev = await c.env.DB.prepare('SELECT tipo FROM eventi WHERE id = ?').bind(m.origine_id).first<{ tipo: string }>();
    if (ev && ev.tipo !== 'visita') return c.json({ errore: 'Una diagnosi nasce da una visita, non da un esame: collegala dopo al referto, se serve' }, 400);
  }
  const id = nuovoId('cond');
  await c.env.DB.batch([
    ...inserisciCondizione(c.env.DB, acc.personaId, id, m),
    voce(c, acc, 'creazione', 'condizioni/' + id),
  ]);
  const [creata] = await caricaCondizioni(c.env.DB, acc.personaId, { soloId: id });
  return c.json(creata, 201);
});

const COLONNE_CONDIZIONE = { nome: 'nome', area: 'area_id', disciplina: 'disciplina', dal: 'dal', stato: 'stato', tipo_esito: 'tipo_esito', note: 'note', origine_id: 'font_id', analita_id: 'analita_id', certezza: 'certezza', chiedi_dal: 'chiedi_dal', deciso_da: 'deciso_da' };

schede.patch('/condizioni/:id', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'problemi', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = ModificaCondizione.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  if (d.data.risolta_il) {
    const era = await c.env.DB.prepare('SELECT dal FROM problemi WHERE id = ?').bind(id).first<{ dal: string }>();
    const no = passataMale(d.data.dal ?? era?.dal ?? '', d.data.risolta_il);
    if (no) return c.json({ errore: no }, 400);
  }
  const err = await verificaCondizione(c.env.DB, acc.personaId, d.data);
  if (err) return c.json({ errore: err }, 400);
  await c.env.DB.batch([...aggiorna(c.env.DB, 'problemi', id, COLONNE_CONDIZIONE, d.data),
    /* 0029: risolta → il giorno in cui è passata (se non c'era); di nuovo in corso → niente giorno */
    ...(d.data.risolta_il !== undefined && (d.data.stato === undefined || d.data.stato === 'risolto') ? [c.env.DB.prepare("UPDATE problemi SET risolta_il = ? WHERE id = ? AND stato = 'risolto'").bind(d.data.risolta_il, id)]
      : d.data.stato === 'risolto' ? [c.env.DB.prepare('UPDATE problemi SET risolta_il = COALESCE(risolta_il, ?) WHERE id = ?').bind(oggiRoma(), id)]
      : d.data.stato ? [c.env.DB.prepare('UPDATE problemi SET risolta_il = NULL WHERE id = ?').bind(id)] : []),
    // una nuova visita d'origine entra fra i referti (se non c'era e non era stata scartata), come alla creazione
    ...(d.data.origine_id ? [c.env.DB.prepare(`INSERT INTO problemi_eventi (persona_id, problema_id, evento_id) SELECT ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM problemi_eventi WHERE problema_id = ? AND evento_id = ?)
        AND NOT EXISTS (SELECT 1 FROM problemi_scartati WHERE problema_id = ? AND evento_id = ?)`)
      .bind(acc.personaId, id, d.data.origine_id, id, d.data.origine_id, id, d.data.origine_id)] : []),
    voce(c, acc, 'modifica', 'condizioni/' + id)]);
  const [agg] = await caricaCondizioni(c.env.DB, acc.personaId, { soloId: id });
  return c.json(agg);
});

/**
 * «È tornata» (0029): la volta passata (dal … risolta il) resta fra le volte, la diagnosi riapre da oggi
 * (o dal giorno del passo nuovo). Solo una diagnosi risolta può tornare.
 */
schede.post('/condizioni/:id/tornata', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'problemi', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = CondizioneTornata.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const ist = await istruzioniTornata(c.env.DB, acc.personaId, id, d.data.dal ?? oggiRoma());
  if (!Array.isArray(ist)) return c.json({ errore: ist.errore }, ist.stato);
  await c.env.DB.batch([
    ...ist,
    voce(c, acc, 'modifica', `condizioni/${id}/tornata`),
  ]);
  const [agg] = await caricaCondizioni(c.env.DB, acc.personaId, { soloId: id });
  return c.json(agg);
});

schede.delete('/condizioni/:id', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'problemi', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const pr = await c.env.DB.prepare('SELECT nome FROM problemi WHERE id = ?').bind(id).first<{ nome: string }>();
  const ces = await nelCestino(c, { personaId: acc.personaId, tabella: 'problemi', id, titolo: pr?.nome ?? '' });
  await c.env.DB.batch([ces.istruzione, c.env.DB.prepare('DELETE FROM problemi WHERE id = ?').bind(id), voce(c, acc, 'eliminazione', 'condizioni/' + id)]);
  await forseAvvisa(c, acc.personaId, acc.spazioId);
  return c.json({ eliminato: true, cestino: ces.id });
});

/* ---------------------------------------------- i legami di una condizione (0024)
 * I referti di una condizione li sceglie l'utente (un prelievo può valere per più
 * condizioni). «No» a una proposta si ricorda, così non torna. Tutto della STESSA persona;
 * la risposta è la condizione riletta dal database. */

async function condizioneRiletta(c: Context<Contesto>, acc: Exclude<Accesso, Response>, id: string) {
  const [agg] = await caricaCondizioni(c.env.DB, acc.personaId, { soloId: id });
  return c.json(agg);
}

schede.put('/condizioni/:id/referti/:evento', async (c) => {
  const id = c.req.param('id'), ev = c.req.param('evento');
  const acc = await accessoRiga(c, 'problemi', id, 'scrivere');
  if (acc instanceof Response) return acc;
  if (!(await dellaPersona(c.env.DB, 'eventi', ev, acc.personaId))) return c.json({ errore: 'Referto non valido' }, 400);
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO problemi_eventi (persona_id, problema_id, evento_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').bind(acc.personaId, id, ev),
    // collegarlo vale come risposta: se era stato scartato, non lo è più
    c.env.DB.prepare('DELETE FROM problemi_scartati WHERE problema_id = ? AND evento_id = ?').bind(id, ev),
    voce(c, acc, 'modifica', 'condizioni/' + id, { referto: ev }),
  ]);
  return condizioneRiletta(c, acc, id);
});

schede.delete('/condizioni/:id/referti/:evento', async (c) => {
  const id = c.req.param('id'), ev = c.req.param('evento');
  const acc = await accessoRiga(c, 'problemi', id, 'scrivere');
  if (acc instanceof Response) return acc;
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM problemi_eventi WHERE problema_id = ? AND evento_id = ?').bind(id, ev),
    voce(c, acc, 'modifica', 'condizioni/' + id, { tolto_referto: ev }),
  ]);
  return condizioneRiletta(c, acc, id);
});

/** «No» a una proposta: `cosa` è una cura o un referto della stessa persona. */
schede.put('/condizioni/:id/scartati/:cosa', async (c) => {
  const id = c.req.param('id'), cosa = c.req.param('cosa');
  const acc = await accessoRiga(c, 'problemi', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const db = c.env.DB;
  const farmaco = await dellaPersona(db, 'farmaci', cosa, acc.personaId);
  if (!farmaco && !(await dellaPersona(db, 'eventi', cosa, acc.personaId))) return c.json({ errore: 'Proposta non valida' }, 400);
  await db.batch([
    db.prepare(`INSERT INTO problemi_scartati (persona_id, problema_id, ${farmaco ? 'farmaco_id' : 'evento_id'}) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`).bind(acc.personaId, id, cosa),
    voce(c, acc, 'modifica', 'condizioni/' + id, { scartato: cosa }),
  ]);
  return condizioneRiletta(c, acc, id);
});

/* ================================================================ medici */

const CAMPI_MEDICO = ['nome', 'specialita', 'tel', 'cell', 'email', 'sito', 'indirizzo', 'struttura', 'struttura_indirizzo', 'struttura_tel', 'orari', 'note'] as const;
const COLONNE_MEDICO = Object.fromEntries([...CAMPI_MEDICO, 'di_base', 'preferito'].map((k) => [k, k]));
/** Il medico di base è uno solo: segnarne uno toglie il segno all'altro, che resta fra quelli di riferimento (e non si chiama più «Medico di base»). */
const togliBase = (db: D1Database, personaId: string, tranne = '') => db.prepare(`UPDATE medici SET di_base = 0, preferito = 1, specialita = CASE WHEN specialita = 'Medico di base' THEN 'Medicina generale' ELSE specialita END WHERE persona_id = ? AND di_base = 1 AND id <> ?`).bind(personaId, tranne);

async function caricaMedici(db: D1Database, personaId: string, soloId?: string): Promise<Medico[]> {
  const r = await db.prepare(
    `SELECT m.id, ${CAMPI_MEDICO.map((k) => 'm.' + k).join(', ')}, m.di_base, m.preferito,
            (SELECT COUNT(*) FROM eventi e WHERE e.medico_id = m.id OR EXISTS (SELECT 1 FROM eventi_medici x WHERE x.evento_id = e.id AND x.medico_id = m.id)) AS eventi,
            (SELECT COUNT(*) FROM scadenze s WHERE s.medico_id = m.id) AS impegni
     FROM medici m WHERE m.persona_id = ?${soloId ? ' AND m.id = ?' : ''} ORDER BY m.di_base DESC, m.preferito DESC, m.nome, m.id`,
  ).bind(...(soloId ? [personaId, soloId] : [personaId])).all<Medico>();
  return r.results.map((m) => ({ ...m, di_base: Boolean(m.di_base), preferito: Boolean(m.preferito) }));
}

schede.get('/persone/:id/medici', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const lista = await caricaMedici(c.env.DB, acc.personaId);
  await leggiLista(c, acc, 'medici', lista.length);
  return c.json(lista);
});

export const inserisciMedico = (db: D1Database, personaId: string, id: string, m: z.output<typeof NuovoMedico>) =>
  db.prepare(`INSERT INTO medici (id, persona_id, ${CAMPI_MEDICO.join(', ')}, di_base, preferito) VALUES (?, ?, ${CAMPI_MEDICO.map(() => '?').join(', ')}, ?, ?)`)
    .bind(id, personaId, ...CAMPI_MEDICO.map((k) => m[k]), m.di_base ? 1 : 0, m.preferito ? 1 : 0);

schede.post('/persone/:id/medici', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuovoMedico.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const id = nuovoId('med');
  await c.env.DB.batch([
    ...(d.data.di_base ? [togliBase(c.env.DB, acc.personaId)] : []),
    inserisciMedico(c.env.DB, acc.personaId, id, d.data),
    ...(d.data.di_base ? [svuotaTestoBase(c.env.DB, acc.personaId)] : []),
    voce(c, acc, 'creazione', 'medici/' + id),
  ]);
  const [creato] = await caricaMedici(c.env.DB, acc.personaId, id);
  return c.json(creato, 201);
});

schede.patch('/medici/:id', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'medici', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = ModificaMedico.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const segni = { ...d.data, ...(d.data.di_base !== undefined ? { di_base: d.data.di_base ? 1 : 0 } : {}), ...(d.data.preferito !== undefined ? { preferito: d.data.preferito ? 1 : 0 } : {}) };
  await c.env.DB.batch([...(d.data.di_base ? [togliBase(c.env.DB, acc.personaId, id)] : []), ...aggiorna(c.env.DB, 'medici', id, COLONNE_MEDICO, segni), ...(d.data.di_base ? [svuotaTestoBase(c.env.DB, acc.personaId)] : []), voce(c, acc, 'modifica', 'medici/' + id)]);
  const [agg] = await caricaMedici(c.env.DB, acc.personaId, id);
  return c.json(agg);
});

/** Eliminare un medico dalla rubrica non tocca eventi e impegni: perdono solo il collegamento (il nome scritto in «chi» resta). */
schede.delete('/medici/:id', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'medici', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const [prima] = await caricaMedici(c.env.DB, acc.personaId, id);
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM medici WHERE id = ?').bind(id),
    voce(c, acc, 'eliminazione', 'medici/' + id, { eventi: prima?.eventi ?? 0, impegni: prima?.impegni ?? 0 }),
  ]);
  return c.json({ eliminato: true, scollegati: { eventi: prima?.eventi ?? 0, impegni: prima?.impegni ?? 0 } });
});

/* =============================================================== presidi */

async function caricaPresidi(db: D1Database, personaId: string, soloId?: string): Promise<Presidio[]> {
  const r = await db.prepare(
    `SELECT id, nome, tipo, lato, dal, garanzia, fornitore, note, area_id AS area FROM presidi
     WHERE persona_id = ?${soloId ? ' AND id = ?' : ''} ORDER BY nome, id`,
  ).bind(...(soloId ? [personaId, soloId] : [personaId])).all<Presidio>();
  return r.results;
}

const COLONNE_PRESIDIO = { nome: 'nome', tipo: 'tipo', lato: 'lato', dal: 'dal', garanzia: 'garanzia', fornitore: 'fornitore', note: 'note', area: 'area_id' };

schede.get('/persone/:id/presidi', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const lista = await caricaPresidi(c.env.DB, acc.personaId);
  await leggiLista(c, acc, 'presidi', lista.length);
  return c.json(lista);
});

schede.post('/persone/:id/presidi', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuovoPresidio.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const m = d.data;
  if (m.area && !(await areaDellaPersona(c.env.DB, acc.personaId, m.area))) return c.json({ errore: 'Area non valida' }, 400);
  const id = nuovoId('pres');
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO presidi (id, persona_id, nome, tipo, lato, dal, garanzia, fornitore, note, area_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, acc.personaId, m.nome, m.tipo, m.lato, m.dal, m.garanzia, m.fornitore, m.note, m.area),
    voce(c, acc, 'creazione', 'presidi/' + id),
  ]);
  const [creato] = await caricaPresidi(c.env.DB, acc.personaId, id);
  return c.json(creato, 201);
});

schede.patch('/presidi/:id', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'presidi', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = ModificaPresidio.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  if (d.data.area && !(await areaDellaPersona(c.env.DB, acc.personaId, d.data.area))) return c.json({ errore: 'Area non valida' }, 400);
  await c.env.DB.batch([...aggiorna(c.env.DB, 'presidi', id, COLONNE_PRESIDIO, d.data), voce(c, acc, 'modifica', 'presidi/' + id)]);
  const [agg] = await caricaPresidi(c.env.DB, acc.personaId, id);
  return c.json(agg);
});

schede.delete('/presidi/:id', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'presidi', id, 'scrivere');
  if (acc instanceof Response) return acc;
  await c.env.DB.batch([c.env.DB.prepare('DELETE FROM presidi WHERE id = ?').bind(id), voce(c, acc, 'eliminazione', 'presidi/' + id)]);
  return c.json({ eliminato: true });
});
