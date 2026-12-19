/* Chi segue la scheda: l'ordine nel ＋, il ciclo di oggi, la proposta (apps/web/src/clinica/fenotipi.ts). Dati inventati. */
import { describe, expect, it } from 'vitest';
import type { Evento, Farmaco, Impegno, Segue } from '@quadro/shared';
import { cicloDiOggi, GRUPPO_PRIMA, ordinaPerSegue, propostaDiOggi } from '../../web/src/clinica/fenotipi';
import { vociCose } from '../../web/src/clinica/cose';

const OGGI = '2026-12-19';
const segue = (x: Partial<Segue> = {}): Segue => ({ voci: [], chiesto: true, proposte: true, risposte: [], ...x });
const far = (x: Partial<Farmaco>) => ({ id: 'f1', nome: 'Capecitabina', sospeso: null, fine: '', fasi: [], modo: 'ciclo', ciclo_si: 14, ciclo_no: 7, dal: '2026-11-01', ...x }) as unknown as Farmaco;
const ev = (id: string, data: string, x: Partial<Evento> = {}) => ({ id, data, tit: 'Chemioterapia', tipo: 'terapia', genere: '', ...x }) as unknown as Evento;
const imp = (x: Partial<Impegno>) => ({ id: 'i1', tit: 'Chemioterapia', fatto: false, data: '2027-01-06', entro: null, ...x }) as unknown as Impegno;
const vuoti = { farmaci: [] as Farmaco[], eventi: [] as Evento[], agenda: [] as Impegno[] };

describe('chi segue la scheda', () => {
  it('senza voci il ＋ resta com’è; con le voci, al massimo 4 vengono prima, nessuna sparisce', () => {
    const tutte = vociCose('fatto');
    expect(ordinaPerSegue(tutte, segue())).toEqual(tutte);
    const o = ordinaPerSegue(tutte, segue({ voci: [{ fenotipo: 'anziano', origine: 'scelto', dal: '' }, { fenotipo: 'bambino', origine: 'scelto', dal: '' }] }));
    expect(o.filter((x) => x.gruppo === GRUPPO_PRIMA).map((x) => x.k)).toEqual(['visita', 'sentito', 'fisioterapia', 'vaccino']);
    expect(o.map((x) => x.k).sort()).toEqual(tutte.map((x) => x.k).sort());
  });

  it('medicina a cicli: ciclo e giorno sono un conto sulle date scritte', () => {
    /* dal 1/11, cicli di 21 giorni: il 19/12 è il giorno 49 → ciclo 3, giorno 7 */
    expect(cicloDiOggi({ ...vuoti, farmaci: [far({})] }, OGGI)).toEqual({ chiave: 'f:f1', nome: 'Capecitabina', ciclo: 3, giorno: 7, durata: 21, si: 14, prossima: '2027-01-03' });
    expect(cicloDiOggi({ ...vuoti, farmaci: [far({ fine: '2026-12-01' })] }, OGGI)).toBeNull();
    expect(cicloDiOggi({ ...vuoti, farmaci: [far({ modo: 'giorni' } as Partial<Farmaco>)] }, OGGI)).toBeNull();
  });

  it('sedute con lo stesso nome: ogni seduta un ciclo; la durata solo se regolare; il prossimo dall’agenda', () => {
    const eventi = [ev('a', '2026-11-03'), ev('b', '2026-11-24'), ev('c', '2026-12-15'), ev('x', '2026-12-01', { tit: 'Visita oncologica', tipo: 'visita' })];
    expect(cicloDiOggi({ ...vuoti, eventi, agenda: [imp({})] }, OGGI)).toEqual({ chiave: 's:chemioterapia', nome: 'Chemioterapia', ciclo: 3, giorno: 5, durata: 21, si: null, prossima: '2027-01-06' });
    /* una seduta sola non fa una serie */
    expect(cicloDiOggi({ ...vuoti, eventi: [ev('a', '2026-12-15')] }, OGGI)).toBeNull();
  });

  it('la proposta: dal terzo ciclo, una volta; «non ora» torna al ciclo dopo, «mai» e «sì» la fermano', () => {
    const tre = { ...vuoti, farmaci: [far({})] };
    expect(propostaDiOggi({ ...tre, segue: segue() }, OGGI)).toMatchObject({ fenotipo: 'cicli', chiave: 'f:f1:3' });
    expect(propostaDiOggi({ ...tre, segue: segue({ chiesto: false }) }, OGGI)).toBeNull();
    expect(propostaDiOggi({ ...tre, segue: segue({ proposte: false }) }, OGGI)).toBeNull();
    expect(propostaDiOggi({ ...vuoti, farmaci: [far({ dal: '2026-12-01' })], segue: segue() }, OGGI)).toBeNull();
    const r = (risposta: 'si' | 'non_ora' | 'mai', chiave: string) => segue({ risposte: [{ fenotipo: 'cicli', risposta, chiave, quando: '' }] });
    expect(propostaDiOggi({ ...tre, segue: r('non_ora', 'f:f1:3') }, OGGI)).toBeNull();
    expect(propostaDiOggi({ ...tre, segue: r('non_ora', 'f:f1:2') }, OGGI)).toMatchObject({ chiave: 'f:f1:3' });
    expect(propostaDiOggi({ ...tre, segue: r('mai', 'f:f1:2') }, OGGI)).toBeNull();
    expect(propostaDiOggi({ ...tre, segue: segue({ voci: [{ fenotipo: 'cicli', origine: 'scelto', dal: '' }] }) }, OGGI)).toBeNull();
  });
});
