import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { b = nuovoBanco(); });
afterEach(() => vi.unstubAllGlobals());

const JPEG = 'data:image/jpeg;base64,' + btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4));

describe('note di sviluppo (0033)', () => {
  it('si scrivono con il contesto e l\'immagine, si leggono per pannello, si rilegge cio\' che e\' salvato', async () => {
    const u = await entraConConsensi(b, 'dev@esempio.it');
    const c = client(b, u.cookie);
    const r = await c.post('/api/sviluppo/note', { dove: 'oggi', testo: '  Le dosi in ritardo in cima  ', contesto: { vista: 'oggi', largo: 390 }, immagine: JPEG });
    expect(r.status).toBe(201);
    const n = (await r.json()) as { id: string; testo: string; stato: string; immagine: boolean; contesto: { largo: number } };
    expect(n).toMatchObject({ testo: 'Le dosi in ritardo in cima', stato: 'aperta', immagine: true, contesto: { largo: 390 } });
    await c.post('/api/sviluppo/note', { dove: 'pannello:farmaco', testo: 'altro' });
    const l = (await (await c.get('/api/sviluppo/note?dove=oggi')).json()) as unknown[];
    expect(l).toHaveLength(1);
    const im = await c.get(`/api/sviluppo/note/${n.id}/immagine`);
    expect(im.status).toBe(200);
    expect(im.headers.get('content-type')).toBe('image/jpeg');
    expect((await c.post('/api/sviluppo/note', { dove: 'oggi', testo: '   ' })).status).toBe(400);
    expect((await c.post('/api/sviluppo/note', { dove: 'oggi', testo: 'x', immagine: 'data:image/jpeg;base64,' + btoa('<svg>') })).status).toBe(400);
  });

  it('in produzione non esistono', async () => {
    const u = await entraConConsensi(b, 'dev@esempio.it');
    (b.env as { AMBIENTE: string }).AMBIENTE = 'prod';
    const c = client(b, u.cookie);
    expect((await c.get('/api/sviluppo/note')).status).toBe(404);
    expect((await c.post('/api/sviluppo/note', { dove: 'oggi', testo: 'x' })).status).toBe(404);
  });
});
