/* Il sintomo come dati (0056): durata e rimedio sono campi, le medicine hanno la loro dose e il loro periodo e stanno
   in lista, il decorso si aggiorna nel tempo, «è finito» chiude il sintomo. Dati inventati. */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
type C = ReturnType<typeof client>;
let c: C, ada: string;
const oggi = new Date().toISOString().slice(0, 10);
const ieri = new Date(Date.now() - 86400_000).toISOString().slice(0, 10);
const ev = async (id: string) => ((await (await c.get(`/api/persone/${ada}/eventi`)).json()) as { id: string; durata: string; data_fine: string | null; rimedio: string; usi: { id: string; farmaco_id: string; dose: string; al: string | null }[]; decorso: { andamento: string; fastidio: number | null; prese: string[] }[] }[]).find((e) => e.id === id)!;

beforeEach(async () => {
  b = nuovoBanco();
  c = client(b, (await entraConConsensi(b, 'anna@esempio.it')).cookie);
  await c.post('/api/famiglia-di-prova', {});
  ada = (b.sqlite.prepare("SELECT id FROM persone WHERE nome = 'Ada'").get() as { id: string }).id;
});

const nuovoSintomo = async (corpo: object = {}) => ((await (await c.post(`/api/persone/${ada}/eventi`, { tipo: 'nota', tit: 'Mal di testa forte', data: ieri, durata: 'in_corso', rimedio: 'impacco freddo', ...corpo })).json()) as { id: string }).id;

