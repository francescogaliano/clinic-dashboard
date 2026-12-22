/*
 * L'icona di una fermata del percorso (22/12/2026, canvas «Icone del percorso», proposta A). Una sola per fermata:
 *  - se la sua zona del corpo è la stessa del percorso, si vede CHE COS'È (visita, analisi, ecografia): la zona è già nella testata;
 *  - se è un'altra (l'oculista in un percorso di cuore), si vede la ZONA.
 * Il colore del cerchio dice il tipo in tutti i casi. Prima era sempre la zona, e un percorso di cardiologia era una fila di cuori.
 */
import { ICONE_MODALITA } from '@quadro/shared';

export const ICO_GENERE: Record<string, string> = { visita: '🩺', sentito: '📞', pronto_soccorso: '🚑', ricovero: '🏥', intervento: '🔧', fisioterapia: '🦶', vaccino: '💉', certificato: '📑', altro: '✎' };
const ICO_TIPO: Record<string, string> = { visita: '🩺', esame: '🔬', imaging: '📡', terapia: '💊', nota: '📝', certificato: '📑', vaccino: '💉', sentire: '📞', altro: '📌' };

type Cosa = { tipo: string; aree: string[]; modalita?: string; genere?: string };
/** `zona`: l'area del percorso (quella del primo passo), se ce l'ha. `area`: l'icona di un'area. */
export function iconaFermata(x: Cosa, zona: string | undefined, area: (id: string) => string): string {
  const come = ICONE_MODALITA[(x.modalita ?? '') as keyof typeof ICONE_MODALITA];
  if (come) return come;
  const sua = x.aree[0];
  if (sua && sua !== zona) return area(sua);
  return (x.genere && x.genere !== 'altro' ? ICO_GENERE[x.genere] : undefined) ?? ICO_TIPO[x.tipo] ?? '•';
}
