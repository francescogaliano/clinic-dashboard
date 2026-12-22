/*
 * Eventi clinici e allegati.
 *
 * Permessi: si leggono con il ruolo «leggere», si scrivono con «scrivere», sempre
 * passando dalla persona -> spazio -> membro. A chi non è membro: 404.
 *
 * Allegati (regola di portabilita'): il file sta su R2 sotto una chiave logica
 * persone/<persona>/allegati/<id>.<ext>, con la sua impronta SHA-256 nel
 * database. Nessun URL del fornitore viene mai salvato: il file si scarica
 * sempre da /api/allegati/<id>, che controlla i permessi e registra la lettura.
 */
import { E_DI_PROVA, inProva } from './prova';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import {
  DatiDocumento, MAX_BYTE_ALLEGATO, ModificaEvento, NuovoEvento, TIPI_DOCUMENTO, leggiDaCompletare,
  type Allegato, type Evento, type TipoDocumento,
} from '@quadro/shared';
import type { z } from 'zod';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { nuovoId } from './cripto';
import type { Capacita } from './permessi';
import { NON_TROVATO, accessoPersona, accessoRiga, dellaPersona, leggiJson, limiteJson, oggiRoma, primoErrore } from './comuni';
import { registra, voceRegistro } from './registro';
import { forseAvvisa, nelCestino } from './cestino';
import { copiaFile } from './copie';
import { PASSAGGIO_DEL_DOCUMENTO, annullaFatto, istruzioneSpunta } from './passaggi';
import { caricaProvenienze, controllaOrigini, istruzioniProvenienze } from './provenienze';

export const eventi = new Hono<Contesto>();
for (const percorso of ['/persone/:id/eventi', '/eventi/*', '/allegati/*']) eventi.use(percorso, richiediUtente);

/* ------------------------------------------------------------ accesso */

const accessoEvento = (c: Context<Contesto>, id: string, serve: Capacita) => accessoRiga(c, 'eventi', id, serve);

/**
 * I riferimenti di un evento (aree, evento d'origine, collegamenti) devono stare
 * sulla STESSA persona: il database controlla che esistano, ma non che non
 * puntino ai dati di qualcun altro. Lo controlla qui l'API.
 */
async function areeValide(db: D1Database, personaId: string, aree: string[]): Promise<boolean> {
  if (aree.length === 0) return true;
  const r = await db.prepare(`SELECT COUNT(*) AS n FROM aree WHERE persona_id = ? AND id IN (${aree.map(() => '?').join(',')})`)
    .bind(personaId, ...aree).first<{ n: number }>();
  return r?.n === new Set(aree).size;
}
type NuovoEventoLetto = z.output<typeof NuovoEvento>;
const stessaPersona = (db: D1Database, personaId: string, eventoId: string) => dellaPersona(db, 'eventi', eventoId, personaId);

/* ------------------------------------------------------------ lettura */

type RigaEvento = Omit<Evento, 'aree' | 'collegati' | 'allegati' | 'anche_da' | 'altri_medici' | 'da_completare' | 'percorso_suo'> & { da_completare: string; percorso_suo: number };
type RigaAllegato = Omit<Allegato, 'disponibile'> & { evento_id: string; chiave: string | null };

export async function caricaEventi(db: D1Database, personaId: string, soloId?: string): Promise<Evento[]> {
  const filtro = soloId ? ' AND e.id = ?' : '';
  const legami = soloId ? [personaId, soloId] : [personaId];
  const [ev, aree, coll, all, med, usi, dec, prese] = await db.batch([
    db.prepare(
      `SELECT e.id, e.persona_id, e.data, e.ora, e.tipo, e.tit, e.dove, e.chi, e.testo, e.disciplina, e.categoria,
              e.tipo_prestazione, e.origine_id, e.medico_id, e.modalita, e.scopo, e.scopo_motivo, e.scopo_disturbo, e.risposta, e.da_scrivere,
              e.data_precisa, e.data_fine, e.momento, e.genere, e.accompagna, e.canale, e.indirizzo, e.telefono, e.codice, e.da_completare, e.percorso_id, e.percorso_suo,
              e.durata, e.rimedio, e.link_immagini
       FROM eventi e WHERE e.persona_id = ?${filtro} ORDER BY e.data DESC, e.ora DESC, e.id`,
    ).bind(...legami),
    db.prepare(`SELECT ea.evento_id, ea.area_id FROM eventi_aree ea JOIN eventi e ON e.id = ea.evento_id WHERE e.persona_id = ?${filtro} ORDER BY ea.ordine`).bind(...legami),
    db.prepare(
      `SELECT c.a, c.b FROM eventi_collegati c JOIN eventi e ON e.id = c.a WHERE e.persona_id = ?${soloId ? ' AND (c.a = ? OR c.b = ?)' : ''}`,
    ).bind(...(soloId ? [personaId, soloId, soloId] : [personaId])),
    db.prepare(
      `SELECT a.evento_id, ${COLONNE_ALLEGATO}
       FROM allegati a JOIN eventi e ON e.id = a.evento_id WHERE e.persona_id = ?${filtro} ORDER BY a.ordine, a.caricato`,
    ).bind(...legami),
    db.prepare(`SELECT x.evento_id, x.medico_id FROM eventi_medici x JOIN eventi e ON e.id = x.evento_id WHERE e.persona_id = ?${filtro} ORDER BY x.ordine, x.medico_id`).bind(...legami),
    /* 0056: medicine e decorso dei sintomi */
    db.prepare(`SELECT s.id, s.evento_id, s.farmaco_id, s.dose, s.quanto, s.dal, s.al FROM sintomo_medicine s JOIN eventi e ON e.id = s.evento_id WHERE e.persona_id = ?${filtro} ORDER BY s.dal, s.creato`).bind(...legami),
    db.prepare(`SELECT x.id, x.evento_id, x.quando, x.andamento, x.fastidio, x.rimedio, x.nota FROM decorso x JOIN eventi e ON e.id = x.evento_id WHERE e.persona_id = ?${filtro} ORDER BY x.quando DESC, x.creato DESC`).bind(...legami),
    db.prepare(`SELECT p.decorso_id, p.uso_id FROM decorso_prese p JOIN decorso x ON x.id = p.decorso_id JOIN eventi e ON e.id = x.evento_id WHERE e.persona_id = ?${filtro}`).bind(...legami),
  ]);
  type Uso = { id: string; evento_id: string; farmaco_id: string; dose: string; quanto: string; dal: string; al: string | null };
  type Dec = { id: string; evento_id: string; quando: string; andamento: 'inizio' | 'meglio' | 'uguale' | 'peggio' | 'finito'; fastidio: number | null; rimedio: string; nota: string };
  const usiDi = new Map<string, Omit<Uso, 'evento_id'>[]>();
  for (const { evento_id, ...u } of (usi!.results as Uso[])) usiDi.set(evento_id, [...(usiDi.get(evento_id) ?? []), u]);
  const preseDi = new Map<string, string[]>();
  for (const r of (prese!.results as { decorso_id: string; uso_id: string }[])) preseDi.set(r.decorso_id, [...(preseDi.get(r.decorso_id) ?? []), r.uso_id]);
  const decDi = new Map<string, (Omit<Dec, 'evento_id'> & { prese: string[] })[]>();
  for (const { evento_id, ...x } of (dec!.results as Dec[])) decDi.set(evento_id, [...(decDi.get(evento_id) ?? []), { ...x, prese: preseDi.get(x.id) ?? [] }]);
  const areeDi = new Map<string, string[]>();
  for (const r of (aree!.results as { evento_id: string; area_id: string }[])) areeDi.set(r.evento_id, [...(areeDi.get(r.evento_id) ?? []), r.area_id]);
  const collDi = new Map<string, string[]>();
  for (const r of (coll!.results as { a: string; b: string }[])) {
    collDi.set(r.a, [...(collDi.get(r.a) ?? []), r.b]);
    collDi.set(r.b, [...(collDi.get(r.b) ?? []), r.a]);
  }
  const allDi = new Map<string, Allegato[]>();
  for (const r of (all!.results as RigaAllegato[])) {
    const { evento_id, chiave, ...resto } = r;
    allDi.set(evento_id, [...(allDi.get(evento_id) ?? []), { ...resto, disponibile: chiave !== null }]);
  }
  const medDi = new Map<string, string[]>();
  for (const r of (med!.results as { evento_id: string; medico_id: string }[])) medDi.set(r.evento_id, [...(medDi.get(r.evento_id) ?? []), r.medico_id]);
  const prov = (await caricaProvenienze(db, personaId)).eventi;
  return (ev!.results as RigaEvento[]).map((e) => ({
    ...e,
    percorso_suo: Boolean(e.percorso_suo), da_completare: leggiDaCompletare(e.da_completare), altri_medici: medDi.get(e.id) ?? [],
    anche_da: (prov.get(e.id) ?? []).filter((x) => x !== e.origine_id),
    aree: areeDi.get(e.id) ?? [],
    collegati: (collDi.get(e.id) ?? []).sort(),
    allegati: allDi.get(e.id) ?? [],
    usi: usiDi.get(e.id) ?? [],
    decorso: decDi.get(e.id) ?? [],
  }));
}

