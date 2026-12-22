/*
 * Raccontare una visita: un salvataggio solo (0042, canvas PV0–PV17).
 *
 * Prima il telefono mandava la visita e poi, una per volta, le cose che ne nascevano: se una chiamata falliva, la visita
 * restava a metà e premendo di nuovo Salva nasceva doppia. Qui arriva tutto insieme e si scrive in un'unica transazione:
 * o entra tutto o non entra niente.
 *
 * - Si controlla PRIMA di scrivere, con le stesse regole delle rotte semplici (stessi messaggi), e si scrive con le
 *   stesse istruzioni: nessuna seconda copia delle INSERT.
 * - `chiave`: la sceglie il telefono, una per racconto. Se c'è già, si restituisce ciò che era stato salvato. Se nel
 *   frattempo il contenuto è cambiato si risponde 409, così chi scrive sa che l'ultima modifica non è entrata.
 * - Un pezzo incompleto si salva: cosa manca lo dice chi scrive (`da_completare`, «Basta così: salvo quello che c'è»).
 * - I file restano fuori: si caricano dopo, sull'evento che c'è già.
 *
 * Qui stanno anche le domande per il medico (tabella domande).
 */
import { Hono, type Context } from 'hono';
import { ModificaDomanda, NuovaCondizione, NuovaVisita, NuovoFarmaco, type Domanda, type VisitaSalvata } from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { nuovoId, sha256 } from './cripto';
import { NON_TROVATO, accessoPersona, leggiJson, limiteJson, oggiRoma, primoErrore, type Accesso } from './comuni';
import { registra, voceRegistro } from './registro';
import { caricaEventi, giornoPerOrdine, inserisciEvento, verificaEvento } from './eventi';
import { ERRORE_SEDUTA, sedutaDi } from './terapie';
import { caricaImpegni, inserisciImpegno, istruzioniAspetta, istruzioniFatto, nomeDelPercorso, riferimenti, verificaChiusura } from './agenda';
import { DOPPIA_FASE, ERRORE_MODO, caricaFarmaci, erroreModo, inserisciFarmaco, inserisciFase } from './farmaci';
import { caricaCondizioni, inserisciCondizione, inserisciMedico, istruzioniTornata } from './schede';
import { istruzioneSpunta } from './passaggi';

export const visite = new Hono<Contesto>();
for (const p of ['/persone/:id/visite', '/persone/:id/domande', '/domande/*']) visite.use(p, richiediUtente);

/* ---------------------------------------------------------------- domande */

const COLONNE_DOMANDA = 'id, testo, stato, risposta, scadenza_id, risposta_in, creata';
const caricaDomande = async (db: D1Database, personaId: string): Promise<Domanda[]> =>
  (await db.prepare(`SELECT ${COLONNE_DOMANDA} FROM domande WHERE persona_id = ? ORDER BY stato = 'aperta' DESC, creata DESC, id`).bind(personaId).all<Domanda>()).results;

visite.get('/persone/:id/domande', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const lista = await caricaDomande(c.env.DB, acc.personaId);
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: `persone/${acc.personaId}/domande`, dettaglio: { righe: lista.length } });
  return c.json(lista);
});

async function accessoDomanda(c: Context<Contesto>, id: string): Promise<Accesso> {
  const r = await c.env.DB.prepare('SELECT persona_id FROM domande WHERE id = ?').bind(id).first<{ persona_id: string }>();
  return r ? accessoPersona(c, r.persona_id, 'scrivere') : c.json(NON_TROVATO, 404);
}

/** Correggere una domanda, scriverne la risposta, o chiuderla perché non serve più. */
visite.patch('/domande/:id', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoDomanda(c, id);
  if (acc instanceof Response) return acc;
  const d = ModificaDomanda.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const m = d.data;
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE domande SET testo = COALESCE(?1, testo), stato = ?2, risposta = ?3, risposta_in = CASE WHEN ?2 = 'risposta' THEN risposta_in END WHERE id = ?4")
      .bind(m.testo ?? null, m.stato, m.risposta, id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'domande/' + id }),
  ]);
  return c.json(await c.env.DB.prepare(`SELECT ${COLONNE_DOMANDA} FROM domande WHERE id = ?`).bind(id).first<Domanda>());
});

