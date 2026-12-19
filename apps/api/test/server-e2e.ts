/*
 * Server per le prove end-to-end nel browser: la stessa app Hono, con un D1
 * vero in memoria (SQLite + migrazioni) e la posta intercettata.
 * GET /__posta restituisce le email "inviate", per leggere codici e link.
 * Solo per prove locali: non viene mai pubblicato.
 */
import { createServer } from 'node:http';
import { app } from '../src/index';
import type { Env } from '../src/env';
import { d1Locale } from './d1-locale';
import { r2Locale } from './r2-locale';

const posta: { a: string; oggetto: string; testo: string }[] = [];
const fetchVero = globalThis.fetch;
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  if (String(url).startsWith('https://api.resend.com/')) {
    const b = JSON.parse(String(init?.body));
    posta.push({ a: b.to[0], oggetto: b.subject, testo: b.text });
    return new Response('{"id":"x"}', { status: 200 });
  }
  return fetchVero(url, init);
}) as typeof fetch;

const env: Env = {
  DB: d1Locale(process.env.MIGRAZIONI).d1,
  FILES: r2Locale().r2,
  ASSETS: { fetch: async () => new Response('servito da vite', { status: 404 }) } as unknown as Fetcher,
  AMBIENTE: 'dev',
  AUTH_SEGRETO: 'segreto-e2e',
  RESEND_API_KEY: 're_e2e',
  REGISTRAZIONE: (process.env.REGISTRAZIONE as 'invito' | 'libera' | undefined) ?? 'libera',
  AMMINISTRATORI: process.env.AMMINISTRATORI ?? '',
  CHIAVE_EMERGENZA_PANNELLO: process.env.CHIAVE_EMERGENZA_PANNELLO,
};

const porta = Number(process.env.PORTA ?? 8787);
createServer(async (req, res) => {
  if (req.url === '/__posta') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(posta));
    return;
  }
  const corpo = await new Promise<Buffer>((ok) => {
    const parti: Buffer[] = [];
    req.on('data', (p: Buffer) => parti.push(p)).on('end', () => ok(Buffer.concat(parti)));
  });
  // dietro il proxy di vite l'host cambia: si usa l'indirizzo pubblico, come su Cloudflare
  const host = process.env.HOST_PUBBLICO ?? req.headers.host ?? `localhost:${porta}`;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
  const r = await app.fetch(
    new Request(`http://${host}${req.url}`, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method ?? 'GET') ? null : corpo }),
    env,
  );
  res.statusCode = r.status;
  r.headers.forEach((v, k) => { if (k !== 'set-cookie') res.setHeader(k, v); });
  const cookie = r.headers.getSetCookie();
  if (cookie.length) res.setHeader('Set-Cookie', cookie);
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(porta, () => console.log('server e2e su', porta));
