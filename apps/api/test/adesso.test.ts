/* La dose nei fogli «cosa prende» è quella di oggi, non quella con cui la medicina è cominciata (23/12/2026). */
import { describe, expect, it } from 'vitest';
import { cureInCorso, curaIl, testoCura, type Fase, type Farmaco } from '@quadro/shared';
import { readFileSync } from 'node:fs';

const fase = (dal: string, dose: string, x: Partial<Fase> = {}) => ({ id: dal, dal, dose, freq: '', nota: '', origine_id: null, sospesa: false, causa: '', deciso_da: '', come: null, ...x }) as Fase;
const med = (x: Partial<Farmaco>) => ({ id: 'm', nome: 'Ramipril', dose: '1 compressa (2,5 mg)', freq: 'ogni giorno', dal: '2026-03-26', fine: null, sospeso: null, fasi: [], ...x }) as unknown as Farmaco;

describe('la cura com’è in un giorno', () => {
  const m = med({ fasi: [fase('2026-11-23', '2 compresse (5 mg)'), fase('2027-01-10', '3 compresse')] });
  it('vale l’ultimo cambio già cominciato, e il ritmo di prima se il cambio non lo riscrive', () => {
    expect(testoCura(curaIl(m, '2026-11-22'))).toBe('1 compressa (2,5 mg) ogni giorno');
    expect(testoCura(curaIl(m, '2026-12-23'))).toBe('2 compresse (5 mg) ogni giorno');
    expect(testoCura(curaIl(m, '2027-01-10'))).toBe('3 compresse ogni giorno');
  });
  it('non elenca le medicine smesse, finite o non ancora cominciate; dice quelle in pausa', () => {
    const l = [m, med({ nome: 'Finita', fine: '2026-12-22' }), med({ nome: 'Domani', dal: '2026-12-24' }), med({ nome: 'Smessa', sospeso: { data: '2026-12-01', motivo: '' } }),
      med({ nome: 'Ultimo giorno', fine: '2026-12-23' }), med({ nome: 'Ferma', fasi: [fase('2026-12-20', '', { sospesa: true })] })];
    expect(cureInCorso(l, '2026-12-23').map((x) => x.f.nome)).toEqual(['Ramipril', 'Ultimo giorno', 'Ferma']);
    expect(testoCura(cureInCorso(l, '2026-12-23')[2]!)).toContain('(in pausa)');
  });
});

describe('i fogli «cosa prende» passano tutti da cureInCorso', () => {
  it('emergenze, foglio da portare e riepilogo per il medico', () => {
    const di = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
    for (const f of ['web/src/clinica/Panoramica.tsx', 'web/src/clinica/Fogli.tsx', 'api/src/accessi.ts']) {
      expect(di(f), f).toContain('cureInCorso(');
      expect(di(f), f).not.toMatch(/\bf\.dose\b/);
    }
  });
});
