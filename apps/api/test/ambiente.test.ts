/* Dev e staging: nome e icona dell'ambiente; produzione: i file passano cosi' come sono. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { app } from '../src/index';
import { PERCORSI_AMBIENTE } from '../src/ambiente';
import type { Env } from '../src/env';

const MANIFEST = readFileSync(new URL('../../web/public/manifest.webmanifest', import.meta.url), 'utf8');
const HTML = '<!doctype html><html><head><title>Quadro</title></head><body></body></html>';
const chiesti: string[] = [];
const assets = {
  fetch: async (r: Request) => {
    const p = new URL(r.url).pathname; chiesti.push(p);
    if (p === '/manifest.webmanifest') return new Response(MANIFEST, { headers: { 'content-type': 'application/manifest+json' } });
    if (p === '/' || p === '/index.html') return new Response(HTML, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-length': String(HTML.length) } });
    return new Response(`file ${p}`, { headers: { 'content-type': 'image/png' } });
  },
} as unknown as Fetcher;
const env = (AMBIENTE: Env['AMBIENTE']) => ({ DB: {} as D1Database, FILES: {} as R2Bucket, ASSETS: assets, AMBIENTE }) as Env;

describe('file dell\'ambiente', () => {
  it('in dev: nome, icone col nastro (non «maskable»), titolo della pagina', async () => {
    const m = await (await app.request('/manifest.webmanifest', {}, env('dev'))).json() as { name: string; short_name: string; icons: { purpose: string }[] };
    expect(m).toMatchObject({ name: 'Quadro DEV', short_name: 'Quadro DEV' });
    expect(m.icons.every((i) => i.purpose === 'any')).toBe(true);
    expect(await (await app.request('/apple-touch-icon.png', {}, env('dev'))).text()).toBe('file /ambiente/dev/apple-touch-icon.png');
    const h = await (await app.request('/', {}, env('dev'))).text();
    expect(h).toContain('<title>Quadro DEV</title>');
    expect(h).toContain('apple-mobile-web-app-title" content="Quadro DEV"');
  });

  it('in staging: «Quadro STAGING» e le sue icone', async () => {
    expect(((await (await app.request('/manifest.webmanifest', {}, env('staging'))).json()) as { name: string }).name).toBe('Quadro STAGING');
    expect(await (await app.request('/icona-512.png', {}, env('staging'))).text()).toBe('file /ambiente/staging/icona-512.png');
  });

  it('in produzione non cambia niente', async () => {
    expect(await (await app.request('/manifest.webmanifest', {}, env('prod'))).text()).toBe(MANIFEST);
    expect(await (await app.request('/icona-192.png', {}, env('prod'))).text()).toBe('file /icona-192.png');
    expect(await (await app.request('/', {}, env('prod'))).text()).toBe(HTML);
  });
});

it('il Worker vede questi file prima degli asset (run_worker_first in wrangler.jsonc)', () => {
  const w = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const riga = /"run_worker_first":\s*(\[[^\]]*\])/.exec(w)![1]!;
  const percorsi = JSON.parse(riga) as string[];
  for (const p of PERCORSI_AMBIENTE) expect(percorsi).toContain(p);
});