eventi.get('/persone/:id/eventi', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const lista = await caricaEventi(c.env.DB, acc.personaId);
  await registra(c.env.DB, {
    utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId,
    azione: 'lettura', risorsa: `persone/${acc.personaId}/eventi`, dettaglio: { righe: lista.length },
  });
  return c.json(lista);
});

eventi.get('/eventi/:id', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoEvento(c, id, 'leggere');
  if (acc instanceof Response) return acc;
  const [ev] = await caricaEventi(c.env.DB, acc.personaId, id);
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: 'eventi/' + id });
  return c.json(ev);
});

/* ---------------------------------------------------------- scrittura */

/** Un evento è già successo: mai nel futuro (il giorno è quello italiano, vedi oggiRoma). */
const SOLO_CAPIRE = 'Motivo, disturbo e risposta valgono solo per un esame fatto «per capire cosa c’è»';
const FUTURO = 'Un evento è una cosa già successa: la data non può essere nel futuro. Se è ancora da fare, va in agenda';

/** Di un mese soltanto si sa che è finito, o è oggi: per l'ordine dei passi vale il suo ultimo giorno. */
export function giornoPerOrdine(e: { data: string; data_precisa?: string | undefined }): string {
  if (e.data_precisa !== 'mese') return e.data;
  const [a, m] = e.data.split('-').map(Number) as [number, number];
  const ultimo = `${e.data.slice(0, 8)}${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, '0')}`;
  const oggi = oggiRoma();
  return ultimo > oggi ? oggi : ultimo;
}
const FORMA_DATE = 'Controlla la data: un mese senza giorno non ha una fine, la fine non viene prima dell’inizio, e si scrive o l’ora o il momento della giornata';
const erroreForma = (e: unknown) => e instanceof Error && /CHECK constraint failed/i.test(e.message);
/** Un mese e un periodo hanno una forma sola; il database la esige, qui si spiega. */
const formaDate = (e: { data: string; data_precisa: string; data_fine: string | null; momento: string; ora: string }) =>
  (e.data_precisa === 'mese' && (!e.data.endsWith('-01') || e.data_fine)) || (e.data_fine && e.data_fine < e.data) || (e.momento && e.ora) ? FORMA_DATE : null;
async function mediciValidi(db: D1Database, personaId: string, ids: string[]): Promise<boolean> {
  const u = [...new Set(ids)];
  if (!u.length) return true;
  const r = await db.prepare(`SELECT COUNT(*) AS n FROM medici WHERE persona_id = ? AND id IN (${u.map(() => '?').join(',')})`).bind(personaId, ...u).first<{ n: number }>();
  return r?.n === u.length;
}

/**
 * Un evento nuovo è valido per questa persona? Il messaggio, o null. `mediciNuovi`: medici che nascono nella stessa
 * scrittura (NuovaVisita) e quindi non sono ancora nel database.
 */
export async function verificaEvento(db: D1Database, personaId: string, e: NuovoEventoLetto, mediciNuovi: ReadonlySet<string> = new Set()): Promise<string | null> {
  if (e.data > oggiRoma()) return FUTURO;
  if (e.data_fine && e.data_fine > oggiRoma()) return FUTURO;
  const forma = formaDate(e);
  if (forma) return forma;
  if (!(await areeValide(db, personaId, [...new Set(e.aree)]))) return 'Area non valida';
  if (e.origine_id && !(await stessaPersona(db, personaId, e.origine_id))) return "Evento d'origine non valido";
  const origini = await controllaOrigini(db, personaId, [...(e.origine_id ? [e.origine_id] : []), ...e.anche_da], undefined, { data: giornoPerOrdine(e), gia: [] });
  if (origini) return origini;
  if (!(await mediciValidi(db, personaId, [...(e.medico_id ? [e.medico_id] : []), ...e.altri_medici].filter((m) => !mediciNuovi.has(m))))) return 'Medico non valido';
  if (e.scopo_disturbo && !(await stessaPersona(db, personaId, e.scopo_disturbo))) return 'Disturbo non valido';
  if (e.scopo !== 'capire' && (e.scopo_motivo || e.scopo_disturbo || e.risposta)) return SOLO_CAPIRE;
  if (e.percorso_id && !(await stessaPersona(db, personaId, e.percorso_id))) return 'Percorso non valido';
  if (e.percorso_id && e.percorso_suo) return 'O sta in un percorso che c’è già o ne apre uno suo';
  return null;
}

/** Gli altri medici presenti: senza ripetere il primo. */
const righeMedici = (db: D1Database, personaId: string, eventoId: string, altri: string[], primo: string | null) => [
  db.prepare('DELETE FROM eventi_medici WHERE evento_id = ?').bind(eventoId),
  ...[...new Set(altri)].filter((m) => m !== primo).map((m, i) => db.prepare('INSERT INTO eventi_medici (persona_id, evento_id, medico_id, ordine) VALUES (?, ?, ?, ?)').bind(personaId, eventoId, m, i)),
];

