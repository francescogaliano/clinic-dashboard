/*
 * Tutti i dati di una persona, caricati insieme all'apertura (una persona ha
 * al massimo qualche migliaio di righe: la vecchia app li teneva tutti in memoria).
 * Ogni risposta passa dallo stesso contratto Zod del server.
 */
import {
  Area, Collegamento, Condizione, Disciplina, RichiestaValore, StatoPercorsi, Documento, Dose, Evento, Farmaco, Impegno, Medico, Misura, NomePercorso, Pannello, Presidio, Profilo, Analita,
} from '@quadro/shared';
import { z } from 'zod';
import { chiama, post } from '../api';
import { oggiIso } from './comuni';

export type Dati = {
  profilo: Profilo; aree: Area[]; eventi: Evento[]; agenda: Impegno[]; farmaci: Farmaco[]; dosi: Dose[];
  analiti: Analita[]; misure: Misura[]; pannelli: Pannello[]; condizioni: Condizione[]; medici: Medico[]; presidi: Presidio[]; documenti: Documento[]; discipline: { area_id: string; nome: string }[];
  /** nomi dati ai percorsi: radice -> nome */
  nomiPercorso: Map<string, string>;
  /** per un esame chiesto da più medici: cosa chiedeva ogni richiesta */
  richieste: RichiestaValore[];
  /** collegamenti a cose già registrate (impegni, documenti, medicine) */
  collegamenti: Collegamento[];
  /** percorsi conclusi a mano e unioni di percorsi (0018) */
  statoPercorsi: StatoPercorsi;
};

export async function caricaTutto(personaId: string): Promise<Dati> {
  const p = `/api/persone/${personaId}`;
  const al = oggiIso();
  const farmaci = await chiama(Farmaco.array(), `${p}/farmaci`);
  // le dosi servono dall'ultimo conteggio della scorta (residuo) o almeno da 30 giorni (aderenza)
  const dal = [new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10), ...farmaci.map((f) => f.scorta_data).filter(Boolean)].sort()[0]!;
  const [profilo, aree, eventi, agenda, dosi, analiti, misure, pannelli, condizioni, medici, presidi, documenti, discipline, nomi, richieste, collegamenti, statoPercorsi] = await Promise.all([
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
  ]);
  return { profilo, aree, eventi, agenda, farmaci, dosi, analiti, misure, pannelli, condizioni, medici, presidi, documenti, discipline,
    nomiPercorso: new Map(nomi.map((x) => [x.radice_id, x.nome])), richieste, collegamenti, statoPercorsi };
}

const Ok = z.unknown();
const patch = (corpo: unknown): RequestInit => ({ method: 'PATCH', body: JSON.stringify(corpo) });
const del: RequestInit = { method: 'DELETE' };

/** Azioni usate dalle viste; dopo ognuna la vista ricarica i dati. */
export const azioni = {
  nomePercorso: (personaId: string, radice: string, nome: string) => chiama(Ok, `/api/persone/${personaId}/percorsi/${radice}`, { method: 'PUT', body: JSON.stringify({ nome }) }),
  fatto: (id: string, evento_id: string | null = null, crea?: { data: string }) => chiama(Ok, `/api/agenda/${id}/fatto`, post({ evento_id, ...(crea ? { crea } : {}) })),
  /** l'evento registrato per sbaglio torna un impegno da fare (riaperto o creato) e sparisce */
  daFare: (evento: string) => chiama(Impegno, `/api/eventi/${evento}/da-fare`, post()),
  /** «l'appuntamento è saltato»: via la data, la prenotazione torna da fare */
  /** l'impegno era chiuso con la visita/esame sbagliato: torna da fare, la visita resta */
  scollegaImpegno: (id: string) => chiama(Impegno, `/api/agenda/${id}/scollega`, post()),
  sfissa: (id: string) => chiama(Impegno, `/api/agenda/${id}/sfissa`, post()),
  /** «non è stato fatto»: se c'è l'evento registrato torna tutto da fare (e l'evento sparisce), se no si riapre */
  nonFatto: (s: { id: string; evento_id: string | null }) => (s.evento_id ? azioni.daFare(s.evento_id) : azioni.riapri(s.id)),
  riapri: (id: string) => chiama(Ok, `/api/agenda/${id}/riapri`, post()),
  fissa: (id: string, data: string, ora = '', altro: { dove?: string; indirizzo?: string; telefono?: string; codice?: string } = {}) => chiama(Ok, `/api/agenda/${id}/fissa`, post({ data, ora, ...altro })),
  presa: (farmaco: string, giorno: string, slot: string) => chiama(Ok, `/api/farmaci/${farmaco}/dosi`, post({ giorno, slot })),
  togliPresa: (farmaco: string, giorno: string, slot: string) => chiama(Ok, `/api/farmaci/${farmaco}/dosi/${giorno}/${encodeURIComponent(slot)}`, del),
  profilo: (personaId: string, m: Record<string, unknown>) => chiama(Ok, `/api/persone/${personaId}/profilo`, patch(m)),
  nuovo: (personaId: string, cosa: string, corpo: unknown) => chiama(Ok, `/api/persone/${personaId}/${cosa}`, post(corpo)),
  modifica: (cosa: string, id: string, corpo: unknown) => chiama(Ok, `/api/${cosa}/${id}`, patch(corpo)),
  elimina: (cosa: string, id: string) => chiama(Ok, `/api/${cosa}/${id}`, del),
  collega: (a: string, b: string) => chiama(Ok, `/api/eventi/${a}/collegamenti`, post({ altro: b })),
  scollega: (a: string, b: string) => chiama(Ok, `/api/eventi/${a}/collegamenti/${b}`, del),
  concludiPercorso: (personaId: string, radice: string, concluso: boolean) => chiama(Ok, `/api/persone/${personaId}/percorsi/${radice}/concluso`, { method: 'PUT', body: JSON.stringify({ concluso }) }),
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
  curaPer: (farmaco: string, cond: string | null, nonSo = false) => chiama(Ok, `/api/farmaci/${farmaco}`, patch(nonSo ? { condizione_da_chiedere: true } : { condizione_id: cond, condizione_da_chiedere: false })),
};

export type Cosa = { tipo: 'evento' | 'impegno' | 'documento' | 'medicina'; id: string };
