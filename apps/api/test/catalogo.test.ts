/*
 * Catalogo, unita' e risolutore: tutto puro, nessun database.
 */
import { describe, expect, it } from 'vitest';
import {
  CATALOGO, chiaveNome, converti, grandezzaDi, leggiUnita, loincValido, risolviValore, stessaUnita, vociPerNome,
  type AnalitaDaRisolvere,
} from '@quadro/shared';

describe('catalogo', () => {
  it('ogni codice LOINC ha la cifra di controllo giusta', () => {
    expect(loincValido('718-7')).toBe(true);
    expect(loincValido('718-6')).toBe(false); // la prova sa riconoscere un errore
    const sbagliati = CATALOGO.flatMap((x) => x.loinc.filter((l) => !loincValido(l)).map((l) => `${x.id}: ${l}`));
    expect(sbagliati).toEqual([]);
  });

  it('ogni voce ha un id valido per il database e un\'unita\' della sua grandezza', () => {
    for (const x of CATALOGO) {
      expect(x.id).toMatch(/^[a-z0-9_]+$/);
      if (x.um) expect(grandezzaDi(x.um), `${x.id} ${x.um}`).toBe(x.grandezza);
    }
    expect(new Set(CATALOGO.map((x) => x.id)).size).toBe(CATALOGO.length);
  });

  it('nessun nome porta a due voci della stessa grandezza (sarebbe ambiguo per sempre)', () => {
    const visti = new Map<string, string>();
    const doppi: string[] = [];
    for (const x of CATALOGO) for (const n of new Set([x.nome, ...x.sinonimi].map(chiaveNome))) {
      const k = `${n}|${x.grandezza}`;
      if (visti.has(k) && visti.get(k) !== x.id) doppi.push(`${n}: ${visti.get(k)} / ${x.id}`);
      visti.set(k, x.id);
    }
    expect(doppi).toEqual([]);
  });

  it('riconosce i nomi a meno di maiuscole, accenti e punteggiatura', () => {
    expect(vociPerNome('LDL-COLESTEROLO (calc.)').map((x) => x.id)).toEqual(['ldl']);
    expect(vociPerNome('Velocità di eritrosedimentazione').map((x) => x.id)).toEqual(['ves']);
    expect(vociPerNome('GOT').map((x) => x.id)).toEqual(['ast']);
    expect(vociPerNome('Azotemia')).toEqual([]); // ambiguo fra urea e BUN: fuori di proposito
  });

  it('lo stesso nome con grandezze diverse si separa con l\'unita\'', () => {
    expect(vociPerNome('Neutrofili').map((x) => x.id).sort()).toEqual(['neutrofili_n', 'neutrofili_pct']);
    expect(vociPerNome('Neutrofili', '%').map((x) => x.id)).toEqual(['neutrofili_pct']);
    expect(vociPerNome('Neutrofili', 'x10^3/µL').map((x) => x.id)).toEqual(['neutrofili_n']);
    expect(vociPerNome('HbA1c', 'mmol/mol').map((x) => x.id)).toEqual(['hba1c_ifcc']);
    expect(vociPerNome('HbA1c', '%').map((x) => x.id)).toEqual(['hba1c_pct']);
  });
});

describe('unita\' e conversioni', () => {
  it('legge le tante grafie della stessa unita\'', () => {
    for (const u of ['x10^3/µL', '10^3/ul', '10³/µL', 'x10e3/mmc', '10*3/µl', 'K/µL', '10^9/L'])
      expect(converti(1, u, '10^3/µL'), u).toBe(1);
    expect(stessaUnita('mcg/dL', 'µg/dl')).toBe(true);
    expect(stessaUnita('mg%', 'mg/dL')).toBe(true);
    expect(stessaUnita('µUI/mL', 'mUI/L')).toBe(true);
    expect(stessaUnita('UI/L', 'U/L')).toBe(true);
    expect(leggiUnita('boh')).toBeNull();
    expect(leggiUnita('')).toBeNull();
  });

  it('converte solo fra unita\' della stessa grandezza', () => {
    expect(converti(1.2, 'g/L', 'mg/dL')).toBe(120);
    expect(converti(0.5, 'mg/dL', 'mg/L')).toBe(5);
    expect(converti(13.9, 'g/dL', 'g/L')).toBe(139);
    expect(converti(4.2, '10^9/L', '10^3/µL')).toBe(4.2);
    expect(converti(4200, '/mm3', '10^3/µL')).toBe(4.2);
    expect(converti(1.5, 'pg/mL', 'ng/L')).toBe(1.5);
  });

  it('non converte mai fra grandezze diverse', () => {
    expect(converti(100, 'mg/dL', 'mmol/L')).toBeNull();   // serve la massa molare
    expect(converti(140, 'mEq/L', 'mmol/L')).toBeNull();   // dipende dalla carica
    expect(converti(6.5, '%', 'mmol/mol')).toBeNull();     // HbA1c: formula, non fattore
    expect(converti(40, '%', 'L/L')).toBe(0.4);            // questa invece e' aritmetica
    expect(converti(1, 'boh', 'mg/dL')).toBeNull();
  });
});

