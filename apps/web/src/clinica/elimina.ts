/*
 * Cosa succede eliminando un passo (prova caregiver 14/12/2026, A7 e B13): lo si dice nella conferma.
 * I passi e gli impegni nati da lui passano al passo prima (lo fa l'API), così il percorso resta uno;
 * medicine e diagnosi nate da lui restano, senza più la visita di origine.
 */
import type { Condizione, Evento, Farmaco, Impegno } from '@quadro/shared';

/* solo ciò che serve, non l'intero `Dati`: così la prova non si porta dietro l'app */
type Dati = { eventi: Evento[]; agenda: Impegno[]; farmaci: Farmaco[]; condizioni: Condizione[] };

/** Dove si ritrova ciò che si elimina (cestino, 0036): lo stesso nome della voce nella scheda della persona. */
export const NEI_TOLTI = 'Per 30 giorni la ritrovi in «Tolti di recente», nella scheda della persona.';

const n = (k: number, uno: string, tanti: string) => `${k} ${k === 1 ? uno : tanti}`;

export function testoElimina(e: Evento, d: Dati): string {
  const figli = d.eventi.filter((x) => x.origine_id === e.id).length + d.agenda.filter((x) => x.origine_id === e.id && !x.fatto).length;
  const prima = e.origine_id ? d.eventi.find((x) => x.id === e.origine_id) : undefined;
  const med = d.farmaci.filter((f) => f.origine_id === e.id).length;
  const dia = d.condizioni.filter((c) => c.origine_id === e.id).length;
  const righe = [`Usalo solo per una cosa inserita per errore. Se ne vanno anche i valori e i documenti attaccati. ${NEI_TOLTI}`];
  if (figli) righe.push(prima ? `${n(figli, 'cosa nata da qui resta', 'cose nate da qui restano')} nel percorso, ${figli === 1 ? 'attaccata' : 'attaccate'} a «${prima.tit}».` : `${n(figli, 'cosa nata da qui resta', 'cose nate da qui restano')}, ma ${figli === 1 ? 'diventa l’inizio' : 'diventano l’inizio'} di un percorso a sé.`);
  if (med || dia) righe.push(`Restano anche ${[med && n(med, 'medicina', 'medicine'), dia && n(dia, 'diagnosi', 'diagnosi')].filter(Boolean).join(' e ')}, senza più la visita da cui nascono.`);
  return righe.join('\n\n');
}
