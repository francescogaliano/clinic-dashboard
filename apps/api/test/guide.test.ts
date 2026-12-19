/* Le guide «Come si fa» (apps/web/src/clinica/guide.ts): le voci che citano esistono, le miniature sono coerenti. */
import { describe, expect, it } from 'vitest';
import { GRUPPI_GUIDE, GUIDE } from '../../web/src/clinica/guide';
import { vociCose } from '../../web/src/clinica/cose';

describe('guide «Come si fa»', () => {
  it('ogni guida sta in un gruppo, ha da 3 a 6 passi e miniature coerenti', () => {
    expect(new Set(GUIDE.map((g) => g.id)).size).toBe(GUIDE.length);
    for (const g of GUIDE) {
      expect(GRUPPI_GUIDE).toContain(g.gruppo);
      expect(g.passi.length).toBeGreaterThanOrEqual(3);
      expect(g.passi.length).toBeLessThanOrEqual(6);
      for (const p of g.passi) {
        expect((p.m.righe ?? []).length).toBeLessThanOrEqual(5);
        if (p.m.hl !== undefined) expect(p.m.hl).toBeLessThan((p.m.righe ?? []).length);
      }
    }
  });
  it('le voci del ＋ citate fra «» esistono con quel nome', () => {
    const nomi = new Set([...vociCose('fatto'), ...vociCose('dafare')].map((v) => v.t));
    const citate = ['Una visita', 'Analisi', 'Un esame strumentale', 'Un sintomo o un episodio'];
    for (const n of citate) expect(nomi).toContain(n);
    const testo = JSON.stringify(GUIDE);
    for (const n of citate) expect(testo).toContain(`«${n}»`);
  });
});