visite.delete('/domande/:id', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoDomanda(c, id);
  if (acc instanceof Response) return acc;
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM domande WHERE id = ?').bind(id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'eliminazione', risorsa: 'domande/' + id }),
  ]);
  return c.json({ eliminato: true });
});

/* ---------------------------------------------------------------- la visita */

/** Un errore di contenuto, con la frase per chi scrive: interrompe prima di scrivere qualsiasi cosa. */
class Rifiuto extends Error { constructor(m: string, readonly stato: 400 | 409 = 400) { super(m); } }
const esigi = (errore: string | null) => { if (errore) throw new Rifiuto(errore); };

type Tabella = 'eventi' | 'scadenze' | 'farmaci' | 'problemi' | 'medici' | 'allegati' | 'domande';
/** Tutti gli id esistono e sono della STESSA persona. */
async function tuttiSuoi(db: D1Database, personaId: string, tabella: Tabella, ids: string[], errore: string) {
  const u = [...new Set(ids)];
  for (let i = 0; i < u.length; i += 80) {
    const lotto = u.slice(i, i + 80);
    const r = await db.prepare(`SELECT COUNT(*) AS n FROM ${tabella} WHERE persona_id = ? AND id IN (${lotto.map(() => '?').join(',')})`).bind(personaId, ...lotto).first<{ n: number }>();
    if (r?.n !== lotto.length) throw new Rifiuto(errore);
  }
}

async function rileggi(db: D1Database, personaId: string, eventoId: string, gia: boolean): Promise<VisitaSalvata> {
  const [[evento], impegni, farmaci, condizioni, domande] = await Promise.all([
    caricaEventi(db, personaId, eventoId), caricaImpegni(db, personaId, { stato: 'tutti' }), caricaFarmaci(db, personaId), caricaCondizioni(db, personaId), caricaDomande(db, personaId),
  ]);
  return {
    gia, evento: evento!,
    impegni: impegni.filter((x) => x.origine_id === eventoId || x.evento_id === eventoId),
    farmaci: farmaci.filter((x) => x.origine_id === eventoId || x.fasi.some((f) => f.origine_id === eventoId)),
    condizioni: condizioni.filter((x) => x.referti.includes(eventoId)),
    domande,
  };
}

visite.post('/persone/:id/visite', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuovaVisita.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const v = d.data, db = c.env.DB, P = acc.personaId;
  const impronta = await sha256(JSON.stringify(v));

  const salvata = () => db.prepare('SELECT persona_id, evento_id, impronta FROM salvataggi WHERE chiave = ?').bind(v.chiave).first<{ persona_id: string; evento_id: string; impronta: string }>();
  const giaSalvata = async () => {
    const s = await salvata();
    if (!s) return null;
    if (s.persona_id !== P) return c.json({ errore: 'Chiave del salvataggio non valida' }, 400);
    if (s.impronta !== impronta) return c.json({ errore: 'Questa visita era già stata salvata, prima delle ultime modifiche: aprila e cambiala da lì', evento_id: s.evento_id }, 409);
    await registra(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: P, azione: 'lettura', risorsa: 'eventi/' + s.evento_id });
    return c.json(await rileggi(db, P, s.evento_id, true));
  };
  { const r = await giaSalvata(); if (r) return r; }

  try {
    const istruzioni = await prepara(db, P, v);
    const eventoId = istruzioni.eventoId;
    await db.batch([
      ...istruzioni.lista,
      db.prepare('INSERT INTO salvataggi (chiave, persona_id, evento_id, impronta, creato) VALUES (?, ?, ?, ?, ?)').bind(v.chiave, P, eventoId, impronta, new Date().toISOString()),
      ...istruzioni.registro.map((r) => voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: P, ...r })),
    ]);
    return c.json(await rileggi(db, P, eventoId, false), 201);
  } catch (e) {
    if (e instanceof Rifiuto) return c.json({ errore: e.message }, e.stato);
    const m = e instanceof Error ? e.message : '';
    // due tocchi insieme: ha vinto l'altro, la visita c'è
    if (/UNIQUE constraint failed: salvataggi/i.test(m)) { const r = await giaSalvata(); if (r) return r; }
    if (/UNIQUE constraint failed: farmaci_fasi/i.test(m)) return c.json(DOPPIA_FASE, 409);
    if (erroreModo(e)) return c.json(/modo|giorni|ciclo|ogni|bisogno|dopo/i.test(m) ? ERRORE_MODO : { errore: 'Qualcosa non torna in ciò che hai scritto: ricontrolla date e quantità. Non è stato salvato niente' }, 400);
    throw e;
  }
});

