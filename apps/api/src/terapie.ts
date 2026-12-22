/*
 * Terapie a cicli che si fanno in ospedale (0060, 21/12/2026; doc 40, mockup TC1–TC7).
 *
 * - Lo schema si ricopia dalla lettera; le sedute dopo la prossima sono previsioni finché non entrano in agenda.
 * - Una seduta in agenda è un impegno come gli altri; fatta, diventa un passo dell'archivio (tipo «terapia»).
 * - Un rinvio passa solo da qui: si dice cosa succede ai cicli dopo, e ogni cosa legata (esami, medicine di casa, chi accompagna)
 *   comincia «da decidere». Finché una medicina è da decidere, i suoi promemoria stanno fermi.
 * Regola 5: nessuna dose, nessun giudizio su esami, sintomi o sedute.
 */
import { Hono, type Context } from 'hono';
import {
  aggiungiGiorni, aperta, calendario, DecidiScelta, FineTerapia, finestreMedicina, giorniTra, inOrdine, ModificaTerapia, nomeSeduta, NuovaMedicinaTerapia, NuovaPrima, NuovaTerapia,
  NuovoImpegno, SpostaSeduta, troppeSedute, type EsitoScelta, type Farmaco, type Seduta, type Terapia,
} from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { inserisciImpegno } from './agenda';
import { forseAvvisa, nelCestino } from './cestino';
import { NON_TROVATO, accessoPersona, accessoRiga, dellaPersona, leggiJson, limiteJson, oggiRoma, primoErrore } from './comuni';
import { nuovoId } from './cripto';
import { controllaOrigini } from './provenienze';
import { registra, voceRegistro } from './registro';

export const terapie = new Hono<Contesto>();
for (const p of ['/persone/:id/terapie', '/terapie/*', '/sedute/*', '/scelte-terapia/*', '/terapia-medicine/*', '/terapia-prima/*']) terapie.use(p, richiediUtente);

type RigaTerapia = Omit<Terapia, 'giorni' | 'prima' | 'medicine' | 'lista'> & { giorni: string; persona_id: string };
type RigaSeduta = { id: string; terapia_id: string; ciclo: number; giorno: number; prevista: string | null; scadenza_id: string | null; ev: string | null; ev_data: string | null; s_data: string | null; fatto: number | null; non_si_fa: string | null };

/** Tutte le terapie di una persona, con le sedute: il giorno vero viene dall'evento, poi dall'agenda, poi dalla previsione. */
export async function caricaTerapie(db: D1Database, personaId: string, soloId?: string): Promise<Terapia[]> {
  const filtro = soloId ? ' AND t.id = ?2' : '', v = soloId ? [personaId, soloId] : [personaId];
  const [t, s, p, m, x] = await db.batch([
    db.prepare(`SELECT t.* FROM terapie t WHERE t.persona_id = ?1${filtro} ORDER BY t.finita IS NOT NULL, t.creato DESC`).bind(...v),
    db.prepare(`SELECT s.id, s.terapia_id, s.ciclo, s.giorno, s.data AS prevista, s.scadenza_id, COALESCE(s.evento_id, a.evento_id) AS ev, e.data AS ev_data, a.data AS s_data, a.fatto, a.non_si_fa
      FROM terapia_sedute s JOIN terapie t ON t.id = s.terapia_id LEFT JOIN scadenze a ON a.id = s.scadenza_id LEFT JOIN eventi e ON e.id = COALESCE(s.evento_id, a.evento_id)
      WHERE t.persona_id = ?1${filtro} ORDER BY s.ciclo, s.giorno`).bind(...v),
    db.prepare(`SELECT x.* FROM terapia_prima x JOIN terapie t ON t.id = x.terapia_id WHERE t.persona_id = ?1${filtro} ORDER BY x.giorni DESC, x.tit`).bind(...v),
    db.prepare(`SELECT x.* FROM terapia_medicine x JOIN terapie t ON t.id = x.terapia_id WHERE t.persona_id = ?1${filtro} ORDER BY x.dopo, x.id`).bind(...v),
    db.prepare(`SELECT x.* FROM terapia_scelte x JOIN terapia_sedute s ON s.id = x.seduta_id JOIN terapie t ON t.id = s.terapia_id WHERE t.persona_id = ?1${filtro} ORDER BY x.cosa, x.creato, x.id`).bind(...v),
  ]);
  const di = <R,>(r: D1Result | undefined, k: string) => { const out = new Map<string, R[]>(); for (const y of (r?.results ?? []) as Record<string, unknown>[]) out.set(String(y[k]), [...(out.get(String(y[k])) ?? []), y as R]); return out; };
  const sedDi = di<RigaSeduta>(s, 'terapia_id'), primaDi = di<{ id: string; tit: string; tipo: 'esame' | 'altro'; giorni: number }>(p, 'terapia_id');
  const medDi = di<{ id: string; farmaco_id: string; dopo: number; per: number }>(m, 'terapia_id');
  const scDi = di<{ id: string; cosa: 'medicina' | 'impegno' | 'accompagna'; farmaco_id: string | null; scadenza_id: string | null; era: string | null; fissato: number; distanza: number; esito: EsitoScelta; dal: string | null }>(x, 'seduta_id');
  return ((t?.results ?? []) as RigaTerapia[]).map((r) => ({
    id: r.id, nome: r.nome, genere: r.genere, farmaci: r.farmaci, ritmo: r.ritmo, ogni: r.ogni, giorni: r.giorni ? r.giorni.split(',').map(Number) : [], cicli: r.cicli, dal: r.dal,
    sedute: r.sedute, ora: r.ora, dove: r.dove, accompagna: r.accompagna, medico_id: r.medico_id, origine_id: r.origine_id, note: r.note, finita: r.finita, finita_nota: r.finita_nota,
    prima: (primaDi.get(r.id) ?? []).map((y) => ({ id: y.id, tit: y.tit, tipo: y.tipo, giorni: y.giorni })),
    medicine: (medDi.get(r.id) ?? []).map((y) => ({ id: y.id, farmaco_id: y.farmaco_id, dopo: y.dopo, per: y.per })),
    lista: (sedDi.get(r.id) ?? []).map((y): Seduta => ({
      id: y.id, ciclo: y.ciclo, giorno: y.giorno, scadenza_id: y.scadenza_id, evento_id: y.ev,
      stato: y.ev || y.fatto ? 'fatta' : y.non_si_fa ? 'saltata' : y.scadenza_id ? 'in_agenda' : 'prevista',
      data: y.ev_data ?? (y.scadenza_id ? y.s_data ?? (y.fatto || y.non_si_fa ? y.prevista : null) : y.prevista),
      scelte: (scDi.get(y.id) ?? []).map((z) => ({ id: z.id, cosa: z.cosa, farmaco_id: z.farmaco_id, scadenza_id: z.scadenza_id, era: z.era, fissato: Boolean(z.fissato), distanza: z.distanza, esito: z.esito, dal: z.dal })),
    })),
  }));
}