describe('il sintomo come dati', () => {
  it('durata e rimedio si salvano come campi; con una durata il decorso parte dal suo giorno', async () => {
    const id = await nuovoSintomo();
    const e = await ev(id);
    expect([e.durata, e.rimedio, e.data_fine]).toEqual(['in_corso', 'impacco freddo', null]);
    expect(e.decorso.map((x) => x.andamento)).toEqual(['inizio']);
    expect((await c.patch(`/api/eventi/${id}`, { durata: 'ore' })).status).toBe(200);
    expect((await ev(id)).durata).toBe('ore');
  });

  it('una medicina nuova per il sintomo entra nella lista delle cure, con la sua dose e il suo periodo', async () => {
    const id = await nuovoSintomo();
    const r = await c.post(`/api/eventi/${id}/medicine`, { farmaco_id: null, nuova: { nome: 'Tachipirina 1000', unita: 'compresse' }, dose: '1 compressa', quanto: 'al bisogno, massimo 3 al giorno', dal: ieri });
    expect(r.status, await r.clone().text()).toBe(201);
    const f = b.sqlite.prepare("SELECT modo, font_id, perche FROM farmaci WHERE nome = 'Tachipirina 1000'").get();
    expect(f).toEqual({ modo: 'bisogno', font_id: id, perche: 'per «Mal di testa forte»' });
    const e = await ev(id);
    expect(e.usi[0]).toMatchObject({ dose: '1 compressa', al: null });
  });

  it('una cura già in lista: la dose del sintomo è sua e cambiarla non tocca la cura', async () => {
    const id = await nuovoSintomo();
    const cura = b.sqlite.prepare('SELECT id, dose FROM farmaci WHERE persona_id = ? LIMIT 1').get(ada) as { id: string; dose: string };
    const u = (await (await c.post(`/api/eventi/${id}/medicine`, { farmaco_id: cura.id, nuova: null, dose: 'mezza compressa', dal: ieri })).json()) as { id: string };
    expect((await c.post(`/api/eventi/${id}/medicine`, { farmaco_id: cura.id, nuova: null, dal: ieri })).status).toBe(409);
    expect((await c.patch(`/api/medicine-sintomo/${u.id}`, { dose: 'una compressa', al: oggi })).status).toBe(200);
    expect((await ev(id)).usi[0]).toMatchObject({ dose: 'una compressa', al: oggi });
    expect((b.sqlite.prepare('SELECT dose FROM farmaci WHERE id = ?').get(cura.id) as { dose: string }).dose).toBe(cura.dose);
    expect((await c.patch(`/api/medicine-sintomo/${u.id}`, { al: '2000-01-01' })).status).toBe(400);
    /* togliere dal sintomo non toglie la cura */
    expect((await c.del(`/api/medicine-sintomo/${u.id}`)).status).toBe(204);
    expect(b.sqlite.prepare('SELECT count(*) AS n FROM farmaci WHERE id = ?').get(cura.id)).toEqual({ n: 1 });
  });

  it('il decorso: punti nel tempo con le prese; «è finito» chiude il sintomo, toglierlo lo riapre', async () => {
    const id = await nuovoSintomo();
    const u = (await (await c.post(`/api/eventi/${id}/medicine`, { farmaco_id: null, nuova: { nome: 'Tachipirina 1000' }, dal: ieri })).json()) as { id: string };
    expect((await c.post(`/api/eventi/${id}/decorso`, { quando: `${ieri}T21:00`, andamento: 'peggio', fastidio: 7, prese: [u.id] })).status).toBe(201);
    expect((await c.post(`/api/eventi/${id}/decorso`, { quando: oggi, andamento: 'meglio', fastidio: 11 })).status).toBe(400);
    expect((await c.post(`/api/eventi/${id}/decorso`, { quando: '2000-01-01', andamento: 'meglio' })).status).toBe(400);
    const fine = (await (await c.post(`/api/eventi/${id}/decorso`, { quando: oggi, andamento: 'finito' })).json()) as { id: string };
    expect((await c.post(`/api/eventi/${id}/decorso`, { quando: oggi, andamento: 'finito' })).status).toBe(409);
    let e = await ev(id);
    expect([e.durata, e.data_fine]).toEqual(['giorni', oggi]);
    expect(e.decorso.find((x) => x.andamento === 'peggio')).toMatchObject({ fastidio: 7, prese: [u.id] });
    expect((await c.del(`/api/decorso/${fine.id}`)).status).toBe(204);
    e = await ev(id);
    expect([e.durata, e.data_fine]).toEqual(['in_corso', null]);
    const inizio = b.sqlite.prepare("SELECT id FROM decorso WHERE evento_id = ? AND andamento = 'inizio'").get(id) as { id: string };
    expect((await c.del(`/api/decorso/${inizio.id}`)).status).toBe(400);
  });

  it('medicine e decorso solo su un sintomo', async () => {
    const visita = (b.sqlite.prepare("SELECT id FROM eventi WHERE persona_id = ? AND tipo = 'visita' LIMIT 1").get(ada) as { id: string }).id;
    expect((await c.post(`/api/eventi/${visita}/decorso`, { quando: oggi, andamento: 'meglio' })).status).toBe(400);
  });

  it('i sintomi scritti prima: dal testo ai campi (migrazione 0056)', () => {
    const sql = readFileSync(new URL('../../../db/migrations/0056_sintomo_decorso.sql', import.meta.url), 'utf8');
    const backfill = sql.slice(sql.indexOf('-- Durata (prima riga)'));
    const f = b.sqlite.prepare('SELECT nome FROM farmaci WHERE persona_id = ? LIMIT 1').get(ada) as { nome: string };
    const metti = (id: string, tipo: string, testo: string) => b.sqlite.prepare("INSERT INTO eventi (id, persona_id, data, tipo, tit, testo) VALUES (?, ?, ?, ?, 'x', ?)").run(id, ada, ieri, tipo, testo);
    metti('ev_vecchio1', 'nota', `Durata: è ancora in corso.\nUsato: ${f.nome}.\nRimedio: ghiaccio per 10 minuti.\nMi ha svegliato di notte.`);
    metti('ev_vecchio2', 'nota', 'Durata: qualche ora.\nUsato: Una medicina che non c’è.\nSolo questo.');
    metti('ev_vecchio3', 'imaging', 'Referto normale.\nImmagini: https://esempio.it/immagini/123');
    b.sqlite.exec(backfill.replace(/CREATE TABLE _usato/, 'DROP TABLE IF EXISTS _usato; CREATE TABLE _usato'));
    const r = (id: string) => b.sqlite.prepare('SELECT durata, rimedio, testo, link_immagini FROM eventi WHERE id = ?').get(id);
    expect(r('ev_vecchio1')).toEqual({ durata: 'in_corso', rimedio: 'ghiaccio per 10 minuti', testo: 'Mi ha svegliato di notte.', link_immagini: '' });
    expect(b.sqlite.prepare("SELECT count(*) AS n FROM sintomo_medicine WHERE evento_id = 'ev_vecchio1'").get()).toEqual({ n: 1 });
    /* il nome che non corrisponde a una cura resta nel testo: niente si perde */
    expect(r('ev_vecchio2')).toMatchObject({ durata: 'ore', testo: 'Usato: Una medicina che non c’è.\nSolo questo.' });
    expect(r('ev_vecchio3')).toMatchObject({ testo: 'Referto normale.', link_immagini: 'https://esempio.it/immagini/123' });
  });

  it('i vincoli del database tengono', () => {
    const p = (sql: string) => { try { b.sqlite.exec(sql); return 'ok'; } catch (e) { return String(e); } };
    expect(p(`UPDATE eventi SET durata = 'sempre' WHERE persona_id = '${ada}'`)).toMatch(/constraint failed/);
    expect(p(`INSERT INTO decorso (id, persona_id, evento_id, quando, andamento, fastidio, creato) SELECT 'd1', persona_id, id, data, 'peggio', 12, 'x' FROM eventi WHERE persona_id = '${ada}' LIMIT 1`)).toMatch(/constraint failed/);
  });
});
