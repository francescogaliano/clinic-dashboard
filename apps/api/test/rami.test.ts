/* Come si divide la linea di un percorso: logica pura dell'app (canvas BR1–BR8). */
import { describe, expect, it } from 'vitest';
import { dividi, type PassoR } from '../../web/src/clinica/rami';

const f = (id: string, data: string, su: string | null, x: Partial<PassoR> = {}): PassoR => ({ id, data, su, anche: [], futuro: false, visita: id.startsWith('v'), ...x });
const da = (id: string, data: string, su: string | null, x: Partial<PassoR> = {}) => f(id, data, su, { futuro: true, ...x });
const tutti = (r: ReturnType<typeof dividi>) => [...r.linea, ...r.rami.flatMap((x) => x.passi)].sort();

describe('la linea e i suoi rami', () => {
  const base = [f('v1', '2026-05-08', null), f('prelievo', '2026-07-22', 'v1'), f('v2', '2026-10-08', 'prelievo'), da('v3', '2027-02-07', 'v2')];
  it('un passo dopo l’altro: una linea sola', () => {
    expect(dividi(base)).toEqual({ linea: ['v1', 'prelievo', 'v2', 'v3'], rami: [] });
  });
  it('un esame già fatto che nessuno ha ripreso esce dalla visita che l’ha chiesto, con quello che è nato da lui', () => {
    expect(dividi([...base, f('ecg', '2026-07-10', 'v1')])).toMatchObject({ linea: ['v1', 'prelievo', 'v2', 'v3'], rami: [{ da: 'v1', passi: ['ecg'], rientra: null }] });
    expect(dividi([...base, f('ecg', '2026-07-10', 'v1'), da('holter', '2027-01-15', 'ecg')]).rami).toEqual([{ da: 'v1', passi: ['ecg', 'holter'], rientra: null }]);
  });
  it('se una visita nasce anche da lì, il ramo rientra', () => {
    const p = base.map((x) => (x.id === 'v2' ? { ...x, anche: ['ecg'] } : x));
    expect(dividi([...p, f('ecg', '2026-07-10', 'v1')]).rami).toEqual([{ da: 'v1', passi: ['ecg'], rientra: 'v2' }]);
  });
  it('il prossimo passo nato da prima non manda su un ramo la visita che è venuta dopo', () => {
    const r = dividi([f('v1', '2026-01-01', null), f('esame', '2026-02-01', 'v1'), f('v2', '2026-03-01', 'esame'), da('vecchio', '2026-04-01', 'v1')]);
    expect(r.linea).toEqual(['v1', 'esame', 'v2']);
    expect(r.rami).toEqual([{ da: 'v1', passi: ['vecchio'], rientra: null }]);
  });
  it('più esami chiesti insieme e senza seguito stanno in un ramo solo; chi ha un seguito ha il suo', () => {
    const r = dividi([f('v1', '2026-01-01', null), f('a', '2026-01-10', 'v1'), f('b', '2026-01-11', 'v1'), f('c', '2026-01-12', 'v1'), da('dopo c', '2026-05-01', 'c'), da('v2', '2026-04-01', 'v1')]);
    expect(r.linea).toEqual(['v1', 'v2']);
    expect(r.rami).toEqual([{ da: 'v1', passi: ['c', 'dopo c'], rientra: null }, { da: 'v1', passi: ['a', 'b'], rientra: null }]);
  });
  it('niente in programma: la linea arriva all’ultimo passo, senza rami inutili', () => {
    expect(dividi([f('v1', '2026-01-01', null), f('esame', '2026-02-01', 'v1')])).toEqual({ linea: ['v1', 'esame'], rami: [] });
    expect(dividi([])).toEqual({ linea: [], rami: [] });
  });
  it('un passo di un altro percorso che nasce «anche» da qui sta sotto quella fermata', () => {
    expect(dividi([...base, f('ospite', '2026-06-01', 'fuori', { anche: ['v1'] })]).rami).toEqual([{ da: 'v1', passi: ['ospite'], rientra: null }]);
  });
  it('con qualunque intreccio ogni passo compare una volta sola, e non si gira a vuoto', () => {
    let n = 7; const caso = (k: number) => (n = (n * 48271) % 2147483647) % k;
    for (let g = 0; g < 400; g++) {
      const q = 1 + caso(12), l: PassoR[] = [];
      for (let i = 0; i < q; i++) { const prima = l.filter((x) => !x.futuro), su = prima.length && caso(5) ? prima[caso(prima.length)]!.id : null;
        l.push(f(`${caso(2) ? 'v' : 'e'}${i}`, `2026-${String(1 + i % 12).padStart(2, '0')}-10`, su, { futuro: i > q * 0.7, anche: prima.length && !caso(4) ? [prima[caso(prima.length)]!.id] : [] })); }
      if (g % 10 === 0 && l.length > 2) l[0] = { ...l[0]!, su: l[2]!.id, futuro: false };   // un giro, se i dati fossero rovinati
      const giro = g % 10 === 0, r = dividi(l);
      if (!giro) for (const x of r.rami) { expect(r.linea).toContain(x.da); if (x.rientra) expect(r.linea).toContain(x.rientra); }   // ogni ramo parte da una fermata che si vede
      expect(tutti(r)).toEqual(l.map((x) => x.id).sort());
    }
  });
});
