/*
 * Motore locale di normalizzazione (sperimentale, dietro feature flag).
 * Le prove fissano i principi: la somiglianza non supera mai un'incompatibilita',
 * i parametri vicini restano distinti, il sistema sa astenersi.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DIZIONARIO, VOCE, analizza, costruisciIndice, normalizza, preparaSemantico, valida } from '@quadro/shared/normalizzazione';
import { loincValido } from '@quadro/shared';
import { misura } from '../../../packages/shared/bench/benchmark';

const B = { fuzzy: true, sogliaFuzzy: 0.81, margine: 0 };
const voce = (nome: string, um?: string, sezione?: string, o = {}) => normalizza({ nome, um, sezione }, o);

describe('dizionario', () => {
  it('ogni LOINC ha la cifra di controllo giusta ed e\' unico', () => {
    const tutti = DIZIONARIO.flatMap((v) => v.loinc.map((l) => l.codice));
    for (const c of tutti) expect(loincValido(c), c).toBe(true);
    expect(new Set(tutti).size).toBe(tutti.length);
  });
  it('le esclusioni sono simmetriche e puntano a voci esistenti', () => {
    for (const v of DIZIONARIO) for (const e of v.esclusioni) expect(VOCE.get(e)?.esclusioni).toContain(v.id);
  });
  it('nessun intervallo, soglia o giudizio (regola 5)', () => {
    const testo = JSON.stringify(DIZIONARIO).toLowerCase();
    for (const p of ['"min"', '"max"', 'normale', 'alto', 'basso', 'soglia', 'riferimento']) expect(testo).not.toContain(p);
  });
});

describe('normalizzazione deterministica', () => {
  it('toglie solo cio\' che non cambia il significato', () => {
    const a = analizza('[A12] S-COLESTEROLO  H.D.L. (metodo enzimatico) *');
    expect(a).toMatchObject({ chiave: 'colesterolo', tratti: ['hdl'], campione: 'sangue', metodo: ['metodo', 'enzimatico'] });
    expect(analizza('FT3').tratti).toEqual(['libero']);
    expect(analizza('Neutrofili #').tratti).toEqual(['assoluto']);
    expect(analizza('dU-Proteine').campione).toBe('urine');
    expect(analizza('Glicemia post-prandiale').tratti).toEqual(['postprandiale']);
  });
  it.each([
    ['Glicemia', 'glicemia'], ['Glucosio ematico', 'glicemia'], ['Blood glucose', 'glicemia'], ['S-Glucosio', 'glicemia'],
    ['Emoglobina', 'emoglobina'], ['Hb', 'emoglobina'], ['HGB', 'emoglobina'], ['Emoglobina (Hb)', 'emoglobina'],
    ['Aspartato aminotransferasi', 'ast'], ['AST', 'ast'], ['GOT', 'ast'], ['AST/GOT', 'ast'],
  ])('equivalenti: «%s» -> %s', (nome, atteso) => {
    expect(voce(nome)).toMatchObject({ stato: 'EXACT_MATCH', voce: atteso });
  });
  it.each([
    [['Colesterolo totale', 'Colesterolo HDL', 'Colesterolo LDL'], ['colesterolo_totale', 'hdl', 'ldl']],
    [['Bilirubina totale', 'Bilirubina diretta', 'Bilirubina indiretta'], ['bilirubina_totale', 'bilirubina_diretta', 'bilirubina_indiretta']],
    [['T3', 'FT3', 'T4', 'FT4'], ['t3_totale', 'ft3', 't4_totale', 'ft4']],
    [['PSA totale', 'PSA libero'], ['psa', 'psa_libero']],
    [['Glucosio a digiuno', 'Glucosio post-prandiale'], ['glicemia', 'glucosio_pp']],
  ])('distinti: %j', (nomi, attesi) => {
    expect(nomi.map((n) => voce(n).voce)).toEqual(attesi);
  });
  it('creatinina ematica e urinaria: decide il campione, anche dalla sezione', () => {
    expect(voce('Creatinina', 'mg/dL').voce).toBe('creatinina');
    expect(voce('Creatinina urinaria', 'mg/dL').voce).toBe('creatinina_urine');
    expect(voce('Creatinina', 'mg/dL', 'URINE DELLE 24 ORE').voce).toBe('creatinina_urine');
  });
  it('neutrofili: decide l\'unita\'; senza unita\' si astiene', () => {
    expect(voce('Neutrofili', '%').voce).toBe('neutrofili_pct');
    expect(voce('Neutrofili', '10^3/µL').voce).toBe('neutrofili_n');
    const e = voce('Neutrofili');
    expect(e.stato).toBe('AMBIGUOUS');
    expect(e.candidati.map((c) => c.voce).sort()).toEqual(['neutrofili_n', 'neutrofili_pct']);
  });
  it('un nome giusto con un\'unita\' di un\'altra grandezza non si abbina', () => {
    const e = voce('Glicemia', 'mmol/L', undefined, B);
    expect(e.stato).toBe('UNKNOWN');
    expect(e.scartati[0]?.voce).toBe('glicemia');
  });
  it('bilirubina e azotemia da sole: astensione', () => {
    expect(voce('Bilirubina', 'mg/dL', undefined, B).stato).not.toMatch(/EXACT|SUGGESTED/);
    expect(voce('Azotemia', 'mg/dL', undefined, B).stato).not.toMatch(/EXACT|SUGGESTED/);
  });
});

describe('somiglianza approssimata: solo proposte', () => {
  it('un errore di stampa diventa una proposta, mai un abbinamento automatico', () => {
    expect(voce('Colestrolo totale', 'mg/dL', undefined, B)).toMatchObject({ stato: 'SUGGESTED_MATCH', voce: 'colesterolo_totale' });
    expect(voce('Colestrolo totale', 'mg/dL').stato).toBe('UNKNOWN');
  });
  it('la somiglianza non supera un\'incompatibilita\'', () => {
    expect(voce('Mioglobina', 'ng/mL', undefined, B).stato).toBe('UNKNOWN');
    expect(voce('Colestrolo HDL', 'mg/dL', undefined, B).voce).toBe('hdl');
    expect(voce('Creatinina', 'mg/dL', 'URINE', B).voce).not.toBe('creatinina');
    expect(valida(VOCE.get('ft3')!, analizza('T3'), '').manca).toBe('manca «libero»');
  });
  it('sigle e numeri non si avvicinano (T3/T4, CA 19-9/Ca)', () => {
    expect(voce('T5', '', undefined, B).stato).toBe('UNKNOWN');
    expect(voce('CA 19-9', 'U/mL', undefined, B).stato).toBe('UNKNOWN');
  });
});

describe('benchmark', () => {
  const carica = (f: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`../../../packages/shared/bench/${f}`, import.meta.url)), 'utf8'));
  it.each(['dataset-sviluppo.json', 'dataset-validazione.json'])('%s: almeno 500 casi in tutto, zero accorpamenti automatici sbagliati', (f) => {
    const casi = carica(f);
    expect(casi.length).toBeGreaterThan(250);
    for (const o of [{}, B]) {
      const m = misura(casi, o);
      expect(m.falsiAccorpamentiAutomatici).toBe(0);
      expect(m.astensioneCorretta).toBe(1);
    }
  });
});

describe('motore semantico (con un embedder finto, senza modello)', () => {
  /* vettori deterministici dalle lettere: bastano a provare il percorso, non la qualita' */
  const finto = async (testi: string[]) => testi.map((t) => {
    const v = new Float32Array(16);
    for (const c of t) v[c.charCodeAt(0) % 16]! += 1;
    const n = Math.hypot(...v) || 1;
    return v.map((x) => x / n);
  });
  const sempre = (voce: string, nome: string, punteggio = 0.99) => () => [{ voce, nome, punteggio }];

  it('indice e ricerca funzionano nel dispositivo, e l\'indice di un altro dizionario si rifiuta', async () => {
    const indice = await costruisciIndice(finto, 'finto', '0'.repeat(64));
    expect(indice.nomi.length).toBeGreaterThan(400);
    const sem = await preparaSemantico(indice, finto, [{ nome: 'Glicemia' }]);
    expect(sem(analizza('Glicemia'), { nome: 'Glicemia' })[0]?.punteggio).toBeGreaterThan(0.99);
    await expect(preparaSemantico({ ...indice, dizionario: 'vecchio' }, finto, [])).rejects.toThrow(/ricalcolato/);
  });
  it('il modello propone, ma non supera lettere singole, cifre e parole che cambiano il significato', () => {
    expect(voce('Vitamina A', 'µg/dL', undefined, { semantico: sempre('vitamina_d', 'vitamina d') }).stato).toBe('UNKNOWN');
    expect(voce('Vitamina B6', 'µg/L', undefined, { semantico: sempre('vitamina_b12', 'vitamina b12') }).stato).toBe('UNKNOWN');
    expect(voce('Ferro legato', 'µg/dL', undefined, { semantico: sempre('ferro', 'ferro') }).stato).toBe('UNKNOWN');
    expect(voce('Colesterolo HDL', 'mg/dL', undefined, { semantico: sempre('ldl', 'colesterolo ldl') }).voce).toBe('hdl');
    expect(voce('Zuccheri nel sangue', 'mg/dL', undefined, { semantico: sempre('glicemia', 'glicemia') })).toMatchObject({ stato: 'SUGGESTED_MATCH', voce: 'glicemia' });
  });
  it('un termine discriminante storpiato: candidati mostrati, nessuna proposta unica', () => {
    const e = voce('T4 libear', 'ng/dL', undefined, { semantico: sempre('t4_totale', 't4') });
    expect(e.stato).toBe('AMBIGUOUS');
    expect(e.voce).toBeNull();
  });
});
