/*
 * Il nome facoltativo di un percorso (0016).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Evento, InvitoCreato, NomePercorso, Persona, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T09:00:00Z')); b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); });

async function prepara(email: string, nato: string) {
  const c = client(b, (await entraConConsensi(b, email)).cookie);
  const p = Persona.parse(await (await c.post('/api/persone', {
    nome: 'Giulio', cognome: 'Bianchi', nato, senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute,
  })).json());
  const radice = Evento.parse(await (await c.post(`/api/persone/${p.id}/eventi`, { tipo: 'visita', tit: 'Visita ortopedica', data: '2026-12-02' })).json());
  return { c, p, radice, P: `/api/persone/${p.id}/percorsi` };
}

describe('nome di un percorso', () => {
  it('si da\', si cambia, si toglie; si legge con il resto', async () => {
    const { c, radice, P } = await prepara('anna@esempio.it', '1940-01-01');
    expect(await (await c.get(P)).json()).toEqual([]);
    expect(await (await c.put(`${P}/${radice.id}`, { nome: '  Spalla destra ' })).json()).toEqual({ radice_id: radice.id, nome: 'Spalla destra' });
    expect(await (await c.put(`${P}/${radice.id}`, { nome: 'Spalla' })).json()).toEqual({ radice_id: radice.id, nome: 'Spalla' });
    expect(NomePercorso.array().parse(await (await c.get(P)).json())).toEqual([{ radice_id: radice.id, nome: 'Spalla' }]);
    expect(await (await c.put(`${P}/${radice.id}`, { nome: '' })).json()).toEqual({ radice_id: radice.id, nome: '' });
    expect(await (await c.get(P)).json()).toEqual([]);
    expect((await c.put(`${P}/${radice.id}`, { nome: 'x'.repeat(81) })).status).toBe(400);
  });

  it('solo su eventi della stessa persona; chi guarda soltanto non lo cambia', async () => {
    const a = await prepara('anna@esempio.it', '1940-01-01');
    const l = await prepara('luca@esempio.it', '1941-01-01');
    expect((await a.c.put(`${a.P}/${l.radice.id}`, { nome: 'Rubato' })).status).toBe(404);
    expect((await l.c.put(`${a.P}/${a.radice.id}`, { nome: 'Rubato' })).status).toBe(404);
    const { link } = InvitoCreato.parse(await (await a.c.post(`/api/spazi/${a.p.spazio_id}/inviti`, { email: 'sara@esempio.it', ruolo: 'lettore' })).json());
    const sara = client(b, (await entraConConsensi(b, 'sara@esempio.it')).cookie);
    await sara.post('/api/inviti/accetta', { token: link.split('#')[1] });
    expect((await sara.put(`${a.P}/${a.radice.id}`, { nome: 'Mio' })).status).toBe(403);
    expect((await sara.get(a.P)).status).toBe(200);
  });

  it('se si elimina la radice, il nome se ne va con lei', async () => {
    const { c, radice, P } = await prepara('anna@esempio.it', '1940-01-01');
    await c.put(`${P}/${radice.id}`, { nome: 'Spalla' });
    expect((await c.del(`/api/eventi/${radice.id}`)).status).toBe(200);
    expect(await (await c.get(P)).json()).toEqual([]);
  });
});