/** Le istruzioni che creano un evento: le usano la rotta semplice e il racconto di una visita (visite.ts). */
export function inserisciEvento(db: D1Database, personaId: string, id: string, e: NuovoEventoLetto): D1PreparedStatement[] {
  /* senza origine principale, la prima delle origini in più fa da principale (è il ramo del percorso) */
  const principale = e.origine_id ?? e.anche_da[0] ?? null;
  return [
    db.prepare(
      `INSERT INTO eventi (id, persona_id, data, ora, tipo, tit, dove, chi, testo, disciplina, categoria, tipo_prestazione, origine_id, medico_id, modalita,
         scopo, scopo_motivo, scopo_disturbo, risposta, da_scrivere,
         data_precisa, data_fine, momento, genere, accompagna, canale, indirizzo, telefono, codice, da_completare, percorso_id, percorso_suo,
         durata, rimedio, link_immagini)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, personaId, e.data, e.ora, e.tipo, e.tit, e.dove, e.chi, e.testo, e.disciplina, e.categoria, e.tipo_prestazione, principale, e.medico_id, e.modalita,
      e.scopo, e.scopo_motivo, e.scopo_disturbo, e.risposta, e.da_scrivere,
      e.data_precisa, e.data_fine, e.momento, e.genere, e.accompagna, e.canale, e.indirizzo, e.telefono, e.codice, e.da_completare.join(' '), e.percorso_id, e.percorso_suo ? 1 : 0,
      e.durata, e.rimedio, e.link_immagini),
    /* un sintomo con una durata comincia il suo decorso dal suo giorno */
    ...(e.tipo === 'nota' && e.durata ? [db.prepare("INSERT INTO decorso (id, persona_id, evento_id, quando, andamento, creato) VALUES (?, ?, ?, ?, 'inizio', ?)").bind(nuovoId('dc'), personaId, id, e.data, new Date().toISOString())] : []),
    ...istruzioniProvenienze(db, personaId, { evento_id: id }, e.anche_da, principale),
    ...[...new Set(e.aree)].map((a, i) => db.prepare('INSERT INTO eventi_aree (evento_id, persona_id, area_id, ordine) VALUES (?, ?, ?, ?)').bind(id, personaId, a, i)),
    ...righeMedici(db, personaId, id, e.altri_medici, e.medico_id),
  ];
}

eventi.post('/persone/:id/eventi', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuovoEvento.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const err = await verificaEvento(c.env.DB, acc.personaId, d.data);
  if (err) return c.json({ errore: err }, 400);
  const id = nuovoId('ev');
  await c.env.DB.batch([
    ...inserisciEvento(c.env.DB, acc.personaId, id, d.data),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: 'eventi/' + id }),
  ]);
  const [creato] = await caricaEventi(c.env.DB, acc.personaId, id);
  return c.json(creato, 201);
});

/* colonne modificabili: elenco chiuso, niente nomi di colonna presi dalla richiesta */
const COLONNE = ['data', 'ora', 'tipo', 'tit', 'dove', 'chi', 'testo', 'disciplina', 'categoria', 'tipo_prestazione', 'origine_id', 'medico_id', 'modalita',
  'scopo', 'scopo_motivo', 'scopo_disturbo', 'risposta', 'da_scrivere',
  'data_precisa', 'data_fine', 'momento', 'genere', 'accompagna', 'canale', 'indirizzo', 'telefono', 'codice', 'da_completare', 'percorso_id', 'percorso_suo',
  'durata', 'rimedio', 'link_immagini'] as const;
const perColonna = (v: unknown) => (Array.isArray(v) ? v.join(' ') : typeof v === 'boolean' ? (v ? 1 : 0) : v ?? null);

eventi.patch('/eventi/:id', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoEvento(c, id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = ModificaEvento.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const m = d.data;
  if (m.data && m.data > oggiRoma()) return c.json({ errore: FUTURO }, 400);
  if (m.data_fine && m.data_fine > oggiRoma()) return c.json({ errore: FUTURO }, 400);
  /* 0042: chi manda un giorno lo sa (non è più «solo il mese»); chi manda l'ora toglie il momento, e viceversa */
  if (m.data && m.data_precisa === undefined) m.data_precisa = 'giorno';
  if (m.ora && m.momento === undefined) m.momento = '';
  if (m.momento && m.ora === undefined) m.ora = '';
  /* 0056: un sintomo «ancora in corso» non ha data di fine; si chiude con «È finito» nel decorso */
  if (m.durata === 'in_corso') m.data_fine = null;
  if (m.percorso_id === id) return c.json({ errore: 'Un passo non sta nel percorso di se stesso: ne apre uno suo' }, 400);
  if (m.percorso_id && !(await stessaPersona(c.env.DB, acc.personaId, m.percorso_id))) return c.json({ errore: 'Percorso non valido' }, 400);
  if (m.percorso_id && m.percorso_suo === undefined) m.percorso_suo = false;
  if (m.percorso_suo && m.percorso_id === undefined) m.percorso_id = null;
  if (m.altri_medici && !(await mediciValidi(c.env.DB, acc.personaId, m.altri_medici))) return c.json({ errore: 'Medico non valido' }, 400);
  if (m.data) {
    /* la data nuova sta fra cio' da cui nasce e cio' che ne è nato (l'ordine del percorso non si rovescia) */
    const lim = await c.env.DB.prepare(`SELECT
        (SELECT MAX(data) FROM eventi WHERE id = CASE WHEN ?3 = 1 THEN ?2 ELSE (SELECT origine_id FROM eventi WHERE id = ?1) END
           OR id IN (SELECT da_id FROM provenienze WHERE evento_id = ?1)
           -- e non prima di cio' che ha prescritto l'impegno che questo evento chiude
           OR id IN (SELECT origine_id FROM scadenze WHERE evento_id = ?1)
           OR id IN (SELECT p.da_id FROM provenienze p JOIN scadenze s ON s.id = p.scadenza_id WHERE s.evento_id = ?1)) AS prima,
        (SELECT MIN(data) FROM eventi WHERE origine_id = ?1 OR id IN (SELECT evento_id FROM provenienze WHERE da_id = ?1)) AS dopo`)
      .bind(id, m.origine_id ?? null, m.origine_id !== undefined ? 1 : 0).first<{ prima: string | null; dopo: string | null }>();
    const it = (x: string) => x.split('-').reverse().join('/');
    if (lim?.prima && giornoPerOrdine({ data: m.data, data_precisa: m.data_precisa }) < lim.prima) return c.json({ errore: `Non può essere prima del ${it(lim.prima)}: è il giorno di cio' da cui nasce` }, 400);
    if (lim?.dopo && m.data > lim.dopo) return c.json({ errore: `Non può essere dopo il ${it(lim.dopo)}: è il giorno di un passo che nasce da qui` }, 400);
  }
  if (m.aree && !(await areeValide(c.env.DB, acc.personaId, [...new Set(m.aree)]))) return c.json({ errore: 'Area non valida' }, 400);
  if (m.origine_id === id) return c.json({ errore: "Un evento non può essere l'origine di se stesso" }, 400);
  if (m.origine_id && !(await stessaPersona(c.env.DB, acc.personaId, m.origine_id))) return c.json({ errore: "Evento d'origine non valido" }, 400);
  if (m.origine_id || m.anche_da) {
    const ora = await c.env.DB.prepare('SELECT data, data_precisa, origine_id FROM eventi WHERE id = ?').bind(id).first<{ data: string; data_precisa: string; origine_id: string | null }>();
    const gia = [...(ora?.origine_id ? [ora.origine_id] : []),
      ...(await c.env.DB.prepare('SELECT da_id FROM provenienze WHERE evento_id = ?').bind(id).all<{ da_id: string }>()).results.map((x) => x.da_id)];
    const errore = await controllaOrigini(c.env.DB, acc.personaId, [...(m.origine_id ? [m.origine_id] : []), ...(m.anche_da ?? [])], id,
      { data: giornoPerOrdine({ data: m.data ?? ora?.data ?? '9999-12-31', data_precisa: m.data_precisa ?? ora?.data_precisa }), gia });
    if (errore) return c.json({ errore }, 400);
  }
  if (m.medico_id && !(await dellaPersona(c.env.DB, 'medici', m.medico_id, acc.personaId))) return c.json({ errore: 'Medico non valido' }, 400);
  if (m.scopo_disturbo === id) return c.json({ errore: 'Un esame non può essere il disturbo di se stesso' }, 400);
  if (m.scopo_disturbo && !(await stessaPersona(c.env.DB, acc.personaId, m.scopo_disturbo))) return c.json({ errore: 'Disturbo non valido' }, 400);
  /* cambiando lo scopo, motivo, disturbo e risposta di «capire» si svuotano insieme (il database non accetta il contrario) */
  if (m.scopo !== undefined && m.scopo !== 'capire') { m.scopo_motivo = ''; m.scopo_disturbo = null; m.risposta = ''; }
  if (m.scopo === undefined && (m.scopo_motivo || m.scopo_disturbo || m.risposta)) {
    const ora = await c.env.DB.prepare('SELECT scopo FROM eventi WHERE id = ?').bind(id).first<{ scopo: string }>();
    if (ora?.scopo !== 'capire') return c.json({ errore: SOLO_CAPIRE }, 400);
  }

  const campi = COLONNE.filter((k) => m[k] !== undefined);
  const istruzioni: D1PreparedStatement[] = [];
  if (m.anche_da) {
    const principale = m.origine_id !== undefined ? m.origine_id
      : (await c.env.DB.prepare('SELECT origine_id FROM eventi WHERE id = ?').bind(id).first<{ origine_id: string | null }>())?.origine_id ?? null;
    istruzioni.push(...istruzioniProvenienze(c.env.DB, acc.personaId, { evento_id: id }, m.anche_da, principale));
  }
  if (campi.length) {
    istruzioni.push(c.env.DB.prepare(`UPDATE eventi SET ${campi.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...campi.map((k) => perColonna(m[k])), id));
  }
  if (m.altri_medici) {
    const primo = m.medico_id !== undefined ? m.medico_id : (await c.env.DB.prepare('SELECT medico_id FROM eventi WHERE id = ?').bind(id).first<{ medico_id: string | null }>())?.medico_id ?? null;
    istruzioni.push(...righeMedici(c.env.DB, acc.personaId, id, m.altri_medici, primo));
  } else if (m.medico_id) istruzioni.push(c.env.DB.prepare('DELETE FROM eventi_medici WHERE evento_id = ? AND medico_id = ?').bind(id, m.medico_id));
  if (m.data) {
    // il giorno corretto vale anche per l'impegno che questo evento chiude: il giorno del fatto e i passi
    // chiusi insieme al fatto. Il giorno prenotato («data») resta: se poi si torna indietro, è ancora lì
    istruzioni.push(
      c.env.DB.prepare('UPDATE scadenze SET fatto_il = ? WHERE evento_id = ?').bind(m.data, id),
      c.env.DB.prepare(`UPDATE passaggi SET fatto_il = ?1 WHERE stato = 'fatto' AND (chiave = 'fatto' OR automatico = 1)
        AND scadenza_id IN (SELECT id FROM scadenze WHERE evento_id = ?2)`).bind(m.data, id));
  }
  if (m.tipo) {
    // l'evento chiude un impegno: non puo' cambiare genere (una visita resta visita, un esame resta esame)
    const gruppo = (t: string) => (t === 'visita' || t === 'sentire' ? 'v' : t === 'esame' || t === 'imaging' ? 'e' : t);
    // tutti gli impegni che chiude (possono essere piu' d'uno): nessuno deve cambiare genere
    const chiude = (await c.env.DB.prepare(`SELECT tipo FROM scadenze WHERE evento_id = ? AND tipo IN ('visita', 'esame', 'imaging', 'sentire')`).bind(id).all<{ tipo: string }>()).results;
    if (chiude.some((x) => gruppo(x.tipo) !== gruppo(m.tipo!)))
      return c.json({ errore: "Chiude un appuntamento in agenda di un altro tipo: prima scollegalo, poi cambia il tipo" }, 400);
  }
  if (m.tipo && m.tipo !== 'esame' && m.tipo !== 'imaging') {
    // non e' piu' un esame: niente piu' esito da aspettare
    istruzioni.push(c.env.DB.prepare('DELETE FROM esiti_evento WHERE evento_id = ?').bind(id));
  }
  if (m.aree) {
    istruzioni.push(c.env.DB.prepare('DELETE FROM eventi_aree WHERE evento_id = ?').bind(id));
    [...new Set(m.aree)].forEach((a, i) =>
      istruzioni.push(c.env.DB.prepare('INSERT INTO eventi_aree (evento_id, persona_id, area_id, ordine) VALUES (?, ?, ?, ?)').bind(id, acc.personaId, a, i)));
  }
  // una richiesta (cosa chiedeva un medico) vive finché il suo passo resta un'origine dell'esame
  if (m.origine_id !== undefined || m.anche_da) {
    istruzioni.push(c.env.DB.prepare(`DELETE FROM richieste_valori WHERE evento_id = ?
      AND da_id NOT IN (SELECT origine_id FROM eventi WHERE id = ? AND origine_id IS NOT NULL)
      AND da_id NOT IN (SELECT da_id FROM provenienze WHERE evento_id = ?)`).bind(id, id, id));
  }
  istruzioni.push(voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'eventi/' + id, dettaglio: { campi: [...campi, ...(m.aree ? ['aree'] : []), ...(m.anche_da ? ['anche_da'] : [])].join(',') } }));
  try { await c.env.DB.batch(istruzioni); } catch (e) { if (erroreForma(e)) return c.json({ errore: FORMA_DATE }, 400); throw e; }
  const [ev] = await caricaEventi(c.env.DB, acc.personaId, id);
  return c.json(ev);
});

/**
 * Eliminare un evento elimina anche i suoi allegati e le misure che ne
 * derivano (vincoli ON DELETE CASCADE). Prima il database, poi i file: se
 * qualcosa si interrompe restano al massimo file orfani, mai riferimenti a file
 * inesistenti.
 */
eventi.delete('/eventi/:id', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoEvento(c, id, 'scrivere');
  if (acc instanceof Response) return acc;
  const chiavi = (await c.env.DB.prepare('SELECT chiave FROM allegati WHERE evento_id = ? AND chiave IS NOT NULL').bind(id).all<{ chiave: string }>()).results.map((r) => r.chiave);
  /* 14/12/2026 (prova caregiver A7): i passi e gli impegni nati da questo passano al passo prima, così il percorso resta uno.
     Medicine e diagnosi nate da qui restano senza origine (non le ha prescritte il passo prima). */
  const ev = await c.env.DB.prepare('SELECT origine_id, tit, tipo, data FROM eventi WHERE id = ?').bind(id).first<{ origine_id: string | null; tit: string; tipo: string; data: string }>();
  const prima = ev?.origine_id ?? null;
  /* 19 · blocco 2 bis: nel cestino per 30 giorni, file compresi (restano in R2 fino alla scadenza) */
  const ces = await nelCestino(c, { personaId: acc.personaId, tabella: 'eventi', id, titolo: [ev?.tit || ev?.tipo, ev?.data].filter(Boolean).join(' · '), sostituto: prima });
  await c.env.DB.batch([
    ces.istruzione,
    ...(prima ? [c.env.DB.prepare('UPDATE eventi SET origine_id = ? WHERE origine_id = ? AND persona_id = ?').bind(prima, id, acc.personaId),
      c.env.DB.prepare('UPDATE scadenze SET origine_id = ? WHERE origine_id = ? AND persona_id = ?').bind(prima, id, acc.personaId)] : []),
    // l'impegno che questo evento chiudeva torna da fare (prima di eliminare: poi evento_id sarebbe già NULL)
    ...annullaFatto(c.env.DB, 'evento_id = ?', id),
    c.env.DB.prepare('UPDATE scadenze SET fatto = 0, evento_id = NULL WHERE evento_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM eventi WHERE id = ?').bind(id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'eliminazione', risorsa: 'eventi/' + id, dettaglio: { file: chiavi.length, cestino: ces.id } }),
  ]);
  await forseAvvisa(c, acc.personaId, acc.spazioId);
  return c.json({ eliminato: true, cestino: ces.id });
});

/* ------------------------------------------------------- collegamenti */

eventi.post('/eventi/:id/collegamenti', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoEvento(c, id, 'scrivere');
  if (acc instanceof Response) return acc;
  const corpo = (await leggiJson(c.req.raw)) as { altro?: unknown } | null;
  const altro = typeof corpo?.altro === 'string' ? corpo.altro : '';
  if (!altro || altro === id || !(await stessaPersona(c.env.DB, acc.personaId, altro))) return c.json({ errore: 'Collegamento non valido' }, 400);
  const [a, b] = id < altro ? [id, altro] : [altro, id];
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO eventi_collegati (a, b) VALUES (?, ?) ON CONFLICT DO NOTHING').bind(a, b),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'eventi/' + id, dettaglio: { collegato: altro } }),
  ]);
  return c.json({ collegati: true }, 201);
});

eventi.delete('/eventi/:id/collegamenti/:altro', async (c) => {
  const id = c.req.param('id');
  const altro = c.req.param('altro');
  const acc = await accessoEvento(c, id, 'scrivere');
  if (acc instanceof Response) return acc;
  const [a, b] = id < altro ? [id, altro] : [altro, id];
  const r = await c.env.DB.prepare('DELETE FROM eventi_collegati WHERE a = ? AND b = ?').bind(a, b).run();
  if (r.meta.changes !== 1) return c.json(NON_TROVATO, 404);
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'eventi/' + id, dettaglio: { scollegato: altro } });
  return c.json({ scollegati: true });
});

/* ---------------------------------------------------------- allegati */

export const TIPI_AMMESSI = 'PDF, JPEG, PNG, WEBP, HEIC o Word (DOC, DOCX)';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/**
 * Riconosce il tipo dai byte: il nome del file e l'intestazione si possono falsificare.
 * Word: un .docx è uno zip che contiene la cartella «word/»; un .doc è un contenitore OLE2, che però
 * usano anche Excel e PowerPoint, quindi lo si accetta solo se il nome finisce in .doc.
 * I documenti Word si scaricano soltanto: non si aprono mai come pagina (vedi GET /allegati/:id).
 */
export function tipoDaiByte(b: Uint8Array, nome = ''): { mime: string; ext: string } | null {
  const inizia = (sig: number[], da = 0) => sig.every((x, i) => b[da + i] === x);
  const ascii = (da: number, n: number) => String.fromCharCode(...b.slice(da, da + n));
  if (inizia([0x25, 0x50, 0x44, 0x46, 0x2d])) return { mime: 'application/pdf', ext: 'pdf' }; // %PDF-
  if (inizia([0xff, 0xd8, 0xff])) return { mime: 'image/jpeg', ext: 'jpg' };
  if (inizia([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: 'image/png', ext: 'png' };
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  if (ascii(4, 4) === 'ftyp' && ['heic', 'heix', 'hevc', 'mif1', 'msf1'].includes(ascii(8, 4))) return { mime: 'image/heic', ext: 'heic' };
  if (inizia([0x50, 0x4b, 0x03, 0x04])) {
    const testa = new TextDecoder('latin1').decode(b.subarray(0, Math.min(b.byteLength, 256 * 1024)));
    return testa.includes('word/') ? { mime: DOCX, ext: 'docx' } : null;
  }
  if (inizia([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]) && /\.doc$/i.test(nome.trim())) return { mime: 'application/msword', ext: 'doc' };
  return null;
}

/** Nome del file pulito per mostrarlo e per il download: niente percorsi ne' caratteri di controllo. */
function nomePulito(n: string): string {
  // eslint-disable-next-line no-control-regex
  const base = n.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f"]/g, '').trim();
  return base.slice(0, 200) || 'documento';
}

export async function sha256Byte(b: ArrayBuffer): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export const limiteAllegato = bodyLimit({ maxSize: MAX_BYTE_ALLEGATO, onError: (c) => c.json({ errore: `File troppo grande (massimo ${MAX_BYTE_ALLEGATO / 1024 / 1024} MB)` }, 413) });

/**
 * Unione: lo stesso esame arrivato in due fogli diventa un evento solo.
 * L'evento :id resta; `da` sparisce dopo aver passato TUTTO cio' che lo
 * riguarda: valori, documenti, aree, collegamenti, eventi e impegni che ne
 * nascono, terapie, fasi e condizioni che lo citano. Il testo si accoda, i
 * campi vuoti si riempiono. Una sola transazione: o tutto o niente. Quello tolto resta nel cestino 30 giorni: rimettendolo
 * riprende con sé ciò che era suo.
 */
eventi.post('/eventi/:id/fondi', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoEvento(c, id, 'scrivere');
  if (acc instanceof Response) return acc;
  const corpo = (await leggiJson(c.req.raw)) as { da?: unknown } | null;
  const da = typeof corpo?.da === 'string' ? corpo.da : '';
  if (!da || da === id || !(await stessaPersona(c.env.DB, acc.personaId, da))) return c.json({ errore: 'Evento da unire non valido' }, 400);
  const db = c.env.DB;
  /* se tutti e due chiudevano un impegno (due doppioni segnati fatti), dopo l'unione chi resta li chiude
     entrambi: sono stati fatti in quell'unica volta. Rimettendolo da fare, si riaprono tutti e due. */
  /* chi nasce dall'evento tolto passera' a nascere da chi resta: non puo' venire prima di lui */
  const date = await db.prepare(`SELECT (SELECT data FROM eventi WHERE id = ?1) AS resta,
      (SELECT MIN(data) FROM eventi WHERE origine_id = ?2 OR id IN (SELECT evento_id FROM provenienze WHERE da_id = ?2)) AS figli`).bind(id, da)
    .first<{ resta: string; figli: string | null }>();
  if (date?.figli && date.figli < date.resta)
    return c.json({ errore: `Non si possono unire: da quello da togliere nasce un passo del ${date.figli.split('-').reverse().join('/')}, prima di questo. Tieni quello piu' vecchio e unisci l'altro dentro.` }, 409);
  /* la nuova origine di chi resta: mai un passo che nasce da lui (niente giri) */
  const origineDi = async (x: string) => (await db.prepare('SELECT origine_id FROM eventi WHERE id = ?').bind(x).first<{ origine_id: string | null }>())?.origine_id ?? null;
  const mia = await origineDi(id), sua = await origineDi(da);
  let nuova = mia === da ? sua : mia ?? sua;
  if (nuova === id || nuova === da) nuova = null;
  for (let x = nuova, giri = 0; x && giri < 200; giri++) {
    if (x === id || x === da) { nuova = null; break; }
    x = await origineDi(x);
  }
  const via = await db.prepare('SELECT tit, tipo, data FROM eventi WHERE id = ?').bind(da).first<{ tit: string; tipo: string; data: string }>();
  const ces = await nelCestino(c, { personaId: acc.personaId, tabella: 'eventi', id: da, titolo: [via?.tit || via?.tipo, via?.data, 'unito a un altro'].filter(Boolean).join(' · '), unitoA: id });
  await db.batch([
    ces.istruzione,
    /* il sintomo: le medicine prese e com'è andato passano a chi resta (dove c'è già la stessa medicina, o un altro «finito», vince chi resta) */
    db.prepare('UPDATE sintomo_medicine SET evento_id = ?1 WHERE evento_id = ?2 AND NOT EXISTS (SELECT 1 FROM sintomo_medicine m WHERE m.evento_id = ?1 AND m.farmaco_id = sintomo_medicine.farmaco_id)').bind(id, da),
    db.prepare("UPDATE decorso SET evento_id = ?1 WHERE evento_id = ?2 AND andamento <> 'inizio' AND NOT (andamento = 'finito' AND EXISTS (SELECT 1 FROM decorso d WHERE d.evento_id = ?1 AND d.andamento = 'finito'))").bind(id, da),
    db.prepare(`UPDATE eventi SET
        testo = CASE WHEN (SELECT testo FROM eventi WHERE id = ?2) = '' THEN testo
                     WHEN testo = '' THEN (SELECT testo FROM eventi WHERE id = ?2)
                     ELSE testo || char(10) || char(10) || (SELECT testo FROM eventi WHERE id = ?2) END,
        ora = CASE WHEN ora = '' THEN (SELECT ora FROM eventi WHERE id = ?2) ELSE ora END,
        dove = CASE WHEN dove = '' THEN (SELECT dove FROM eventi WHERE id = ?2) ELSE dove END,
        chi = CASE WHEN chi = '' THEN (SELECT chi FROM eventi WHERE id = ?2) ELSE chi END,
        medico_id = COALESCE(medico_id, (SELECT medico_id FROM eventi WHERE id = ?2)),
        -- 0042: ciò che chi resta non ha, lo prende dall'altro (l'ora vince sul momento)
        momento = CASE WHEN momento <> '' OR ora <> '' OR (SELECT ora FROM eventi WHERE id = ?2) <> '' THEN momento ELSE (SELECT momento FROM eventi WHERE id = ?2) END,
        data_fine = CASE WHEN data_fine IS NULL AND data_precisa = 'giorno' AND (SELECT data_fine FROM eventi WHERE id = ?2) >= data THEN (SELECT data_fine FROM eventi WHERE id = ?2) ELSE data_fine END,
        genere = CASE WHEN genere = '' THEN (SELECT genere FROM eventi WHERE id = ?2) ELSE genere END,
        accompagna = CASE WHEN accompagna = '' THEN (SELECT accompagna FROM eventi WHERE id = ?2) ELSE accompagna END,
        canale = CASE WHEN canale = '' THEN (SELECT canale FROM eventi WHERE id = ?2) ELSE canale END,
        indirizzo = CASE WHEN indirizzo = '' THEN (SELECT indirizzo FROM eventi WHERE id = ?2) ELSE indirizzo END,
        telefono = CASE WHEN telefono = '' THEN (SELECT telefono FROM eventi WHERE id = ?2) ELSE telefono END,
        codice = CASE WHEN codice = '' THEN (SELECT codice FROM eventi WHERE id = ?2) ELSE codice END,
        rimedio = CASE WHEN rimedio = '' THEN (SELECT rimedio FROM eventi WHERE id = ?2) ELSE rimedio END,
        link_immagini = CASE WHEN link_immagini = '' THEN (SELECT link_immagini FROM eventi WHERE id = ?2) ELSE link_immagini END,
        percorso_id = CASE WHEN percorso_id = ?2 THEN NULL ELSE percorso_id END,
        origine_id = ?3
      WHERE id = ?1`).bind(id, da, nuova),
    // 0042: i medici di tutte e due le visite, le domande e i percorsi che puntavano a quella tolta
    db.prepare(`INSERT INTO eventi_medici (persona_id, evento_id, medico_id, ordine)
      SELECT persona_id, ?1, medico_id, 100 FROM (SELECT persona_id, medico_id FROM eventi_medici WHERE evento_id = ?2
        UNION SELECT persona_id, medico_id FROM eventi WHERE id = ?2 AND medico_id IS NOT NULL)
      WHERE medico_id <> COALESCE((SELECT medico_id FROM eventi WHERE id = ?1), '') ON CONFLICT DO NOTHING`).bind(id, da),
    db.prepare('UPDATE domande SET risposta_in = ?1 WHERE risposta_in = ?2').bind(id, da),
    db.prepare('UPDATE eventi SET percorso_id = ?1 WHERE percorso_id = ?2 AND id <> ?1').bind(id, da),
    db.prepare('UPDATE scadenze SET percorso_id = ?1 WHERE percorso_id = ?2').bind(id, da),
    db.prepare('UPDATE misure SET evento_id = ?1 WHERE evento_id = ?2').bind(id, da),
    // 0043: chi doveva portare il passo tolto porta quello che resta (se non c'era già: la doppia se ne va con lui)
    db.prepare('UPDATE cartellina SET evento_id = ?1 WHERE evento_id = ?2 AND NOT EXISTS (SELECT 1 FROM cartellina k WHERE k.scadenza_id = cartellina.scadenza_id AND k.evento_id = ?1)').bind(id, da),
    db.prepare('UPDATE allegati SET evento_id = ?1 WHERE evento_id = ?2').bind(id, da),
    db.prepare(`INSERT INTO eventi_aree (evento_id, persona_id, area_id, ordine)
      SELECT ?1, persona_id, area_id, ordine + 100 FROM eventi_aree WHERE evento_id = ?2 ON CONFLICT DO NOTHING`).bind(id, da),
    db.prepare(`INSERT INTO eventi_collegati (a, b)
      SELECT CASE WHEN altro < ?1 THEN altro ELSE ?1 END, CASE WHEN altro < ?1 THEN ?1 ELSE altro END FROM
        (SELECT CASE WHEN a = ?2 THEN b ELSE a END AS altro FROM eventi_collegati WHERE a = ?2 OR b = ?2)
      WHERE altro <> ?1 ON CONFLICT DO NOTHING`).bind(id, da),
    db.prepare('UPDATE eventi SET origine_id = ?1 WHERE origine_id = ?2 AND id <> ?1').bind(id, da),
    // origini in più: cio' che nasceva dall'evento tolto nasce da quello che resta, e viceversa
    db.prepare(`INSERT INTO provenienze (persona_id, da_id, evento_id, scadenza_id)
      SELECT persona_id, ?1, evento_id, scadenza_id FROM provenienze WHERE da_id = ?2 AND (evento_id IS NULL OR evento_id <> ?1) ON CONFLICT DO NOTHING`).bind(id, da),
    db.prepare(`INSERT INTO provenienze (persona_id, da_id, evento_id)
      SELECT persona_id, da_id, ?1 FROM provenienze WHERE evento_id = ?2 AND da_id <> ?1 ON CONFLICT DO NOTHING`).bind(id, da),
    // l'impegno chiuso da `da` ora è chiuso da `id`: il giorno del fatto (e dei passi chiusi con lui) è il suo
    db.prepare(`UPDATE passaggi SET fatto_il = (SELECT data FROM eventi WHERE id = ?1) WHERE stato = 'fatto' AND (chiave = 'fatto' OR automatico = 1)
      AND scadenza_id IN (SELECT id FROM scadenze WHERE evento_id = ?2)`).bind(id, da),
    db.prepare('UPDATE scadenze SET evento_id = ?1, fatto_il = (SELECT data FROM eventi WHERE id = ?1) WHERE evento_id = ?2').bind(id, da),
    // cio' che dell'evento tolto non si deve perdere: esito segnato, collegamenti, richieste, nome e
    // «concluso» del percorso, unioni di percorsi (quello che c'è già su chi resta vince)
    db.prepare(`INSERT INTO esiti_evento (evento_id, persona_id, stato, segnato)
      SELECT ?1, persona_id, stato, segnato FROM esiti_evento WHERE evento_id = ?2 ON CONFLICT DO NOTHING`).bind(id, da),
    db.prepare(`UPDATE collegamenti SET da_evento = ?1 WHERE da_evento = ?2 AND NOT EXISTS (SELECT 1 FROM collegamenti c2 WHERE c2.da_evento = ?1
      AND (c2.a_scadenza = collegamenti.a_scadenza OR c2.a_allegato = collegamenti.a_allegato OR c2.a_farmaco = collegamenti.a_farmaco))`).bind(id, da),
    db.prepare(`INSERT INTO richieste_valori (persona_id, evento_id, da_id, analita_id)
      SELECT persona_id, ?1, da_id, analita_id FROM richieste_valori WHERE evento_id = ?2 AND da_id <> ?1 ON CONFLICT DO NOTHING`).bind(id, da),
    db.prepare(`INSERT INTO richieste_valori (persona_id, evento_id, da_id, analita_id)
      SELECT persona_id, evento_id, ?1, analita_id FROM richieste_valori WHERE da_id = ?2 AND evento_id <> ?1 ON CONFLICT DO NOTHING`).bind(id, da),
    db.prepare(`INSERT INTO nomi_percorso (radice_id, persona_id, nome, modificato)
      SELECT ?1, persona_id, nome, modificato FROM nomi_percorso WHERE radice_id = ?2 ON CONFLICT DO NOTHING`).bind(id, da),
    db.prepare(`INSERT INTO percorsi_conclusi (radice_id, persona_id, concluso)
      SELECT ?1, persona_id, concluso FROM percorsi_conclusi WHERE radice_id = ?2 ON CONFLICT DO NOTHING`).bind(id, da),
    db.prepare('UPDATE unioni_percorso SET tronco_id = ?1 WHERE tronco_id = ?2 AND ramo_id <> ?1').bind(id, da),
    db.prepare('UPDATE unioni_percorso SET ramo_id = ?1 WHERE ramo_id = ?2 AND tronco_id <> ?1 AND attacco_id <> ?1').bind(id, da),
    db.prepare('UPDATE unioni_percorso SET attacco_id = ?1 WHERE attacco_id = ?2 AND ramo_id <> ?1').bind(id, da),
    db.prepare('UPDATE scadenze SET origine_id = ?1 WHERE origine_id = ?2').bind(id, da),
    db.prepare('UPDATE farmaci SET font_id = ?1 WHERE font_id = ?2').bind(id, da),
    db.prepare('UPDATE farmaci_fasi SET font_id = ?1 WHERE font_id = ?2').bind(id, da),
    db.prepare('UPDATE problemi SET font_id = ?1 WHERE font_id = ?2').bind(id, da),
    // i legami delle condizioni (0024) passano a chi resta
    db.prepare(`INSERT INTO problemi_eventi (persona_id, problema_id, evento_id)
      SELECT persona_id, problema_id, ?1 FROM problemi_eventi WHERE evento_id = ?2 ON CONFLICT DO NOTHING`).bind(id, da),
    db.prepare(`INSERT INTO problemi_scartati (persona_id, problema_id, evento_id)
      SELECT persona_id, problema_id, ?1 FROM problemi_scartati WHERE evento_id = ?2 ON CONFLICT DO NOTHING`).bind(id, da),
    db.prepare('DELETE FROM eventi WHERE id = ?').bind(da),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'eventi/' + id, dettaglio: { unito: da, cestino: ces.id } }),
  ]);
  await forseAvvisa(c, acc.personaId, acc.spazioId);
  const [ev] = await caricaEventi(db, acc.personaId, id);
  return c.json(ev);
});

/** Colonne di un allegato, le stesse ovunque si leggano (eventi, agenda, documenti). */
export const COLONNE_ALLEGATO = 'a.id, a.tipo_doc, a.etichetta, a.data_doc, a.emesso_da, a.medico_id, a.valido_fino, a.note, a.nome_file, a.mime, a.byte, a.sha256, a.caricato, a.chiave, a.versione, a.sostituito_da';
export const comeAllegato = <T extends { chiave: string | null }>(r: T) => {
  const { chiave, ...resto } = r;
  return { ...resto, disponibile: chiave !== null };
};

/** Quanto può tenere una scheda, cestino compreso: tanti anni di referti e lastre, non un magazzino. */
export const MAX_BYTE_SCHEDA = 5 * 1024 ** 3;
export const MAX_FILE_SCHEDA = 5000;
export async function spazioFinito(db: D1Database, personaId: string, inArrivo: number): Promise<boolean> {
  const [ora, mese] = await db.batch([
    db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(byte), 0) AS b FROM allegati WHERE persona_id = ? AND chiave IS NOT NULL').bind(personaId),
    /* ciò che è stato caricato negli ultimi 30 giorni, anche se poi tolto: il cestino occupa ancora */
    db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(json_extract(dettaglio, '$.byte')), 0) AS b FROM registro_accessi
      WHERE persona_id = ? AND azione = 'creazione' AND risorsa LIKE 'allegati/%' AND quando > ?`).bind(personaId, new Date(Date.now() - 30 * 86_400_000).toISOString()),
  ]);
  return [ora, mese].some((r) => { const x = r!.results[0] as { n: number; b: number }; return x.n >= MAX_FILE_SCHEDA || x.b + inArrivo > MAX_BYTE_SCHEDA; });
}

