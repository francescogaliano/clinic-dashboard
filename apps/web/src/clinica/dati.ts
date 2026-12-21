/*
 * Tutti i dati di una persona, caricati insieme all'apertura (una persona ha
 * al massimo qualche migliaio di righe: la vecchia app li teneva tutti in memoria).
 * Ogni risposta passa dallo stesso contratto Zod del server.
 */
import type { Pezzo } from './legami';
import { datiOra, registraAnnulla } from './annulla';
import {
  Area, Collegamento, Condizione, Disciplina, Domanda, RichiestaValore, StatoPercorsi, Terapia, Segue, Documento, Dose, Evento, Farmaco, Impegno, Medico, Misura, NomePercorso, Pannello, Presidio, Profilo, Analita,
} from '@quadro/shared';
import { z } from 'zod';
import { chiama, post } from '../api';
import { oggiIso, isoLocale, daFissare } from './comuni';

export type Dati = {
  profilo: Profilo; aree: Area[]; eventi: Evento[]; agenda: Impegno[];
  /** 0026: gli impegni chiusi come «non si farà»: fuori dall'agenda (non sono da fare), ma si aprono e si vedono barrati */
  nonSiFa: Impegno[]; farmaci: Farmaco[]; dosi: Dose[];
  analiti: Analita[]; misure: Misura[]; pannelli: Pannello[]; condizioni: Condizione[]; medici: Medico[]; presidi: Presidio[]; documenti: Documento[]; discipline: { area_id: string; nome: string }[];
  /** nomi dati ai percorsi: radice -> nome */
  nomiPercorso: Map<string, string>;
  /** per un esame chiesto da più medici: cosa chiedeva ogni richiesta */
  richieste: RichiestaValore[];
  /** collegamenti a cose già registrate (impegni, documenti, medicine) */
  collegamenti: Collegamento[];
  /** percorsi conclusi a mano e unioni di percorsi (0018) */
  statoPercorsi: StatoPercorsi;
  /** 0042: le domande per il medico, con la risposta */
  domande: Domanda[];
  /** 0051: chi segue la scheda (doc 34): cosa mettere prima nel ＋ e le risposte alle proposte */
  segue: Segue;
  /** 0060: le terapie a cicli che si fanno in ospedale, con le loro sedute */
  terapie: Terapia[];
};

export async function caricaTutto(personaId: string): Promise<Dati> {
  const p = `/api/persone/${personaId}`;
  const al = oggiIso();
  const farmaci = await chiama(Farmaco.array(), `${p}/farmaci`);
  // le dosi servono dall'ultimo conteggio della scorta (residuo) o almeno da 30 giorni (aderenza)
  const dal = [isoLocale(new Date(Date.now() - 30 * 86_400_000)), ...farmaci.map((f) => f.scorta_data).filter(Boolean)].sort()[0]!;
  const [profilo, aree, eventi, agenda, dosi, analiti, misure, pannelli, condizioni, medici, presidi, documenti, discipline, nomi, richieste, collegamenti, statoPercorsi, domande, segue, terapie] = await Promise.all([
    chiama(Profilo, `${p}/profilo`),
    chiama(Area.array(), `${p}/aree`),
    chiama(Evento.array(), `${p}/eventi`),
    chiama(Impegno.array(), `${p}/agenda?stato=tutti`),
    chiama(Dose.array(), `${p}/dosi?dal=${dal}&al=${al}`),
    chiama(Analita.array(), `${p}/analiti`),
    chiama(Misura.array(), `${p}/misure`),
    chiama(Pannello.array(), `${p}/pannelli`),
    chiama(Condizione.array(), `${p}/condizioni`),
    chiama(Medico.array(), `${p}/medici`),
    chiama(Presidio.array(), `${p}/presidi`),
    chiama(Documento.array(), `${p}/documenti`),
    chiama(Disciplina.array(), `${p}/discipline`),
    chiama(NomePercorso.array(), `${p}/percorsi`),
    chiama(RichiestaValore.array(), `${p}/richieste`),
    chiama(Collegamento.array(), `${p}/collegamenti`),
    chiama(StatoPercorsi, `${p}/percorsi/stato`),
    chiama(Domanda.array(), `${p}/domande`),
    chiama(Segue, `${p}/segue`),
    chiama(Terapia.array(), `${p}/terapie`),
  ]);
  return { profilo, aree, eventi, agenda: agenda.filter((x) => !x.non_si_fa), nonSiFa: agenda.filter((x) => x.non_si_fa), farmaci, dosi, analiti, misure, pannelli, condizioni, medici, presidi, documenti, discipline,
    nomiPercorso: new Map(nomi.map((x) => [x.radice_id, x.nome])), richieste, collegamenti, statoPercorsi, domande, segue, terapie };
}

