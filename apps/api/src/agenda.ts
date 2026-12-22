/*
 * Agenda: impegni da fare o già fissati. Vedi il commento su NuovoImpegno in
 * packages/shared per le regole (data contro entro, note contro porta, per_id).
 */
import { Hono } from 'hono';
import type { z } from 'zod';
import { leggiDaCompletare, ChiudiImpegno, FissaImpegno, ModificaImpegno, NonSiFa, NuovoImpegno, TIPI_CON_PASSAGGI, type Allegato, type Impegno, type VoceCartellina } from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { nuovoId } from './cripto';
import { accessoPersona, accessoRiga, dellaPersona, leggiJson, limiteJson, oggiRoma, primoErrore } from './comuni';
import { COLONNE_ALLEGATO, giornoPerOrdine, limiteAllegato, salvaAllegato } from './eventi';
import { registra, voceRegistro } from './registro';
import { forseAvvisa, nelCestino } from './cestino';
import { ERRORE_SEDUTA, sedutaDi } from './terapie';
import { annullaFatto, caricaPassaggi, canaleAbituale, istruzioneSpunta, istruzioniCambioCanale, istruzioniModello } from './passaggi';

import { caricaProvenienze, controllaOrigini, istruzioniProvenienze } from './provenienze';
export const agenda = new Hono<Contesto>();
for (const p of ['/persone/:id/agenda', '/agenda/*', '/eventi/:id/da-fare']) agenda.use(p, richiediUtente);

type Riga = Omit<Impegno, 'aree' | 'allegati' | 'fatto' | 'passaggi' | 'anche_da' | 'anche_per' | 'da_completare' | 'cartellina'> & { fatto: number; da_completare: string };

export async function caricaImpegni(db: D1Database, personaId: string, opz: { soloId?: string; stato?: 'aperti' | 'fatti' | 'tutti' } = {}): Promise<Impegno[]> {
  const cond = ['s.persona_id = ?'];
  const val: string[] = [personaId];
  if (opz.soloId) { cond.push('s.id = ?'); val.push(opz.soloId); }
  if (opz.stato === 'aperti') cond.push('s.fatto = 0 AND s.non_si_fa IS NULL');
  if (opz.stato === 'fatti') cond.push('s.fatto = 1');
  const w = cond.join(' AND ');
  const [base, aree, all, cart] = await db.batch([
    // aperti: prima i più vicini (data fissata o finestra), senza data in fondo; fatti: dal più recente
    db.prepare(`SELECT s.id, s.tit, s.tipo, s.disciplina, s.data, s.entro, s.ora, s.dove, s.chi, s.note, s.porta, s.domande,
                s.origine_id, s.per_id, s.medico_id, s.fatto, s.evento_id, s.fatto_il, s.canale, s.priorita,
                s.preparazione, s.indirizzo, s.telefono, s.codice, s.nre, s.nre_scade, s.accompagna, s.costo_cent,
                s.non_si_fa, s.non_si_fa_motivo, s.non_si_fa_nota,
                s.genere, s.da_completare, s.deciso_da, s.percorso_id, s.percorso_nome, s.ricetta_gruppo FROM scadenze s WHERE ${w}
                ORDER BY s.fatto, CASE WHEN s.fatto = 0 THEN COALESCE(s.data, s.entro) IS NULL END,
                         CASE WHEN s.fatto = 0 THEN COALESCE(s.data, s.entro) END,
                         CASE WHEN s.fatto = 1 THEN COALESCE(s.data, s.entro) END DESC, s.id`).bind(...val),
    db.prepare(`SELECT x.scadenza_id AS id, x.area_id AS v FROM scadenze_aree x JOIN scadenze s ON s.id = x.scadenza_id WHERE ${w} ORDER BY x.ordine`).bind(...val),
    db.prepare(`SELECT a.scadenza_id AS sid, ${COLONNE_ALLEGATO}
                FROM allegati a JOIN scadenze s ON s.id = a.scadenza_id WHERE ${w} ORDER BY a.ordine`).bind(...val),
    db.prepare(`SELECT k.scadenza_id AS id, k.genere, COALESCE(k.evento_id, k.allegato_id, k.analita_id) AS rif, k.preso FROM cartellina k JOIN scadenze s ON s.id = k.scadenza_id WHERE ${w} ORDER BY k.ordine, k.id`).bind(...val),
  ]);
  const cartDi = new Map<string, VoceCartellina[]>();
  for (const r of (cart?.results ?? []) as { id: string; genere: VoceCartellina['genere']; rif: string | null; preso: number }[])
    cartDi.set(r.id, [...(cartDi.get(r.id) ?? []), { genere: r.genere, rif: r.rif, preso: Boolean(r.preso) }]);
  const areeDi = new Map<string, string[]>();
  for (const r of (aree?.results ?? []) as { id: string; v: string }[]) areeDi.set(r.id, [...(areeDi.get(r.id) ?? []), r.v]);
  const allDi = new Map<string, Allegato[]>();
  for (const r of (all?.results ?? []) as (Omit<Allegato, 'disponibile'> & { sid: string; chiave: string | null })[]) {
    const { sid, chiave, ...a } = r;
    allDi.set(sid, [...(allDi.get(sid) ?? []), { ...a, disponibile: chiave !== null }]);
  }
  const righe = (base?.results ?? []) as Riga[];
  const passi = await caricaPassaggi(db, righe.map((r) => r.id));
  const prov = (await caricaProvenienze(db, personaId)).impegni;
  const anchePer = new Map<string, string[]>();
  for (const x of (await db.prepare('SELECT scadenza_id, per_id FROM preparativi WHERE persona_id = ? ORDER BY per_id').bind(personaId).all<{ scadenza_id: string; per_id: string }>()).results)
    anchePer.set(x.scadenza_id, [...(anchePer.get(x.scadenza_id) ?? []), x.per_id]);
  return righe.map((r) => ({ ...r, da_completare: leggiDaCompletare(r.da_completare), fatto: Boolean(r.fatto), aree: areeDi.get(r.id) ?? [], allegati: allDi.get(r.id) ?? [], cartellina: cartDi.get(r.id) ?? [], passaggi: passi.get(r.id) ?? [],
    anche_da: (prov.get(r.id) ?? []).filter((x) => x !== r.origine_id), anche_per: (anchePer.get(r.id) ?? []).filter((x) => x !== r.per_id) }));
}

