/*
 * Le medicine com'è adesso (23/12/2026). La dose scritta sulla medicina è quella dell'INIZIO: dopo un cambio vale quella
 * dell'ultimo passo già cominciato. Ogni foglio che dice «cosa prende» (emergenze, foglio da portare, riepilogo per il
 * medico) passa da qui, così non può mostrare la dose di prima. Solo date e parole scritte dall'utente, nessun giudizio.
 */
import type { Farmaco } from './index';

export type CuraAdesso<F> = { f: F; dose: string; freq: string; inPausa: boolean };
type Serve = Pick<Farmaco, 'dose' | 'freq' | 'fasi' | 'dal' | 'fine' | 'sospeso'>;

/** Dose e ritmo in vigore in un giorno. */
export function curaIl<F extends Serve>(f: F, giorno: string): CuraAdesso<F> {
  const u = [...f.fasi].filter((x) => x.dal && x.dal <= giorno).sort((a, b) => (a.dal < b.dal ? -1 : 1)).at(-1);
  return { f, dose: u?.dose || f.dose || '', freq: u?.freq || f.freq || '', inPausa: Boolean(u?.sospesa) };
}
/** Le medicine in corso in un giorno: non quelle smesse, finite o non ancora cominciate. */
export function cureInCorso<F extends Serve>(farmaci: F[], giorno: string): CuraAdesso<F>[] {
  return farmaci.filter((f) => !(f.sospeso && f.sospeso.data <= giorno) && !(f.fine && f.fine < giorno) && !(f.dal && f.dal > giorno)).map((f) => curaIl(f, giorno));
}
/** «2 compresse (5 mg) ogni giorno», con «in pausa» quando è ferma. */
export const testoCura = (x: CuraAdesso<unknown>, fra = ' ') => [x.dose, x.freq, x.inPausa ? '(in pausa)' : ''].filter(Boolean).join(fra);
