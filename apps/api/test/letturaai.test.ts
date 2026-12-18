/*
 * Lettura con l'AI dalla Prova lettura (doc 26, tappa 4): solo amministratori, solo col permesso della persona,
 * testo pseudonimizzato, ogni chiamata in chiamate_ai. Bedrock è finto: nessuna chiamata vera (regola 1: dati inventati).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
let inviati: string[] = [];
beforeEach(() => {
  b = nuovoBanco();
  b.env.BEDROCK_API_KEY = 'chiave-finta';
  inviati = [];
  const vero = globalThis.fetch;
  vi.stubGlobal('fetch', async (url: string, o?: RequestInit) => {
    if (!String(url).includes('amazonaws.com')) return vero(url, o);
    if (String(url).endsWith('/data-retention')) return new Response(JSON.stringify({ mode: 'none' }));
    inviati.push(String(o?.body ?? ''));
    return new Response(JSON.stringify({ output: { message: { content: [{ toolUse: { input: { tipo_doc: 'referto', tipo_evento: 'esame', data: '2026-11-15',
      valori: [{ stampa: 'Emoglobina', valore: 12.7, um: 'g/dL', min: 13.5, max: 17.5 }], diagnosi: [], farmaci: [], controlli: [] } } }] } }, usage: { inputTokens: 900, outputTokens: 200 } }));
  });
});
afterEach(() => vi.unstubAllGlobals());

async function prepara(email: string) {
  const u = await entraConConsensi(b, email);
  const c = client(b, u.cookie);
  const s = Spazio.parse(await (await c.post('/api/spazi', { nome: 'Famiglia' })).json());
  const p = Persona.parse(await (await c.post(`/api/spazi/${s.id}/persone`, {
    nome: 'Giulio', cognome: 'Bianchi', nato: '1950-02-01', senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute,
  })).json());
  return { c, p };
}
const referto = 'Nome Cognome: GIULIO BIANCHI  Data di nascita: 01/02/1950  CF BNCGLI50B01H501X\nEmoglobina 12,7 g/dL 13,5 - 17,5';
const chiamate = () => b.sqlite.prepare('SELECT * FROM chiamate_ai').all() as { esito: string; pseudonimizzato: number; byte_inviati: number; scopo: string }[];

describe('lettura con AI dalla Prova lettura', () => {
  it('chi non amministra non la vede', async () => {
    const { c, p } = await prepara('anna@esempio.it');
    expect((await c.post(`/api/persone/${p.id}/lettura-ai`, { testo: referto })).status).toBe(404);
    expect(inviati).toHaveLength(0);
  });

  it('senza il permesso della persona non parte niente; col permesso trascrive senza nome, codice fiscale e nascita', async () => {
    const { c, p } = await prepara('admin@esempio.it');
    const senza = await c.post(`/api/persone/${p.id}/lettura-ai`, { testo: referto });
    expect(senza.status).toBe(403);
    expect(await senza.json()).toMatchObject({ serve_consenso: true });
    expect(inviati).toHaveLength(0);

    expect(await (await c.post(`/api/persone/${p.id}/consenso-ai`, {})).json()).toEqual({ consenso: true });
    const r = await c.post(`/api/persone/${p.id}/lettura-ai`, { testo: referto });
    expect(r.status).toBe(200);
    expect((await r.json() as { letto: { valori: unknown[] } }).letto.valori).toHaveLength(1);
    expect(inviati).toHaveLength(1);
    expect(inviati[0]).not.toMatch(/giulio|bianchi|BNCGLI50B01H501X|01\/02\/1950/i);
    expect(inviati[0]).toContain('Emoglobina 12,7');
    expect(chiamate()).toEqual([expect.objectContaining({ esito: 'ok', pseudonimizzato: 1, scopo: 'estrazione_referto' })]);

    /* tolto il permesso, si ferma di nuovo */
    await c.del(`/api/persone/${p.id}/consenso-ai`);
    expect((await c.post(`/api/persone/${p.id}/lettura-ai`, { testo: referto })).status).toBe(403);
    expect(inviati).toHaveLength(1);
  });
});
