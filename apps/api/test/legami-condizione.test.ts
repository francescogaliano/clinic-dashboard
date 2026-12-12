import { describe, expect, it } from 'vitest';
import { cureDi, daChiedere, nominata, proposteCure, proposteReferti, refertiDi } from '../../web/src/clinica/legamiCondizione';

const cond = (x: Partial<{ id: string; nome: string; origine_id: string | null; analita_id: string | null; stato: string; referti: string[]; scartati: string[] }> = {}) =>
  ({ id: 'pre', nome: 'Pressione alta', origine_id: null, analita_id: null, stato: 'attivo', referti: [], scartati: [], ...x });
const cura = (x: Partial<{ id: string; perche: string; origine_id: string | null; condizione_id: string | null; condizione_da_chiedere: boolean; sospeso: unknown }> = {}) =>
  ({ id: 'f', perche: '', origine_id: null, condizione_id: null, condizione_da_chiedere: false, sospeso: null, ...x });

describe('legami di una condizione', () => {
  it('cure e referti sono solo quelli collegati, non quelli dell’area', () => {
    const p = cond({ referti: ['e1', 'e3'] });
    expect(cureDi(p, [cura({ id: 'a', condizione_id: 'pre' }), cura({ id: 'b', condizione_id: 'col' }), cura({ id: 'c', condizione_id: 'pre', sospeso: {} })]).map((f) => f.id)).toEqual(['a']);
    const ev = [{ id: 'e1', tipo: 'esame', data: '2026-10-01' }, { id: 'e2', tipo: 'esame', data: '2026-11-01' }, { id: 'e3', tipo: 'visita', data: '2026-12-01' }, { id: 'e4', tipo: 'visita', data: '2027-01-01' }];
    expect(refertiDi({ ...p, referti: ['e1', 'e3', 'e4'] }, ev, '2026-12-12').map((e) => e.id)).toEqual(['e3', 'e1']);
  });

  it('propone una cura solo da fatti registrati dall’utente', () => {
    const p = cond({ origine_id: 'v1' });
    const f = [
      cura({ id: 'stessa-visita', origine_id: 'v1' }),
      cura({ id: 'scritto', perche: 'per tenere giù la pressione' }),
      cura({ id: 'percorso' }),
      cura({ id: 'niente', perche: 'per il bruciore di stomaco' }),
      cura({ id: 'gia-collegata', origine_id: 'v1', condizione_id: 'col' }),
      cura({ id: 'da-chiedere', origine_id: 'v1', condizione_da_chiedere: true }),
      cura({ id: 'sospesa', origine_id: 'v1', sospeso: {} }),
    ];
    expect(proposteCure(p, f, new Set(['percorso'])).map((x) => x.f.id)).toEqual(['stessa-visita', 'scritto', 'percorso']);
    // «No» si ricorda; una diagnosi risolta non propone niente
    expect(proposteCure({ ...p, scartati: ['scritto'] }, f, new Set()).map((x) => x.f.id)).toEqual(['stessa-visita']);
    expect(proposteCure({ ...p, stato: 'risolto' }, f, new Set(['percorso']))).toEqual([]);
  });

  it('«a cosa serve» nomina la diagnosi: parole intere, senza accenti, non «alta» o «bassa» da sole', () => {
    expect(nominata('Colesterolo alto', 'per abbassare il colesterolo')).toBe('colesterolo');
    expect(nominata('Vitamina D bassa', 'per la vitamina D bassa')).toBe('vitamina');
    expect(nominata('Emicrania con aura', "per fermare l'attacco di emicrania")).toBe('emicrania');
    expect(nominata('Pressione alta', 'per la vitamina D bassa')).toBeNull();
    expect(nominata('Gastrite', 'per il bruciore di stomaco')).toBeNull();
  });

  it('propone i referti che contengono il valore seguito, i più recenti prima', () => {
    const ev = [{ id: 'a', tipo: 'esame', data: '2026-01-01' }, { id: 'b', tipo: 'esame', data: '2026-06-01' }, { id: 'c', tipo: 'esame', data: '2026-11-01' },
      { id: 'd', tipo: 'nota', data: '2026-11-02' }, { id: 'e', tipo: 'esame', data: '2026-11-03' }];
    const mis = ['a', 'b', 'c', 'd'].map((e) => ({ evento_id: e, analita_id: 'ldl' }));
    expect(proposteReferti(cond(), ev, mis, '2026-12-12')).toEqual([]);
    const p = cond({ analita_id: 'ldl', referti: ['c'], scartati: ['a'] });
    expect(proposteReferti(p, ev, mis, '2026-12-12').map((x) => x.e.id)).toEqual(['b']);
    // la visita d'origine prima di tutto, anche senza valore seguito
    expect(proposteReferti(cond({ origine_id: 'e' }), ev, mis, '2026-12-12').map((x) => x.e.id)).toEqual(['e']);
  });

  it('le domande per il medico sono le cure con «Non lo so»', () => {
    expect(daChiedere([cura({ id: 'x', condizione_da_chiedere: true }), cura({ id: 'y' }), cura({ id: 'z', condizione_da_chiedere: true, sospeso: {} })]).map((f) => f.id)).toEqual(['x']);
  });
});