async function areeValide(db: D1Database, personaId: string, aree: string[]): Promise<boolean> {
  const u = [...new Set(aree)];
  if (!u.length) return true;
  const r = await db.prepare(`SELECT COUNT(*) AS n FROM aree WHERE persona_id = ? AND id IN (${u.map(() => '?').join(',')})`).bind(personaId, ...u).first<{ n: number }>();
  return r?.n === u.length;
}

/** Chi prepara chi non deve chiudere un giro: risalendo da `per` (ciò che viene preparato) non si arriva a nessuno di `da`. */
async function creaCiclo(db: D1Database, personaId: string, da: string[], per: string[]): Promise<boolean> {
  const archi = await db.prepare(`SELECT id AS da, per_id AS per FROM scadenze WHERE persona_id = ?1 AND per_id IS NOT NULL
    UNION SELECT scadenza_id, per_id FROM preparativi WHERE persona_id = ?1`).bind(personaId).all<{ da: string; per: string }>();
  const su = new Map<string, string[]>();
  for (const x of archi.results) su.set(x.da, [...(su.get(x.da) ?? []), x.per]);
  const visti = new Set<string>(), coda = [...per];
  while (coda.length) {
    const cur = coda.pop()!;
    if (da.includes(cur)) return true;
    if (visti.has(cur)) continue;
    visti.add(cur); coda.push(...(su.get(cur) ?? []));
  }
  return false;
}

/** Cose già in agenda che vanno fatte prima di `per`: chi preparava già altro non lo perde (0046). */
export const istruzioniAspetta = (db: D1Database, personaId: string, ids: string[], per: string): D1PreparedStatement[] => [...new Set(ids)].flatMap((id) => [
  db.prepare('UPDATE scadenze SET per_id = ? WHERE id = ? AND per_id IS NULL').bind(per, id),
  db.prepare('INSERT INTO preparativi (persona_id, scadenza_id, per_id) SELECT ?, id, ? FROM scadenze WHERE id = ? AND per_id <> ? ON CONFLICT DO NOTHING').bind(personaId, per, id, per),
]);
const righePreparativi = (db: D1Database, personaId: string, id: string, anche: string[], principale: string | null): D1PreparedStatement[] => [
  db.prepare('DELETE FROM preparativi WHERE scadenza_id = ?').bind(id),
  ...[...new Set(anche)].filter((x) => x !== principale).map((x) => db.prepare('INSERT INTO preparativi (persona_id, scadenza_id, per_id) VALUES (?, ?, ?)').bind(personaId, id, x)),
];

/** Riferimenti: aree, visita d'origine, impegno preparato. Tutti della stessa persona. */
export async function riferimenti(db: D1Database, personaId: string, m: { aree?: string[] | undefined; origine_id?: string | null | undefined; anche_da?: string[] | undefined; per_id?: string | null | undefined; anche_per?: string[] | undefined; aspetta?: string[] | undefined; medico_id?: string | null | undefined;
  deciso_da?: string | null | undefined; percorso_id?: string | null | undefined; percorso_nome?: string | undefined; cartellina?: VoceCartellina[] | undefined }, id?: string): Promise<string | null> {
  if (m.aree && !(await areeValide(db, personaId, m.aree))) return 'Area non valida';
  if (m.origine_id && !(await dellaPersona(db, 'eventi', m.origine_id, personaId))) return "Visita d'origine non valida";
  if (m.anche_da) { const e = await controllaOrigini(db, personaId, m.anche_da); if (e) return e; }
  if (m.medico_id && !(await dellaPersona(db, 'medici', m.medico_id, personaId))) return 'Medico non valido';
  if (m.deciso_da && !(await dellaPersona(db, 'medici', m.deciso_da, personaId))) return 'Medico non valido';
  if (m.percorso_id && !(await dellaPersona(db, 'eventi', m.percorso_id, personaId))) return 'Percorso non valido';
  for (const v of m.cartellina ?? []) if (v.rif && !(await dellaPersona(db, TABELLA_VOCE[v.genere as keyof typeof TABELLA_VOCE], v.rif, personaId))) return 'Cosa da portare non valida';
  if (m.percorso_id && m.percorso_nome) return 'O sta in un percorso che c’è già o ne apre uno nuovo';
  const per = [...(m.per_id ? [m.per_id] : []), ...(m.anche_per ?? [])];
  if (id && per.includes(id)) return 'Un impegno non può preparare se stesso';
  for (const x of per) if (!(await dellaPersona(db, 'scadenze', x, personaId))) return 'Impegno collegato non valido';
  if (m.aspetta?.length) {
    for (const x of m.aspetta) if (!(await dellaPersona(db, 'scadenze', x, personaId))) return 'Impegno collegato non valido';
    const q = m.aspetta.map(() => '?').join(',');
    if (await db.prepare(`SELECT 1 FROM scadenze WHERE id IN (${q}) AND (fatto = 1 OR non_si_fa IS NOT NULL)`).bind(...m.aspetta).first()) return 'Si aspetta solo una cosa ancora da fare';
  }
  if (per.length && await creaCiclo(db, personaId, [...(id ? [id] : []), ...(m.aspetta ?? [])], per)) return 'Collegamento circolare fra impegni';
  return null;
}

function righeAree(db: D1Database, id: string, personaId: string, aree: string[]): D1PreparedStatement[] {
  return [
    db.prepare('DELETE FROM scadenze_aree WHERE scadenza_id = ?').bind(id),
    ...[...new Set(aree)].map((a, i) => db.prepare('INSERT INTO scadenze_aree (scadenza_id, persona_id, area_id, ordine) VALUES (?, ?, ?, ?)').bind(id, personaId, a, i)),
  ];
}

const TABELLA_VOCE = { passo: 'eventi', documento: 'allegati', parametro: 'analiti' } as const;
function righeCartellina(db: D1Database, id: string, personaId: string, voci: VoceCartellina[]): D1PreparedStatement[] {
  return [
    db.prepare('DELETE FROM cartellina WHERE scadenza_id = ?').bind(id),
    ...voci.map((v, i) => db.prepare('INSERT INTO cartellina (id, persona_id, scadenza_id, genere, evento_id, allegato_id, analita_id, preso, ordine) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(nuovoId('ca'), personaId, id, v.genere, v.genere === 'passo' ? v.rif : null, v.genere === 'documento' ? v.rif : null, v.genere === 'parametro' ? v.rif : null, v.preso ? 1 : 0, i)),
  ];
}

/* ------------------------------------------------------------ lettura */

/** ?stato=aperti (predefinito) | fatti | tutti */
agenda.get('/persone/:id/agenda', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const stato = c.req.query('stato') ?? 'aperti';
  if (stato !== 'aperti' && stato !== 'fatti' && stato !== 'tutti') return c.json({ errore: 'Stato non valido' }, 400);
  const lista = await caricaImpegni(c.env.DB, acc.personaId, { stato });
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: `persone/${acc.personaId}/agenda`, dettaglio: { righe: lista.length } });
  return c.json(lista);
});

