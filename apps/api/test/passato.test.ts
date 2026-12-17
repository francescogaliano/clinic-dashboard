/* Inserire il passato: una cosa vecchia va al suo posto, ciò che è finito allora è finito allora (17/12/2026). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Condizione, Evento, Persona, StatoPercorsi, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';
import { eTornata, posto, riprende, ultimoGiorno } from '../../web/src/clinica/passato';
import { staSotto } from '../../web/src/clinica/racconto';

const passi = [{ id: 'a', data: '2022-03-01', tappa: true }, { id: 'b', data: '2022-09-01', tappa: true }, { id: 'c', data: '2023-05-01', tappa: true }];

describe('dove va una cosa vecchia in un percorso', () => {
  it('dopo il passo che c’era già allora, non in fondo', () => {
    expect(posto(passi, 'a', 'c', '2022-12-01')).toEqual({ origine_id: 'b' });
    expect(posto(passi, 'a', 'c', '2023-06-01')).toEqual({ origine_id: 'c' });
    expect(posto(passi, 'a', 'b', '2024-01-01')).toEqual({ origine_id: 'b' });   // il passo scelto c'era già: resta quello
    expect(posto([...passi, { id: 'io', data: '2022-12-01', tappa: true }], 'a', 'c', '2022-12-01', 'io')).toEqual({ origine_id: 'b' });   // mai sotto sé stessa
  });
  it('mai sotto un esame se c’è una visita: vorrebbe dire che l’ha guardato', () => {
    const con = [...passi, { id: 'sangue', data: '2022-11-01', tappa: false }, { id: 'eco', data: '2023-06-01', tappa: false }];
    expect(posto(con, 'a', 'eco', '2022-12-01')).toEqual({ origine_id: 'b' });
    expect(posto(con, 'a', 'eco', '2024-01-01')).toEqual({ origine_id: 'c' });
    const soli = [{ id: 'e1', data: '2022-01-01', tappa: false }, { id: 'e2', data: '2023-01-01', tappa: false }];   // solo esami: l'ultimo che c'era
    expect(posto(soli, 'e1', 'e2', '2022-06-01')).toEqual({ origine_id: 'e1' });
  });
  it('prima di tutti: sta nel percorso, e chi lo apre non cambia', () => {
    const x = posto(passi, 'a', 'c', '2021-01-01');
    expect(x).toEqual({ origine_id: null, percorso_id: 'a' });
    expect(staSotto({ origine_id: null, percorso_id: 'a' }, new Map([['a', { id: 'a' } as never]]))).toBe('a');
  });
  it('un percorso chiuso riprende, e una diagnosi torna, solo con una cosa venuta dopo', () => {
    const k = [{ radice_id: 'a', concluso: '2023-05-01T00:00:00.000Z' }];
    expect([riprende(k, 'a', '2022-12-01'), riprende(k, 'a', '2023-05-01'), riprende(k, 'a', '2024-01-01'), riprende(k, 'b', '2024-01-01')]).toEqual([false, false, true, false]);
    const c = { stato: 'risolto' as const, risolta_il: '2023-05-01', dal: '2022-01-01', origine_id: 'a', referti: ['b'] };
    expect([eTornata(c, '2022-06-01', passi as never), eTornata(c, '2023-06-01', passi as never), eTornata({ ...c, stato: 'attivo' }, '2023-06-01', passi as never)]).toEqual([false, true, false]);
    const nonSo = { ...c, risolta_il: null };   // non si sa quando: vale l'ultima cosa scritta che la riguarda (b, settembre 2022)
    expect([eTornata(nonSo, '2022-09-01', passi as never), eTornata(nonSo, '2022-09-02', passi as never)]).toEqual([false, true]);
  });
  it('il giorno in cui è finito: l’ultima cosa già successa', () => {
    expect(ultimoGiorno(['2022-03-01', '2023-05-01', '2027-01-01', null, ''], '2026-12-17')).toBe('2023-05-01');
    expect(ultimoGiorno([], '2026-12-17')).toBe('2026-12-17');
  });
});

describe('ciò che è finito allora, nel database', () => {
  let b: Banco;
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T09:00:00Z')); b = nuovoBanco(); });
  afterEach(() => { vi.useRealTimers(); });
  async function prepara() {
    const c = client(b, (await entraConConsensi(b, 'anna@esempio.it')).cookie);
    const p = Persona.parse(await (await c.post('/api/persone', { nome: 'Giulio', cognome: 'Bianchi', nato: '1940-01-01', senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute })).json());
    return { c, p };
  }
  it('un percorso del 2023 chiuso oggi è finito nel 2023; il giorno si corregge; mai nel futuro', async () => {
    const { c, p } = await prepara();
    const r = Evento.parse(await (await c.post(`/api/persone/${p.id}/eventi`, { tipo: 'visita', tit: 'Visita ortopedica', data: '2023-05-01' })).json());
    const U = `/api/persone/${p.id}/percorsi/${r.id}/concluso`, stato = async (x: Response) => StatoPercorsi.parse(await x.json());
    expect((await stato(await c.put(U, { concluso: true, il: '2023-05-01' }))).conclusi[0]!.concluso.slice(0, 10)).toBe('2023-05-01');
    expect((await stato(await c.put(U, { concluso: true, il: '2023-06-01' }))).conclusi.map((x) => x.concluso.slice(0, 10))).toEqual(['2023-06-01']);
    expect((await c.put(U, { concluso: true, il: '2026-12-11' })).status).toBe(400);
    expect((await stato(await c.put(U, { concluso: false }))).riaperti[0]!.concluso.slice(0, 10)).toBe('2023-06-01');
    /* chiuso con la data di oggi e riaperto nello stesso istante: la pausa non può finire prima di cominciare */
    expect((await c.put(U, { concluso: true, il: '2026-12-10' })).status).toBe(200);
    expect((await c.put(U, { concluso: false })).status).toBe(200);
  });
  it('una diagnosi passata anni fa tiene il suo giorno, o «non si sa», ma non diventa passata oggi', async () => {
    const { c, p } = await prepara();
    const nuova = async (x: Record<string, unknown>) => c.post(`/api/persone/${p.id}/condizioni`, { nome: 'Sinusite', area: 'generale', dal: '2022-01-01', stato: 'risolto', ...x });
    const leggi = async (x: Response) => { expect(x.status).toBeLessThan(300); return Condizione.parse(await x.json()); };
    expect((await leggi(await nuova({ risolta_il: '2022-02-01' }))).risolta_il).toBe('2022-02-01');
    const k = await leggi(await nuova({ nome: 'Otite', risolta_il: null })); expect(k.risolta_il).toBeNull();
    expect((await leggi(await nuova({ nome: 'Tosse' }))).risolta_il).toBe('2026-12-10');   // senza dirlo: oggi, come prima
    expect((await nuova({ risolta_il: '2021-12-31' })).status).toBe(400); expect((await nuova({ risolta_il: '2026-12-11' })).status).toBe(400);
    const U = `/api/condizioni/${k.id}`;
    expect((await leggi(await c.patch(U, { risolta_il: '2022-03-01' }))).risolta_il).toBe('2022-03-01');
    expect((await c.patch(U, { risolta_il: '2021-01-01' })).status).toBe(400);
    const viva = await leggi(await c.patch(U, { stato: 'attivo' })); expect(viva.risolta_il).toBeNull();
    expect((await leggi(await c.patch(U, { risolta_il: '2022-03-01' }))).risolta_il).toBeNull();   // in corso: un giorno di fine non ha senso
    expect((await leggi(await c.patch(U, { stato: 'risolto', risolta_il: '2022-04-01' }))).risolta_il).toBe('2022-04-01');
  });
});
