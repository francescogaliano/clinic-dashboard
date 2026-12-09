import { describe, expect, it } from 'vitest';
import { Salute } from '@quadro/shared';
import { app } from '../src/index';
import type { Env } from '../src/env';

/* Finti DB e storage: bastano per provare il comportamento dell'endpoint. */
function ambiente(opz: { dbRotto?: boolean; fileRotti?: boolean; migrazioni?: number } = {}): Env {
  const db = {
    prepare: (sql: string) => ({
      first: async () => {
        if (opz.dbRotto) throw new Error('db giu');
        if (sql.includes('d1_migrations')) return { n: opz.migrazioni ?? 2 };
        return { 1: 1 };
      },
    }),
  } as unknown as D1Database;
  const files = {
    list: async () => {
      if (opz.fileRotti) throw new Error('r2 giu');
      return { objects: [] };
    },
  } as unknown as R2Bucket;
  const assets = { fetch: async () => new Response('app') } as unknown as Fetcher;
  return { DB: db, FILES: files, ASSETS: assets, AMBIENTE: 'dev', VERSIONE: 'abc123' };
}

describe('GET /api/salute', () => {
  it('risponde 200 con DB e file raggiungibili, nel formato del contratto', async () => {
    const res = await app.request('/api/salute', {}, ambiente());
    expect(res.status).toBe(200);
    const corpo = Salute.parse(await res.json());
    expect(corpo).toEqual({
      ok: true,
      ambiente: 'dev',
      versione: 'abc123',
      db: { ok: true, migrazioni: 2 },
      file: { ok: true },
    });
  });

  it('risponde 503 se il database non risponde', async () => {
    const res = await app.request('/api/salute', {}, ambiente({ dbRotto: true }));
    expect(res.status).toBe(503);
    const corpo = Salute.parse(await res.json());
    expect(corpo.db.ok).toBe(false);
  });

  it('risponde 503 se lo storage non risponde', async () => {
    const res = await app.request('/api/salute', {}, ambiente({ fileRotti: true }));
    expect(res.status).toBe(503);
  });

  it('mette intestazioni di sicurezza e vieta la cache', async () => {
    const res = await app.request('/api/salute', {}, ambiente());
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    expect(res.headers.get('Strict-Transport-Security')).toContain('max-age=');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });
});

describe('instradamento', () => {
  it('un /api sconosciuto da 404 JSON, non la pagina dell\'app', async () => {
    const res = await app.request('/api/inesistente', {}, ambiente());
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ errore: 'non trovato' });
  });

  it('tutto il resto lo servono gli asset dell\'app', async () => {
    const res = await app.request('/agenda', {}, ambiente());
    expect(await res.text()).toBe('app');
  });
});