/* ---------------------------------------------------------- scrittura */

/** Le istruzioni che creano un impegno con i suoi passaggi: le usano la rotta semplice e il racconto di una visita (visite.ts). */
export async function inserisciImpegno(db: D1Database, personaId: string, id: string, m: z.output<typeof NuovoImpegno>): Promise<D1PreparedStatement[]> {
  const principale = m.origine_id ?? m.anche_da[0] ?? null;
  // il canale non detto si prende dalle abitudini; i passaggi nascono dal modello del canale
  const canale = m.canale || await canaleAbituale(db, personaId, m.tipo, m.disciplina);
  const passi = await istruzioniModello(db, personaId, id, m.tipo, m.disciplina, canale, Boolean(m.data));
  return [
    db.prepare(
      `INSERT INTO scadenze (id, persona_id, tit, tipo, disciplina, data, entro, ora, dove, chi, note, porta, domande, origine_id, per_id, medico_id, canale, priorita, creato,
                             preparazione, indirizzo, telefono, codice, nre, nre_scade, accompagna, costo_cent,
                             genere, da_completare, deciso_da, percorso_id, percorso_nome, ricetta_gruppo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, personaId, m.tit, m.tipo, m.disciplina, m.data, m.entro, m.ora, m.dove, m.chi, m.note, m.porta, m.domande, principale, m.per_id, m.medico_id,
      passi.length ? canale : '', m.priorita, new Date().toISOString(),
      m.preparazione, m.indirizzo, m.telefono, m.codice, m.nre, m.nre_scade, m.accompagna, m.costo_cent,
      m.genere, m.da_completare.join(' '), m.deciso_da, m.percorso_id, m.percorso_nome, m.ricetta_gruppo),
    ...istruzioniProvenienze(db, personaId, { scadenza_id: id }, m.anche_da, principale),
    ...(m.anche_per.length ? righePreparativi(db, personaId, id, m.anche_per, m.per_id) : []),
    ...istruzioniAspetta(db, personaId, m.aspetta, id),
    ...passi,
    // la risposta sulla ricetta vale più delle abitudini; «c'è» non dice da quando
    ...(m.ricetta && passi.length ? [db.prepare("UPDATE passaggi SET stato = ?, fatto_il = NULL WHERE scadenza_id = ? AND chiave = 'impegnativa'")
      .bind(({ c_e: 'fatto', manca: 'da_fare', non_serve: 'saltato' } as const)[m.ricetta], id)] : []),
    ...righeAree(db, id, personaId, m.aree),
    ...(m.cartellina.length ? righeCartellina(db, id, personaId, m.cartellina) : []),
  ];
}

/** Il nome di un percorso che comincia ora (resta quello che c'è, se c'è già). */
export const nomeDelPercorso = (db: D1Database, personaId: string, radice: string, nome: string) =>
  db.prepare('INSERT INTO nomi_percorso (radice_id, persona_id, nome, modificato) VALUES (?, ?, ?, ?) ON CONFLICT (radice_id) DO NOTHING')
    .bind(radice, personaId, nome.trim(), new Date().toISOString());

/** Un impegno si può chiudere con questo evento? Stesso genere, e non prima di ciò che l'ha prescritto. Il messaggio, o null. */
export async function verificaChiusura(db: D1Database, id: string, ev: { data: string; data_precisa?: string | undefined; tipo: string }): Promise<string | null> {
  const s = await db.prepare('SELECT fatto, tipo, non_si_fa FROM scadenze WHERE id = ?').bind(id).first<{ fatto: number; tipo: string; non_si_fa: string | null }>();
  if (s?.fatto) return 'È già segnato fatto';
  if (s?.non_si_fa) return 'È segnato «non si farà»: prima rimettilo da fare';
  if (ev.data > oggiRoma()) return 'Quella visita (o esame) ha una data nel futuro: correggila prima';
  // una visita (o «sentire il medico») si chiude con una visita, un esame con un esame (o un'immagine)
  const gruppo = (t: string) => (t === 'visita' || t === 'sentire' ? 'v' : t === 'esame' || t === 'imaging' ? 'e' : t);
  if (s && ['visita', 'esame', 'imaging', 'sentire'].includes(s.tipo) && gruppo(ev.tipo) !== gruppo(s.tipo))
    return s.tipo === 'visita' || s.tipo === 'sentire' ? 'Una visita si chiude con una visita registrata' : "Un esame si chiude con un esame (o un'immagine) registrato";
  const orig = await db.prepare(`SELECT MAX(data) AS ultima FROM eventi WHERE id = (SELECT origine_id FROM scadenze WHERE id = ?)
    OR id IN (SELECT da_id FROM provenienze WHERE scadenza_id = ?)`).bind(id, id).first<{ ultima: string | null }>();
  if (orig?.ultima && giornoPerOrdine(ev) < orig.ultima)
    return `Quella visita (o esame) è del ${ev.data.split('-').reverse().join('/')}, prima di quando è stato prescritto (${orig.ultima.split('-').reverse().join('/')})`;
  return null;
}

/** «Fatto», nel giorno detto: l'impegno si chiude e ricetta, prenotazione e ticket ancora da fare si chiudono con lui. */
export function istruzioniFatto(db: D1Database, id: string, eventoId: string | null, giorno: string | null): D1PreparedStatement[] {
  return [
    // il giorno in cui è stato fatto sta sull'impegno; «data» (il giorno prenotato) non si tocca
    db.prepare('UPDATE scadenze SET fatto = 1, evento_id = ?, fatto_il = ? WHERE id = ?').bind(eventoId, giorno, id),
    // fatto vuol dire che ricetta e prenotazione c'erano: quelle ancora da fare si chiudono quel giorno e si
    // segnano «automatiche», così tornano da fare se l'impegno si riapre; quelle già decise non si toccano
    db.prepare(`UPDATE passaggi SET automatico = 1, stato = 'fatto', fatto_il = ?1
                WHERE scadenza_id = ?2 AND chiave IN ('impegnativa', 'prenotazione', 'ticket') AND stato = 'da_fare'`).bind(giorno, id),
    db.prepare(`UPDATE passaggi SET stato = 'fatto', fatto_il = ? WHERE scadenza_id = ? AND chiave = 'fatto' AND stato = 'da_fare'`).bind(giorno, id),
  ];
}

agenda.post('/persone/:id/agenda', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuovoImpegno.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const m = d.data;
  const err = await riferimenti(c.env.DB, acc.personaId, m);
  if (err) return c.json({ errore: err }, 400);
  const id = nuovoId('ag');
  await c.env.DB.batch([
    ...await inserisciImpegno(c.env.DB, acc.personaId, id, m),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: 'agenda/' + id }),
  ]);
  const [creato] = await caricaImpegni(c.env.DB, acc.personaId, { soloId: id, stato: 'tutti' });
  return c.json(creato, 201);
});

const COLONNE = ['tit', 'tipo', 'disciplina', 'data', 'entro', 'ora', 'dove', 'chi', 'note', 'porta', 'domande', 'origine_id', 'per_id', 'medico_id', 'canale', 'priorita',
  'preparazione', 'indirizzo', 'telefono', 'codice', 'nre', 'nre_scade', 'accompagna', 'costo_cent',
  'genere', 'da_completare', 'deciso_da', 'percorso_id', 'percorso_nome', 'ricetta_gruppo'] as const;
const perColonna = (v: unknown) => (Array.isArray(v) ? v.join(' ') : v ?? null);

agenda.patch('/agenda/:id', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'scadenze', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = ModificaImpegno.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const m = d.data;
  const err = await riferimenti(c.env.DB, acc.personaId, m, id);
  if (err) return c.json({ errore: err }, 400);
  const prima = await c.env.DB.prepare('SELECT fatto, data FROM scadenze WHERE id = ?').bind(id).first<{ fatto: number; data: string | null }>();
  if (prima?.fatto && (m.data !== undefined || m.entro !== undefined || m.tipo !== undefined))
    return c.json({ errore: "È già segnato fatto: giorno e tipo si correggono nella visita (o nell'esame) registrata" }, 400);
  if (prima?.data && (m.data !== undefined && m.data !== prima.data || m.entro) && await sedutaDi(c.env.DB, id)) return c.json(ERRORE_SEDUTA, 409);
  if (m.percorso_id && m.percorso_nome === undefined) m.percorso_nome = '';
  if (m.percorso_nome && m.percorso_id === undefined) m.percorso_id = null;
  const campi = COLONNE.filter((k) => m[k] !== undefined);
  const istruzioni: D1PreparedStatement[] = [];
  // la data cambiata qui tiene coerente la prenotazione, come «fissa» e «saltato»
  if (m.data !== undefined && prima && !prima.fatto) {
    if (m.data && m.data !== prima.data && m.data < oggiRoma())
      return c.json({ errore: "Quel giorno è già passato: se è stato fatto, segnalo fatto; se è stato spostato, metti il giorno nuovo" }, 400);
    if (m.data && !prima.data) istruzioni.push(...(['prenotazione', 'impegnativa', 'ticket'] as const).map((k) => istruzioneSpunta(c.env.DB, { scadenzaId: id }, k, null)));
    if (!m.data && prima.data) istruzioni.push(c.env.DB.prepare(`UPDATE passaggi SET stato = 'da_fare', fatto_il = NULL WHERE scadenza_id = ? AND chiave = 'prenotazione'`).bind(id));
  }
  if (campi.length) istruzioni.push(c.env.DB.prepare(`UPDATE scadenze SET ${campi.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...campi.map((k) => perColonna(m[k])), id));
  if (m.aree) istruzioni.push(...righeAree(c.env.DB, id, acc.personaId, m.aree));
  if (m.cartellina) istruzioni.push(...righeCartellina(c.env.DB, id, acc.personaId, m.cartellina));
  if (m.anche_da) {
    const principale = m.origine_id !== undefined ? m.origine_id
      : (await c.env.DB.prepare('SELECT origine_id FROM scadenze WHERE id = ?').bind(id).first<{ origine_id: string | null }>())?.origine_id ?? null;
    istruzioni.push(...istruzioniProvenienze(c.env.DB, acc.personaId, { scadenza_id: id }, m.anche_da, principale));
  }
  if (m.anche_per) {
    const principale = m.per_id !== undefined ? m.per_id
      : (await c.env.DB.prepare('SELECT per_id FROM scadenze WHERE id = ?').bind(id).first<{ per_id: string | null }>())?.per_id ?? null;
    istruzioni.push(...righePreparativi(c.env.DB, acc.personaId, id, m.anche_per, principale));
  }
  if (m.tipo && !(TIPI_CON_PASSAGGI as readonly string[]).includes(m.tipo)) {
    // non e' piu' una visita o un esame: via i passi del modello non ancora fatti (ricetta, prenotazione, referto…)
    istruzioni.push(c.env.DB.prepare(`DELETE FROM passaggi WHERE scadenza_id = ? AND aggiunto = 0 AND stato = 'da_fare'`).bind(id));
  }
  let nati = false;
  if (m.tipo) {
    // diventa una visita o un esame: se non ha ancora i passi (ricetta, prenotazione…), nascono ora dal
    // modello del canale detto (o abituale), già spuntati fino alla prenotazione se c'è un giorno fissato
    const ha = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM passaggi WHERE scadenza_id = ?').bind(id).first<{ n: number }>();
    const ora = await c.env.DB.prepare('SELECT disciplina, canale, data FROM scadenze WHERE id = ?').bind(id).first<{ disciplina: string; canale: string; data: string | null }>();
    if (!ha?.n && ora) {
      const canale = (m.canale || ora.canale || await canaleAbituale(c.env.DB, acc.personaId, m.tipo, ora.disciplina)) as Parameters<typeof istruzioniModello>[5];
      const passi = await istruzioniModello(c.env.DB, acc.personaId, id, m.tipo, ora.disciplina, canale, Boolean(m.data ?? ora.data));
      if (passi.length) { istruzioni.push(...passi, c.env.DB.prepare('UPDATE scadenze SET canale = ? WHERE id = ?').bind(canale, id)); nati = true; }
    }
  }
  if (m.canale && !nati) {
    // cambio di canale: i passaggi del modello non ancora fatti si adeguano; il resto resta
    const ora = await c.env.DB.prepare('SELECT tipo, canale FROM scadenze WHERE id = ?').bind(id).first<{ tipo: string; canale: string }>();
    if (ora && (ora.canale !== m.canale || m.tipo)) istruzioni.push(...await istruzioniCambioCanale(c.env.DB, acc.personaId, id, m.tipo ?? ora.tipo, m.canale));
  }
  istruzioni.push(voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'agenda/' + id }));
  try {
    await c.env.DB.batch(istruzioni);
  } catch (e) {
    // es. mettere una data a un impegno che ha ancora la finestra: lo rifiuta il database
    if (e instanceof Error && /CHECK constraint failed/i.test(e.message)) {
      return c.json({ errore: "Un impegno ha o una data fissata o una scadenza indicativa: per fissare l'appuntamento usa «fissa»" }, 400);
    }
    throw e;
  }
  const [agg] = await caricaImpegni(c.env.DB, acc.personaId, { soloId: id, stato: 'tutti' });
  return c.json(agg);
});