/** Per le medicine: quando si prendono, se sono legate alle sedute di una terapia. */
export async function terapiaDelleMedicine(db: D1Database, personaId: string): Promise<Map<string, NonNullable<Farmaco['terapia']>>> {
  if (!(await db.prepare('SELECT 1 FROM terapia_medicine WHERE persona_id = ? LIMIT 1').bind(personaId).first())) return new Map();
  return new Map((await caricaTerapie(db, personaId)).flatMap((t) => t.medicine.map((m) => [m.farmaco_id, { id: t.id, nome: t.nome, dopo: m.dopo, per: m.per, ...finestreMedicina(t, m.farmaco_id) }] as const)));
}

/** L'impegno è una seduta? */
export const sedutaDi = (db: D1Database, scadenzaId: string) => db.prepare('SELECT s.id, s.terapia_id, t.origine_id FROM terapia_sedute s JOIN terapie t ON t.id = s.terapia_id WHERE s.scadenza_id = ?')
  .bind(scadenzaId).first<{ id: string; terapia_id: string; origine_id: string | null }>();
export const ERRORE_SEDUTA = { errore: 'È una seduta di una terapia: il giorno si cambia da «È rinviata», così si decide anche dei cicli dopo e delle cose legate' };

const registro = (c: Context<Contesto>, acc: { spazioId: string; personaId: string }, azione: 'creazione' | 'modifica' | 'eliminazione', risorsa: string, dettaglio?: NonNullable<Parameters<typeof voceRegistro>[1]['dettaglio']>) =>
  voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione, risorsa, ...(dettaglio ? { dettaglio } : {}) });
const una = async (db: D1Database, personaId: string, id: string) => (await caricaTerapie(db, personaId, id))[0]!;
const maiusc = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const titolo = (t: Pick<Terapia, 'nome' | 'ritmo'>, s: { ciclo: number; giorno: number }) => `${maiusc(t.nome)}, ${nomeSeduta(t, s)}`.slice(0, 200);

/** Da dove nascono le sedute: la visita che ha deciso la terapia; se non si sa, la prima seduta fatta. */
const origineDi = (t: Terapia) => t.origine_id ?? [...t.lista].sort(inOrdine).find((s) => s.evento_id)?.evento_id ?? null;
const areeDi = async (db: D1Database, evento: string | null) => (evento ? (await db.prepare('SELECT area_id FROM eventi_aree WHERE evento_id = ? ORDER BY ordine').bind(evento).all<{ area_id: string }>()).results.map((r) => r.area_id) : []);

/** Una previsione entra in agenda, con le cose da fare prima. */
async function inAgenda(db: D1Database, personaId: string, t: Terapia, s: { id: string; ciclo: number; giorno: number }, data: string | null, ora: string): Promise<D1PreparedStatement[]> {
  const id = nuovoId('ag'), oggi = oggiRoma(), origine = origineDi(t), aree = await areeDi(db, origine);
  const base = { origine_id: origine, aree };
  const out = [
    ...await inserisciImpegno(db, personaId, id, NuovoImpegno.parse({ ...base, tit: titolo(t, s), tipo: 'terapia', data, ora: data ? ora : '', dove: t.dove, medico_id: t.medico_id, accompagna: t.accompagna })),
    db.prepare('UPDATE terapia_sedute SET scadenza_id = ?, data = COALESCE(?, data) WHERE id = ?').bind(id, data, s.id),
  ];
  for (const p of t.prima) {
    const g = data ? aggiungiGiorni(data, -p.giorni) : null;
    out.push(...await inserisciImpegno(db, personaId, nuovoId('ag'), NuovoImpegno.parse({ ...base, tit: p.tit, tipo: p.tipo, entro: g && g < oggi ? data : g, per_id: id })));
  }
  return out;
}
const nuovaSeduta = (db: D1Database, personaId: string, terapiaId: string, x: { ciclo: number; giorno: number; data: string | null }, evento: string | null = null) => {
  const id = nuovoId('se');
  return { id, ist: db.prepare('INSERT INTO terapia_sedute (id, persona_id, terapia_id, ciclo, giorno, data, evento_id) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, personaId, terapiaId, x.ciclo, x.giorno, x.data, evento) };
};

async function riferimenti(db: D1Database, personaId: string, m: { medico_id?: string | null | undefined; origine_id?: string | null | undefined }, farmaci: string[] = []): Promise<string | null> {
  if (m.medico_id && !(await dellaPersona(db, 'medici', m.medico_id, personaId))) return 'Medico non valido';
  if (m.origine_id && !(await dellaPersona(db, 'eventi', m.origine_id, personaId))) return 'La visita non è valida';
  for (const f of farmaci) {
    if (!(await dellaPersona(db, 'farmaci', f, personaId))) return 'Medicina non valida';
    if (await db.prepare('SELECT 1 FROM terapia_medicine WHERE farmaco_id = ?').bind(f).first()) return 'Questa medicina è già legata a una terapia';
  }
  return null;
}

/* ------------------------------------------------------------------ leggere, creare, cambiare, togliere */
terapie.get('/persone/:id/terapie', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const l = await caricaTerapie(c.env.DB, acc.personaId);
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: `persone/${acc.personaId}/terapie`, dettaglio: { righe: l.length } });
  return c.json(l);
});

