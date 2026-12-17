/* Chi ha chiesto un esame, chi l'ha guardato: logica pura dell'app. Il caso vero: il sangue chiesto da due medici, in due percorsi. */
import { describe, expect, it } from 'vitest';
import type { Evento, Impegno } from '@quadro/shared';
import { applica, dopoDi, chiGuarda, guardatoDa, ospite, pezzi, primaDi, vieneDa, type Filo } from '../../web/src/clinica/legami';

const ev = (id: string, data: string, origine_id: string | null, anche_da: string[] = [], tipo = id.startsWith('v') ? 'visita' : 'esame') => ({ id, data, tit: id, tipo, genere: '', origine_id, anche_da, aree: [] }) as unknown as Evento;
const im = (id: string, entro: string, x: Partial<Impegno> = {}) => ({ id, tit: id, data: null, entro, tipo: id.startsWith('v') ? 'visita' : 'esame', genere: '', origine_id: null, anche_da: [], per_id: null, anche_per: [], fatto: false, evento_id: null, aree: [], ...x }) as unknown as Impegno;
const d = { eventi: [ev('vreuma', '2025-11-05', null), ev('v1', '2025-10-01', null), ev('v2', '2026-01-01', 'v1'), ev('cuore', '2026-02-01', 'v2'), ev('orecchio', '2026-02-10', 'v2'), ev('sangue', '2026-02-20', 'vreuma', ['v2']),
  ev('vreuma2', '2026-03-15', 'sangue'), ev('v3', '2026-04-01', 'v2'), ev('vbusta', '2026-06-01', 'v3', ['cuore', 'orecchio'])], agenda: [] as Impegno[] };
const e = (x: { eventi: Evento[] }, id: string) => x.eventi.find((y) => y.id === id)!;
const fai = (x: typeof d, piu: Filo[], meno: Filo[] = []) => applica(x, pezzi(x, piu, meno));

