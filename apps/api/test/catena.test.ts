/* La catena di un passo del binario e cosa portare al medico (apps/web/src/clinica/catena.ts). */
import { describe, expect, it } from 'vitest';
import { antenati, catenaDi, daPortare } from '../../web/src/clinica/catena';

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
    expect(nomi(p.visite)).toEqual(['v1']);
    expect(nomi(p.chiesti)).toEqual(['pr']);
  });
  it('da portare c\'è anche il passo su un ramo, che non sta nella catena', () => {
    const p = daPortare(testa, n2, eVisita, ePasso);
    expect(nomi(p.visite)).toEqual(['n1']);
    expect(nomi(p.chiesti)).toEqual(['rm']);           // la cura no: non è un esito
    expect(nomi(catenaDi(n2))).not.toContain('rm');
  });
  it('la visita toccata non è fra le cose da portare a se stessa', () => {
    const p = daPortare(cuore, v3, eVisita, ePasso);
    expect(nomi(p.visite)).toEqual(['v2']);
    expect(p.chiesti).toEqual([]);
  });
  it('senza una visita prima non c\'è niente da proporre', () => {
    expect(daPortare(cuore, v1, eVisita, ePasso)).toEqual({ visite: [], chiesti: [] });
  });
  /* 17/12/2026: il neurologo chiede risonanza, esami e neuropsicologo; poi si torna dal neurologo */
  describe('due medici nello stesso percorso', () => {
    const n = r('neurologo', 'visita'), ris = r('risonanza', 'imaging', n), san = r('sangue', 'esame', n), np = r('neuropsicologo', 'visita', n), c = r('controllo', 'visita', np);
    const tutte = [n, ris, san, np, c], medico: Record<string, string> = { neurologo: 'A', neuropsicologo: 'B', controllo: 'A' };
    const altro = (a: R, x: R) => medico[a.k] !== medico[x.k];
    it('tornando dal primo medico ci sono anche gli esami chiesti insieme all\'altra visita', () => {
      const p = daPortare(tutte, c, eVisita, ePasso, altro);
      expect(nomi(p.visite)).toEqual(['neuropsicologo', 'neurologo']);
      expect(nomi(p.chiesti)).toEqual(['risonanza', 'sangue']);
    });
    it('quelli già guardati in mezzo non tornano; senza sapere chi è il medico vale solo la visita prima', () => {
      expect(nomi(daPortare(tutte, c, eVisita, ePasso, altro, (x) => x === ris).chiesti)).toEqual(['sangue']);
      expect(daPortare(tutte, c, eVisita, ePasso)).toEqual({ visite: [np], chiesti: [] });
    });
    it('gli antenati sono tutti, da ogni origine, e un giro nei dati non blocca', () => {
      const da: Record<string, R[]> = { controllo: [ris, san, np], risonanza: [n], sangue: [n], neuropsicologo: [n], neurologo: [c] };
      expect(nomi([...antenati(c, (x) => da[x.k]!)]).sort()).toEqual(['neurologo', 'neuropsicologo', 'risonanza', 'sangue']);
    });
  });
});
