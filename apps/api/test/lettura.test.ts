/*
 * Lettura dei documenti (sperimentale): estrazione, passaggio alle forme dell'API, deduplicazione.
 * Usa il corpus sintetico di bench-lettura (persone e strutture inventate, regola 1).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { bozza, costruisciRighe, formaAnonima, confrontaDocumento, confrontaMisure, estrai, leggiIntervallo, leggiValore, riparaUnita, testoPerImpronta, type DocumentoLetto, type Estrazione } from '@quadro/shared/lettura';
import { NuovaCondizione, NuovaMisura, NuovoEvento, NuovoFarmaco, NuovoImpegno, NuovoMedico } from '@quadro/shared';

const carica = (insieme: string, nome: string, fonte: 'pdf_testo' | 'ocr'): Estrazione =>
  estrai(JSON.parse(readFileSync(new URL(`../../../bench-lettura/corpus/${insieme}/${nome}.${fonte}.json`, import.meta.url), 'utf8')) as DocumentoLetto);

describe('valori e intervalli stampati', () => {
  it('legge numeri, esiti e intervalli; scarta i segni di fuori intervallo', () => {
    expect(leggiValore('12,7 L')).toEqual({ valore: 12.7, testo: '', malformato: false });
    expect(leggiValore('<0,5')).toEqual({ valore: null, testo: '<0,5', malformato: false });
    expect(leggiValore('NEGATIVO')?.testo).toBe('Negativo');
    expect(leggiValore('9%')?.malformato).toBe(true);
    expect(leggiIntervallo('0,3- 1,2')).toEqual({ min: 0.3, max: 1.2 });
    expect(leggiIntervallo('> 60')).toEqual({ min: 60, max: null });
  });
  it('ripara le unita\' storpiate dall\'OCR solo se la riparazione e\' unica', () => {
    expect(riparaUnita('UIL')).toBe('U/L');
    expect(riparaUnita('10%3/uL')).toBe('10^3/uL');
  });
});

describe('estrazione', () => {
  it('referto di laboratorio: data del prelievo, non la nascita; firma, non il direttore', () => {
    const e = carica('sviluppo', 'lab_aurora', 'pdf_testo');
    expect(e).toMatchObject({ tipo_evento: 'esame', data: '2026-11-03', medico: 'Sara Galli', identificativo: '2026-118934' });
    expect(e.valori.length).toBe(19);
    expect(e.valori.filter((v) => v.parametro.stato === 'EXACT_MATCH').every((v) => v.parametro.voce !== null)).toBe(true);
  });
  it('visita: diagnosi scritte, non le frasi negative; terapie; controlli con la finestra', () => {
    const e = carica('sviluppo', 'visita_cardiologica', 'pdf_testo');
    expect(e.diagnosi.map((d) => d.nome)).toEqual(['Ipertensione arteriosa', 'Dislipidemia']);
    expect(e.farmaci.map((f) => `${f.nome} ${f.dosaggio}`)).toEqual(['Ramipril 5 mg', 'Atorvastatina 20 mg']);
    expect(e.controlli.map((c) => [c.tipo, c.entro])).toEqual([['visita', '2027-04-12'], ['esame', '2027-04-12'], ['esame', '2027-01-12']]);
    expect(e.valori.map((v) => [v.parametro.voce, v.valore])).toEqual([['pressione_sistolica', 135], ['pressione_diastolica', 85], ['frequenza_cardiaca', 72]]);
  });
  it('ricetta: NRE, priorita\', prestazioni con codice; la finestra «entro» viene dalla priorita\'', () => {
    for (const fonte of ['pdf_testo', 'ocr'] as const) {
      const e = carica('sviluppo', 'ricetta_ecografia', fonte);
      expect(e).toMatchObject({ tipo_documento: 'impegnativa', data: '2026-12-02', medico: 'Lucia Rossi', paziente: { nome: 'Dimostrativo Ugo' } });
      expect(e.ricetta).toMatchObject({ nre: '1200A4012345678', priorita: 'D', esenzione: '048', quesito: 'Controllo steatosi epatica' });
      expect(e.ricetta!.prestazioni.map((p) => [p.codice, p.tipo, p.entro])).toEqual([['88.74.1', 'imaging', '2027-01-31']]);
      expect(e.valori).toEqual([]);
    }
    const v = carica('validazione', 'ricetta_visita', 'ocr');
    expect(v.ricetta).toMatchObject({ nre: '0300A7712345678', priorita: 'B', esenzione: '' });
    expect(v.controlli.map((c) => [c.tipo, c.entro])).toEqual([['visita', '2026-12-20'], ['esame', '2026-12-20']]);
  });
  it('documento che non so ancora leggere: lo dico, non fingo', () => {
    const t = 'Gentile cliente, la sua bolletta e\' pronta';
    const doc: DocumentoLetto = { fonte: 'pdf_testo', pagine: 1, avvisi: [], righe: [{ id: 'p1r1', pagina: 1, y: 0.1, h: 0.02, testo: t, celle: [{ x: 0.1, x2: 0.6, testo: t }], conf: null }] };
    expect(estrai(doc).avvisi.join(' ')).toMatch(/non so ancora riconoscerne il contenuto/);
  });
  it('laboratorio senza riga di intestazione, unita\' attaccata al valore: si legge dalla forma delle righe', () => {
    for (const fonte of ['pdf_testo', 'ocr'] as const) {
      const e = carica('validazione', 'lab_senza_titoli', fonte);
      const glicemia = e.valori.find((v) => v.parametro.voce === 'glicemia');
      expect(glicemia ?? null, fonte).toMatchObject({ valore: 95, um: 'mg/dL', min: 70, max: 100 });
      expect(e.valori.length, fonte).toBeGreaterThanOrEqual(fonte === 'ocr' ? 7 : 8);
      expect(e.valori.some((v) => /paziente|nato|prelievo/i.test(v.nome_referto))).toBe(false);
    }
  });
  it('titoli di colonna scritti in un altro modo («Prestazione», «Unità di misura», «Intervalli di riferimento»)', () => {
    const e = carica('sviluppo', 'lab_intervalli', 'pdf_testo');
    expect(e.valori.map((v) => [v.parametro.voce, v.valore, v.min, v.max])).toEqual([
      ['glicemia', 104, 70, 100], ['colesterolo_totale', 188, null, 200], ['trigliceridi', 120, null, 150], ['psa', 1.4, null, 4], ['tsh', 1.8, 0.27, 4.2]]);
  });
  it('foto storta: nome a sinistra e valore a destra restano sulla stessa riga', () => {
    /* 20 parole su 4 righe, pendenza 0.03: il valore a destra e' piu' in basso della riga successiva a sinistra */
    const parole = [0, 1, 2, 3].flatMap((i) => [
      ...['Primo', 'nome', 'lungo'].map((t, j) => ({ t, x: 0.1 + j * 0.06, w: 0.05, y: 0.2 + i * 0.03 + (0.1 + j * 0.06) * 0.03, h: 0.012, pagina: 1, conf: 90 })),
      { t: String(10 + i), x: 0.6, w: 0.04, y: 0.2 + i * 0.03 + 0.6 * 0.03, h: 0.012, pagina: 1, conf: 90 },
      { t: 'mg/dL', x: 0.645, w: 0.05, y: 0.2 + i * 0.03 + 0.645 * 0.03, h: 0.012, pagina: 1, conf: 90 },
    ]);
    const doc = costruisciRighe(parole, 'ocr', 1);
    expect(doc.righe.map((r) => r.testo)).toEqual(['Primo nome lungo  10 mg/dL', 'Primo nome lungo  11 mg/dL', 'Primo nome lungo  12 mg/dL', 'Primo nome lungo  13 mg/dL']);
  });
  it('la forma del documento non contiene dati: nomi, numeri, date e codici sono mascherati', () => {
    const doc = JSON.parse(readFileSync(new URL('../../../bench-lettura/corpus/sviluppo/lab_aurora.pdf_testo.json', import.meta.url), 'utf8')) as DocumentoLetto;
    const f = formaAnonima(doc);
    for (const dato of ['Ugo', 'DIMOSTRATIVO', 'Galli', 'Aurora', 'Glucosio', 'Creatinina', '112', '1948', '2026', 'DMSGUO']) expect(f).not.toContain(dato);
    expect(f).toContain('RISULTATO');
    expect(f).toContain('mg/dL');
  });
  it('un dubbio scritto dal medico resta un dubbio', () => {
    expect(carica('validazione', 'neurologia', 'pdf_testo').diagnosi).toMatchObject([{ certezza: 'da_confermare' }]);
  });
  it('scansione: i numeri letti male sono tutti segnalati, nessuno passa in silenzio', () => {
    const e = carica('validazione', 'lab_poliambulatorio', 'ocr');
    const glucosio = e.valori.find((v) => v.nome_referto === 'S-Glucosio')!;
    expect(glucosio.da_verificare).toMatch(/non sembra un numero/);
    expect(e.avvisi.join(' ')).toMatch(/da controllare a occhio/);
  });
});

