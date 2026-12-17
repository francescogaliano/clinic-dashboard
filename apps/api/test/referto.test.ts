/* 17/12/2026: solo un referto (o una lettera di dimissione) dice che l'esito è arrivato; un'impegnativa attaccata all'esame no. */
import { describe, expect, it } from 'vitest';
import { eReferto, haReferto } from '../../web/src/clinica/comuni';

describe('quando un documento è l\'esito', () => {
  const e = (tipo?: string) => ({ id: 'e1', allegati: tipo ? [{ id: 'a1', tipo_doc: tipo }] : [] });
  it('referto e lettera di dimissione sì; impegnativa, ricetta, fattura e altro no', () => {
    expect(['referto', 'lettera_dimissione', 'impegnativa', 'ricetta', 'fattura', 'altro'].filter((t) => eReferto({ tipo_doc: t }))).toEqual(['referto', 'lettera_dimissione']);
    expect(haReferto(e('impegnativa'), { documenti: [] })).toBe(false);
    expect(haReferto(e('referto'), { documenti: [] })).toBe(true);
  });
  it('conta anche un documento collegato, ma solo di questo esame', () => {
    expect(haReferto(e('impegnativa'), { documenti: [{ evento_id: 'e1', tipo_doc: 'referto' }] })).toBe(true);
    expect(haReferto(e(), { documenti: [{ evento_id: 'altro', tipo_doc: 'referto' }, { evento_id: 'e1', tipo_doc: 'fattura' }, { evento_id: null, tipo_doc: 'referto' }] })).toBe(false);
  });
});
