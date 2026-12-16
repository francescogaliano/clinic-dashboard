import { describe, expect, it } from 'vitest';
import type { Analita, Documento, Evento, Impegno, Misura } from '@quadro/shared';
import { ancoraDaFare, dettaglio, forse, inBreve, oggetti, proposte, righeOggetti, scriviOggetti, ultimaVolta, type DatiCartellina, type PerCosa } from '../../web/src/clinica/cartellina';

const OGGI = '2026-12-16';
const ev = (id: string, data: string, x: Partial<Evento> = {}) => ({ id, tit: id, tipo: 'esame', data, data_precisa: 'giorno', medico_id: null, origine_id: null, anche_da: [], testo: '', ...x }) as unknown as Evento;
const imp = (id: string, x: Partial<Impegno> = {}) => ({ id, tit: id, tipo: 'visita', fatto: false, non_si_fa: null, per_id: null, anche_per: [], origine_id: null, medico_id: null, porta: '', cartellina: [], ...x }) as unknown as Impegno;
const doc = (id: string, x: Partial<Documento> = {}) => ({ id, tipo_doc: 'referto', etichetta: '', data_doc: null, valido_fino: null, nome_file: 'x.pdf', disponibile: true, evento_id: null, scadenza_id: null, ...x }) as unknown as Documento;
const mis = (analita_id: string, data: string, evento_id: string | null = null) => ({ id: `${analita_id}${data}`, analita_id, data, evento_id }) as unknown as Misura;
const par = (id: string, seguito = false) => ({ id, nome: id, comune: '', seguito }) as unknown as Analita;
const vuoto: DatiCartellina = { eventi: [], agenda: [], documenti: [], misure: [], analiti: [], presidi: [], farmaci: [], medici: [] };
const visita: PerCosa = { id: 'c', tipo: 'visita', tit: 'Controllo', origine_id: 'luglio', medico_id: 'rossi', canale: 'pubblico' };
const d: DatiCartellina = { ...vuoto,
  eventi: [ev('maggio', '2026-05-08', { tipo: 'visita', medico_id: 'rossi' }), ev('eco', '2026-06-01', { tipo: 'imaging', origine_id: 'maggio' }), ev('luglio', '2026-07-22', { origine_id: 'maggio' }),
    ev('neuro', '2026-09-04', { tipo: 'visita', medico_id: 'bianchi' }), ev('vecchio', '2026-01-10'), ev('futuro', '2027-01-10'), ev('mal di testa', '2026-10-01', { tipo: 'nota' })],
  documenti: [doc('r', { evento_id: 'eco' }), doc('es', { tipo_doc: 'esenzione' }), doc('scaduta', { tipo_doc: 'esenzione', valido_fino: '2026-01-01' }), doc('imp', { tipo_doc: 'impegnativa', scadenza_id: 'c' }), doc('altra', { tipo_doc: 'impegnativa', scadenza_id: 'boh' })],
  misure: [mis('pressione', '2026-12-01'), mis('pressione', '2026-12-02'), mis('ldl', '2026-07-22', 'luglio'), mis('peso', '2026-12-01')], analiti: [par('pressione'), par('ldl'), par('peso'), par('hb', true)] };
const chiavi = (x: PerCosa, dd = d, stesso?: Set<string>) => Object.fromEntries(proposte(x, dd, OGGI, stesso).map((g) => [g.k, g.voci.map((v) => v.rif ?? v.genere)]));