describe('risolutore', () => {
  const a = (id: string, nome: string, extra: Partial<AnalitaDaRisolvere> = {}): AnalitaDaRisolvere =>
    ({ id, nome, alias: [], loinc: null, catalogo: null, um: '', ...extra });

  it('nome della persona prima del catalogo, come prima', () => {
    const p = [a('x', 'Colesterolo LDL', { alias: ['ldl calc'] })];
    expect(risolviValore(p, { nome: 'colesterolo  ldl' })).toEqual({ tipo: 'trovato', analita_id: 'x', tramite: 'nome' });
    expect(risolviValore(p, { nome: 'LDL calc.' })).toEqual({ tipo: 'trovato', analita_id: 'x', tramite: 'sinonimo' });
  });

  it('il catalogo trova il parametro collegato anche con un nome mai visto', () => {
    const p = [a('x', 'Transaminasi', { catalogo: 'ast' })];
    expect(risolviValore(p, { nome: 'SGOT', um: 'UI/L' })).toEqual({ tipo: 'trovato', analita_id: 'x', tramite: 'catalogo' });
  });

  it('un parametro non collegato ma riconosciuto dal catalogo si ritrova con un altro nome', () => {
    expect(risolviValore([a('x', 'Glicemia')], { nome: 'Glucosio', um: 'mg/dL' })).toEqual({ tipo: 'trovato', analita_id: 'x', tramite: 'catalogo' });
    expect(risolviValore([a('x', 'Glicemia', { um: 'mmol/L' })], { nome: 'Glucosio', um: 'mg/dL' }).tipo).toBe('catalogo'); // altra grandezza
    expect(risolviValore([a('x', 'Glicemia'), a('y', 'Glucosio sierico')], { nome: 'Glucosio a digiuno', um: 'mg/dL' }).tipo).toBe('nuovo'); // nome non in catalogo
    expect(risolviValore([a('x', 'Glicemia'), a('y', 'GLICEMIA A DIGIUNO.')], { nome: 'Glucosio', um: 'mg/dL' }).tipo).toBe('ambiguo');
  });

  it('senza parametro collegato propone la voce del catalogo', () => {
    const r = risolviValore([], { nome: 'GPT' });
    expect(r.tipo === 'catalogo' && r.voce.id).toBe('alt');
  });

  it('l\'unita\' scarta un parametro omonimo di un\'altra grandezza', () => {
    const p = [a('pct', 'Neutrofili', { catalogo: 'neutrofili_pct', um: '%' })];
    expect(risolviValore(p, { nome: 'Neutrofili', um: '%' })).toEqual({ tipo: 'trovato', analita_id: 'pct', tramite: 'nome' });
    const r = risolviValore(p, { nome: 'Neutrofili', um: '10^3/µL' });
    expect(r.tipo === 'catalogo' && r.voce.id).toBe('neutrofili_n');
  });

  it('con piu\' candidati non sceglie', () => {
    expect(risolviValore([], { nome: 'Neutrofili' }).tipo).toBe('ambiguo');
    const p = [a('x', 'Glicemia'), a('y', 'Glucosio', { alias: ['glicemia'] })];
    expect(risolviValore(p, { nome: 'Glicemia' })).toEqual({ tipo: 'trovato', analita_id: 'x', tramite: 'nome' });
    const q = [a('x', 'A', { alias: ['glicemia'] }), a('y', 'B', { alias: ['Glicemia'] })];
    expect(risolviValore(q, { nome: 'glicemia' }).tipo).toBe('ambiguo');
  });

  it('LOINC: del parametro o della voce di catalogo', () => {
    expect(risolviValore([a('x', 'LDL', { loinc: '13457-7' })], { nome: 'qualsiasi', loinc: '13457-7' }).tipo).toBe('trovato');
    expect(risolviValore([a('x', 'Mio LDL', { catalogo: 'ldl' })], { nome: '', loinc: '18262-6' }))
      .toEqual({ tipo: 'trovato', analita_id: 'x', tramite: 'loinc' });
  });

  it('nome sconosciuto: parametro nuovo', () => {
    expect(risolviValore([], { nome: 'Calprotectina fecale' })).toEqual({ tipo: 'nuovo' });
  });
});

describe('codice fiscale', () => {
  it('carattere di controllo, data e sesso, omocodia', async () => {
    const { leggiCodiceFiscale, cfTornaConNome } = await import('@quadro/shared');
    expect(leggiCodiceFiscale('RSSMRA80A01H501U')).toEqual({ cf: 'RSSMRA80A01H501U', nato: '1980-01-01', sesso: 'M' });
    expect(leggiCodiceFiscale('RSSMRA80A01H501A')).toBeNull();
    expect(leggiCodiceFiscale('BNCNNA85M52F205W')).toMatchObject({ nato: '1985-08-12', sesso: 'F' });
    expect(leggiCodiceFiscale('BNCGLI40T1MF205X')?.nato).toBe('1940-12-11');            // omocodia: M = 1
    expect(leggiCodiceFiscale('RSSMRA80B31H501')).toBeNull();                           // corto
    expect(cfTornaConNome('RSSMRA80A01H501U', 'Mario', 'Rossi')).toBe(true);
    expect(cfTornaConNome('RSSMRA80A01H501U', 'Luigi', 'Verdi')).toBe(false);
  });
});
