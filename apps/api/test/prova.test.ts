/* La famiglia inventata (0047): entra piena, non si mescola con dati veri, si toglie tutta. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Condizione, Evento, Famiglia, Farmaco, Impegno, PersonaSeguita, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { togliProva, togliProveVecchie } from '../src/prova';
import { famigliaInventata } from '../src/famiglia-inventata';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-17T09:00:00Z')); b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); });
const conta = (t: string) => (b.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
const apri = async (email = 'anna@esempio.it') => {
  const c = client(b, (await entraConConsensi(b, email)).cookie);
  const r = await c.post('/api/famiglia-di-prova', {});
  expect(r.status).toBe(201);
  return { c, f: await r.json() as { spazio_id: string; persone: { id: string; nome: string }[] } };
};
const vera = { nome: 'Giulio', cognome: 'Bianchi', nato: '1940-01-01', senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute };

describe('la famiglia inventata', () => {
  it('ogni giorno dell’anno entra nel database, e niente di già successo cade nel futuro', () => {
    for (let n = 0; n < 366; n++) {
      const oggi = new Date(Date.UTC(2028, 0, 1 + n)).toISOString().slice(0, 10);   // anno bisestile
      let i = 0;
      for (const p of famigliaInventata(oggi, (x) => `${x}_${++i}`)) for (const [t, r] of p.righe) {
        if (t === 'eventi') expect(String(r.data) <= oggi).toBe(true);
        if (t === 'scadenze') expect(String(r.data ?? r.entro) > oggi).toBe(true);
      }
    }
  });
  it('si vede come le altre, segnata, senza chiedere permessi; due tocchi non ne fanno due', async () => {
    const { c, f } = await apri();
    expect(f.persone.map((p) => p.nome)).toEqual(['Ada', 'Leo']);
    const l = PersonaSeguita.array().parse(await (await c.get('/api/persone')).json());
    expect(l.map((p) => [p.nome, p.relazione, p.prova, p.stato, p.consenso_da_completare, p.base_giuridica])).toEqual([['Ada', 'madre', true, 'attiva', false, null], ['Leo', 'figlio', true, 'attiva', false, null]]);
    for (const p of f.persone) {
      const U = `/api/persone/${p.id}`;
      expect(Evento.array().parse(await (await c.get(U + '/eventi')).json()).length).toBeGreaterThan(8);
      expect(Impegno.array().parse(await (await c.get(U + '/agenda')).json()).length).toBe(4);
      expect(Condizione.array().parse(await (await c.get(U + '/condizioni')).json()).length).toBeGreaterThan(1);
      expect(Farmaco.array().parse(await (await c.get(U + '/farmaci')).json()).length).toBeGreaterThan(0);
    }
    const due = await c.post('/api/famiglia-di-prova', {});
    expect([due.status, (await due.json() as { spazio_id: string }).spazio_id, conta('spazi')]).toEqual([200, f.spazio_id, 1]);
    expect(Famiglia.array().parse(await (await c.get('/api/famiglie')).json())[0]!.prova).toBe(true);
    expect((b.sqlite.prepare("SELECT COUNT(*) AS n FROM consensi WHERE persona_id IS NOT NULL").get() as { n: number }).n).toBe(0);
  });
  it('dentro si prova davvero, ma non entra niente di vero', async () => {
    const { c, f } = await apri(), ada = f.persone[0]!.id;
    expect((await c.post(`/api/persone/${ada}/eventi`, { tipo: 'visita', tit: 'Provo', data: '2026-12-16' })).status).toBe(201);
    expect((await c.patch(`/api/persone/${ada}/profilo`, { allergie: 'nessuna' })).status).toBe(200);
    const g = await (await c.post('/api/persone', vera)).json() as { id: string; spazio_id: string };
    const no = [
      await c.post(`/api/spazi/${f.spazio_id}/inviti`, { email: 'sara@esempio.it', ruolo: 'lettore' }),
      await c.post('/api/persone', { ...vera, nome: 'Marta', famiglia_id: 'fam_' + f.spazio_id }), await c.post(`/api/spazi/${f.spazio_id}/persone`, { ...vera, nome: 'Marta' }),
      await c.post(`/api/persone/${g.id}/sposta`, { famiglia_id: 'fam_' + f.spazio_id }), await c.post(`/api/persone/${ada}/sposta`, { famiglia_id: 'fam_x' }),
      await c.patch(`/api/persone/${ada}/profilo`, { nome: 'Giulia' }), await c.patch(`/api/persone/${ada}/profilo`, { codice_fiscale: '' }),
      await c.post(`/api/persone/${ada}/consenso/dimostrativo`, {}), await c.post(`/api/persone/${ada}/importa`, {}), await c.del(`/api/persone/${ada}`),
    ];
    expect(no.map((r) => r.status)).toEqual(no.map(() => 409));
    expect(conta('inviti')).toBe(0);
    /* su una persona vera le stesse porte restano aperte */
    expect((await c.post(`/api/spazi/${g.spazio_id}/inviti`, { email: 'sara@esempio.it', ruolo: 'lettore' })).status).toBe(201);
    expect((await c.patch(`/api/persone/${g.id}/profilo`, { nome: 'Giulio Maria' })).status).toBe(200);
  });
  it('un file non entra', async () => {
    const { c, f } = await apri(), e = Evento.array().parse(await (await c.get(`/api/persone/${f.persone[0]!.id}/eventi`)).json())[0]!;
    const r = await c.post(`/api/eventi/${e.id}/allegati`, {});
    expect([r.status, (await r.json() as { errore: string }).errore]).toEqual([409, expect.stringContaining('famiglia inventata')]);
    expect(conta('allegati')).toBe(0);
  });
  it('si toglie tutta con un tocco, e le persone vere restano', async () => {
    const { c, f } = await apri(), altro = await apri('luca@esempio.it');
    const g = await (await c.post('/api/persone', vera)).json() as { id: string; spazio_id: string };
    expect(await (await c.del('/api/famiglia-di-prova')).json()).toEqual({ tolta: true });
    expect(PersonaSeguita.array().parse(await (await c.get('/api/persone')).json()).map((p) => p.id)).toEqual([g.id]);
    for (const t of ['eventi', 'misure', 'farmaci', 'scadenze', 'problemi', 'medici', 'eventi_aree', 'analiti_aree', 'farmaci_aree', 'scadenze_aree'])
      expect((b.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE persona_id IN (?, ?)`).get(f.persone[0]!.id, f.persone[1]!.id) as { n: number }).n).toBe(0);
    expect(PersonaSeguita.array().parse(await (await altro.c.get('/api/persone')).json()).length).toBe(2);   // quella di un altro non si tocca
    expect(await (await c.del('/api/famiglia-di-prova')).json()).toEqual({ tolta: false });
    await togliProva(b.env, g.spazio_id, null, 'per errore');   // una famiglia vera non si toglie mai da qui
    expect((await c.get(`/api/persone/${g.id}`)).status).toBe(200);
  });
  it('dimenticata, si toglie da sola dopo 14 giorni', async () => {
    const { c } = await apri();
    await c.post('/api/persone', vera);
    const giorni = (n: number) => Date.parse('2026-12-17T09:00:00Z') + n * 86_400_000;
    expect(await togliProveVecchie(b.env, giorni(13))).toBe(0);
    expect(await togliProveVecchie(b.env, giorni(15))).toBe(1);
    expect([conta('spazi'), conta('persone')]).toEqual([1, 1]);
  });
});