/** «Ho preso l'appuntamento»: data fissata, finestra indicativa tolta, in un'unica istruzione. */
agenda.post('/agenda/:id/fissa', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'scadenze', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = FissaImpegno.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const f = d.data;
  if (f.medico_id && !(await dellaPersona(c.env.DB, 'medici', f.medico_id, acc.personaId))) return c.json({ errore: 'Medico non valido' }, 400);
  const st = await c.env.DB.prepare('SELECT fatto, non_si_fa, data FROM scadenze WHERE id = ?').bind(id).first<{ fatto: number; non_si_fa: string | null; data: string | null }>();
  if (st?.data && st.data !== f.data && !st.fatto && await sedutaDi(c.env.DB, id)) return c.json(ERRORE_SEDUTA, 409);
  if (st?.fatto) return c.json({ errore: "È già segnato fatto: per cambiare il giorno, correggilo nella visita (o nell'esame) registrata" }, 400);
  if (st?.non_si_fa) return c.json({ errore: "È segnato «non si farà»: prima rimettilo da fare" }, 400);
  if (f.data < oggiRoma()) return c.json({ errore: "Quel giorno è già passato: se è stato fatto, segnalo fatto; se è stato spostato, metti il giorno nuovo" }, 400);
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE scadenze SET data = ?, entro = NULL, ora = ?, dove = COALESCE(?, dove), chi = COALESCE(?, chi), medico_id = COALESCE(?, medico_id),
                        indirizzo = COALESCE(?, indirizzo), telefono = COALESCE(?, telefono), codice = COALESCE(?, codice) WHERE id = ?`)
      .bind(f.data, f.ora, f.dove ?? null, f.chi ?? null, f.medico_id ?? null, f.indirizzo ?? null, f.telefono ?? null, f.codice ?? null, id),
    istruzioneSpunta(c.env.DB, { scadenzaId: id }, 'prenotazione', null), // fissare = prenotato oggi
    istruzioneSpunta(c.env.DB, { scadenzaId: id }, 'impegnativa', null), // e la ricetta, se serviva, c'era
    istruzioneSpunta(c.env.DB, { scadenzaId: id }, 'ticket', null),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'agenda/' + id, dettaglio: { fissato: true } }),
  ]);
  const [agg] = await caricaImpegni(c.env.DB, acc.personaId, { soloId: id, stato: 'tutti' });
  return c.json(agg);
});

/** «L'appuntamento è saltato»: la data si toglie e la prenotazione torna da fare (non resta spuntata). */
agenda.post('/agenda/:id/sfissa', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'scadenze', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const s = await c.env.DB.prepare('SELECT fatto FROM scadenze WHERE id = ?').bind(id).first<{ fatto: number }>();
  if (s?.fatto) return c.json({ errore: "È già segnato fatto: prima rimettilo da fare" }, 400);
  if (await sedutaDi(c.env.DB, id)) return c.json(ERRORE_SEDUTA, 409);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE scadenze SET data = NULL, ora = '' WHERE id = ?").bind(id),
    c.env.DB.prepare(`UPDATE passaggi SET stato = 'da_fare', fatto_il = NULL WHERE scadenza_id = ? AND chiave = 'prenotazione'`).bind(id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'agenda/' + id, dettaglio: { sfissato: true } }),
  ]);
  const [agg] = await caricaImpegni(c.env.DB, acc.personaId, { soloId: id, stato: 'tutti' });
  return c.json(agg);
});

/**
 * «Non si farà più» (0026): l'impegno resta, chiuso con il motivo (il referto non arriverà, il medico
 * ha detto che non serve, abbiamo deciso di non farlo) e il giorno in cui lo si è segnato. Esce da
 * Oggi e dagli impegni aperti; «si farà» lo rimette da fare com'era.
 */
agenda.post('/agenda/:id/non-si-fa', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'scadenze', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NonSiFa.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const s = await c.env.DB.prepare('SELECT fatto, non_si_fa FROM scadenze WHERE id = ?').bind(id).first<{ fatto: number; non_si_fa: string | null }>();
  if (s?.fatto) return c.json({ errore: "È già segnato fatto: se non è stato fatto, prima rimettilo da fare" }, 400);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE scadenze SET non_si_fa = ?, non_si_fa_motivo = ?, non_si_fa_nota = ? WHERE id = ?').bind(oggiRoma(), d.data.motivo, d.data.nota, id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'agenda/' + id, dettaglio: { non_si_fa: d.data.motivo } }),
  ]);
  const [agg] = await caricaImpegni(c.env.DB, acc.personaId, { soloId: id, stato: 'tutti' });
  return c.json(agg);
});

agenda.post('/agenda/:id/si-fa', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'scadenze', id, 'scrivere');
  if (acc instanceof Response) return acc;
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE scadenze SET non_si_fa = NULL, non_si_fa_motivo = '', non_si_fa_nota = '' WHERE id = ?").bind(id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'agenda/' + id, dettaglio: { si_fa: true } }),
  ]);
  const [agg] = await caricaImpegni(c.env.DB, acc.personaId, { soloId: id, stato: 'tutti' });
  return c.json(agg);
});

/** Chiude l'impegno, facoltativamente con l'evento (della stessa persona) che l'ha soddisfatto. */
agenda.post('/agenda/:id/fatto', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'scadenze', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = ChiudiImpegno.safeParse((await leggiJson(c.req.raw)) ?? {});
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  if (d.data.evento_id && !(await dellaPersona(c.env.DB, 'eventi', d.data.evento_id, acc.personaId))) return c.json({ errore: 'Evento non valido' }, 400);
  const oggi = oggiRoma();
  const s1 = await c.env.DB.prepare('SELECT fatto, tipo, non_si_fa FROM scadenze WHERE id = ?').bind(id).first<{ fatto: number; tipo: string; non_si_fa: string | null }>();
  let dataFatto = oggi;
  if (s1?.fatto) return c.json({ errore: "È già segnato fatto" }, 400);
  if (s1?.non_si_fa) return c.json({ errore: "È segnato «non si farà»: prima rimettilo da fare" }, 400);
  if (d.data.evento_id) {
    // una stessa visita (o esame) puo' chiudere piu' impegni: un doppione, o due cose fatte in una volta sola
    const ev = await c.env.DB.prepare('SELECT data, data_precisa, tipo FROM eventi WHERE id = ?').bind(d.data.evento_id).first<{ data: string; data_precisa: string; tipo: string }>();
    const err = ev && await verificaChiusura(c.env.DB, id, ev);
    if (err) return c.json({ errore: err }, 400);
    if (ev) dataFatto = ev.data;
  }
  /* 0060: la seduta di una terapia a cicli, fatta, entra nell'archivio e nel percorso come una visita */
  const seduta = await sedutaDi(c.env.DB, id);
  /* una visita o un esame chiusi senza dire con quale evento: si registrano comunque (alla data fissata, se
     è già passata; se no oggi), così non resta mai «fatto» senza niente nell'archivio ne' sulla linea */
  if (!d.data.evento_id && !d.data.crea) {
    const s = await c.env.DB.prepare('SELECT data, tipo FROM scadenze WHERE id = ?').bind(id).first<{ data: string | null; tipo: string }>();
    if (s && (seduta || ['visita', 'esame', 'imaging', 'sentire'].includes(s.tipo))) d.data.crea = { data: s.data && s.data < oggi ? s.data : oggi };
  }
  /* «Segna fatto il …»: l'impegno diventa un evento dell'archivio (stessi dati, stesse origini, stesse
     aree), così entra nel percorso e, se è un esame, aspetta l'esito. Mai nel futuro. */
  /* un promemoria, un certificato, un vaccino, una medicina da iniziare: fatto e basta (la medicina vive
     nelle Cure, non diventa una visita ne' un evento a parte), senza un evento nell'archivio (non e' un
     episodio da diario ne' una tappa del percorso) */
  if (!seduta && !d.data.evento_id && d.data.crea && s1 && !['visita', 'esame', 'imaging', 'sentire'].includes(s1.tipo)) {
    if (d.data.crea.data > oggi) return c.json({ errore: 'Non si puo\' segnare fatto nel futuro' }, 400);
    dataFatto = d.data.crea.data; // il giorno detto resta sul passo «fatto»
    d.data.crea = undefined;
  }
  let eventoId = d.data.evento_id;
  const nuovo: D1PreparedStatement[] = [];
  if (!eventoId && d.data.crea) {
    if (d.data.crea.data > oggi) return c.json({ errore: 'Non si può segnare fatto nel futuro' }, 400);
    const s = await c.env.DB.prepare('SELECT tit, tipo, disciplina, dove, chi, medico_id, origine_id, fatto, genere, accompagna, canale, indirizzo, telefono, codice, percorso_id, percorso_nome FROM scadenze WHERE id = ?').bind(id)
      .first<{ genere: string; accompagna: string; canale: string; indirizzo: string; telefono: string; codice: string; percorso_id: string | null; percorso_nome: string; tit: string; tipo: string; disciplina: string; dove: string; chi: string; medico_id: string | null; origine_id: string | null; fatto: number }>();
    if (!s) return c.json({ errore: 'Impegno non trovato' }, 404);
    if (s.fatto) return c.json({ errore: "È già segnato fatto" }, 400);
    // non prima di cio' da cui nasce (la visita che l'ha prescritto)
    const origini = await c.env.DB.prepare(`SELECT MAX(data) AS ultima FROM eventi WHERE id = ?
      OR id IN (SELECT da_id FROM provenienze WHERE scadenza_id = ?)`).bind(s.origine_id, id).first<{ ultima: string | null }>();
    if (origini?.ultima && d.data.crea.data < origini.ultima)
      return c.json({ errore: `Non può essere stato fatto prima del ${origini.ultima.split('-').reverse().join('/')}, quando è stato prescritto` }, 400);
    eventoId = nuovoId('ev');
    // «sentire il medico», fatto, è una visita a distanza
    const tipo = s.tipo === 'sentire' ? 'visita' : s.tipo;
    nuovo.push(
      c.env.DB.prepare(`INSERT INTO eventi (id, persona_id, data, ora, tipo, tit, dove, chi, disciplina, origine_id, medico_id, modalita,
                          genere, accompagna, canale, indirizzo, telefono, codice, percorso_id, percorso_suo)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(eventoId, acc.personaId, d.data.crea.data, '', tipo, s.tit, s.dove, s.chi, s.disciplina, s.origine_id, s.medico_id, s.tipo === 'sentire' ? 'telefono' : '',
          s.genere, s.accompagna, s.canale, s.indirizzo, s.telefono, s.codice, s.percorso_id, s.percorso_nome ? 1 : 0),
      // 0042: l'impegno apriva un percorso nuovo: ora il percorso c'è, con il suo nome
      ...(s.percorso_nome ? [nomeDelPercorso(c.env.DB, acc.personaId, eventoId, s.percorso_nome)] : []),
      c.env.DB.prepare(`INSERT INTO provenienze (persona_id, da_id, evento_id)
                        SELECT persona_id, da_id, ? FROM provenienze WHERE scadenza_id = ? AND da_id <> ?`).bind(eventoId, id, eventoId),
      // 0046: e nasce anche dagli esami che la preparavano, se sono già fatti
      c.env.DB.prepare(`INSERT INTO provenienze (persona_id, da_id, evento_id)
                        SELECT DISTINCT s.persona_id, s.evento_id, ?1 FROM scadenze s JOIN eventi e ON e.id = s.evento_id
                        WHERE s.fatto = 1 AND (s.per_id = ?2 OR s.id IN (SELECT scadenza_id FROM preparativi WHERE per_id = ?2))
                          AND e.data <= ?3 AND e.id <> COALESCE(?4, '') ON CONFLICT DO NOTHING`).bind(eventoId, id, d.data.crea.data, s.origine_id),
      c.env.DB.prepare(`INSERT INTO eventi_aree (evento_id, persona_id, area_id, ordine)
                        SELECT ?, persona_id, area_id, ordine FROM scadenze_aree WHERE scadenza_id = ?`).bind(eventoId, id),
      voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: 'eventi/' + eventoId, dettaglio: { da_impegno: true } }),
    );
  }
  await c.env.DB.batch([
    ...nuovo,
    ...istruzioniFatto(c.env.DB, id, eventoId, d.data.crea?.data ?? dataFatto),
    /* senza la visita che l'ha decisa, le sedute dopo nascono dalla prima fatta: un percorso solo */
    ...(seduta && !seduta.origine_id && eventoId ? [c.env.DB.prepare('UPDATE scadenze SET origine_id = ?1 WHERE origine_id IS NULL AND fatto = 0 AND id <> ?3 AND id IN (SELECT scadenza_id FROM terapia_sedute WHERE terapia_id = ?2)').bind(eventoId, seduta.terapia_id, id)] : []),
    // se l'evento ha già il suo referto, anche il referto
    ...(d.data.evento_id ? [c.env.DB.prepare(`UPDATE passaggi SET stato = 'fatto', fatto_il = ?, allegato_id = COALESCE(allegato_id,
        (SELECT a.id FROM allegati a WHERE a.evento_id = ? AND a.tipo_doc IN ('referto', 'lettera_dimissione') ORDER BY a.ordine LIMIT 1))
      WHERE scadenza_id = ? AND chiave = 'referto' AND stato = 'da_fare'
        AND EXISTS (SELECT 1 FROM allegati a WHERE a.evento_id = ? AND a.tipo_doc IN ('referto', 'lettera_dimissione'))`)
      .bind(oggi, d.data.evento_id, id, d.data.evento_id)] : []),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'agenda/' + id, dettaglio: { fatto: true } }),
  ]);
  const [agg] = await caricaImpegni(c.env.DB, acc.personaId, { soloId: id, stato: 'tutti' });
  return c.json(agg);
});

