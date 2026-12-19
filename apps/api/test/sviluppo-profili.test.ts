/* Attrezzi per provare fuori da produzione (20/12/2026): profili inventati per fenotipo e «ricomincia come utente nuovo». */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { b = nuovoBanco(); });
afterEach(() => vi.unstubAllGlobals());

type Creati = { spazio_id: string; persone: { id: string; nome: string; voci: string[] }[] };

describe('profili inventati per fenotipo', () => {
  it('una famiglia nuova, una scheda attiva per fenotipo, con le voci di «Chi segui» già scelte', async () => {
    const u = await entraConConsensi(b, 'prove@esempio.it');
    const c = client(b, u.cookie);
    const r = await c.post('/api/sviluppo/profili', { fenotipi: ['anziano', 'oncologico', 'cicli', 'bambino', 'disabilita', 'cronico'] });
    expect(r.status, await r.clone().text()).toBe(201);
    const x = (await r.json()) as Creati;
    expect(x.persone.map((p) => p.nome)).toEqual(['Ada', 'Marta', 'Leo', 'Tommaso', 'Paolo']);
    expect(x.persone.find((p) => p.nome === 'Marta')!.voci).toEqual(['oncologico', 'cicli']);
    for (const p of x.persone) {
      expect((await c.get(`/api/persone/${p.id}`)).status).toBe(200);
      const s = (await (await c.get(`/api/persone/${p.id}/segue`)).json()) as { chiesto: boolean; voci: { fenotipo: string }[] };
      expect(s.chiesto).toBe(true);
      expect(s.voci.map((v) => v.fenotipo).sort()).toEqual([...p.voci].sort());
    }
    const stato = b.sqlite.prepare('SELECT DISTINCT p.stato, k.prova FROM persone p JOIN consensi k ON k.id = p.consenso_id').all();
    expect(stato).toEqual([{ stato: 'attiva', prova: 'dimostrativo' }]);
    expect(b.sqlite.prepare('SELECT prova FROM spazi WHERE id = ?').get(x.spazio_id)).toEqual({ prova: 0 });
  });

  it('con chiedi_segue la domanda «Chi segui?» resta da fare', async () => {
    const u = await entraConConsensi(b, 'prove@esempio.it');
    const c = client(b, u.cookie);
    const x = (await (await c.post('/api/sviluppo/profili', { fenotipi: ['cronico'], chiedi_segue: true })).json()) as Creati;
    const s = (await (await c.get(`/api/persone/${x.persone[0]!.id}/segue`)).json()) as { chiesto: boolean; voci: unknown[] };
    expect([s.chiesto, s.voci.length]).toEqual([false, 0]);
  });

  it('in produzione non esiste', async () => {
    const u = await entraConConsensi(b, 'prove@esempio.it');
    b.env.AMBIENTE = 'prod';
    const c = client(b, u.cookie);
    expect((await c.post('/api/sviluppo/profili', { fenotipi: ['anziano'] })).status).toBe(404);
    expect((await c.post('/api/sviluppo/ricomincia', {})).status).toBe(404);
    expect((await c.post(`/api/persone/x/consenso/dimostrativo`, {})).status).toBe(404);
  });
});

describe('ricomincia come utente nuovo', () => {
  it('cancella subito l’account; con la stessa email si rientra da capo', async () => {
    const u = await entraConConsensi(b, 'prove+1@esempio.it');
    const c = client(b, u.cookie);
    await c.post('/api/sviluppo/profili', { fenotipi: ['bambino'] });
    expect((await c.post('/api/sviluppo/ricomincia', {})).status).toBe(200);
    expect((await c.get('/api/auth/io')).status).toBe(401);
    expect(b.sqlite.prepare('SELECT count(*) AS n FROM persone').get()).toEqual({ n: 0 });
    const di = await entraConConsensi(b, 'prove+1@esempio.it');
    expect(di.io.id).not.toBe(u.io.id);
  });

  it('l’account di chi amministra non si cancella da qui', async () => {
    const u = await entraConConsensi(b, 'admin@esempio.it');
    expect((await client(b, u.cookie).post('/api/sviluppo/ricomincia', {})).status).toBe(409);
  });
});
