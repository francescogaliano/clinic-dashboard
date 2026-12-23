/* Quante demo si aprono (0066): solo totali, senza sapere di chi. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../src/index';
import { MAX_ETICHETTE } from '../src/conta-demo';
import { apriPannello, client, entraConConsensi, nuovoBanco, ORIGINE, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-23T22:59:00Z')); b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const conta = async (corpo: unknown, origine = ORIGINE) => (await app.request('/api/conta-demo', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origine, 'CF-Connecting-IP': '203.0.113.77' }, body: JSON.stringify(corpo) }, b.env)).status;
const righe = () => b.sqlite.prepare('SELECT giorno, da, passo, n FROM demo_conteggi ORDER BY giorno, da, passo').all().map((r) => ({ ...r }));

describe('i conteggi della demo', () => {
  it('si sommano per giorno di Roma, etichetta e passo', async () => {
    for (let i = 0; i < 3; i++) expect(await conta({ passo: 'aperta', da: 'instagram' })).toBe(204);
    await conta({ passo: 'account', da: 'instagram' });
    vi.setSystemTime(new Date('2026-12-23T23:01:00Z')); await conta({ passo: 'aperta', da: 'link' });
    expect(righe()).toEqual([{ giorno: '2026-12-23', da: 'instagram', passo: 'account', n: 1 }, { giorno: '2026-12-23', da: 'instagram', passo: 'aperta', n: 3 }, { giorno: '2026-12-24', da: 'link', passo: 'aperta', n: 1 }]);
  });
  it('non entra nient’altro, e non resta traccia di chi', async () => {
    for (const x of [{ passo: 'aperta', da: 'Mario Rossi' }, { passo: 'aperta', da: 'x'.repeat(25) }, { passo: 'altro', da: 'link' }, { passo: 'aperta', da: 'link', email: 'a@b.it' }, {}]) expect(await conta(x)).toBe(400);
    expect(await conta({ passo: 'aperta', da: 'link' }, 'https://altro.example')).toBe(403);
    expect(righe()).toEqual([]);
    await conta({ passo: 'aperta', da: 'link' });
    expect((b.sqlite.prepare('SELECT COUNT(*) AS n FROM registro_accessi').get() as { n: number }).n).toBe(0);
  });
  it('troppe etichette in un giorno finiscono in «altro»', async () => {
    for (let i = 0; i < MAX_ETICHETTE + 5; i++) await conta({ passo: 'aperta', da: `e${i}` });
    await conta({ passo: 'aperta', da: 'e0' });
    const r = righe() as { da: string; n: number }[];
    expect(r.length).toBe(MAX_ETICHETTE + 1); expect(r.find((x) => x.da === 'altro')!.n).toBe(5); expect(r.find((x) => x.da === 'e0')!.n).toBe(2);
  });
  it('il pannello li mostra', async () => {
    await conta({ passo: 'aperta', da: 'instagram' }); await conta({ passo: 'aperta', da: 'link' }); await conta({ passo: 'registrati', da: 'instagram' });
    const c = client(b, (await entraConConsensi(b, 'admin@esempio.it')).cookie); await apriPannello(b, c);
    const p = await (await c.get('/api/pannello/panoramica')).json() as { demo: unknown };
    expect(p.demo).toEqual({ sette: { aperta: 2, registrati: 1, account: 0 }, trenta: { aperta: 2, registrati: 1, account: 0 },
      giorni: [{ giorno: '2026-12-23', aperta: 2, registrati: 1, account: 0 }], da: [{ da: 'instagram', aperta: 1, registrati: 1, account: 0 }, { da: 'link', aperta: 1, registrati: 0, account: 0 }] });
  });
});