type Voce = { azione: 'creazione' | 'modifica'; risorsa: string; dettaglio?: Record<string, string | number | boolean> };

async function prepara(db: D1Database, P: string, v: ReturnType<typeof NuovaVisita.parse>) {
  const oggi = oggiRoma();
  const eventoId = nuovoId('ev');
  const lista: D1PreparedStatement[] = [], registro: Voce[] = [];

  /* ---- i riferimenti fra cose nuove: «n:<k>» */
  const nomi = new Map<string, string>();
  const nuovo = (gruppo: string, prefisso: string, k: string) => {
    const chiave = `${gruppo}:${k}`;
    if (nomi.has(chiave)) throw new Rifiuto('Due cose nuove con lo stesso riferimento');
    const id = nuovoId(prefisso); nomi.set(chiave, id); return id;
  };
  const rif = <T extends string | null>(gruppo: string, x: T): T => {
    if (!x?.startsWith('n:')) return x;
    const id = nomi.get(`${gruppo}:${x.slice(2)}`);
    if (!id) throw new Rifiuto('Riferimento a una cosa nuova che non c’è');
    return id as T;
  };
  const medici = v.medici.map((x) => ({ id: nuovo('medico', 'med', x.k), m: x.medico }));
  const diagnosi = v.diagnosi.nuove.map((x) => ({ id: nuovo('diagnosi', 'cond', x.k), m: x.condizione }));
  const medicine = v.medicine.nuove.map((x) => ({ id: nuovo('medicina', 'fa', x.k), m: x.farmaco }));
  const impegni = v.da_fare.map((x) => ({ id: nuovo('impegno', 'ag', x.k), m: x.impegno, fatto: x.gia_fatto }));
  const mediciNuovi = new Set(medici.map((x) => x.id));
  const natiQui = new Set(nomi.values());
  const esistenti = (ids: (string | null)[]) => ids.filter((x): x is string => Boolean(x) && !natiQui.has(x!));

  /* ---- la visita */
  if (v.evento.tipo !== 'visita') throw new Rifiuto('Da qui si racconta una visita: un esame ha il suo modulo');
  const ev = { ...v.evento, medico_id: rif('medico', v.evento.medico_id), altri_medici: v.evento.altri_medici.map((m) => rif('medico', m)) };
  esigi(await verificaEvento(db, P, ev, mediciNuovi));
  if (v.percorso_nome && (ev.percorso_id || ((ev.origine_id || ev.anche_da.length) && !ev.percorso_suo))) throw new Rifiuto('Il nome si dà solo a un percorso che comincia qui');
  for (const x of medici) { lista.push(inserisciMedico(db, P, x.id, x.m)); registro.push({ azione: 'creazione', risorsa: 'medici/' + x.id }); }
  lista.push(...inserisciEvento(db, P, eventoId, ev));
  registro.push({ azione: 'creazione', risorsa: 'eventi/' + eventoId });
  if (v.percorso_nome) lista.push(nomeDelPercorso(db, P, eventoId, v.percorso_nome));

  /* ---- prende il posto di */
  await tuttiSuoi(db, P, 'scadenze', v.chiude, 'Impegno non valido');
  for (const id of new Set(v.chiude)) {
    esigi(await verificaChiusura(db, id, ev));
    lista.push(...istruzioniFatto(db, id, eventoId, ev.data));
    registro.push({ azione: 'modifica', risorsa: 'agenda/' + id, dettaglio: { fatto: true } });
  }
  /* ---- un percorso chiuso riprende: resta la pausa */
  if (v.riprende) {
    await tuttiSuoi(db, P, 'eventi', [v.riprende], 'Percorso non valido');
    const ora = new Date().toISOString();
    lista.push(
      db.prepare('INSERT INTO percorsi_riaperti (id, radice_id, persona_id, concluso, riaperto) SELECT ?, radice_id, persona_id, concluso, ? FROM percorsi_conclusi WHERE radice_id = ?').bind(nuovoId('pr'), ora, v.riprende),
      db.prepare('DELETE FROM percorsi_conclusi WHERE radice_id = ?').bind(v.riprende));
    registro.push({ azione: 'modifica', risorsa: `percorsi/${v.riprende}/concluso` });
  }

  /* ---- diagnosi: nuove, nominate, tornate */
  for (const x of diagnosi) {
    const m = NuovaCondizione.parse({ ...x.m, deciso_da: rif('medico', x.m.deciso_da), origine_id: eventoId });
    const area = await db.prepare('SELECT 1 AS si FROM aree WHERE persona_id = ? AND id = ?').bind(P, m.area).first();
    if (!area) throw new Rifiuto('Area non valida');
    if (m.analita_id) { const a = await db.prepare('SELECT 1 AS si FROM analiti WHERE id = ? AND persona_id = ?').bind(m.analita_id, P).first(); if (!a) throw new Rifiuto('Parametro non valido'); }
    await tuttiSuoi(db, P, 'medici', esistenti([m.deciso_da]), 'Medico non valido');
    lista.push(...inserisciCondizione(db, P, x.id, m));
    registro.push({ azione: 'creazione', risorsa: 'condizioni/' + x.id });
  }
  const nominate = [...new Set([...v.diagnosi.nominate, ...v.diagnosi.tornate])];
  await tuttiSuoi(db, P, 'problemi', nominate, 'Diagnosi non valida');
  for (const id of new Set(v.diagnosi.tornate)) {
    const t = await istruzioniTornata(db, P, id, ev.data);
    if (!Array.isArray(t)) throw new Rifiuto(t.errore, t.stato);
    lista.push(...t);
  }
  for (const id of nominate) {
    lista.push(
      db.prepare('INSERT INTO problemi_eventi (persona_id, problema_id, evento_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').bind(P, id, eventoId));
    registro.push({ azione: 'modifica', risorsa: 'condizioni/' + id, dettaglio: { referto: eventoId } });
  }

  /* ---- medicine: nuove, cambi, smesse. Il legame fra due medicine nuove si scrive quando ci sono tutte e due */
  const legate: D1PreparedStatement[] = [];
  for (const x of medicine) {
    const m = NuovoFarmaco.parse({ ...x.m, deciso_da: rif('medico', x.m.deciso_da), condizione_id: rif('diagnosi', x.m.condizione_id), dopo_id: rif('medicina', x.m.dopo_id), origine_id: eventoId });
    if (m.condizione_id && m.condizione_da_chiedere) throw new Rifiuto('O una condizione o «non lo so»: non tutte e due');
    if (m.dopo_id === x.id) throw new Rifiuto('Una medicina non può venire il giorno dopo se stessa');
    await tuttiSuoi(db, P, 'medici', esistenti([m.deciso_da]), 'Medico non valido');
    await tuttiSuoi(db, P, 'problemi', esistenti([m.condizione_id]), 'Condizione non valida');
    await tuttiSuoi(db, P, 'farmaci', esistenti([m.dopo_id]), 'L’altra medicina non è valida');
    for (const a of new Set(m.aree)) if (!(await db.prepare('SELECT 1 AS si FROM aree WHERE persona_id = ? AND id = ?').bind(P, a).first())) throw new Rifiuto('Area non valida');
    const aspetta = m.dopo_id !== null && natiQui.has(m.dopo_id);
    lista.push(...inserisciFarmaco(db, P, x.id, aspetta ? { ...m, dopo_id: null } : m));
    if (aspetta) legate.push(db.prepare('UPDATE farmaci SET dopo_id = ? WHERE id = ?').bind(m.dopo_id, x.id));
    registro.push({ azione: 'creazione', risorsa: 'farmaci/' + x.id });
  }
  lista.push(...legate);
  await tuttiSuoi(db, P, 'farmaci', [...v.medicine.cambi, ...v.medicine.smesse, ...v.cure_per].map((x) => x.farmaco_id), 'Medicina non valida');
  for (const x of v.medicine.cambi) {
    const fase = { ...x.fase, deciso_da: rif('medico', x.fase.deciso_da), origine_id: eventoId,
      come: x.fase.come && { ...x.fase.come, dopo_id: rif('medicina', x.fase.come.dopo_id) } };
    if (fase.come?.dopo_id === x.farmaco_id) throw new Rifiuto('Medicina collegata non valida');
    await tuttiSuoi(db, P, 'medici', esistenti([fase.deciso_da]), 'Medico non valido');
    await tuttiSuoi(db, P, 'farmaci', esistenti([fase.come?.dopo_id ?? null]), 'Medicina collegata non valida');
    if (x.unita) lista.push(db.prepare('UPDATE farmaci SET unita = ? WHERE id = ?').bind(x.unita, x.farmaco_id));
    const id = nuovoId('fs');
    lista.push(inserisciFase(db, x.farmaco_id, id, fase));
    registro.push({ azione: 'creazione', risorsa: 'fasi/' + id });
  }
  for (const x of v.medicine.smesse) {
    lista.push(db.prepare('UPDATE farmaci SET sospeso_data = ?, sospeso_motivo = ? WHERE id = ?').bind(x.data, x.motivo, x.farmaco_id));
    registro.push({ azione: 'modifica', risorsa: 'farmaci/' + x.farmaco_id, dettaglio: { sospeso: true } });
  }
  for (const x of v.cure_per) {
    const cond = rif('diagnosi', x.condizione_id);
    await tuttiSuoi(db, P, 'problemi', esistenti([cond]), 'Condizione non valida');
    lista.push(db.prepare('UPDATE farmaci SET problema_id = ?, problema_da_chiedere = 0 WHERE id = ?').bind(cond, x.farmaco_id));
    registro.push({ azione: 'modifica', risorsa: 'farmaci/' + x.farmaco_id });
  }

  /* ---- da fare: «dopo gli esami» è un legame fra impegni, e si scrive quando ci sono tutti */
  const prepara_ = new Map<string, string>();
  const dopo: D1PreparedStatement[] = [];
  for (const x of impegni) {
    const m = { ...x.m, medico_id: rif('medico', x.m.medico_id), deciso_da: rif('medico', x.m.deciso_da), per_id: rif('impegno', x.m.per_id), origine_id: eventoId };
    if (m.per_id === x.id) throw new Rifiuto('Un impegno non può preparare se stesso');
    const senzaNuovi = (id: string | null) => (id && natiQui.has(id) ? null : id);
    esigi(await riferimenti(db, P, { ...m, origine_id: null, medico_id: senzaNuovi(m.medico_id), deciso_da: senzaNuovi(m.deciso_da), per_id: senzaNuovi(m.per_id) }));
    if (m.per_id && natiQui.has(m.per_id)) { prepara_.set(x.id, m.per_id); dopo.push(db.prepare('UPDATE scadenze SET per_id = ? WHERE id = ?').bind(m.per_id, x.id)); }
    if (x.fatto && (ev.data >= oggi || m.data || m.entro || m.per_id)) throw new Rifiuto('«Già fatto» vale solo per una visita di prima di oggi, senza date né attese');
    lista.push(...await inserisciImpegno(db, P, x.id, { ...m, per_id: senzaNuovi(m.per_id) }));
    /* già fatto allora: il giorno non lo sappiamo, e non si inventa */
    if (x.fatto) lista.push(...istruzioniFatto(db, x.id, null, null));
    registro.push({ azione: 'creazione', risorsa: 'agenda/' + x.id, ...(x.fatto ? { dettaglio: { fatto: true } } : {}) });
  }
  for (const id of prepara_.keys()) {
    const visti = new Set<string>();
    for (let cur: string | undefined = id; cur; cur = prepara_.get(cur)) { if (visti.has(cur)) throw new Rifiuto('Collegamento circolare fra impegni'); visti.add(cur); }
  }
  lista.push(...dopo);

  /* ---- cose già in agenda: annullate o spostate */
  const tocca = [...v.agenda.non_si_fa, ...v.agenda.sposta].map((x) => x.id);
  if (new Set([...tocca, ...v.chiude]).size !== tocca.length + new Set(v.chiude).size) throw new Rifiuto('La stessa cosa in agenda non si può chiudere, spostare e annullare insieme');
  await tuttiSuoi(db, P, 'scadenze', tocca, 'Impegno non valido');
  for (const id of tocca) {
    const s = await db.prepare('SELECT fatto, non_si_fa FROM scadenze WHERE id = ?').bind(id).first<{ fatto: number; non_si_fa: string | null }>();
    if (s?.fatto) throw new Rifiuto('È già segnato fatto: se non è stato fatto, prima rimettilo da fare');
    if (s?.non_si_fa) throw new Rifiuto('È segnato «non si farà»: prima rimettilo da fare');
    if (v.agenda.sposta.some((x) => x.id === id) && await sedutaDi(db, id)) throw new Rifiuto(ERRORE_SEDUTA.errore);
  }
  for (const x of v.agenda.non_si_fa) {
    lista.push(db.prepare('UPDATE scadenze SET non_si_fa = ?, non_si_fa_motivo = ?, non_si_fa_nota = ? WHERE id = ?').bind(oggi, x.motivo, x.nota, x.id));
    registro.push({ azione: 'modifica', risorsa: 'agenda/' + x.id, dettaglio: { non_si_fa: x.motivo } });
  }
  for (const x of v.agenda.sposta) {
    if (x.data && x.data < oggi) throw new Rifiuto('Quel giorno è già passato: scegli il giorno nuovo');
    lista.push(db.prepare('UPDATE scadenze SET data = ?, entro = ?, ora = ? WHERE id = ?').bind(x.data, x.entro, x.data ? x.ora : '', x.id));
    /* come «fissa» e «saltato»: con un giorno la prenotazione c'è, senza torna da fare */
    if (x.data) lista.push(...(['prenotazione', 'impegnativa', 'ticket'] as const).map((k) => istruzioneSpunta(db, { scadenzaId: x.id }, k, null)));
    else lista.push(db.prepare("UPDATE passaggi SET stato = 'da_fare', fatto_il = NULL WHERE scadenza_id = ? AND chiave = 'prenotazione'").bind(x.id));
    registro.push({ azione: 'modifica', risorsa: 'agenda/' + x.id, dettaglio: { spostato: true } });
  }

  await tuttiSuoi(db, P, 'scadenze', v.agenda.prepara.map((x) => x.id), 'Impegno non valido');
  for (const x of v.agenda.prepara) {
    if (!x.per_id.startsWith('n:')) throw new Rifiuto('Da qui si prepara solo una cosa nuova');
    lista.push(...istruzioniAspetta(db, P, [x.id], rif('impegno', x.per_id)!));
    registro.push({ azione: 'modifica', risorsa: 'agenda/' + x.id });
  }

  /* ---- il passo in mezzo: ciò che veniva dopo ora nasce da questa visita. Solo cose che nascevano da dove nasce lei,
     e mai più vecchie di lei: così non si chiude nessun giro */
  const daDove = new Set([ev.origine_id, ...ev.anche_da].filter(Boolean));
  const giornoVisita = giornoPerOrdine(ev);
  for (const [tabella, ids] of [['eventi', v.poi.eventi], ['scadenze', v.poi.impegni]] as const) {
    await tuttiSuoi(db, P, tabella, ids, 'Passo non valido');
    for (const id of new Set(ids)) {
      const r = await db.prepare(`SELECT origine_id, data, tit FROM ${tabella} WHERE id = ?`).bind(id).first<{ origine_id: string | null; data: string | null; tit: string }>();
      if (!r?.origine_id || !daDove.has(r.origine_id)) throw new Rifiuto(`«${r?.tit ?? ''}» non viene dallo stesso passo: da qui non si può spostare`);
      if (tabella === 'eventi' && (r.data ?? '') < (ev.data_precisa === 'mese' ? ev.data : giornoVisita)) throw new Rifiuto(`«${r.tit}» è di prima: non può nascere da questa visita`);
      if (v.chiude.includes(id)) throw new Rifiuto('La stessa cosa non si può chiudere e far nascere da qui');
      lista.push(db.prepare(`UPDATE ${tabella} SET origine_id = ? WHERE id = ?`).bind(eventoId, id));
      registro.push({ azione: 'modifica', risorsa: `${tabella === 'eventi' ? 'eventi' : 'agenda'}/${id}`, dettaglio: { nasce_da: eventoId } });
    }
  }

  /* ---- domande: con la risposta, o ancora aperte */
  await tuttiSuoi(db, P, 'domande', v.domande.flatMap((x) => x.id ?? []), 'Domanda non valida');
  await tuttiSuoi(db, P, 'scadenze', v.domande.flatMap((x) => x.scadenza_id ?? []), 'Impegno non valido');
  for (const x of v.domande) {
    const dove = x.stato === 'risposta' ? eventoId : null;
    if (x.id) lista.push(db.prepare('UPDATE domande SET testo = ?, stato = ?, risposta = ?, risposta_in = ? WHERE id = ?').bind(x.testo, x.stato, x.risposta, dove, x.id));
    else lista.push(db.prepare('INSERT INTO domande (id, persona_id, testo, stato, risposta, scadenza_id, risposta_in, creata) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(nuovoId('do'), P, x.testo, x.stato, x.risposta, x.scadenza_id, dove, new Date().toISOString()));
  }

  /* ---- cosa ha guardato: documenti e passi che c'erano già */
  await tuttiSuoi(db, P, 'allegati', v.guardato.documenti, 'Documento non valido');
  await tuttiSuoi(db, P, 'eventi', v.guardato.eventi, 'Passo non valido');
  for (const id of new Set(v.guardato.documenti)) {
    lista.push(db.prepare('INSERT INTO collegamenti (id, persona_id, da_evento, a_allegato, creato) VALUES (?, ?, ?, ?, ?)').bind(nuovoId('col'), P, eventoId, id, new Date().toISOString()));
  }
  for (const id of new Set(v.guardato.eventi)) {
    lista.push(db.prepare('INSERT INTO eventi_collegati (a, b) VALUES (?, ?) ON CONFLICT DO NOTHING').bind(...(id < eventoId ? [id, eventoId] : [eventoId, id])));
  }
  return { eventoId, lista, registro };
}