describe('dalla bozza alle forme dell\'API', () => {
  it.each([['sviluppo', 'visita_cardiologica'], ['sviluppo', 'dimissione_medicina'], ['sviluppo', 'lab_aurora'], ['validazione', 'pronto_soccorso'], ['sviluppo', 'ricetta_ecografia'], ['validazione', 'ricetta_visita']])('%s/%s passa gli schemi di creazione', (insieme, nome) => {
    const b = bozza(carica(insieme, nome, 'pdf_testo'), [{ id: 'a1', catalogo: 'glicemia' }], [{ id: 'm1', nome: 'Marco Bianchi' }]);
    expect(() => NuovoEvento.parse(b.evento)).not.toThrow();
    for (const m of b.misure) expect(() => NuovaMisura.parse({ ...m.misura, analita_id: m.misura.analita_id ?? 'nuovo' })).not.toThrow();
    for (const c of b.condizioni) expect(() => NuovaCondizione.parse(c.condizione)).not.toThrow();
    for (const f of b.farmaci) expect(() => NuovoFarmaco.parse(f.farmaco)).not.toThrow();
    for (const i of b.impegni) expect(() => NuovoImpegno.parse(i.impegno)).not.toThrow();
    if (b.medico.nuovo) expect(() => NuovoMedico.parse(b.medico.nuovo)).not.toThrow();
  });
  it('ricetta: ogni prestazione e\' un impegno pubblico con priorita\', NRE e quesito', () => {
    const b = bozza(carica('sviluppo', 'ricetta_ecografia', 'pdf_testo'), [], []);
    expect(b.impegni.map((i) => i.impegno)).toMatchObject([{ tipo: 'imaging', priorita: 'D', nre: '1200A4012345678', canale: 'pubblico', entro: '2027-01-31', note: 'Quesito: Controllo steatosi epatica · Esenzione 048' }]);
    expect(b.misure).toEqual([]);
  });
  it('medico gia\' in rubrica: si collega, non si duplica', () => {
    const b = bozza(carica('sviluppo', 'visita_cardiologica', 'pdf_testo'), [], [{ id: 'm1', nome: 'Dott. Marco Bianchi' }]);
    expect(b.medico).toEqual({ esistente: 'm1', nuovo: null });
    expect(b.evento.medico_id).toBe('m1');
  });
});