terapie.post('/persone/:id/terapie', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuovaTerapia.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const n = d.data, db = c.env.DB, P = acc.personaId, oggi = oggiRoma();
  const err = await riferimenti(db, P, n, n.medicine.map((m) => m.farmaco_id));
  if (err) return c.json({ errore: err }, 400);
  if (new Set(n.medicine.map((m) => m.farmaco_id)).size !== n.medicine.length) return c.json({ errore: 'La stessa medicina è scritta due volte' }, 400);
  /* le sedute già fatte possono essere più di un ciclo anche se non si sa quanti saranno in tutto */
  const perCiclo = n.ritmo === 'giorni' ? n.giorni.length : 1;
  const fino = n.cicli ?? Math.floor(n.gia_fatte / perCiclo) + 1;
  const cal = calendario({ ritmo: n.ritmo, ogni: n.ogni, giorni: n.giorni, cicli: fino }, n.dal);
  if (n.gia_fatte > cal.length) return c.json({ errore: 'Le sedute già fatte sono più di quelle dello schema' }, 400);
  /* «di volta in volta» non ha un calendario: le sedute già fatte senza un giorno non si inventano */
  if (cal.slice(0, n.gia_fatte).some((x) => !x.data)) return c.json({ errore: 'Di quelle già fatte serve il giorno: segna la prima, le altre si aggiungono dopo' }, 400);
  if (cal.slice(0, n.gia_fatte).some((x) => x.data! > oggi)) return c.json({ errore: 'Con questo schema alcune delle sedute già fatte cadono nel futuro: controlla il primo giorno' }, 400);
  if (n.origine_id && n.gia_fatte) {
    const o = await db.prepare('SELECT data FROM eventi WHERE id = ?').bind(n.origine_id).first<{ data: string }>();
    if (o && cal[0]!.data! < o.data) return c.json({ errore: 'La prima seduta non può essere prima della visita che ha deciso la terapia' }, 400);
  }
  const id = nuovoId('te'), aree = await areeDi(db, n.origine_id);
  const ist: D1PreparedStatement[] = [
    db.prepare(`INSERT INTO terapie (id, persona_id, nome, genere, farmaci, ritmo, ogni, giorni, cicli, dal, sedute, ora, dove, accompagna, medico_id, origine_id, note, creato)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, P, n.nome, n.genere, n.farmaci, n.ritmo, n.ritmo === 'ogni' || n.ritmo === 'giorni' ? n.ogni : null, n.ritmo === 'giorni' ? n.giorni.join(',') : '', n.cicli, n.dal, n.sedute, n.ora, n.dove, n.accompagna, n.medico_id, n.origine_id, n.note, new Date().toISOString()),
    ...n.prima.map((p) => db.prepare('INSERT INTO terapia_prima (id, persona_id, terapia_id, tit, tipo, giorni) VALUES (?, ?, ?, ?, ?, ?)').bind(nuovoId('tp'), P, id, p.tit, p.tipo, p.giorni)),
    ...n.medicine.map((m) => db.prepare('INSERT INTO terapia_medicine (id, persona_id, terapia_id, farmaco_id, dopo, per) VALUES (?, ?, ?, ?, ?, ?)').bind(nuovoId('tm'), P, id, m.farmaco_id, m.dopo, m.per)),
  ];
  let origine = n.origine_id;
  const resto: { id: string; ciclo: number; giorno: number; data: string | null }[] = [];
  cal.forEach((x, i) => {
    let ev: string | null = null;
    if (i < n.gia_fatte) {
      ev = nuovoId('ev');
      ist.push(db.prepare("INSERT INTO eventi (id, persona_id, data, tipo, tit, dove, medico_id, origine_id) VALUES (?, ?, ?, 'terapia', ?, ?, ?, ?)").bind(ev, P, x.data, titolo(n, x), n.dove, n.medico_id, origine),
        ...aree.map((a, k) => db.prepare('INSERT INTO eventi_aree (evento_id, persona_id, area_id, ordine) VALUES (?, ?, ?, ?)').bind(ev, P, a, k)));
      origine ??= ev;
    }
    const s = nuovaSeduta(db, P, id, x, ev);
    ist.push(s.ist);
    if (!ev) resto.push({ id: s.id, ...x });
  });
  const t: Terapia = { ...n, id, origine_id: origine, finita: null, finita_nota: '', lista: [], prima: n.prima.map((p) => ({ id: '', ...p })), medicine: [] };
  for (const s of n.sedute === 'tutte' ? resto : resto.slice(0, 1)) ist.push(...await inAgenda(db, P, t, s, s.data && s.data >= oggi ? s.data : null, n.ora));
  ist.push(registro(c, acc, 'creazione', 'terapie/' + id));
  await db.batch(ist);
  return c.json(await una(db, P, id), 201);
});

terapie.patch('/terapie/:id', limiteJson, async (c) => {
  const id = c.req.param('id'), acc = await accessoRiga(c, 'terapie', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = ModificaTerapia.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const m = d.data, db = c.env.DB, t = await una(db, acc.personaId, id);
  const err = await riferimenti(db, acc.personaId, m);
  if (err) return c.json({ errore: err }, 400);
  const nuovo = { ritmo: m.ritmo ?? t.ritmo, ogni: m.ogni === undefined ? t.ogni : m.ogni, giorni: m.giorni ?? t.giorni, cicli: m.cicli === undefined ? t.cicli : m.cicli };
  if ((nuovo.ritmo === 'ogni' || nuovo.ritmo === 'giorni') && (!nuovo.ogni || (nuovo.ritmo === 'giorni' && (!nuovo.giorni.length || nuovo.giorni.at(-1)! > nuovo.ogni)))) return c.json({ errore: 'Manca ogni quanti giorni comincia un ciclo, o i giorni in cui si fa' }, 400);
  if (troppeSedute(nuovo)) return c.json({ errore: 'Sono troppe sedute: controlla quanti cicli sono e in quali giorni' }, 400);
  if (m.origine_id) for (const s of t.lista) if (s.evento_id) { const giro = await controllaOrigini(db, acc.personaId, [m.origine_id], s.evento_id); if (giro && s.evento_id !== m.origine_id) return c.json({ errore: giro }, 400); }
  const ferme = t.lista.filter((s) => s.stato !== 'prevista').sort(inOrdine), ultima = ferme.at(-1);
  if (nuovo.cicli && ultima && nuovo.cicli < ultima.ciclo) return c.json({ errore: `Il ${nomeSeduta(t, ultima)} è già ${ultima.stato === 'fatta' ? 'fatto' : 'in agenda'}: non possono essere meno` }, 400);
  const campi = Object.keys(m) as (keyof typeof m)[];
  const ist = [db.prepare(`UPDATE terapie SET ${campi.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...campi.map((k) => (k === 'giorni' ? m.giorni!.join(',') : m[k] ?? null)), id)];
  /* cambia lo schema: si rifanno solo le previsioni, dal ciclo dopo l'ultimo fatto o in agenda */
  if (m.ritmo || m.ogni !== undefined || m.giorni || m.cicli !== undefined) {
    ist.push(db.prepare('DELETE FROM terapia_sedute WHERE terapia_id = ? AND scadenza_id IS NULL AND evento_id IS NULL').bind(id));
    const da = ultima?.ciclo ?? 1, primo = ferme.find((s) => s.ciclo === da);
    const dal = primo?.data ? (nuovo.ritmo === 'giorni' ? aggiungiGiorni(primo.data, 1 - primo.giorno) : primo.data) : ultima ? null : t.dal;
    const ha = new Set(ferme.map((s) => `${s.ciclo}:${s.giorno}`));
    for (const x of calendario(nuovo, dal, da)) if (!ha.has(`${x.ciclo}:${x.giorno}`) && !(x.ciclo === da && primo && nuovo.ritmo !== 'giorni')) ist.push(nuovaSeduta(db, acc.personaId, id, x).ist);
  }
  /* posto, medico e chi accompagna valgono anche per le sedute già in agenda */
  for (const k of ['dove', 'medico_id', 'accompagna'] as const) if (m[k] !== undefined)
    ist.push(db.prepare(`UPDATE scadenze SET ${k} = ?1 WHERE fatto = 0 AND non_si_fa IS NULL AND id IN (SELECT scadenza_id FROM terapia_sedute WHERE terapia_id = ?2)`).bind(m[k] ?? null, id));
  if (m.nome) for (const s of t.lista.filter((x) => x.stato === 'in_agenda')) ist.push(db.prepare('UPDATE scadenze SET tit = ? WHERE id = ?').bind(titolo({ nome: m.nome, ritmo: nuovo.ritmo }, s), s.scadenza_id));
  if (m.origine_id !== undefined) ist.push(
    db.prepare('UPDATE scadenze SET origine_id = ?1 WHERE id IN (SELECT scadenza_id FROM terapia_sedute WHERE terapia_id = ?2) AND origine_id IS ?3').bind(m.origine_id, id, t.origine_id),
    db.prepare(`UPDATE eventi SET origine_id = ?1 WHERE origine_id IS ?3 AND id IS NOT ?1 AND (id IN (SELECT evento_id FROM terapia_sedute WHERE terapia_id = ?2)
      OR id IN (SELECT a.evento_id FROM scadenze a JOIN terapia_sedute s ON s.scadenza_id = a.id WHERE s.terapia_id = ?2))`).bind(m.origine_id, id, t.origine_id));
  await db.batch([...ist, registro(c, acc, 'modifica', 'terapie/' + id)]);
  return c.json(await una(db, acc.personaId, id));
});

