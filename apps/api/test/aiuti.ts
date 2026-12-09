/* Ambiente di prova condiviso: D1 vero in memoria, posta intercettata, utenti che entrano. */
import { vi } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { Io, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { app } from '../src/index';
import type { Env } from '../src/env';
import { d1Locale } from './d1-locale';

export const ORIGINE = 'http://localhost';

/** R2 in memoria: quanto basta per put/get/delete/list. */
export function r2Locale() {
  const oggetti = new Map<string, { byte: Uint8Array; tipo?: string; meta?: Record<string, string> }>();
  const r2 = {
    put: async (k: string, v: ArrayBuffer, o?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> }) => {
      oggetti.set(k, { byte: new Uint8Array(v.slice(0)), ...(o?.httpMetadata?.contentType ? { tipo: o.httpMetadata.contentType } : {}), ...(o?.customMetadata ? { meta: o.customMetadata } : {}) });
      return { key: k };
    },
    get: async (k: string) => {
      const o = oggetti.get(k);
      return o ? { body: new Blob([o.byte]).stream(), size: o.byte.byteLength, httpMetadata: { contentType: o.tipo } } : null;
    },
    delete: async (k: string | string[]) => { for (const x of Array.isArray(k) ? k : [k]) oggetti.delete(x); },
    list: async () => ({ objects: [...oggetti.keys()].map((key) => ({ key })) }),
  } as unknown as R2Bucket;
  return { r2, oggetti };
}

export interface Banco {
  env: Env;
  sqlite: DatabaseSync;
  file: Map<string, { byte: Uint8Array; tipo?: string; meta?: Record<string, string> }>;
  posta: { a: string; oggetto: string; testo: string }[];
}

export function nuovoBanco(): Banco {
  const db = d1Locale();
  const r2 = r2Locale();
  const posta: Banco['posta'] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!String(url).startsWith('https://api.resend.com/')) throw new Error('rete non prevista nei test: ' + url);
    const b = JSON.parse(String(init.body));
    posta.push({ a: b.to[0], oggetto: b.subject, testo: b.text });
    return new Response('{"id":"x"}', { status: 200 });
  });
  return {
    sqlite: db.sqlite,
    file: r2.oggetti,
    posta,
    env: {
      DB: db.d1,
      FILES: r2.r2,
      ASSETS: { fetch: async () => new Response('app') } as unknown as Fetcher,
      AMBIENTE: 'dev',
      AUTH_SEGRETO: 'segreto-solo-per-i-test',
      RESEND_API_KEY: 're_prova',
    },
  };
}

export interface Utente { io: Io; cookie: string }

export function client(b: Banco, cookie?: string) {
  const chiama = (metodo: string, percorso: string, corpo?: unknown) => {
    const binario = corpo instanceof Uint8Array;
    const headers: Record<string, string> = { 'Content-Type': binario ? 'application/octet-stream' : 'application/json', Origin: ORIGINE, 'CF-Connecting-IP': '203.0.113.9' };
    if (cookie) headers.Cookie = cookie;
    const body = corpo === undefined ? undefined : binario ? (corpo as Uint8Array) : JSON.stringify(corpo);
    return app.request(percorso, { method: metodo, headers, body }, b.env);
  };
  return {
    get: (p: string) => chiama('GET', p),
    post: (p: string, corpo?: unknown) => chiama('POST', p, corpo ?? {}),
    del: (p: string) => chiama('DELETE', p),
    patch: (p: string, corpo: unknown) => chiama('PATCH', p, corpo),
    carica: (p: string, byte: Uint8Array) => chiama('POST', p, byte),
  };
}

/** Fa entrare un utente con il codice via email. */
export async function entra(b: Banco, email: string): Promise<Utente> {
  const c = client(b);
  await c.post('/api/auth/codice', { email });
  const codice = /(\d{6})/.exec(b.posta.at(-1)!.testo)![1]!;
  const res = await c.post('/api/auth/verifica', { email, codice });
  if (res.status !== 200) throw new Error('accesso fallito ' + res.status);
  return { io: Io.parse(await res.json()), cookie: (res.headers.get('Set-Cookie') ?? '').split(';')[0]! };
}

/** Entra e accetta termini e informativa. */
export async function entraConConsensi(b: Banco, email: string): Promise<Utente> {
  const u = await entra(b, email);
  const c = client(b, u.cookie);
  for (const tipo of ['termini', 'privacy'] as const) {
    const r = await c.post('/api/consensi', { tipo, versione_documento: VERSIONI_DOCUMENTI[tipo] });
    if (r.status !== 201) throw new Error('consenso fallito ' + r.status);
  }
  return u;
}