describe('i fili fra esami e visite', () => {
  it('il sangue condiviso si collega alla busta: una scrittura sola, e gli altri fili restano', () => {
    const p = pezzi(d, [{ da: 'sangue', a: 'vbusta' }], []);
    expect(p).toEqual([{ cosa: 'eventi', id: 'vbusta', corpo: { anche_da: ['cuore', 'orecchio', 'sangue'] }, prima: { anche_da: ['cuore', 'orecchio'] } }]);
    const x = applica(d, p);
    expect(guardatoDa(x, 'sangue').sort()).toEqual(['vbusta', 'vreuma2']); expect(vieneDa(x, e(x, 'sangue'))).toEqual(['vreuma', 'v2']);
    expect(applica(x, p.map((q) => ({ ...q, corpo: q.prima })))).toEqual(d);   // «Annulla» rimette tutto
  });
  it('chi l’ha guardato: ogni proposta col suo perché, e nessuna se lo si sa già', () => {
    const qui = d.eventi.filter((x) => !x.id.startsWith('vreuma')), p = (x: { eventi: Evento[]; agenda: Impegno[] }, id: string, passi: (Evento | Impegno)[]) => chiGuarda(x, e(x, id), passi).map((q) => [q.v.id, q.perche]);
    expect(p(d, 'sangue', qui)).toEqual([['vbusta', 'insieme'], ['v3', 'dopo']]);   // prima chi ha guardato gli altri esami, poi la prima visita venuta dopo
    expect(p(d, 'cuore', qui)).toEqual([]);   // già guardato
    expect(p(d, 'sangue', d.eventi.filter((x) => x.id.startsWith('vreuma') || x.id === 'sangue'))).toEqual([]);   // nell'altro percorso l'ha guardato il reumatologo
    const soli = { ...d, eventi: d.eventi.map((x) => (x.id === 'vbusta' ? { ...x, anche_da: [] } : x)), agenda: [im('vdopo', '2027-03-01'), im('vpoi', '2027-02-01')] };
    expect(p(soli, 'sangue', [...qui, ...soli.agenda])).toEqual([['v3', 'dopo'], ['vpoi', 'agenda']]);   // senza indizi: la prima dopo, e la prossima in agenda
    expect(p(soli, 'sangue', [e(soli, 'v2'), e(soli, 'sangue'), ...soli.agenda])).toEqual([['vpoi', 'agenda']]);   // dopo non c'è ancora stata nessuna visita
  });
  it('chi ha solo guardato un esame in comune non entra nell’altro percorso; l’esame sì', () => {
    const x = fai(d, [{ da: 'sangue', a: 'vbusta' }]), reuma = new Set(['vreuma', 'sangue', 'vreuma2']), mente = new Set(['v1', 'v2', 'cuore', 'orecchio', 'v3', 'vbusta']);
    expect(ospite(e(x, 'vbusta'), reuma, x)).toBe(false); expect(ospite(e(x, 'sangue'), mente, x)).toBe(true);
    const solo = { ...x, eventi: x.eventi.map((q) => (q.id === 'sangue' ? { ...q, anche_da: [] } : q)) };
    expect(ospite(e(solo, 'sangue'), mente, solo)).toBe(true);   // chiesto solo altrove, ma guardato qui: si vede
    expect(ospite(e({ ...d, eventi: d.eventi.map((q) => (q.id === 'sangue' ? { ...q, anche_da: [] } : q)) }, 'sangue'), mente, d)).toBe(false);   // né chiesto né guardato qui
    expect(ospite(ev('vdue', '2026-07-01', 'altro', ['vreuma']), reuma, x)).toBe(true);   // un controllo chiesto da due medici
  });
  it('tolto il filo principale, la visita resta nel suo percorso, sotto chi aveva chiesto l’esame', () => {
    const x = fai(d, [], [{ da: 'sangue', a: 'vreuma2' }]); expect(e(x, 'vreuma2')).toMatchObject({ origine_id: 'vreuma', anche_da: [] });
    const y = fai(d, [], [{ da: 'vreuma', a: 'sangue' }]); expect(e(y, 'sangue')).toMatchObject({ origine_id: 'v2', anche_da: [] });
    const z = fai(d, [], [{ da: 'vreuma', a: 'sangue' }, { da: 'v2', a: 'sangue' }]); expect(e(z, 'sangue')).toMatchObject({ origine_id: null, anche_da: [] });
    expect(e(fai(z, [{ da: 'v2', a: 'sangue' }]), 'sangue')).toMatchObject({ origine_id: 'v2' });
  });
  it('una visita che apre un percorso suo lo tiene, anche se guarda un esame di un altro', () => {
    expect(e(fai({ ...d, eventi: [...d.eventi, ev('vsola', '2026-07-01', null)] }, [{ da: 'cuore', a: 'vsola' }]), 'vsola')).toMatchObject({ origine_id: null, anche_da: ['cuore'] });
  });
  it('un esame ancora da fare serve a più visite; uno fatto tiene anche i fili di quando era da fare', () => {
    const x = { eventi: d.eventi, agenda: [im('urine', '2027-01-10', { origine_id: 'v2', per_id: 'va' }), im('va', '2027-02-01', { origine_id: 'v2' }), im('vb', '2027-03-01', { origine_id: 'v2' }), im('era', '2026-02-01', { fatto: true, evento_id: 'cuore', per_id: 'va' })] };
    const y = fai(x, [{ da: 'urine', a: 'vb' }]); expect(y.agenda[0]).toMatchObject({ per_id: 'va', anche_per: ['vb'] }); expect(guardatoDa(y, 'urine')).toEqual(['va', 'vb']);
    expect(fai(y, [], [{ da: 'urine', a: 'va' }]).agenda[0]).toMatchObject({ per_id: 'vb', anche_per: [] });
    expect(fai(x, [], [{ da: 'urine', a: 'va' }]).agenda[0]).toMatchObject({ per_id: null, anche_per: [] });
    expect(guardatoDa(x, 'cuore')).toEqual(['vbusta', 'va']); expect(guardatoDa(fai(x, [], [{ da: 'cuore', a: 'va' }]), 'cuore')).toEqual(['vbusta']);
    expect(fai(x, [{ da: 'cuore', a: 'vb' }]).agenda[2]).toMatchObject({ anche_da: ['cuore'] });
  });
  it('spostare un passo: il posto nuovo è il suo; ciò che non porta con sé resta dov’era lui', () => {
    const base = { ...d, eventi: d.eventi.map((x) => (x.id === 'v3' ? { ...x, percorso_suo: false, percorso_id: null } : x)) };
    const x = applica(base, pezzi(base, [{ da: 'vreuma2', a: 'v3' }], [{ da: 'v3', a: 'vbusta' }, { da: 'v2', a: 'v3' }], 'v3'));
    expect(e(x, 'v3')).toMatchObject({ origine_id: 'vreuma2', anche_da: [] }); expect(e(x, 'vbusta')).toMatchObject({ origine_id: 'v2', anche_da: ['cuore', 'orecchio'] });   // resta dov'era lui
    /* il caso visto dal vivo: fra le altre origini la prima è di un altro percorso, e la busta non deve finirci */
    const z = { ...base, eventi: base.eventi.map((q) => (q.id === 'vbusta' ? { ...q, anche_da: ['sangue', 'cuore'] } : q)) };
    expect(e(applica(z, pezzi(z, [], [{ da: 'v3', a: 'vbusta' }, { da: 'v2', a: 'v3' }], 'v3')), 'vbusta').origine_id).toBe('v2');
    expect(e(applica(z, pezzi(z, [], [{ da: 'v3', a: 'vbusta' }])), 'vbusta').origine_id).toBe('cuore');
    const y = applica(base, pezzi(base, [], [{ da: 'v2', a: 'cuore' }, { da: 'v2', a: 'orecchio' }, { da: 'v2', a: 'v3' }, { da: 'v2', a: 'sangue' }, { da: 'v1', a: 'v2' }], 'v2'));
    expect(e(y, 'v2').origine_id).toBeNull(); expect(['cuore', 'orecchio', 'v3'].map((k) => e(y, k).origine_id)).toEqual(['v1', 'v1', 'v1']);
    expect(e(y, 'sangue')).toMatchObject({ origine_id: 'vreuma', anche_da: [] }); expect(dopoDi(y, 'v2')).toEqual([]);
  });
  it('un passo messo a mano in un percorso si vede lì, e da lì si sposta', () => {
    const x = { ...d, eventi: [...d.eventi, { ...ev('vmano', '2026-07-01', null), percorso_id: 'v1', percorso_suo: false } as Evento] };
    expect(primaDi(x, e(x, 'vmano'))).toEqual(['v1']);
    expect(e(applica(x, pezzi(x, [{ da: 'vreuma', a: 'vmano' }], [{ da: 'v1', a: 'vmano' }], 'vmano')), 'vmano')).toMatchObject({ origine_id: 'vreuma', percorso_id: null });
    const s = { ...d, eventi: [...d.eventi, { ...ev('vsua', '2026-07-01', 'v1'), percorso_suo: true } as Evento] };
    expect(primaDi(s, e(s, 'vsua'))).toEqual(['v1']);
  });
});