agenda.post('/agenda/:id/riapri', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'scadenze', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const s0 = await c.env.DB.prepare('SELECT evento_id FROM scadenze WHERE id = ?').bind(id).first<{ evento_id: string | null }>();
  if (s0?.evento_id) return c.json({ errore: "È chiuso con una visita o un esame registrato: per rimetterlo da fare usa «non è stato fatto» su quello" }, 409);
  await c.env.DB.batch([
    // riaperto: «fatto» e «referto» tornano da fare, altrimenti la linea dei passi direbbe ancora «fatto»;
    // ricetta, prenotazione e ticket chiusi insieme al «fatto» tornano com'erano
    ...annullaFatto(c.env.DB, 'id = ?', id),
    c.env.DB.prepare('UPDATE scadenze SET fatto = 0, evento_id = NULL WHERE id = ?').bind(id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'agenda/' + id, dettaglio: { riaperto: true } }),
  ]);
  const [agg] = await caricaImpegni(c.env.DB, acc.personaId, { soloId: id, stato: 'tutti' });
  return c.json(agg);
});

/**
 * «Non è stato fatto: torna da fare». L'evento registrato per sbaglio torna un impegno in agenda:
 * se aveva chiuso un impegno, quello si riapre (passaggi «fatto» e «referto» di nuovo da fare);
 * altrimenti l'impegno si crea dall'evento (stesso nome, tipo, posto, medico, origini e aree; il
 * giorno resta solo se è ancora da venire). Poi l'evento si toglie. Se l'evento ha già qualcosa di
 * suo (testo, valori, documenti, passi nati da lui) non si tocca niente: 409 con l'elenco, perché
 * togliendolo si perderebbe. Tutto in un'unica scrittura.
 */
