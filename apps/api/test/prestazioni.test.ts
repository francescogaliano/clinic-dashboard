import { describe, expect, it } from 'vitest';
import { cerca, PRESTAZIONI } from '../../web/src/clinica/prestazioni';

describe('ricerca delle prestazioni', () => {
  it('prima le cose già usate, poi il catalogo; ogni parola deve esserci, senza accenti né maiuscole', () => {
    const gia = [{ nome: 'Controllo dal cardiologo', tipo: 'visita' as const }];
    expect(cerca('card', gia, ['visita']).map((p) => p.nome)).toEqual(['Controllo dal cardiologo', 'Visita cardiologica']);
    expect(cerca('eco addome', [], ['esame', 'imaging']).map((p) => p.nome)).toEqual(['Ecografia dell’addome']);
    expect(cerca('RISONANZA testa', [], ['imaging'])[0]?.nome).toBe('Risonanza magnetica della testa');
  });
  it('rispetta il genere: un esame non propone visite', () => {
    expect(cerca('visita', [], ['esame', 'imaging'])).toEqual([]);
    expect(cerca('', [{ nome: 'Prelievo', tipo: 'esame' }, { nome: 'Visita', tipo: 'visita' }], ['esame']).map((p) => p.nome)).toEqual(['Prelievo']);
  });
  it('niente doppioni, nemmeno fra già usate e catalogo', () => {
    const r = cerca('ecocardio', [{ nome: 'Ecocardiogramma', tipo: 'esame' }], ['esame']);
    expect(r.map((p) => p.nome).filter((n) => n === 'Ecocardiogramma')).toEqual(['Ecocardiogramma']);
    expect(cerca('pet', [], ['imaging'], 20).map((p) => p.nome)).toContain('PET-TC');
    expect(new Set(PRESTAZIONI.map((p) => p.nome)).size).toBe(PRESTAZIONI.length);
  });
});
