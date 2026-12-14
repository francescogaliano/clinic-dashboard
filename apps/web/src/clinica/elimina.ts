/*
 * Cosa succede eliminando un passo (prova caregiver 14/12/2026, A7 e B13): lo si dice nella conferma.
 * I passi e gli impegni nati da lui passano al passo prima (lo fa l'API), così il percorso resta uno;
 * medicine e diagnosi nate da lui restano, senza più la visita di origine.
 */
import type { Evento } from '@quadro/shared';
import type { Dati } from './dati';

const n = (k: number, uno: string, tanti: string) => `${k} ${k === 1 ? uno : tanti}`;

export function testoElimina(e: Evento, d: Dati): string {
  const figli = d.eventi.filter((x) => x.origine_id === e.id).length + d.agenda.filter((x) => x.origine_id === e.id && !x.fatto).length;
  const prima = e.origine_id ? d.eventi.find((x) => x.id === e.origine_id) : undefined;
  const med = d.farmaci.filter((f) => f.origine_id === e.id).length;
  const dia = d.condizioni.filter((c) => c.origine_id === e.id).length;
  const righe = ['Non si può annullare: si cancellano anche i valori e i documenti attaccati. Usalo solo per una cosa inserita per errore.'];
  if (figli) righe.push(prima ? `${n(figli, 'cosa nata da qui resta', 'cose nate da qui restano')} nel percorso, attaccate a «${prima.tit}».` : `${n(figli, 'cosa nata da qui resta', 'cose nate da qui restano')}, ma ${figli === 1 ? 'diventa l’inizio' : 'diventano l’inizio'} di un percorso a sé.`);
  if (med || dia) righe.push(`Restano anche ${[med && n(med, 'medicina', 'medicine'), dia && n(dia, 'diagnosi', 'diagnosi')].filter(Boolean).join(' e ')}, senza più la visita da cui nascono.`);
  return righe.join('\n\n');
}