agenda.post('/eventi/:id/da-fare', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'eventi', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const db = c.env.DB;
  const e = await db.prepare(`SELECT tit, tipo, data, ora, dove, chi, disciplina, medico_id, origine_id, testo, modalita, genere, accompagna, canale, indirizzo, telefono, codice, percorso_id, percorso_suo,
      (SELECT nome FROM nomi_percorso WHERE radice_id = eventi.id) AS percorso_nome FROM eventi WHERE id = ?`).bind(id)
    .first<{ genere: string; accompagna: string; canale: string; indirizzo: string; telefono: string; codice: string; percorso_id: string | null; percorso_suo: number; percorso_nome: string | null; tit: string; tipo: string; data: string; ora: string; dove: string; chi: string; disciplina: string; medico_id: string | null; origine_id: string | null; testo: string; modalita: string }>();
  if (!e) return c.json({ errore: 'Evento non trovato' }, 404);
  const n = await db.prepare(`SELECT
      (SELECT COUNT(*) FROM eventi WHERE origine_id = ?1) + (SELECT COUNT(*) FROM provenienze WHERE da_id = ?1)
      + (SELECT COUNT(*) FROM scadenze WHERE origine_id = ?1) + (SELECT COUNT(*) FROM farmaci WHERE font_id = ?1)
      + (SELECT COUNT(*) FROM farmaci_fasi WHERE font_id = ?1) + (SELECT COUNT(*) FROM problemi WHERE font_id = ?1)
      + (SELECT COUNT(*) FROM unioni_percorso WHERE tronco_id = ?1 OR ramo_id = ?1 OR attacco_id = ?1) AS nati,
      (SELECT COUNT(*) FROM misure WHERE evento_id = ?1) AS valori,
      (SELECT COUNT(*) FROM allegati WHERE evento_id = ?1) AS documenti,
      (SELECT COUNT(*) FROM esiti_evento WHERE evento_id = ?1) AS esito,
      (SELECT COUNT(*) FROM collegamenti WHERE da_evento = ?1) + (SELECT COUNT(*) FROM eventi_collegati WHERE a = ?1 OR b = ?1)
        + (SELECT COUNT(*) FROM problemi_eventi WHERE evento_id = ?1) + (SELECT COUNT(*) FROM eventi_medici WHERE evento_id = ?1)
        + (SELECT COUNT(*) FROM domande WHERE risposta_in = ?1) + (SELECT COUNT(*) FROM eventi WHERE percorso_id = ?1) + (SELECT COUNT(*) FROM scadenze WHERE percorso_id = ?1) AS legami,
      (SELECT COUNT(*) FROM nomi_percorso WHERE radice_id = ?1 AND NOT EXISTS (SELECT 1 FROM eventi WHERE id = ?1 AND percorso_suo = 1)) + (SELECT COUNT(*) FROM percorsi_conclusi WHERE radice_id = ?1) AS percorso,
      (SELECT COUNT(*) FROM sintomo_medicine WHERE evento_id = ?1) + (SELECT COUNT(*) FROM decorso WHERE evento_id = ?1 AND andamento <> 'inizio') AS sintomo,
      (SELECT COUNT(*) FROM richieste_valori WHERE evento_id = ?1 OR da_id = ?1) AS richieste`).bind(id)
    .first<{ nati: number; valori: number; documenti: number; esito: number; legami: number; percorso: number; richieste: number; sintomo: number }>();
  const ha = [e.testo.trim() ? 'il testo scritto' : '', n?.valori ? `${n.valori} valori` : '', n?.documenti ? `${n.documenti} documenti` : '',
    n?.nati ? 'qualcosa che è nato da qui' : '', n?.esito ? "l'esito segnato" : '', n?.legami ? 'dei collegamenti' : '',
    n?.percorso ? 'il nome del percorso' : '', n?.richieste ? 'cosa chiedeva il medico' : '', n?.sintomo ? 'le medicine prese o com’è andato' : ''].filter(Boolean);
  if (ha.length) return c.json({ errore: `Non si può rimettere da fare: c'è già ${ha.join(', ').replace(/, ([^,]*)$/, ' e $1')}. Se è stato fatto davvero, lascialo così; se è sbagliato solo il giorno, correggilo con «Giorno, posto, medico».${n?.esito ? " Se l'esito è stato segnato per sbaglio, toglilo prima: apri «Esito» e scegli «non è ancora arrivato»." : ''}` }, 409);

  const oggi = oggiRoma();
  const chiuso = await db.prepare('SELECT id FROM scadenze WHERE evento_id = ? ORDER BY id LIMIT 1').bind(id).first<{ id: string }>();
  const fine = [
    db.prepare('DELETE FROM eventi WHERE id = ?').bind(id),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'eliminazione', risorsa: 'eventi/' + id, dettaglio: { torna_da_fare: true } }),
  ];
  let impegnoId: string;
  if (chiuso) {
    impegnoId = chiuso.id;
    await db.batch([
      // tutti gli impegni che questo evento chiudeva (di regola uno solo) tornano da fare
      ...annullaFatto(db, 'evento_id = ?', id),
      db.prepare('UPDATE scadenze SET fatto = 0, evento_id = NULL WHERE evento_id = ?').bind(id),
      voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'agenda/' + impegnoId, dettaglio: { riaperto: true } }),
      ...fine,
    ]);
  } else {
    impegnoId = nuovoId('ag');
    const tipo = e.tipo === 'visita' && ['telefono', 'email', 'messaggio', 'video'].includes(e.modalita) ? 'sentire'
      : ['visita', 'esame', 'imaging', 'terapia'].includes(e.tipo) ? e.tipo : 'altro';
    const data = e.data > oggi ? e.data : null;
    const canale = (e.canale || await canaleAbituale(db, acc.personaId, tipo, e.disciplina)) as Parameters<typeof istruzioniModello>[5];
    const passi = await istruzioniModello(db, acc.personaId, impegnoId, tipo, e.disciplina, canale, Boolean(data));
    await db.batch([
      db.prepare(`INSERT INTO scadenze (id, persona_id, tit, tipo, disciplina, data, ora, dove, chi, origine_id, medico_id, canale, creato,
                    genere, accompagna, indirizzo, telefono, codice, percorso_id, percorso_nome)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(impegnoId, acc.personaId, e.tit, tipo, e.disciplina, data, data ? e.ora : '', e.dove, e.chi, e.origine_id, e.medico_id, passi.length ? canale : '', new Date().toISOString(),
          e.genere, e.accompagna, e.indirizzo, e.telefono, e.codice, e.percorso_id, e.percorso_suo ? e.percorso_nome ?? '' : ''),
      db.prepare(`INSERT INTO provenienze (persona_id, da_id, scadenza_id) SELECT persona_id, da_id, ? FROM provenienze WHERE evento_id = ?`).bind(impegnoId, id),
      db.prepare(`INSERT INTO scadenze_aree (scadenza_id, persona_id, area_id, ordine) SELECT ?, persona_id, area_id, ordine FROM eventi_aree WHERE evento_id = ?`).bind(impegnoId, id),
      ...passi,
      db.prepare('UPDATE terapia_sedute SET scadenza_id = ?, evento_id = NULL WHERE evento_id = ?').bind(impegnoId, id),
      voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: 'agenda/' + impegnoId, dettaglio: { da_evento: true } }),
      ...fine,
    ]);
  }
  const [agg] = await caricaImpegni(db, acc.personaId, { soloId: impegnoId, stato: 'tutti' });
  return c.json(agg);
});

/**
 * «Scollega»: l'impegno era stato chiuso con la visita (o l'esame) sbagliata. L'impegno torna da fare
 * (con i passi «fatto» e «referto» da fare), la visita registrata resta com'e' nell'archivio.
 */
agenda.post('/agenda/:id/scollega', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'scadenze', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const s = await c.env.DB.prepare('SELECT evento_id FROM scadenze WHERE id = ?').bind(id).first<{ evento_id: string | null }>();
  if (!s?.evento_id) return c.json({ errore: 'Non è collegato a nessuna visita o esame' }, 400);
  await c.env.DB.batch([
    ...annullaFatto(c.env.DB, 'id = ?', id),
    c.env.DB.prepare('UPDATE scadenze SET fatto = 0, evento_id = NULL WHERE id = ?').bind(id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'agenda/' + id, dettaglio: { scollegato: true } }),
  ]);
  const [agg] = await caricaImpegni(c.env.DB, acc.personaId, { soloId: id, stato: 'tutti' });
  return c.json(agg);
});

/** Eliminare un impegno elimina i suoi allegati (riga e file); chi lo «preparava» resta, senza collegamento. */
agenda.delete('/agenda/:id', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'scadenze', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const sc = await c.env.DB.prepare('SELECT tit FROM scadenze WHERE id = ?').bind(id).first<{ tit: string }>();
  const ces = await nelCestino(c, { personaId: acc.personaId, tabella: 'scadenze', id, titolo: sc?.tit ?? '' });
  await c.env.DB.batch([
    ces.istruzione,
    /* una seduta già fatta resta fatta anche senza il suo impegno */
    c.env.DB.prepare('UPDATE terapia_sedute SET evento_id = (SELECT evento_id FROM scadenze WHERE id = ?1) WHERE scadenza_id = ?1 AND evento_id IS NULL').bind(id),
    c.env.DB.prepare('DELETE FROM scadenze WHERE id = ?').bind(id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'eliminazione', risorsa: 'agenda/' + id, dettaglio: { cestino: ces.id } }),
  ]);
  await forseAvvisa(c, acc.personaId, acc.spazioId);
  return c.json({ eliminato: true, cestino: ces.id });
});

/** Allegati di un impegno: impegnativa, ricetta, preparazione all'esame. */
agenda.post('/agenda/:id/allegati', limiteAllegato, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoRiga(c, 'scadenze', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const s = await c.env.DB.prepare('SELECT tit, dove FROM scadenze WHERE id = ?').bind(id).first<{ tit: string; dove: string }>();
  return salvaAllegato(c, acc, { colonna: 'scadenza_id', id, tipo: 'impegnativa', titolo: s!.tit, data: null, da: '' });
});
