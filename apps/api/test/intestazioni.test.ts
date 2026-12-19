/* Intestazioni di sicurezza delle pagine dell'app (QD-T02, lacuna S1). */
import { describe, expect, it } from 'vitest';
import { CSP, conIntestazioni } from '../src/intestazioni';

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
});