/** Tolta per errore: va nel cestino con le sedute ancora in agenda. Quelle fatte restano nell'archivio. */
terapie.delete('/terapie/:id', async (c) => {
  const id = c.req.param('id'), acc = await accessoRiga(c, 'terapie', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const db = c.env.DB, t = await una(db, acc.personaId, id);
  const via = t.lista.filter((s) => s.stato === 'in_agenda').map((s) => s.scadenza_id!);
  const ces = await nelCestino(c, { personaId: acc.personaId, tabella: 'terapie', id, titolo: t.nome, insieme: via.map((x) => ['scadenze', x]) });
  await db.batch([ces.istruzione, db.prepare('DELETE FROM terapie WHERE id = ?').bind(id), ...via.map((x) => db.prepare('DELETE FROM scadenze WHERE id = ?').bind(x)), registro(c, acc, 'eliminazione', 'terapie/' + id, { cestino: ces.id })]);
  await forseAvvisa(c, acc.personaId, acc.spazioId);
  return c.json({ eliminato: true, cestino: ces.id });
});

/** «È finita» o «l'hanno interrotta»: le sedute ancora in agenda non si faranno; le previsioni restano solo come storia. */
terapie.post('/terapie/:id/finita', limiteJson, async (c) => {
  const id = c.req.param('id'), acc = await accessoRiga(c, 'terapie', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = FineTerapia.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  if (d.data.il > oggiRoma()) return c.json({ errore: 'È nel futuro: si segna quando è finita davvero' }, 400);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE terapie SET finita = ?, finita_nota = ? WHERE id = ?').bind(d.data.il, d.data.nota, id),
    c.env.DB.prepare(`UPDATE scadenze SET non_si_fa = ?1, non_si_fa_motivo = 'deciso', non_si_fa_nota = 'La terapia è finita' WHERE fatto = 0 AND non_si_fa IS NULL AND id IN (SELECT scadenza_id FROM terapia_sedute WHERE terapia_id = ?2)`).bind(oggiRoma(), id),
    registro(c, acc, 'modifica', 'terapie/' + id, { finita: true }),
  ]);
  return c.json(await una(c.env.DB, acc.personaId, id));
});
terapie.post('/terapie/:id/riprende', async (c) => {
  const id = c.req.param('id'), acc = await accessoRiga(c, 'terapie', id, 'scrivere');
  if (acc instanceof Response) return acc;
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE terapie SET finita = NULL, finita_nota = '' WHERE id = ?").bind(id),
    /* tornano in agenda solo le sedute chiuse con la fine della terapia, non quelle saltate prima */
    c.env.DB.prepare(`UPDATE scadenze SET non_si_fa = NULL, non_si_fa_motivo = '', non_si_fa_nota = '' WHERE non_si_fa_nota = 'La terapia è finita' AND id IN (SELECT scadenza_id FROM terapia_sedute WHERE terapia_id = ?)`).bind(id),
    registro(c, acc, 'modifica', 'terapie/' + id, { riprende: true }),
  ]);
  return c.json(await una(c.env.DB, acc.personaId, id));
});

