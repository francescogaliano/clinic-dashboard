/* La fila di Oggi (apps/web/src/clinica/oggi.ts). */
import { describe, expect, it } from 'vitest';
import { frase, inFila, settimaneDelMese, type ImpegnoFila } from '../../web/src/clinica/oggi';

const imp = (id: string, data: string | null, altro: Partial<ImpegnoFila> = {}): ImpegnoFila => ({ id, data, entro: null, ora: '', fatto: false, ...altro });
const OGGI = '2026-12-12';

describe('la fila di Oggi', () => {
  it('ritardo, impegni di oggi, medicine da prendere, poi ciò che viene', () => {
    const fila = inFila([
      imp('poi', '2026-12-21'), imp('rit2', '2026-12-11'), imp('oggi', OGGI, { ora: '15:00' }), imp('rit1', '2026-12-04'), imp('oggiPrima', OGGI, { ora: '09:00' }),
    ], [{ farmaco: 'atorva', ora: '21:00', presa: false }, { farmaco: 'rami', ora: '08:00', presa: true }], OGGI);
    expect(fila.map((x) => x.k)).toEqual(['i:rit1', 'i:rit2', 'i:oggiPrima', 'i:oggi', 'd:atorva|21:00', 'i:poi']);
    expect(fila.map((x) => x.stato)).toEqual(['ritardo', 'ritardo', 'oggi', 'oggi', 'oggi', 'poi']);
  });
  it('una scadenza «entro» passata è in ritardo; senza data né scadenza, fatti o troppo lontani non entrano', () => {
    const fila = inFila([
      imp('entroPassato', null, { entro: '2026-12-01' }), imp('entroDopo', null, { entro: '2026-12-31' }), imp('senza', null),
      imp('fatto', '2026-12-05', { fatto: true }), imp('lontano', '2027-03-23'),
    ], [], OGGI);
    expect(fila.map((x) => [x.k, x.stato])).toEqual([['i:entroPassato', 'ritardo'], ['i:entroDopo', 'poi']]);
  });
  it('la frase dice solo quante cose ci sono', () => {
    expect(frase({ ritardo: 2, impegniOggi: 0, dosiDaPrendere: 1 })).toBe('Due cose sono rimaste indietro. C’è ancora una medicina da prendere.');
    expect(frase({ ritardo: 0, impegniOggi: 3, dosiDaPrendere: 0 })).toBe('Oggi ci sono tre impegni.');
    expect(frase({ ritardo: 0, impegniOggi: 0, dosiDaPrendere: 0 })).toBe('Niente da fare oggi.');
  });
  it('il calendario del mese parte da lunedì', () => {
    const s = settimaneDelMese(OGGI);
    expect(s[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    expect(s.at(-1)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null, null]);
  });
});