describe('deduplicazione', () => {
  const doc = (e: Estrazione, id: string, sha: string) => ({ id, sha256: sha, impronta_testo: testoPerImpronta(e.testo), struttura: e.struttura, identificativo: e.identificativo, data: e.data });
  const primo = carica('sviluppo', 'lab_aurora', 'pdf_testo');
  const rett = carica('sviluppo', 'lab_aurora_rettifica', 'pdf_testo');
  const noto = doc(primo, 'd1', 'aaa');
  const misureNote = primo.valori.filter((v) => v.parametro.voce).map((v, i) => ({ id: 'm' + i, documento: 'd1', parametro: v.parametro.voce!, data: primo.data!, valore: v.valore, testo: v.testo, um: v.um }));
  const nuove = (e: Estrazione) => e.valori.map((v, i) => ({ chiave: 'k' + i, parametro: v.parametro.voce, data: e.data!, valore: v.valore, testo: v.testo, um: v.um }));

  it('stesso file due volte: idempotente', () => {
    const d = confrontaDocumento({ ...doc(primo, '', 'aaa'), rettifica: false }, [noto]);
    expect(d).toEqual({ tipo: 'identico', documento: 'd1' });
    const esiti = [...confrontaMisure(nuove(primo), misureNote, d).values()];
    expect(esiti.filter((x) => x.tipo !== 'gia_presente' && x.tipo !== 'nuova').length).toBe(0);
    expect(esiti.filter((x) => x.tipo === 'gia_presente').length).toBe(misureNote.length);
  });
  it('lo stesso referto con altri byte e un\'altra data di stampa: stesso contenuto', () => {
    expect(confrontaDocumento({ ...doc(primo, '', 'bbb'), impronta_testo: testoPerImpronta(primo.testo + '\nData stampa 20/12/2026'), rettifica: false }, [noto]).tipo).toBe('stesso_contenuto');
  });
  it('referto rettificato: nuova versione; cambia solo la creatinina, il resto c\'e\' gia\'', () => {
    const d = confrontaDocumento({ ...doc(rett, '', 'ccc'), rettifica: rett.rettifica }, [noto]);
    expect(d.tipo).toBe('nuova_versione');
    const esiti = confrontaMisure(nuove(rett), misureNote, d);
    const rettificate = [...esiti.values()].filter((x) => x.tipo === 'rettificata');
    expect(rettificate).toEqual([{ tipo: 'rettificata', misura: expect.any(String), prima: '1.08 mg/dL' }]);
  });
  it('stesso valore e stesso giorno da un altro documento: non si scarta, si chiede', () => {
    const esiti = confrontaMisure(nuove(primo), misureNote, { tipo: 'nuovo' });
    expect([...esiti.values()].every((x) => x.tipo === 'stesso_giorno' || x.tipo === 'nuova')).toBe(true);
  });
});
