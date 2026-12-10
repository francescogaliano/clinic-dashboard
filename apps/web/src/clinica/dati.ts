/*
 * Tutti i dati di una persona, caricati insieme all'apertura (una persona ha
 * al massimo qualche migliaio di righe: la vecchia app li teneva tutti in memoria).
 * Ogni risposta passa dallo stesso contratto Zod del server.
 */
import {
  Area, Condizione, Documento, Dose, Evento, Farmaco, Impegno, Medico, Misura, Pannello, Presidio, Profilo, Analita,
} from '@quadro/shared';
import { z } from 'zod';
import { chiama, post } from '../api';
import { oggiIso } from './comuni';

export type Dati = {
  profilo: Profilo; aree: Area[]; eventi: Evento[]; agenda: Impegno[]; farmaci: Farmaco[]; dosi: Dose[];
  analiti: Analita[]; misure: Misura[]; pannelli: Pannello[]; condizioni: Condizione[]; medici: Medico[]; presidi: Presidio[]; documenti: Documento[];
};

export async function caricaTutto(personaId: string): Promise<Dati> {
  const p = `/api/persone/${personaId}`;
  const al = oggiIso();
  const farmaci = await chiama(Farmaco.array(), `${p}/farmaci`);
  // le dosi servono dall'ultimo conteggio della scorta (residuo) o almeno da 30 giorni (aderenza)
  const dal = [new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10), ...farmaci.map((f) => f.scorta_data).filter(Boolean)].sort()[0]!;
  const [profilo, aree, eventi, agenda, dosi, analiti, misure, pannelli, condizioni, medici, presidi, documenti] = await Promise.all([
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
  ]);
  return { profilo, aree, eventi, agenda, farmaci, dosi, analiti, misure, pannelli, condizioni, medici, presidi, documenti };
}

const Ok = z.unknown();
const patch = (corpo: unknown): RequestInit => ({ method: 'PATCH', body: JSON.stringify(corpo) });
const del: RequestInit = { method: 'DELETE' };

/** Azioni usate dalle viste; dopo ognuna la vista ricarica i dati. */
export const azioni = {
  fatto: (id: string, evento_id: string | null = null) => chiama(Ok, `/api/agenda/${id}/fatto`, post({ evento_id })),
  riapri: (id: string) => chiama(Ok, `/api/agenda/${id}/riapri`, post()),
  fissa: (id: string, data: string, ora = '') => chiama(Ok, `/api/agenda/${id}/fissa`, post({ data, ora })),
  presa: (farmaco: string, giorno: string, slot: string) => chiama(Ok, `/api/farmaci/${farmaco}/dosi`, post({ giorno, slot })),
  togliPresa: (farmaco: string, giorno: string, slot: string) => chiama(Ok, `/api/farmaci/${farmaco}/dosi/${giorno}/${encodeURIComponent(slot)}`, del),
  profilo: (personaId: string, m: Record<string, unknown>) => chiama(Ok, `/api/persone/${personaId}/profilo`, patch(m)),
  nuovo: (personaId: string, cosa: string, corpo: unknown) => chiama(Ok, `/api/persone/${personaId}/${cosa}`, post(corpo)),
  modifica: (cosa: string, id: string, corpo: unknown) => chiama(Ok, `/api/${cosa}/${id}`, patch(corpo)),
  elimina: (cosa: string, id: string) => chiama(Ok, `/api/${cosa}/${id}`, del),
};
