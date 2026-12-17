/* La ricerca nel quadro: i casi della seconda prova da caregiver (17/12/2026). */
import { describe, expect, it } from 'vitest';
import { combacia, dataDaCercare, primaIlTitolo } from '../../web/src/clinica/ricerca';
import { giaVisto } from '../../web/src/clinica/prestazioni';
import { quantoFa } from '../../web/src/clinica/comuni';
import { testoElimina } from '../../web/src/clinica/elimina';

describe('cercare', () => {
  it('ogni parola deve esserci, in qualunque ordine', () => {
    expect(combacia('risonanza ginocchio', 'Risonanza del ginocchio')).toBe(true);
    expect(combacia('ginocchio risonanza', 'Risonanza del ginocchio')).toBe(true);
    expect(combacia('risonanza spalla', 'Risonanza del ginocchio')).toBe(false);
    expect(combacia('bianchi cardiologica', 'Visita cardiologica', 'Dr.ssa Bianchi')).toBe(true);
  });
  it('una parola corta vale solo come inizio, una lunga anche dentro', () => {
    expect(combacia('ami', 'Esami del sangue')).toBe(false);
    expect(combacia('esa', 'Esami del sangue')).toBe(true);
    expect(combacia('cardiogramma', 'Elettrocardiogramma')).toBe(true);
  });
  it('accenti, maiuscole e punteggiatura non contano; senza parole non trova tutto', () => {
    expect(combacia('eta', 'Età biologica')).toBe(true);
    expect(combacia('DR.SSA bianchi', 'Dr.ssa Bianchi')).toBe(true);
    expect(combacia('  ', 'Esami')).toBe(false);
    expect(combacia('-', 'Esami')).toBe(false);
  });
  it('le date come le scrive chi cerca; un numero vale intero', () => {
    const x = dataDaCercare({ data: '2024-06-12' });
    for (const q of ['2024', 'giugno 2024', '12 giugno', '12/06/2024']) expect(combacia(q, x), q).toBe(true);
    expect(combacia('2', x)).toBe(false);
    expect(combacia('1 giugno', dataDaCercare({ data: '2024-06-01', data_precisa: 'mese' }))).toBe(false);
  });
  it('prima chi ha la parola nel titolo', () => {
    expect(primaIlTitolo('risonanza', [{ tit: 'Visita neurologica' }, { tit: 'Risonanza encefalo' }]).map((x) => x.tit)).toEqual(['Risonanza encefalo', 'Visita neurologica']);
  });
});

it('un esame ancora da fare non è «già fatto altre volte»', () => {
  const d = { eventi: [{ tit: 'Elettrocardiogramma' }], agenda: [{ tit: 'Risonanza encefalo', fatto: false }] };
  expect([giaVisto(d, 'Elettrocardiogramma'), giaVisto(d, 'Risonanza encefalo'), giaVisto(d, 'PET')]).toEqual(['già fatto altre volte', 'è in agenda, da fare', undefined]);
});

describe('parole che dicono il vero', () => {
  it('quanto tempo è passato, sempre per difetto', () => {
    const casi: [string, string][] = [['2026-12-17', 'oggi'], ['2026-12-16', 'ieri'], ['2026-11-18', '29 giorni fa'], ['2026-11-17', 'un mese fa'], ['2025-12-18', '11 mesi fa'], ['2025-12-17', 'un anno fa'], ['2025-03-08', '21 mesi fa'], ['2023-04-05', '3 anni fa']];
    for (const [giorno, atteso] of casi) expect(quantoFa(giorno, '2026-12-17'), giorno).toBe(atteso);
  });
  it('eliminare un passo: si può rimettere, e si dice cosa resta', () => {
    const d = { eventi: [{ id: 'a', tit: 'Prima' }, { id: 'c', tit: 'Dopo', origine_id: 'b' }], agenda: [], farmaci: [{ origine_id: 'b' }], condizioni: [] };
    const t = testoElimina({ id: 'b', origine_id: 'a' } as never, d as never);
    expect(t).toContain('Tolti di recente');
    expect(t).toContain('1 cosa nata da qui resta nel percorso, attaccata a «Prima»');
    expect(t).not.toContain('Non si può annullare');
  });
});