const Ok = z.unknown();
const patch = (corpo: unknown): RequestInit => ({ method: 'PATCH', body: JSON.stringify(corpo) });
const del: RequestInit = { method: 'DELETE' };

/** Azioni usate dalle viste; dopo ognuna la vista ricarica i dati. */
const base = {
  nomePercorso: (personaId: string, radice: string, nome: string) => chiama(Ok, `/api/persone/${personaId}/percorsi/${radice}`, { method: 'PUT', body: JSON.stringify({ nome }) }),
  fatto: (id: string, evento_id: string | null = null, crea?: { data: string }) => chiama(Ok, `/api/agenda/${id}/fatto`, post({ evento_id, ...(crea ? { crea } : {}) })),
  /** l'evento registrato per sbaglio torna un impegno da fare (riaperto o creato) e sparisce */
  daFare: (evento: string) => chiama(Impegno, `/api/eventi/${evento}/da-fare`, post()),
  /** «l'appuntamento è saltato»: via la data, la prenotazione torna da fare */
  /** l'impegno era chiuso con la visita/esame sbagliato: torna da fare, la visita resta */
  scollegaImpegno: (id: string) => chiama(Impegno, `/api/agenda/${id}/scollega`, post()),
  sfissa: (id: string) => chiama(Impegno, `/api/agenda/${id}/sfissa`, post()),
  /** «non è stato fatto»: se c'è l'evento registrato torna tutto da fare (e l'evento sparisce), se no si riapre */
  nonFatto: (s: { id: string; evento_id: string | null }) => (s.evento_id ? base.daFare(s.evento_id) : base.riapri(s.id)),
  riapri: (id: string) => chiama(Ok, `/api/agenda/${id}/riapri`, post()),
  nonSiFa: (id: string, motivo: string, nota = '') => chiama(Impegno, `/api/agenda/${id}/non-si-fa`, post({ motivo, nota })),
  siFa: (id: string) => chiama(Impegno, `/api/agenda/${id}/si-fa`, post()),
  nuovoImpegno: (personaId: string, corpo: Record<string, unknown>) => chiama(Impegno, `/api/persone/${personaId}/agenda`, post(corpo)),
  fissa: (id: string, data: string, ora = '', altro: { dove?: string; indirizzo?: string; telefono?: string; codice?: string } = {}) => chiama(Ok, `/api/agenda/${id}/fissa`, post({ data, ora, ...altro })),
  presa: (farmaco: string, giorno: string, slot: string) => chiama(Ok, `/api/farmaci/${farmaco}/dosi`, post({ giorno, slot })),
  togliPresa: (farmaco: string, giorno: string, slot: string) => chiama(Ok, `/api/farmaci/${farmaco}/dosi/${giorno}/${encodeURIComponent(slot)}`, del),
  /* 0051: chi segue la scheda (doc 34) */
  sceltaSegue: (personaId: string, voci: string[]) => chiama(Segue, `/api/persone/${personaId}/segue`, { method: 'PUT', body: JSON.stringify({ voci }) }),
  cambiaSegue: (personaId: string, m: { fenotipo: string; attivo: boolean } | { proposte: boolean }) => chiama(Segue, `/api/persone/${personaId}/segue`, patch(m)),
  rispostaProposta: (personaId: string, fenotipo: string, risposta: 'si' | 'non_ora' | 'mai', chiave: string) => chiama(Segue, `/api/persone/${personaId}/segue/proposte`, post({ fenotipo, risposta, chiave })),
  profilo: (personaId: string, m: Record<string, unknown>) => chiama(Ok, `/api/persone/${personaId}/profilo`, patch(m)),
  nuovo: (personaId: string, cosa: string, corpo: unknown) => chiama(Ok, `/api/persone/${personaId}/${cosa}`, post(corpo)),
  modifica: (cosa: string, id: string, corpo: unknown) => chiama(Ok, `/api/${cosa}/${id}`, patch(corpo)),
  elimina: (cosa: string, id: string) => chiama(Ok, `/api/${cosa}/${id}`, del),
  collega: (a: string, b: string) => chiama(Ok, `/api/eventi/${a}/collegamenti`, post({ altro: b })),
  scollega: (a: string, b: string) => chiama(Ok, `/api/eventi/${a}/collegamenti/${b}`, del),
  concludiPercorso: (personaId: string, radice: string, concluso: boolean, il?: string) => chiama(Ok, `/api/persone/${personaId}/percorsi/${radice}/concluso`, { method: 'PUT', body: JSON.stringify({ concluso, ...(il ? { il } : {}) }) }),
  continuoPercorso: (personaId: string, radice: string, continuo: boolean) => chiama(Ok, `/api/persone/${personaId}/percorsi/${radice}/continuo`, { method: 'PUT', body: JSON.stringify({ continuo }) }),
  tornata: (cond: string, dal?: string) => chiama(Ok, `/api/condizioni/${cond}/tornata`, post(dal ? { dal } : {})),
  unisciPercorsi: (personaId: string, a: string, b: string, nome?: string) => chiama(Ok, `/api/persone/${personaId}/percorsi/unisci`, post({ a, b, ...(nome !== undefined ? { nome } : {}) })),
  esito: (personaId: string, evento: string, stato: 'ricevuto' | 'non_arriva' | null) => chiama(Ok, `/api/persone/${personaId}/esiti/${evento}`, { method: 'PUT', body: JSON.stringify({ stato }) }),
  separaPercorsi: (id: string) => chiama(Ok, `/api/unioni-percorso/${id}/separa`, post({})),
  richieste: (evento: string, da: string, analiti: string[]) => chiama(Ok, `/api/eventi/${evento}/richieste/${da}`, { method: 'PUT', body: JSON.stringify({ analiti }) }),
  collegaA: (personaId: string, da: Cosa, a: Cosa) => chiama(Ok, `/api/persone/${personaId}/collegamenti`, post({ da, a })),
  scollegaA: (id: string) => chiama(Ok, `/api/collegamenti/${id}`, del),
  passaggio: (id: string, corpo: unknown) => chiama(Ok, `/api/passaggi/${id}`, patch(corpo)),
  nuovoPassaggio: (impegno: string, corpo: unknown) => chiama(Ok, `/api/agenda/${impegno}/passaggi`, post(corpo)),
  fondi: (resta: string, da: string) => chiama(Ok, `/api/eventi/${resta}/fondi`, post({ da })),
  /* i legami di una condizione (0024) */
  collegaReferto: (cond: string, evento: string) => chiama(Ok, `/api/condizioni/${cond}/referti/${evento}`, { method: 'PUT', body: '{}' }),
  togliReferto: (cond: string, evento: string) => chiama(Ok, `/api/condizioni/${cond}/referti/${evento}`, del),
  scarta: (cond: string, cosa: string) => chiama(Ok, `/api/condizioni/${cond}/scartati/${cosa}`, { method: 'PUT', body: '{}' }),
  /** per quale condizione si prende una cura; «non lo so» la lascia come domanda per il medico */
  sospendi: (farmaco: string, data: string, motivo: string) => chiama(Ok, `/api/farmaci/${farmaco}/sospendi`, post({ data, motivo })),
  riprendi: (farmaco: string) => chiama(Ok, `/api/farmaci/${farmaco}/riprendi`, post()),
  nuovaFase: (farmaco: string, corpo: { dal: string; dose: string; freq?: string; nota?: string; come?: unknown }) => chiama(Ok, `/api/farmaci/${farmaco}/fasi`, post(corpo)),
  eliminaFase: (fase: string) => chiama(Ok, `/api/fasi/${fase}`, del),
  programma: (farmaco: string, corpo: { passi: { dal: string; dose: string; freq?: string; nota?: string }[]; fine?: string }) => chiama(Ok, `/api/farmaci/${farmaco}/programma`, post(corpo)),
  curaPer: (farmaco: string, cond: string | null, nonSo = false) => chiama(Ok, `/api/farmaci/${farmaco}`, patch(nonSo ? { condizione_da_chiedere: true } : { condizione_id: cond, condizione_da_chiedere: false })),
};