/** Descrizione del documento nei parametri del caricamento (?tipo_doc=&etichetta=&data_doc=...). */
const DescrizioneCaricamento = DatiDocumento.partial();

/**
 * Salva un file come documento: sotto un evento, sotto un impegno o da solo (padre null).
 * Unico punto che scrive allegati: stessi controlli (tipo dai primi byte,
 * file non vuoto), stessa chiave logica, stessa impronta, per tutti.
 * La descrizione arriva nei parametri della richiesta; si può cambiare dopo (PATCH).
 */
export async function salvaAllegato(
  c: Context<Contesto>,
  acc: { personaId: string; spazioId: string },
  padre: { colonna: 'evento_id' | 'scadenza_id'; id: string; tipo?: TipoDocumento; data?: string | null; titolo?: string; da?: string } | null,
  /** 0041: versione nuova di un documento in uso; ne prende il posto (collegamento compreso), la vecchia resta dentro */
  sostituisce?: { id: string; versione: number; tipo_doc: TipoDocumento; etichetta: string; emesso_da: string; medico_id: string | null },
): Promise<Response> {
  /* 19 · blocco 2.3: nome del file e descrizione (titolo, note…) arrivano nell'intestazione X-Descrizione, mai nella
     query string, che finisce nei log. È JSON codificato con encodeURIComponent. */
  let q: Record<string, string> = {};
  try { const h = c.req.header('x-descrizione'); if (h) q = JSON.parse(decodeURIComponent(h)) as Record<string, string>; } catch { return c.json({ errore: 'Descrizione del file non leggibile' }, 400); }
  if (Object.keys(c.req.query()).length) return c.json({ errore: 'La descrizione del file va nell’intestazione, non nell’indirizzo' }, 400);
  if (await inProva(c.env.DB, acc.spazioId)) return c.json(E_DI_PROVA, 409);
  const desc = DescrizioneCaricamento.safeParse(Object.fromEntries(Object.entries(q).filter(([k]) => k !== 'nome').map(([k, v]) => [k, v === '' && (k === 'data_doc' || k === 'valido_fino' || k === 'medico_id') ? null : v])));
  if (!desc.success) return c.json({ errore: primoErrore(desc.error) }, 400);
  const m = desc.data;
  if (m.medico_id && !(await dellaPersona(c.env.DB, 'medici', m.medico_id, acc.personaId))) return c.json({ errore: 'Medico non valido' }, 400);

  const dati = await c.req.arrayBuffer();
  if (dati.byteLength === 0) return c.json({ errore: 'File vuoto' }, 400);
  if (await spazioFinito(c.env.DB, acc.personaId, dati.byteLength)) return c.json({ errore: 'Questa scheda ha finito lo spazio per i documenti: togli quelli che non servono, o scrivi a supporto@quadroclinico.it' }, 413);
  const tipo = tipoDaiByte(new Uint8Array(dati), q.nome ?? '');
  if (!tipo) return c.json({ errore: `Tipo di file non ammesso: ${TIPI_AMMESSI}` }, 415);

  const id = nuovoId('al');
  const chiave = `persone/${acc.personaId}/allegati/${id}.${tipo.ext}`;
  const impronta = await sha256Byte(dati);
  const nome = nomePulito(q.nome ?? '');
  const ora = new Date().toISOString();
  // senza descrizione si eredita dal padre: un file sotto una visita è il suo referto, con la sua data
  const tipoDoc = m.tipo_doc ?? sostituisce?.tipo_doc ?? padre?.tipo ?? 'altro';
  const etichetta = m.etichetta ?? sostituisce?.etichetta ?? padre?.titolo ?? '';
  const dataDoc = m.data_doc !== undefined ? m.data_doc : sostituisce ? null : padre?.data ?? null;
  const emesso = m.emesso_da ?? sostituisce?.emesso_da ?? padre?.da ?? '';
  const medico = m.medico_id !== undefined ? m.medico_id : sostituisce?.medico_id ?? null;
  // il titolo è quello che si legge nell'archivio: mai vuoto, e mai solo il nome del file
  if (!etichetta.trim()) return c.json({ errore: 'Serve un titolo per il documento (per esempio «Referto ecografia addome»)' }, 400);

  await c.env.FILES.put(chiave, dati, {
    httpMetadata: { contentType: tipo.mime },
    customMetadata: { sha256: impronta },
    sha256: impronta, // R2 verifica l'integrita' all'arrivo
  });
  await copiaFile(c.env, chiave, dati);   // 19 · blocco 6: copia cifrata
  try {
    const col = padre ? `, ${padre.colonna}` : '';
    const ordine = padre ? `(SELECT COUNT(*) FROM allegati WHERE ${padre.colonna} = ?)` : '0';
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO allegati (id, persona_id${col}, ordine, tipo_doc, etichetta, data_doc, emesso_da, medico_id, valido_fino, note, nome_file, chiave, mime, byte, sha256, caricato, versione)
         VALUES (?, ?${padre ? ', ?' : ''}, ${ordine}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(id, acc.personaId, ...(padre ? [padre.id, padre.id] : []), tipoDoc, etichetta, dataDoc, emesso, medico, m.valido_fino ?? null, m.note ?? '',
        nome, chiave, tipo.mime, dati.byteLength, impronta, ora, sostituisce ? sostituisce.versione + 1 : 1),
      /* la vecchia resta, staccata da ciò a cui era attaccata (ora c'è la nuova) e segnata come sostituita */
      ...(sostituisce ? [c.env.DB.prepare('UPDATE allegati SET sostituito_da = ?, evento_id = NULL, scadenza_id = NULL WHERE id = ? AND sostituito_da IS NULL').bind(id, sostituisce.id),
        /* 0043: nella cartellina si porta la versione in uso, ancora da prendere */
        c.env.DB.prepare('UPDATE cartellina SET allegato_id = ?, preso = 0 WHERE allegato_id = ?').bind(id, sostituisce.id)] : []),
      // un'impegnativa, un referto o una fattura fanno avanzare i passaggi dell'impegno (o degli impegni chiusi da questo evento)
      ...(padre && !sostituisce && PASSAGGIO_DEL_DOCUMENTO[tipoDoc] && (padre.colonna === 'scadenza_id' || PASSAGGIO_DEL_DOCUMENTO[tipoDoc] === 'referto')
        ? [istruzioneSpunta(c.env.DB, padre.colonna === 'scadenza_id' ? { scadenzaId: padre.id } : { eventoId: padre.id }, PASSAGGIO_DEL_DOCUMENTO[tipoDoc]!, null, id)] : []),
      voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: 'allegati/' + id, dettaglio: { byte: dati.byteLength, mime: tipo.mime } }),
    ]);
  } catch (e) {
    await c.env.FILES.delete(chiave); // niente file senza riga nel database
    throw e;
  }
  // si restituisce cio' che è stato salvato, riletto dal database
  const r = await c.env.DB.prepare(`SELECT a.evento_id, a.scadenza_id, ${COLONNE_ALLEGATO} FROM allegati a WHERE a.id = ?`)
    .bind(id).first<Omit<Allegato, 'disponibile'> & { chiave: string | null; evento_id: string | null; scadenza_id: string | null }>();
  return c.json(comeAllegato(r!), 201);
}