/* ------------------------------------------------------------------ cose prima e medicine legate */
terapie.post('/terapie/:id/medicine', limiteJson, async (c) => {
  const id = c.req.param('id'), acc = await accessoRiga(c, 'terapie', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuovaMedicinaTerapia.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const err = await riferimenti(c.env.DB, acc.personaId, {}, [d.data.farmaco_id]);
  if (err) return c.json({ errore: err }, 400);
  await c.env.DB.batch([c.env.DB.prepare('INSERT INTO terapia_medicine (id, persona_id, terapia_id, farmaco_id, dopo, per) VALUES (?, ?, ?, ?, ?, ?)').bind(nuovoId('tm'), acc.personaId, id, d.data.farmaco_id, d.data.dopo, d.data.per), registro(c, acc, 'modifica', 'terapie/' + id)]);
  return c.json(await una(c.env.DB, acc.personaId, id), 201);
});
/** Slegare una medicina: resta nella lista delle cure, con i suoi orari di prima. */
terapie.delete('/terapia-medicine/:id', async (c) => {
  const id = c.req.param('id'), acc = await accessoRiga(c, 'terapia_medicine', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const r = await c.env.DB.prepare('SELECT terapia_id, farmaco_id FROM terapia_medicine WHERE id = ?').bind(id).first<{ terapia_id: string; farmaco_id: string }>();
  if (!r) return c.json(NON_TROVATO, 404);
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM terapia_medicine WHERE id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM terapia_scelte WHERE farmaco_id = ?1 AND seduta_id IN (SELECT id FROM terapia_sedute WHERE terapia_id = ?2)').bind(r.farmaco_id, r.terapia_id),
    registro(c, acc, 'modifica', 'terapie/' + r.terapia_id),
  ]);
  return c.json(await una(c.env.DB, acc.personaId, r.terapia_id));
});
/** Una cosa da fare prima di ogni seduta: vale dalla prossima che entra in agenda, e subito per quelle che ci sono già. */
terapie.post('/terapie/:id/prima', limiteJson, async (c) => {
  const id = c.req.param('id'), acc = await accessoRiga(c, 'terapie', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuovaPrima.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const db = c.env.DB, t = await una(db, acc.personaId, id), oggi = oggiRoma(), origine = origineDi(t), aree = await areeDi(db, origine);
  const ist = [db.prepare('INSERT INTO terapia_prima (id, persona_id, terapia_id, tit, tipo, giorni) VALUES (?, ?, ?, ?, ?, ?)').bind(nuovoId('tp'), acc.personaId, id, d.data.tit, d.data.tipo, d.data.giorni)];
  for (const s of t.lista.filter((x) => x.stato === 'in_agenda')) { const g = s.data ? aggiungiGiorni(s.data, -d.data.giorni) : null;
    ist.push(...await inserisciImpegno(db, acc.personaId, nuovoId('ag'), NuovoImpegno.parse({ tit: d.data.tit, tipo: d.data.tipo, entro: g && g < oggi ? s.data : g, per_id: s.scadenza_id, origine_id: origine, aree }))); }
  await db.batch([...ist, registro(c, acc, 'modifica', 'terapie/' + id)]);
  return c.json(await una(db, acc.personaId, id), 201);
});
terapie.delete('/terapia-prima/:id', async (c) => {
  const id = c.req.param('id'), acc = await accessoRiga(c, 'terapia_prima', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const r = await c.env.DB.prepare('SELECT terapia_id FROM terapia_prima WHERE id = ?').bind(id).first<{ terapia_id: string }>();
  if (!r) return c.json(NON_TROVATO, 404);
  await c.env.DB.batch([c.env.DB.prepare('DELETE FROM terapia_prima WHERE id = ?').bind(id), registro(c, acc, 'modifica', 'terapie/' + r.terapia_id)]);
  return c.json(await una(c.env.DB, acc.personaId, r.terapia_id));
});

/* ------------------------------------------------------------------ il giorno di una seduta */
type Legato = { id: string; data: string | null; entro: string | null; fatto: number; non_si_fa: string | null };
/** Gli impegni da fare prima di una seduta (gli esami del sangue). */
const legatiA = async (db: D1Database, scadenzaId: string) => (await db.prepare(`SELECT id, data, entro, fatto, non_si_fa FROM scadenze
  WHERE non_si_fa IS NULL AND (per_id = ?1 OR id IN (SELECT scadenza_id FROM preparativi WHERE per_id = ?1)) ORDER BY COALESCE(data, entro), id`).bind(scadenzaId).all<Legato>()).results;

/** Lo stato di un impegno legato secondo la scelta. Un appuntamento preso spostato «alla stessa distanza» torna da prenotare: nessuno l'ha ancora spostato davvero. */
function applicaImpegno(db: D1Database, id: string, x: { era: string | null; fissato: boolean }, esito: EsitoScelta, dal: string | null): D1PreparedStatement[] {
  const metti = (data: string | null, entro: string | null) => [db.prepare("UPDATE scadenze SET data = ?1, entro = ?2, ora = CASE WHEN ?1 IS NULL THEN '' ELSE ora END, non_si_fa = NULL, non_si_fa_motivo = '', non_si_fa_nota = '' WHERE id = ?3 AND fatto = 0").bind(data, entro, id)];
  switch (esito) {
    case 'giorno': return x.fissato ? metti(dal, null) : metti(null, dal);
    case 'distanza': return [...metti(null, dal), ...(x.fissato ? [db.prepare("UPDATE passaggi SET stato = 'da_fare', fatto_il = NULL WHERE scadenza_id = ? AND chiave = 'prenotazione'").bind(id)] : [])];
    case 'non_serve': return [db.prepare("UPDATE scadenze SET non_si_fa = ?, non_si_fa_motivo = 'non_serve', non_si_fa_nota = 'La seduta è stata rinviata' WHERE id = ? AND fatto = 0").bind(oggiRoma(), id)];
    case 'vale': return [];
    default: return x.fissato ? metti(x.era, null) : metti(null, x.era);
  }
}
class Rifiuto extends Error {}
/** Il giorno che segue da una scelta, o un errore se manca ciò che serve per calcolarlo. */
function giornoScelto(x: { cosa: string; era: string | null; distanza: number }, esito: EsitoScelta, dal: string | null, seduta: string | null): string | null {
  if (x.cosa === 'accompagna') return null;
  if (esito === 'resta') { if (!x.era) throw new Rifiuto('Non aveva un giorno: scegline uno'); return x.era; }
  if (esito === 'distanza') { if (!seduta) throw new Rifiuto('Finché la seduta non ha un giorno, la stessa distanza non si può contare'); return aggiungiGiorni(seduta, x.distanza); }
  if (esito === 'giorno' || esito === 'rifare') return dal;
  return null;
}
const AMMESSI: Record<string, readonly EsitoScelta[]> = {
  medicina: ['da_decidere', 'chiedere', 'resta', 'distanza', 'giorno', 'non_serve'], impegno: ['da_decidere', 'chiedere', 'resta', 'distanza', 'giorno', 'non_serve'],
  fatto: ['da_decidere', 'chiedere', 'vale', 'rifare'], accompagna: ['da_decidere', 'chiedere', 'resta', 'non_serve'],
};
/** Un esame già fatto che va rifatto: uno nuovo in agenda, uguale, prima della stessa seduta. */
async function daRifare(db: D1Database, personaId: string, id: string, per: string | null, entro: string | null) {
  const s = await db.prepare('SELECT tit, tipo, dove, medico_id, origine_id FROM scadenze WHERE id = ?').bind(id).first<{ tit: string; tipo: string; dove: string; medico_id: string | null; origine_id: string | null }>();
  const aree = (await db.prepare('SELECT area_id FROM scadenze_aree WHERE scadenza_id = ? ORDER BY ordine').bind(id).all<{ area_id: string }>()).results.map((r) => r.area_id);
  return inserisciImpegno(db, personaId, nuovoId('ag'), NuovoImpegno.parse({ ...s, aree, per_id: per, entro }));
}

/**
 * «È rinviata», o il giorno della prossima seduta. Un'unica scrittura: il giorno nuovo (o «non lo so ancora»), i cicli dopo, e
 * una scelta per ogni cosa legata. Quello che chi scrive non ha deciso resta «da decidere».
 */
terapie.post('/sedute/:id/giorno', limiteJson, async (c) => {
  const id = c.req.param('id'), acc = await accessoRiga(c, 'terapia_sedute', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = SpostaSeduta.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const x = d.data, db = c.env.DB, P = acc.personaId, oggi = oggiRoma();
  const tid = (await db.prepare('SELECT terapia_id FROM terapia_sedute WHERE id = ?').bind(id).first<{ terapia_id: string }>())!.terapia_id;
  const t = await una(db, P, tid), s = t.lista.find((y) => y.id === id)!;
  if (t.finita) return c.json({ errore: 'La terapia è segnata come finita: prima riprendila' }, 400);
  if (!aperta(s)) return c.json({ errore: s.stato === 'fatta' ? 'È già fatta: il giorno si corregge nella seduta registrata' : 'È segnata «non si farà»: prima rimettila da fare' }, 400);
  if (x.data && x.data < oggi) return c.json({ errore: 'Quel giorno è già passato: se è stata fatta, segnala fatta' }, 400);
  const fila = [...t.lista].sort(inOrdine), dopo = fila.slice(fila.indexOf(s) + 1).filter(aperta);
  const cambia = x.data !== s.data;
  if (cambia && s.data && dopo.length && !x.successivi) return c.json({ errore: 'Dì cosa succede ai cicli dopo' }, 400);
  if (x.data && x.successivi === 'restano' && dopo.some((y) => y.data && y.data <= x.data!)) return c.json({ errore: `Il ${nomeSeduta(t, dopo.find((y) => y.data && y.data <= x.data!)!)} era previsto prima di quel giorno: non può restare com’era` }, 400);
  const ist: D1PreparedStatement[] = [];

  /* ---- la seduta */
  if (s.stato === 'prevista') ist.push(...await inAgenda(db, P, t, s, x.data, x.ora || t.ora));
  else ist.push(db.prepare("UPDATE scadenze SET data = ?1, entro = NULL, ora = CASE WHEN ?1 IS NULL THEN '' ELSE ?2 END WHERE id = ?3").bind(x.data, x.ora || t.ora, s.scadenza_id),
    db.prepare('UPDATE terapia_sedute SET data = COALESCE(?, data) WHERE id = ?').bind(x.data, id));

  /* ---- i cicli dopo, con gli esami che hanno già in agenda */
  if (cambia && x.successivi && x.successivi !== 'restano') {
    const giorni = new Map<string, string | null>();
    if (x.successivi === 'non_so') dopo.forEach((y) => giorni.set(y.id, null));
    else if (t.ritmo === 'feriali') calendario({ ...t, cicli: s.ciclo + dopo.length }, x.data, s.ciclo).slice(1).forEach((y, i) => giorni.set(dopo[i]!.id, y.data));
    else if (s.data) dopo.forEach((y) => giorni.set(y.id, y.data ? aggiungiGiorni(y.data, giorniTra(s.data!, x.data!)) : null));
    /* il giorno di prima non si sapeva: si riconta dallo schema, dal ciclo di questa seduta */
    else { const da = aggiungiGiorni(x.data!, 1 - s.giorno), cal = calendario(t.cicli ? t : { ...t, cicli: dopo.at(-1)?.ciclo ?? s.ciclo }, da, s.ciclo); dopo.forEach((y) => giorni.set(y.id, cal.find((k) => k.ciclo === y.ciclo && k.giorno === y.giorno)?.data ?? null)); }
    for (const y of dopo) {
      const g = giorni.get(y.id) ?? null;
      ist.push(db.prepare('UPDATE terapia_sedute SET data = ? WHERE id = ?').bind(g, y.id));
      if (!y.scadenza_id) continue;
      ist.push(db.prepare("UPDATE scadenze SET data = ?1, ora = CASE WHEN ?1 IS NULL THEN '' ELSE ora END WHERE id = ?2").bind(g, y.scadenza_id));
      for (const l of await legatiA(db, y.scadenza_id)) if (!l.fatto) { const era = l.data ?? l.entro;
        ist.push(...applicaImpegno(db, l.id, { era, fissato: Boolean(l.data) }, 'distanza', g && era && y.data ? aggiungiGiorni(g, giorniTra(y.data, era)) : null)); }
    }
  }

  /* ---- le cose legate a questa seduta: ognuna comincia «da decidere» */
  try {
    if (cambia && s.stato === 'in_agenda') {
      const dette = new Map(x.scelte.map((y) => [`${y.cosa}:${y.id}`, y] as const));
      const sc = await db.prepare('SELECT accompagna FROM scadenze WHERE id = ?').bind(s.scadenza_id).first<{ accompagna: string }>();
      const voci = [
        ...t.medicine.map((m) => { const g = s.scelte.find((y) => y.farmaco_id === m.farmaco_id);
          return { cosa: 'medicina' as const, rif: m.farmaco_id, fatto: false, fissato: false, era: g ? g.dal ?? g.era : s.data ? aggiungiGiorni(s.data, m.dopo) : null, distanza: m.dopo }; }),
        ...(await legatiA(db, s.scadenza_id!)).map((l) => { const g = s.scelte.find((y) => y.scadenza_id === l.id), era = l.data ?? l.entro ?? g?.era ?? null;
          return { cosa: 'impegno' as const, rif: l.id, fatto: Boolean(l.fatto), fissato: l.data || l.entro ? Boolean(l.data) : g?.fissato ?? false, era, distanza: s.data && era ? giorniTra(s.data, era) : g?.distanza ?? 0 }; }),
        ...(sc?.accompagna ? [{ cosa: 'accompagna' as const, rif: '', fatto: false, fissato: false, era: null, distanza: 0 }] : []),
      ];
      for (const v of voci) {
        const gia = s.scelte.find((y) => y.cosa === v.cosa && (y.farmaco_id ?? y.scadenza_id ?? '') === v.rif), detta = dette.get(`${v.cosa}:${v.rif}`);
        /* il giorno nuovo che arriva dopo un «non lo so ancora» non riapre ciò che era già deciso */
        if (gia && !s.data && !detta) continue;
        const esito = detta?.esito ?? 'da_decidere';
        if (!AMMESSI[v.fatto ? 'fatto' : v.cosa]!.includes(esito)) throw new Rifiuto('Questa scelta non vale per questa cosa');
        const dal = giornoScelto(v, esito, detta?.dal ?? null, x.data);
        if (dal && dal < oggi && esito !== 'resta') throw new Rifiuto('Una delle cose legate cadrebbe in un giorno già passato: scegli tu il giorno');
        ist.push(db.prepare(`DELETE FROM terapia_scelte WHERE seduta_id = ?1 AND cosa = ?2 AND COALESCE(farmaco_id, scadenza_id, '') = ?3`).bind(id, v.cosa, v.rif),
          db.prepare('INSERT INTO terapia_scelte (id, persona_id, seduta_id, cosa, farmaco_id, scadenza_id, era, fissato, distanza, esito, dal, creato) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(nuovoId('ts'), P, id, v.cosa, v.cosa === 'medicina' ? v.rif : null, v.cosa === 'impegno' ? v.rif : null, v.era, v.fissato ? 1 : 0, v.distanza, esito, dal, new Date().toISOString()));
        if (v.cosa === 'impegno' && !v.fatto && !['da_decidere', 'chiedere'].includes(esito)) ist.push(...applicaImpegno(db, v.rif, v, esito, dal));
        if (esito === 'rifare') ist.push(...await daRifare(db, P, v.rif, s.scadenza_id, dal));
        if (v.cosa === 'accompagna' && esito === 'non_serve') ist.push(db.prepare("UPDATE scadenze SET accompagna = '' WHERE id = ?").bind(s.scadenza_id));
      }
    }
  } catch (e) { if (e instanceof Rifiuto) return c.json({ errore: e.message }, 400); throw e; }
  await db.batch([...ist, registro(c, acc, 'modifica', 'terapie/' + tid, { seduta: id, rinviata: cambia && s.stato === 'in_agenda' })]);
  return c.json(await una(db, P, tid));
});

/** Se non si sa quanti cicli sono, il prossimo nasce quando tocca a lui. */
terapie.post('/terapie/:id/altro-ciclo', limiteJson, async (c) => {
  const id = c.req.param('id'), acc = await accessoRiga(c, 'terapie', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = SpostaSeduta.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const db = c.env.DB, t = await una(db, acc.personaId, id);
  if (t.finita) return c.json({ errore: 'La terapia è segnata come finita: prima riprendila' }, 400);
  if (t.lista.some(aperta)) return c.json({ errore: 'C’è già una seduta da fare' }, 400);
  if (d.data.data && d.data.data < oggiRoma()) return c.json({ errore: 'Quel giorno è già passato' }, 400);
  const ciclo = Math.max(0, ...t.lista.map((s) => s.ciclo)) + 1;
  const nuove = calendario({ ...t, cicli: ciclo }, d.data.data, ciclo).map((x) => ({ ...x, ...nuovaSeduta(db, acc.personaId, id, x) }));
  await db.batch([
    ...nuove.map((x) => x.ist), ...await inAgenda(db, acc.personaId, t, nuove[0]!, d.data.data, d.data.ora || t.ora),
    ...(t.cicli && ciclo > t.cicli ? [db.prepare('UPDATE terapie SET cicli = ? WHERE id = ?').bind(ciclo, id)] : []),
    registro(c, acc, 'modifica', 'terapie/' + id),
  ]);
  return c.json(await una(db, acc.personaId, id), 201);
});

/** Decidere dopo, una cosa per volta. */
terapie.put('/scelte-terapia/:id', limiteJson, async (c) => {
  const id = c.req.param('id'), acc = await accessoRiga(c, 'terapia_scelte', id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = DecidiScelta.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const db = c.env.DB;
  const r = await db.prepare('SELECT x.seduta_id, s.terapia_id FROM terapia_scelte x JOIN terapia_sedute s ON s.id = x.seduta_id WHERE x.id = ?').bind(id).first<{ seduta_id: string; terapia_id: string }>();
  if (!r) return c.json(NON_TROVATO, 404);
  const t = await una(db, acc.personaId, r.terapia_id), s = t.lista.find((y) => y.id === r.seduta_id)!, x = s.scelte.find((y) => y.id === id)!;
  const { esito } = d.data;
  if (x.esito === 'rifare') return c.json({ errore: 'L’esame nuovo è già in agenda: si cambia da lì' }, 400);
  const fatto = x.scadenza_id ? Boolean((await db.prepare('SELECT fatto FROM scadenze WHERE id = ?').bind(x.scadenza_id).first<{ fatto: number }>())?.fatto) : false;
  if (!AMMESSI[fatto ? 'fatto' : x.cosa]!.includes(esito)) return c.json({ errore: 'Questa scelta non vale per questa cosa' }, 400);
  const ist: D1PreparedStatement[] = [];
  try {
    const dal = giornoScelto(x, esito, d.data.dal, s.data);
    if (dal && dal < oggiRoma() && esito !== 'resta') return c.json({ errore: 'Quel giorno è già passato' }, 400);
    ist.push(db.prepare('UPDATE terapia_scelte SET esito = ?, dal = ? WHERE id = ?').bind(esito, dal, id));
    if (x.cosa === 'impegno' && !fatto) ist.push(...applicaImpegno(db, x.scadenza_id!, x, esito, dal));
    if (esito === 'rifare') ist.push(...await daRifare(db, acc.personaId, x.scadenza_id!, s.scadenza_id, dal));
    if (x.cosa === 'accompagna' && s.scadenza_id) ist.push(db.prepare('UPDATE scadenze SET accompagna = ? WHERE id = ? AND fatto = 0').bind(esito === 'non_serve' ? '' : t.accompagna, s.scadenza_id));
  } catch (e) { if (e instanceof Rifiuto) return c.json({ errore: e.message }, 400); throw e; }
  await db.batch([...ist, registro(c, acc, 'modifica', 'terapie/' + t.id, { scelta: esito })]);
  return c.json(await una(db, acc.personaId, t.id));
});