/* ---- le inverse: com'era prima, dai dati già in memoria; se non si sa, nessun annulla */
const TABELLE: Record<string, keyof Dati> = { agenda: 'agenda', eventi: 'eventi', farmaci: 'farmaci', condizioni: 'condizioni' };
const riga = (cosa: string, id: string): Record<string, unknown> | undefined => {
  const d = datiOra(); const t = TABELLE[cosa];
  return d && t ? (d[t] as unknown as { id: string }[]).find((x) => x.id === id) as Record<string, unknown> | undefined : undefined;
};
const nome = (cosa: string, id: string) => { const r = riga(cosa, id); return String(r?.tit ?? r?.nome ?? '') || 'la voce'; };
const nomeCond = (id: string) => nome('condizioni', id);
const PRENOTAZIONE = ['data', 'entro', 'ora', 'dove', 'indirizzo', 'telefono', 'codice'] as const;
const com = (r: Record<string, unknown>, k: readonly string[]) => Object.fromEntries(k.filter((x) => x in r).map((x) => [x, r[x]]));
async function ripristinaPrenotazione(id: string, prima: Record<string, unknown>) {
  if (prima.data) await base.modifica('agenda', id, com(prima, PRENOTAZIONE));
  else { await base.sfissa(id); await base.modifica('agenda', id, com(prima, PRENOTAZIONE.filter((k) => k !== 'data' && k !== 'ora'))); }
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function conAnnulla<F extends (...a: any[]) => Promise<unknown>>(f: F, inversa: (...a: Parameters<F>) => [string, string, () => Promise<unknown>] | null): F {
  return (async (...a: Parameters<F>) => {
    const inv = inversa(...a);
    const r = await f(...a);
    if (inv) registraAnnulla(inv[0], inv[1], inv[2]);
    return r;
  }) as F;
}

/** I fili fra esami e visite (legami.ts): tutti o nessuno, con un solo «Annulla». */
async function legami(l: Pezzo[], tit: string) {
  const fatti: Pezzo[] = [], indietro = async () => { for (const p of [...fatti].reverse()) await base.modifica(p.cosa, p.id, p.prima); };
  try { for (const p of l) { await base.modifica(p.cosa, p.id, p.corpo); fatti.push(p); } } catch (e) { await indietro().catch(() => undefined); throw e; }
  if (l.length) registraAnnulla(tit, `legami/${l[0]!.id}`, indietro);
}

export const azioni = {
  ...base,
  /** una dose segnata insieme ad altro (un sintomo): senza un «Annulla» suo, che toglierebbe solo quella */
  presaMuta: base.presa,
  legami,
  fatto: conAnnulla(base.fatto, (id) => [`Segnato fatto «${nome('agenda', id)}»`, `agenda/${id}`, async () => {
    const ev = (datiOra()?.agenda.find((x) => x.id === id))?.evento_id;
    return ev ? base.daFare(ev) : base.riapri(id);
  }]),
  fissa: conAnnulla(base.fissa, (id) => { const r = riga('agenda', id); return r ? [`Fissato il giorno di «${nome('agenda', id)}»`, `agenda/${id}`, () => ripristinaPrenotazione(id, r)] : null; }),
  sfissa: conAnnulla(base.sfissa, (id) => { const r = riga('agenda', id); return r ? [`«${nome('agenda', id)}» torna ${daFissare({ tipo: String(r.tipo), genere: String(r.genere ?? '') })}`, `agenda/${id}`, () => ripristinaPrenotazione(id, r)] : null; }),
  modifica: conAnnulla(base.modifica, (cosa, id, corpo) => {
    const r = riga(cosa, id);
    if (!r || !corpo || typeof corpo !== 'object') return null;
    const prima = com(r, Object.keys(corpo as object).filter((k) => k in r));
    if (!Object.keys(prima).length) return null;
    return [`Cambiato «${nome(cosa, id)}»`, `${cosa}/${id}`, () => base.modifica(cosa, id, prima)];
  }),
  presa: conAnnulla(base.presa, (f, g, s) => [`Segnata la dose di ${nome('farmaci', f)}`, `dose/${f}/${g}/${s}`, () => base.togliPresa(f, g, s)]),
  togliPresa: conAnnulla(base.togliPresa, (f, g, s) => [`Tolta la dose di ${nome('farmaci', f)}`, `dose/${f}/${g}/${s}`, () => base.presa(f, g, s)]),
  collegaReferto: conAnnulla(base.collegaReferto, (c, e) => [`Collegato un referto a «${nomeCond(c)}»`, `cond/${c}/${e}`, () => base.togliReferto(c, e)]),
  togliReferto: conAnnulla(base.togliReferto, (c, e) => [`Scollegato un referto da «${nomeCond(c)}»`, `cond/${c}/${e}`, () => base.collegaReferto(c, e)]),
  curaPer: conAnnulla(base.curaPer, (f) => { const r = riga('farmaci', f); return r ? [`Cambiata la diagnosi di ${nome('farmaci', f)}`, `farmaci/${f}`,
    () => base.modifica('farmaci', f, { condizione_id: r.condizione_id ?? null, condizione_da_chiedere: Boolean(r.condizione_da_chiedere) })] : null; }),
  nonSiFa: conAnnulla(base.nonSiFa, (id) => [`«${nome('agenda', id)}» non si farà`, `agenda/${id}`, () => base.siFa(id)]),
  siFa: conAnnulla(base.siFa, (id) => {
    const r = datiOra()?.nonSiFa.find((x) => x.id === id);
    return r ? [`«${r.tit}» torna da fare`, `nonsifa/${id}`, () => base.nonSiFa(id, r.non_si_fa_motivo, r.non_si_fa_nota)] : null;
  }),
  sospendi: conAnnulla(base.sospendi, (f) => [`Sospesa ${nome('farmaci', f)}`, `farmaci/${f}`, () => base.riprendi(f)]),
  riprendi: conAnnulla(base.riprendi, (f) => { const r = riga('farmaci', f) as { sospeso?: { data: string; motivo: string } | null } | undefined;
    return r?.sospeso ? [`Ripresa ${nome('farmaci', f)}`, `farmaci/${f}`, () => base.sospendi(f, r.sospeso!.data, r.sospeso!.motivo)] : null; }),
  collega: conAnnulla(base.collega, (a, b) => ['Collegati due passi', `coll/${a}/${b}`, () => base.scollega(a, b)]),
  scollega: conAnnulla(base.scollega, (a, b) => ['Scollegati due passi', `coll/${a}/${b}`, () => base.collega(a, b)]),
};

export type Cosa = { tipo: 'evento' | 'impegno' | 'documento' | 'medicina'; id: string };
