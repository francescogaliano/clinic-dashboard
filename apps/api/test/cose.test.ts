/* Il ＋, le Linee e le porte di prima aprono gli stessi percorsi guidati (apps/web/src/clinica/cose.ts). */
import { describe, expect, it } from 'vitest';
import { COSE, percorsoPer, portaA, vociCose } from '../../web/src/clinica/cose';
import { GENERI } from '@quadro/shared';

describe('un elenco solo di cose da aggiungere', () => {
  it('fatto e da fare hanno le stesse voci nello stesso ordine, salvo quelle che esistono in un tempo solo', () => {
    const comuni = COSE.filter((c) => !c.solo).map((c) => c.k);
    for (const t of ['fatto', 'dafare'] as const) expect(vociCose(t).map((v) => v.k).filter((k) => comuni.includes(k))).toEqual(comuni);
    expect(vociCose('dafare').map((v) => v.k)).not.toContain('pronto_soccorso');
    expect(vociCose('fatto').map((v) => v.k)).not.toContain('promemoria');
  });
  it('ogni voce ha l’icona, e le voci di un gruppo stanno insieme', () => {
    expect(COSE.every((c) => c.ico)).toBe(true);
    const g = COSE.map((c) => c.gruppo); expect(g.filter((x, i) => x !== g[i - 1]).length).toBe(new Set(g).size);
  });
  it('ogni voce apre un percorso suo, agganciato al passo quando c’è', () => {
    for (const t of ['fatto', 'dafare'] as const) {
      const senza = vociCose(t).map((v) => percorsoPer(t, v.k)), con = vociCose(t).map((v) => percorsoPer(t, v.k, 'ev_1'));
      expect(new Set(senza).size).toBe(senza.length);
      expect(con.every((x) => x.endsWith(':ev_1'))).toBe(true);
    }
  });
  it('i generi scritti nelle richieste sono quelli del database', () => {
    for (const k of ['ricovero', 'intervento', 'fisioterapia', 'vaccino', 'certificato']) expect(GENERI as readonly string[]).toContain(k);
  });
  it('le porte di prima: agenda, «cosa viene dopo?»; i passi riuniti restano dov’erano', () => {
    expect(portaA('agenda')).toEqual({ cosa: 'scegli', tempo: 'dafare' });
    expect(portaA('agenda:da:ev_1')).toEqual({ cosa: 'racconta:ev_1', tempo: 'dafare' });
    expect(portaA('nasce:agenda-esame:ev_1')).toEqual({ cosa: 'esame-da:ev_1' });
    expect(portaA('nasce:visita:ev_1')).toEqual({ cosa: 'fatta-visita:ev_1' });
    expect(portaA('nasce:visita:ev_1,ev_2')).toEqual({ cosa: 'fatta-visita:ev_1', anche: ['ev_2'] });
    expect(portaA('nasce:farmaco:ev_1,ev_2')).toEqual({ cosa: 'farmaci:da:ev_1' });
    expect(portaA('agenda:per:ag_1')).toEqual({ cosa: 'primadopo:ag_1:prima' });
    expect(portaA('agenda:per:s_1')).toBeNull();
  });
});
