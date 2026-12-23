/* La demo prima di registrarsi: la stessa API, nel browser di chi guarda (demo-locale.ts). Qui gira su SQLite di Node; la prova
   in un browser vero, che conta le richieste in uscita, è scripts/prova-demo.py. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../src/index';
import { ospitePuo, preparaDemo, rispondiDemo } from '../src/demo-locale';
import { d1Locale } from './d1-locale';

let db: D1Database, g: string;
const rete = vi.fn(async () => { throw new Error('la demo non usa la rete'); });
const chiedi = (m: string, via: string, corpo?: unknown) => rispondiDemo(db, g, new Request('https://app.quadroclinico.it' + via, { method: m, headers: { 'Content-Type': 'application/json' }, ...(corpo ? { body: JSON.stringify(corpo) } : {}) }));
beforeEach(async () => { rete.mockClear(); vi.stubGlobal('fetch', rete); db = d1Locale().d1; g = await preparaDemo(db); });
const ada = async () => ((await (await chiedi('GET', '/api/persone')).json()) as { id: string; nome: string }[])[0]!;

describe('la demo nel browser', () => {
  it('si apre piena, si scrive e si rilegge, senza mai usare la rete', async () => {
    const p = await ada(); expect(p.nome).toBe('Ada');
    const r = await chiedi('POST', `/api/persone/${p.id}/eventi`, { data: '2026-12-20', tipo: 'visita', tit: 'Visita di prova', aree: ['cardio'] });
    expect(r.status).toBe(201);
    const { id } = await r.json() as { id: string };
    expect(await (await chiedi('GET', `/api/eventi/${id}`)).json()).toMatchObject({ tit: 'Visita di prova' });
    expect(rete).not.toHaveBeenCalled();
  });
  it('ciò che ha bisogno del server è chiuso, e invita a registrarsi', async () => {
    const p = await ada();
    for (const [m, via] of [['POST', '/api/persone'], ['POST', '/api/inviti'], ['POST', '/api/famiglie'], ['POST', '/api/auth/codice'], ['POST', '/api/consensi'], ['POST', `/api/persone/${p.id}/documenti`],
      ['POST', `/api/persone/${p.id}/consenso/codice`], ['POST', `/api/persone/${p.id}/lettura-ai`], ['GET', `/api/persone/${p.id}/esporta`]] as const) {
      const r = await chiedi(m, via, m === 'POST' ? {} : undefined);
      expect(r.status, via).toBe(403); expect(await r.json(), via).toMatchObject({ demo: true });
    }
    const aperte = [...new Set(app.routes.filter((r) => !['GET', 'ALL'].includes(r.method) && !r.path.includes('*')).map((r) => r.path))].filter((r) => ospitePuo('POST', r.replace(/:\w+/g, 'x')));
    for (const r of aperte) expect(r).not.toMatch(/allegati|accessi|delega|famigli|parentela|rappresentant|invit|consens|lettura-ai|importa|assistenz|segnalaz|pannello\/|amministr|passkey|cancella|sviluppo|richieste-gestione/);
    expect(aperte.length).toBeGreaterThan(40);
    expect(rete).not.toHaveBeenCalled();
  });
  it('sul server non esiste nessuna demo, solo il conteggio', () => { expect(app.routes.filter((r) => /demo/.test(r.path) && r.method !== 'ALL').map((r) => `${r.method} ${r.path}`).filter((x, i, t) => t.indexOf(x) === i)).toEqual(['POST /api/conta-demo']); });
});