describe('cosa portare, proposto dall’archivio', () => {
  it('per una visita: gli esiti nati dall’ultima volta da quel medico, poi ciò che è successo dopo con altri', () => {
    expect(ultimaVolta(visita, d, OGGI)?.id).toBe('maggio');
    expect(chiavi(visita)).toEqual({ chiesti: ['luglio', 'eco'], altri: ['neuro'], documenti: ['imp', 'es'], valori: ['pressione', 'hb'], sempre: ['medicine', 'riepilogo'] });
  });
  it('i valori misurati con «Un valore» (ognuno ha la sua nota) contano come misurati a casa, quelli di un referto no', () => {
    const con = (tipo: 'nota' | 'esame') => chiavi(visita, { ...d, eventi: [...d.eventi, ev('m1', '2026-12-03', { tipo }), ev('m2', '2026-12-04', { tipo })], misure: [mis('peso', '2026-12-03', 'm1'), mis('peso', '2026-12-04', 'm2')] }).valori;
    expect(con('nota')).toEqual(['peso', 'hb']);
    expect(con('esame')).toEqual(['hb']);
  });
  it('niente è proposto due volte, e mai cose future, sintomi o documenti scaduti', () => {
    const tutte = proposte(visita, d, OGGI, new Set(['luglio', 'neuro'])).flatMap((g) => g.voci.map((v) => v.rif ?? v.genere));
    expect(new Set(tutte).size).toBe(tutte.length);
    for (const no of ['futuro', 'mal di testa', 'scaduta', 'altra', 'vecchio', 'peso']) expect(tutte).not.toContain(no);
  });
  it('un medico nuovo, mandato da un altro: chi lo manda viene prima di tutto', () => {
    const g = proposte({ ...visita, medico_id: 'verdi', origine_id: 'maggio' }, d, OGGI);
    expect(g[0]).toMatchObject({ k: 'manda', voci: [{ rif: 'maggio' }] });
    expect(ultimaVolta({ ...visita, medico_id: 'verdi', origine_id: 'maggio' }, d, OGGI)).toBeNull();
  });
  it('per un esame: lo stesso fatto prima e chi l’ha chiesto, senza riepilogo', () => {
    const dd = { ...d, eventi: [...d.eventi, ev('a', '2025-11-01', { tipo: 'imaging', tit: 'Ecografia della pancia' }), ev('b', '2024-11-01', { tipo: 'imaging', tit: 'ecografia Tiroidea' })] };
    expect(chiavi({ id: 'x', tipo: 'imaging', tit: 'Ecografia tiroidea', origine_id: 'maggio', medico_id: null, canale: '' }, dd)).toMatchObject({ uguali: ['b'], simili: ['a'], manda: ['maggio'], sempre: ['medicine'] });
  });
  it('per un promemoria (rinnovare una ricetta): niente esami, solo documenti validi e oggetti adatti', () => {
    const x: PerCosa = { id: 'p', tipo: 'altro', tit: 'Rinnovare la ricetta', origine_id: null, medico_id: null, canale: '' };
    expect(chiavi(x)).toEqual({ documenti: ['es'] });
    expect(oggetti(x, d).map((o) => o.t)).toContain('La scatola della medicina');
    expect(oggetti(x, d).map((o) => o.t)).not.toContain('CD con le immagini');
  });
  it('dice se la cosa si apre dal telefono o se serve l’originale', () => {
    expect(dettaglio({ genere: 'passo', rif: 'eco' }, d)).toMatchObject({ originale: false, doc: { id: 'r' }, s: '01/06/2026 · referto qui' });
    expect(dettaglio({ genere: 'passo', rif: 'neuro' }, d)).toMatchObject({ originale: true, doc: null, s: '04/09/2026 · porta l’originale' });
    expect(dettaglio({ genere: 'passo', rif: 'sparito' }, d)).toBeNull();
  });
  it('gli esami chiesti e non ancora fatti si vedono, non si portano', () => {
    const dd = { ...d, agenda: [imp('holter', { tipo: 'esame', origine_id: 'maggio' }), imp('prep', { tipo: 'esame', per_id: 'c' }), imp('fatto', { tipo: 'esame', per_id: 'c', fatto: true }), imp('c')] };
    expect(ancoraDaFare(visita, dd, OGGI).map((x) => x.id)).toEqual(['holter', 'prep']);
  });
  it('una riga scritta a mano si riconosce nell’archivio, ma un oggetto resta un oggetto', () => {
    const dd = { ...d, eventi: [...d.eventi, ev('p1', '2026-07-22', { tit: 'Prelievo di controllo' }), ev('p2', '2026-11-29', { tit: 'Prelievo, grassi' }), ev('p3', '2027-02-01', { tit: 'Prelievo futuro' })] };
    expect(forse('Referto del prelievo', dd, OGGI)).toEqual({ genere: 'passo', rif: 'p2' });
    expect(forse('Lista delle medicine', dd, OGGI)).toEqual({ genere: 'medicine', rif: null });
    for (const t of ['Tessera sanitaria', 'Occhiali', 'Impegnativa', 'Esami precedenti']) expect(forse(t, dd, OGGI)).toBeNull();
  });
  it('gli oggetti già scritti restano, spunta compresa', () => {
    expect(righeOggetti('✓ Tessera\nCD (ecografia, tac), occhiali')).toEqual([{ t: 'Tessera', preso: true }, { t: 'CD (ecografia, tac)', preso: false }, { t: 'occhiali', preso: false }]);
    expect(scriviOggetti(righeOggetti('✓ Tessera\nOcchiali'))).toBe('✓ Tessera\nOcchiali');
    expect(inBreve({ cartellina: [{ genere: 'passo', rif: 'eco', preso: false }], porta: '✓ Tessera' }, d)).toBe('eco, Tessera');
  });
});