/** Nome leggibile allo scaricamento: «2026-11-16 Referto ecografia addome – Poliambulatorio San Marco.pdf». */
export function nomeScaricamento(a: { tipo_doc: string; etichetta: string; data_doc: string | null; emesso_da: string; nome_file: string; caricato: string | null; chiave: string | null }): string {
  const ext = (a.chiave ?? a.nome_file).split('.').pop()?.toLowerCase() ?? 'pdf';
  const data = a.data_doc ?? a.caricato?.slice(0, 10) ?? '';
  const titolo = a.etichetta || TIPI_DOCUMENTO[a.tipo_doc as TipoDocumento] || 'Documento';
  const pulito = (t: string) => t.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  return pulito(`${data} ${titolo}${a.emesso_da ? ` – ${a.emesso_da}` : ''}`).slice(0, 150) + `.${ext}`;
}

/**
 * Caricamento: il corpo della richiesta è il file stesso (niente multipart),
 * nome ed etichetta nella query.
 */
eventi.post('/eventi/:id/allegati', limiteAllegato, async (c) => {
  const eventoId = c.req.param('id');
  const acc = await accessoEvento(c, eventoId, 'scrivere');
  if (acc instanceof Response) return acc;
  const e = await c.env.DB.prepare('SELECT tipo, tit, data, dove FROM eventi WHERE id = ?').bind(eventoId).first<{ tipo: string; tit: string; data: string; dove: string }>();
  return salvaAllegato(c, acc, { colonna: 'evento_id', id: eventoId, tipo: ['visita', 'esame', 'imaging'].includes(e!.tipo) ? 'referto' : 'altro', titolo: e!.tit, data: e!.data, da: e!.dove });
});

