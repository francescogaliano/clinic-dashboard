/* 0044: il medico di base sta in rubrica, gli altri di riferimento accanto, e chi chiamare ha parentela e due numeri. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { LEGAMI, Medico, Persona, Profilo, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-16T09:00:00Z')); b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function prepara(opz: Record<string, unknown> = {}) {
  const u = await entraConConsensi(b, 'anna@esempio.it'), c = client(b, u.cookie);
  const spazio = Spazio.parse(await (await c.post('/api/spazi', { nome: 'Famiglia' })).json());
  const persona = Persona.parse(await (await c.post(`/api/spazi/${spazio.id}/persone`, { nome: 'Giulio', cognome: 'Bianchi', nato: '1950-03-12', senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute, ...opz })).json());
  const P = `/api/persone/${persona.id}`;
  const medico = async (x: object) => Medico.parse(await (await c.post(`${P}/medici`, x)).json());
  const medici = async () => Medico.array().parse(await (await c.get(`${P}/medici`)).json());
  const profilo = async () => Profilo.parse(await (await c.get(`${P}/profilo`)).json());
  return { c, P, persona, medico, medici, profilo };
}

describe('il medico di base e quelli di riferimento', () => {
  it('è uno solo: segnarne un altro lascia il primo fra quelli di riferimento, e il profilo segue', async () => {
    const { c, medico, medici, profilo } = await prepara();
    const uno = await medico({ nome: 'Dott. Uno', specialita: 'Medico di base', di_base: true, orari: 'lun 9-12', struttura_tel: '02 1' });
    expect(uno).toMatchObject({ di_base: true, preferito: false, orari: 'lun 9-12' });
    expect(await profilo()).toMatchObject({ mdb_nome: 'Dott. Uno', mdb_telefono: '02 1' });
    const due = await medico({ nome: 'Dott. Due' });
    expect(Medico.parse(await (await c.patch(`/api/medici/${due.id}`, { di_base: true })).json())).toMatchObject({ di_base: true, preferito: false });
    expect((await medici()).map((m) => [m.nome, m.di_base, m.preferito])).toEqual([['Dott. Due', true, false], ['Dott. Uno', false, true]]);
    expect((await medici())[1]!.specialita).toBe('Medicina generale');
    expect((await profilo()).mdb_nome).toBe('Dott. Due');
    // ripetere lo stesso segno non lo mette anche fra quelli di riferimento
    expect(Medico.parse(await (await c.patch(`/api/medici/${due.id}`, { di_base: true, orari: 'mar' })).json())).toMatchObject({ di_base: true, preferito: false, orari: 'mar' });
    // tolto dalla rubrica, il profilo non ne ricorda uno vecchio
    await c.del(`/api/medici/${due.id}`);
    expect((await profilo()).mdb_nome).toBe('');
  });
  it('scritto dal profilo finisce in rubrica se c’è già, e vuoto toglie solo il segno', async () => {
    const { c, P, medico, medici } = await prepara();
    await medico({ nome: 'Dott. Uno', di_base: true, note: 'resta' });
    const p = Profilo.parse(await (await c.patch(`${P}/profilo`, { mdb_telefono: '06 5' })).json());
    expect(p).toMatchObject({ mdb_nome: 'Dott. Uno', mdb_telefono: '06 5' });
    expect((await medici())[0]).toMatchObject({ tel: '06 5', note: 'resta' });
    expect(Profilo.parse(await (await c.patch(`${P}/profilo`, { mdb_nome: '' })).json()).mdb_nome).toBe('');
    expect(await medici()).toMatchObject([{ nome: 'Dott. Uno', di_base: false }]);
  });
  it('scritto quando la scheda era in bozza, entra in rubrica quando arriva il permesso', async () => {
    const { c, P, medici, profilo } = await prepara({ bozza: true });
    expect((await c.post(`${P}/medici`, { nome: 'Dott. X' })).status).toBe(403);
    expect((await c.patch(`${P}/profilo`, { mdb_nome: 'Dott. Bianchi', mdb_telefono: '06 7' })).status).toBe(200);
    expect((await c.post(`${P}/consenso/dimostrativo`, {})).status).toBeLessThan(300);
    expect(await medici()).toMatchObject([{ nome: 'Dott. Bianchi', tel: '06 7', di_base: true }]);
    expect((await profilo()).mdb_nome).toBe('Dott. Bianchi');
  });
  it('di un’altra persona: il suo medico di base non cambia', async () => {
    const A = await prepara();
    await A.medico({ nome: 'Dott. A', di_base: true });
    const altra = Persona.parse(await (await A.c.post(`/api/spazi/${A.persona.spazio_id}/persone`, { nome: 'Rosa', cognome: 'Verdi', nato: '1952-03-12', senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute })).json());
    expect((await A.c.post(`/api/persone/${altra.id}/medici`, { nome: 'Dott. B', di_base: true })).status).toBe(201);
    expect((await A.medici())[0]).toMatchObject({ nome: 'Dott. A', di_base: true });
  });
});

describe('chi chiamare', () => {
  it('più persone, con parentela e due numeri, nell’ordine scritto', async () => {
    const { c, P, profilo } = await prepara();
    const emergenza = [{ nome: 'Luisa', legame: 'figlia', tel: '333', tel2: '02' }, { nome: 'Gino', legame: 'vicino', tel: '334', tel2: '' }];
    expect((await c.patch(`${P}/profilo`, { emergenza })).status).toBe(200);
    expect((await profilo()).emergenza).toEqual(emergenza);
    expect((await c.patch(`${P}/profilo`, { emergenza: [{ nome: 'X', tel: '1', legame: 'capo' }] })).status).toBe(400);
  });
  it('ogni parola ammessa dall’app è ammessa dal database', () => {
    const sql = readFileSync(new URL('../../../db/migrations/0044_medici_di_riferimento.sql', import.meta.url), 'utf8');
    const nel = [.../legame IN \(([^)]*)\)/.exec(sql)![1]!.matchAll(/'([^']*)'/g)].map((x) => x[1]!).filter(Boolean);
    expect([...nel].sort()).toEqual([...LEGAMI].sort());
  });
});

describe('la migrazione 0044 non perde ciò che era scritto', () => {
  it('collega chi c’è già, crea chi non c’è, e tiene i numeri diversi nelle note', () => {
    const db = new DatabaseSync(':memory:'), dir = new URL('../../../db/migrations/', import.meta.url);
    db.exec('PRAGMA foreign_keys = ON;');
    const file = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    for (const f of file.filter((x) => x < '0044')) db.exec(readFileSync(new URL(f, dir), 'utf8'));
    db.exec("INSERT INTO utenti(id, email, creato) VALUES('u', 'u@esempio.it', '2026-01-01T00:00:00Z'); INSERT INTO spazi(id, nome, creato_da, creato) VALUES('s', 'x', 'u', '2026-01-01T00:00:00Z')");
    const col = 'id, spazio_id, nome, mdb_nome, mdb_telefono, mdb_cellulare, mdb_indirizzo, stato, creato, modificato, base_giuridica';
    const ins = db.prepare(`INSERT INTO persone(${col}) VALUES(?, 's', 'P', ?, ?, ?, ?, ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 'consenso_interessato')`);
    ins.run('p1', 'dott. rossi ', '06 111', '333', 'Via A', 'attiva'); ins.run('p2', 'Dott. Neri', '06 222', '', 'Via B', 'attiva'); ins.run('p3', '', '', '', '', 'attiva'); ins.run('p4', 'Dott. Bozza', '1', '', '', 'bozza');
    db.exec("INSERT INTO medici(id, persona_id, nome, tel, orari, note) VALUES('m1', 'p1', 'Dott. Rossi', '06 999', 'lun', ''), ('m2', 'p1', 'Dott. Rossi', '', '', ''), ('m3', 'p3', 'Dott. Rossi', '', '', '')");
    for (const f of file.filter((x) => x >= '0044')) db.exec(readFileSync(new URL(f, dir), 'utf8'));
    const m = (p: string) => db.prepare('SELECT id, nome, tel, cell, indirizzo, orari, note, di_base FROM medici WHERE persona_id = ? ORDER BY id').all(p).map((x) => ({ ...x }));
    expect(m('p1')).toEqual([{ id: 'm1', nome: 'Dott. Rossi', tel: '06 999', cell: '333', indirizzo: 'Via A', orari: 'lun', note: 'Altro telefono: 06 111', di_base: 1 }, { id: 'm2', nome: 'Dott. Rossi', tel: '', cell: '', indirizzo: '', orari: '', note: '', di_base: 0 }]);
    expect(m('p2')).toMatchObject([{ nome: 'Dott. Neri', tel: '06 222', indirizzo: 'Via B', di_base: 1 }]);
    expect(m('p3')).toMatchObject([{ id: 'm3', di_base: 0 }]);
    expect(m('p4')).toEqual([]);
    expect(db.prepare('SELECT id, mdb_nome, mdb_telefono FROM persone ORDER BY id').all().map((x) => ({ ...x }))).toEqual([{ id: 'p1', mdb_nome: '', mdb_telefono: '' }, { id: 'p2', mdb_nome: '', mdb_telefono: '' }, { id: 'p3', mdb_nome: '', mdb_telefono: '' }, { id: 'p4', mdb_nome: 'Dott. Bozza', mdb_telefono: '1' }]);
  });
});
