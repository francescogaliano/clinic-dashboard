/* Ambiente di prova condiviso: D1 vero in memoria, posta intercettata, utenti che entrano. */
import { vi } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { Io, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { app } from '../src/index';
import type { Env } from '../src/env';
import { d1Locale } from './d1-locale';

export const ORIGINE = 'http://localhost';

/** R2 in memoria: quanto basta per put/get/delete/list. */
export { r2Locale } from './r2-locale';
import { r2Locale } from './r2-locale';

export interface Banco {
  env: Env;
  sqlite: DatabaseSync;
  file: Map<string, { byte: Uint8Array; tipo?: string; meta?: Record<string, string> }>;
  posta: { a: string; oggetto: string; testo: string; da?: string; rispondiA?: string }[];
}

export function nuovoBanco(): Banco {
  const db = d1Locale();
  const r2 = r2Locale();
  const posta: Banco['posta'] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!String(url).startsWith('https://api.resend.com/')) throw new Error('rete non prevista nei test: ' + url);
    const b = JSON.parse(String(init.body));
    posta.push({ a: b.to[0], oggetto: b.subject, testo: b.text, da: b.from, rispondiA: b.reply_to });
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
      /* nei test si entra liberamente; la regola «solo su invito» ha le sue prove (accesso-invito.test.ts) */
      REGISTRAZIONE: 'libera',
      AMMINISTRATORI: 'admin@esempio.it',
    },
  };
}

export interface Utente { io: Io; cookie: string }

export function client(b: Banco, cookie?: string) {
  const chiama = (metodo: string, percorso0: string, corpo?: unknown) => {
    const binario = corpo instanceof Uint8Array;
    const headers: Record<string, string> = { 'Content-Type': binario ? 'application/octet-stream' : 'application/json', Origin: ORIGINE, 'CF-Connecting-IP': '203.0.113.9' };
    /* nei test i caricamenti si scrivono con la descrizione nell'indirizzo, per comodità: qui passa nell'intestazione, come fa l'app */
    let percorso = percorso0;
    if (binario && percorso0.includes('?')) {
      const [via, qs] = percorso0.split('?') as [string, string];
      headers['X-Descrizione'] = encodeURIComponent(JSON.stringify(Object.fromEntries(new URLSearchParams(qs))));
      percorso = via;
    }
    if (cookie) headers.Cookie = cookie;
    const body = corpo === undefined ? undefined : binario ? (corpo as Uint8Array) : JSON.stringify(corpo);
    return app.request(percorso, { method: metodo, headers, body }, b.env);
  };
  /* 0035: una persona nuova nasce in bozza (manca il consenso della persona). Nei test che non riguardano il
     consenso la si attiva subito, come se l'avesse dato; con `bozza: true` resta in bozza (test del consenso). */
  const crea = async (p: string, corpo: unknown) => {
    const r = await chiama('POST', p, corpo);
    if (r.status === 201 && /^\/api\/(spazi\/[^/]+\/)?persone$/.test(p) && !(corpo as { bozza?: boolean } | undefined)?.bozza) {
      const id = ((await r.clone().json()) as { id: string }).id;
      await b.env.DB.prepare("UPDATE persone SET stato = 'attiva' WHERE id = ?").bind(id).run();
    }
    return r;
  };
  return {
    get: (p: string) => chiama('GET', p),
    post: (p: string, corpo?: unknown) => crea(p, corpo ?? {}),
    del: (p: string, corpo?: unknown) => chiama('DELETE', p, corpo),
    patch: (p: string, corpo: unknown) => chiama('PATCH', p, corpo),
    put: (p: string, corpo: unknown) => chiama('PUT', p, corpo),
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
  if ((await c.post('/api/auth/maggiorenne', {})).status !== 200) throw new Error('maggiorenne fallito');
  return u;
}

/** Il lavoro programmato fra `giorni` giorni (richieste da eseguire, cestino scaduto). */
export async function dopoGiorni(b: Banco, giorni: number) {
  const { lavoriProgrammati } = await import('../src/decisioni');
  return lavoriProgrammati(b.env, Date.now() + giorni * 86_400_000, 50);
}

/** Il codice per confermare chi sei (azioni che distruggono), per chi non ha una passkey. */
export async function codiceConferma(b: Banco, c: ReturnType<typeof client>): Promise<{ codice: string }> {
  const r = await c.post('/api/auth/conferma/opzioni', { perche: 'elimina' });
  if (r.status !== 200) throw new Error('codice di conferma: ' + r.status);
  return { codice: /(\d{6})/.exec(b.posta.at(-1)!.testo)![1]! };
}
