import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Evento, Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T09:00:00Z'));
  b = nuovoBanco();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

type Voce = { quando: string; utente_id: string | null; azione: string; risorsa: string; dettaglio: Record<string, unknown> };

describe('cronologia', () => {
  it('mostra creazioni, modifiche ed eliminazioni della persona, non le letture né le altre persone', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const c = client(b, anna.cookie);
    const spazio = Spazio.parse(await (await c.post('/api/spazi', { nome: 'Casa' })).json());
    const nuova = async (nome: string, nato: string) => Persona.parse(await (await c.post(`/api/spazi/${spazio.id}/persone`, {
      nome, cognome: 'Rossi', nato, senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute })).json());
    const p = await nuova('Carlo', '1950-01-02'), altra = await nuova('Lia', '1952-03-04');
    const ev = Evento.parse(await (await c.post(`/api/persone/${p.id}/eventi`, { data: '2026-09-03', tipo: 'visita', tit: 'Visita' })).json());
    const passa = () => vi.setSystemTime(new Date(Date.now() + 1000));
    passa(); await c.patch(`/api/eventi/${ev.id}`, { ora: '10:00' });
    await c.get(`/api/persone/${p.id}/eventi`);
    await c.post(`/api/persone/${altra.id}/eventi`, { data: '2026-09-04', tipo: 'esame', tit: 'Prelievo' });
    passa(); await c.del(`/api/eventi/${ev.id}`);
    const r = await c.get(`/api/persone/${p.id}/cronologia`);
    expect(r.status).toBe(200);
    const voci = (await r.json()) as Voce[];
    const suEvento = voci.filter((v) => v.risorsa === `eventi/${ev.id}`).map((v) => v.azione);
    expect(suEvento).toEqual(['eliminazione', 'modifica', 'creazione']);
    expect(voci.every((v) => v.azione !== 'lettura')).toBe(true);
    expect(voci.every((v) => v.utente_id === anna.io.id || v.utente_id === null)).toBe(true);
    expect(voci.some((v) => v.risorsa.includes('Prelievo'))).toBe(false);
    // la consultazione stessa resta nel registro come lettura
    const altroUtente = await entraConConsensi(b, 'bruno@esempio.it');
    expect((await client(b, altroUtente.cookie).get(`/api/persone/${p.id}/cronologia`)).status).not.toBe(200);
  });
});
