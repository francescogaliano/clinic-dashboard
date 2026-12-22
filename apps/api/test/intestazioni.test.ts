/* Intestazioni di sicurezza delle pagine dell'app (QD-T02, lacuna S1). */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CSP, conIntestazioni, INTESTAZIONI_PAGINA } from '../src/intestazioni';

describe('intestazioni delle pagine', () => {
  it('ogni pagina ha CSP, HSTS, nosniff, niente incorniciamento', () => {
    const r = conIntestazioni(new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }));
    expect(r.headers.get('content-security-policy')).toBe(CSP);
    expect(r.headers.get('strict-transport-security')).toMatch(/max-age=\d{8}/);
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('x-frame-options')).toBe('DENY');
    expect(r.headers.get('content-type')).toBe('text/html');
  });
  it('la CSP non apre a siti esterni per script, stili, caratteri e cornici', () => {
    for (const d of ['script-src', 'style-src', 'font-src', 'frame-ancestors', 'object-src']) {
      const v = CSP.split('; ').find((x) => x.startsWith(d))!;
      expect(v, d).not.toMatch(/https?:|\*/);
    }
    expect(CSP).not.toMatch(/'unsafe-eval'/);
  });
  it('i file serviti senza passare dal Worker hanno le stesse intestazioni (_headers)', () => {
    const t = readFileSync(new URL('../../web/public/_headers', import.meta.url), 'utf8').split('/*\n')[1]!;
    const h = Object.fromEntries(t.trim().split('\n').map((r) => { const i = r.indexOf(':'); return [r.slice(0, i).trim(), r.slice(i + 1).trim()]; }));
    expect(h).toEqual(INTESTAZIONI_PAGINA);
  });
});