export async function allegatoConAccesso(c: Context<Contesto>, id: string, serve: Capacita) {
  const a = await c.env.DB.prepare('SELECT id, persona_id, tipo_doc, etichetta, data_doc, emesso_da, nome_file, mime, caricato, chiave FROM allegati WHERE id = ?')
    .bind(id).first<{ id: string; persona_id: string; tipo_doc: string; etichetta: string; data_doc: string | null; emesso_da: string; nome_file: string; mime: string; caricato: string | null; chiave: string | null }>();
  if (!a) return { risposta: c.json(NON_TROVATO, 404) };
  const acc = await accessoPersona(c, a.persona_id, serve);
  if (acc instanceof Response) return { risposta: acc };
  /* un file che fa da prova di un consenso (anche revocato) non si toglie, non si cambia e non si sostituisce (doc 19, blocco 1; 17/12/2026) */
  if (serve !== 'leggere' && await c.env.DB.prepare('SELECT 1 FROM consensi WHERE persona_id = ? AND allegati LIKE ? LIMIT 1').bind(acc.personaId, `%"${a.id}"%`).first())
    return { risposta: c.json({ errore: 'Questo documento è la prova di un consenso: non si può togliere né cambiare' }, 409) };
  return { a, acc };
}

/**
 * Scaricamento. Le intestazioni impediscono che un file venga eseguito come
 * pagina del nostro sito (sandbox, nosniff) e che resti in cache.
 * ?vedi=1 per aprirlo nel browser invece di scaricarlo.
 */
