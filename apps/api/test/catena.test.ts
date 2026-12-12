/* La catena di un passo del binario e cosa portare al medico (apps/web/src/clinica/catena.ts). */
import { describe, expect, it } from 'vitest';
import { catenaDi, daPortare } from '../../web/src/clinica/catena';

type R = { k: string; tipo: 'visita' | 'esame' | 'imaging' | 'terapia'; padre: R | null };
const r = (k: string, tipo: R['tipo'], padre: R | null = null): R => ({ k, tipo, padre });
const eVisita = (x: R) => x.tipo === 'visita';
const ePasso = (x: R) => x.tipo !== 'terapia';
const nomi = (xs: R[]) => xs.map((x) => x.k);

describe('catena di un passo', () => {
  /* cardiologo: visita -> prelievo -> controllo -> controllo futuro */
  const v1 = r('v1', 'visita'), pr = r('pr', 'esame', v1), v2 = r('v2', 'visita', pr), v3 = r('v3', 'visita', v2);
  const cuore = [v1, pr, v2, v3];
  /* neurologo: visita -> risonanza (ramo) e visita -> cura; visita -> controllo */
  const n1 = r('n1', 'visita'), rm = r('rm', 'imaging', n1), cura = r('cura', 'terapia', n1), n2 = r('n2', 'visita', n1);
  const testa = [n1, rm, cura, n2];

  it('va dal primo passo a quello toccato, in ordine', () => {
    expect(nomi(catenaDi(v3))).toEqual(['v1', 'pr', 'v2', 'v3']);
    expect(nomi(catenaDi(rm))).toEqual(['n1', 'rm']);
  });
  it('il primo passo ha una catena di un solo passo', () => {
    expect(nomi(catenaDi(v1))).toEqual(['v1']);
  });
  it('un giro nei dati non blocca', () => {
    const a = r('a', 'visita'), b = r('b', 'esame', a); a.padre = b;
    expect(nomi(catenaDi(b))).toEqual(['a', 'b']);
  });
  it('la visita precedente è la più vicina, anche se in mezzo c\'è un esame', () => {
    const p = daPortare(cuore, v2, eVisita, ePasso);
    expect(p.visita?.k).toBe('v1');
    expect(nomi(p.chiesti)).toEqual(['pr']);
  });
  it('da portare c\'è anche il passo su un ramo, che non sta nella catena', () => {
    const p = daPortare(testa, n2, eVisita, ePasso);
    expect(p.visita?.k).toBe('n1');
    expect(nomi(p.chiesti)).toEqual(['rm']);           // la cura no: non è un esito
    expect(nomi(catenaDi(n2))).not.toContain('rm');
  });
  it('la visita toccata non è fra le cose da portare a se stessa', () => {
    const p = daPortare(cuore, v3, eVisita, ePasso);
    expect(p.visita?.k).toBe('v2');
    expect(p.chiesti).toEqual([]);
  });
  it('senza una visita prima non c\'è niente da proporre', () => {
    expect(daPortare(cuore, v1, eVisita, ePasso)).toEqual({ visita: null, chiesti: [] });
  });
});
