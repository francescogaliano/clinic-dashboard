/* Le guide «Come si fa» (apps/web/src/clinica/guide.ts): le voci che citano esistono, le miniature sono coerenti. */
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GRUPPI_GUIDE, GUIDE } from '../../web/src/clinica/guide';
import { vociCose } from '../../web/src/clinica/cose';

describe('guide «Come si fa»', () => {
  it('ogni guida sta in un gruppo, ha da 3 a 10 passi; ogni schermata citata esiste', () => {
    expect(new Set(GUIDE.map((g) => g.id)).size).toBe(GUIDE.length);
    for (const g of GUIDE) {
      expect(GRUPPI_GUIDE).toContain(g.gruppo);
      expect(g.passi.length).toBeGreaterThanOrEqual(3);
      expect(g.passi.length).toBeLessThanOrEqual(10);
      for (const p of g.passi) if (p.img) expect(existsSync(new URL(`../../web/public/guide/${p.img}.jpg`, import.meta.url)), p.img).toBe(true);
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