eventi.get('/allegati/:id', async (c) => {
  const r = await allegatoConAccesso(c, c.req.param('id'), 'leggere');
  if ('risposta' in r) return r.risposta;
  const { a, acc } = r;
  if (!a.chiave) return c.json({ errore: 'File non ancora caricato' }, 404);
  const obj = await c.env.FILES.get(a.chiave);
  if (!obj) return c.json({ errore: 'File non trovato' }, 404);
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: 'allegati/' + a.id });
  // PDF e immagini si possono aprire nel browser; i documenti Word si scaricano e basta
  const modo = c.req.query('vedi') === '1' && /^(application\/pdf|image\/)/.test(a.mime) ? 'inline' : 'attachment';
  return new Response(obj.body, {
    headers: {
      'Content-Type': a.mime,
      'Content-Length': String(obj.size),
      'Content-Disposition': `${modo}; filename*=UTF-8''${encodeURIComponent(nomeScaricamento(a))}`,
      'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  });
});

eventi.delete('/allegati/:id', async (c) => {
  const r = await allegatoConAccesso(c, c.req.param('id'), 'scrivere');
  if ('risposta' in r) return r.risposta;
  const { a, acc } = r;
  /* ?tutte=1: «Elimina il documento» si porta via anche le versioni di prima, e dal cestino tornano insieme. Senza, si toglie
     solo questa versione e quella di prima torna in uso (23/12/2026: eliminando ricompariva il file vecchio). */
  const vecchie: string[] = [];
  if (c.req.query('tutte') === '1') for (let cerca = a.id; vecchie.length < 100;) {
    const p = await c.env.DB.prepare('SELECT id FROM allegati WHERE sostituito_da = ? AND persona_id = ?').bind(cerca, acc.personaId).first<{ id: string }>();
    if (!p) break;
    vecchie.push(p.id); cerca = p.id;
  }
  const ces = await nelCestino(c, { personaId: acc.personaId, tabella: 'allegati', id: a.id, titolo: a.etichetta || a.nome_file || 'documento', insieme: vecchie.map((v) => ['allegati', v]) });
  await c.env.DB.batch([
    ces.istruzione,
    /* 0041: se era la versione nuova di un documento, quella di prima torna in uso dove stava questa (il resto lo fa ON DELETE SET NULL) */
    c.env.DB.prepare(`UPDATE allegati SET evento_id = (SELECT evento_id FROM allegati WHERE id = ?1), scadenza_id = (SELECT scadenza_id FROM allegati WHERE id = ?1)
                      WHERE sostituito_da = ?1`).bind(a.id),
    c.env.DB.prepare('UPDATE cartellina SET allegato_id = (SELECT id FROM allegati WHERE sostituito_da = ?1), preso = 0 WHERE allegato_id = ?1 AND EXISTS (SELECT 1 FROM allegati WHERE sostituito_da = ?1)').bind(a.id),
    ...[a.id, ...vecchie].map((v) => c.env.DB.prepare('DELETE FROM allegati WHERE id = ?').bind(v)),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'eliminazione', risorsa: 'allegati/' + a.id, dettaglio: { cestino: ces.id, ...(vecchie.length ? { versioni: vecchie.length + 1 } : {}) } }),
  ]);
  await forseAvvisa(c, acc.personaId, acc.spazioId);
  return c.json({ eliminato: true, cestino: ces.id });
});
