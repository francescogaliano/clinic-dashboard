import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { Io } from '@quadro/shared';
import { app } from '../src/index';
import type { Env } from '../src/env';
import { CODICE_MINUTI, INATTIVITA_GIORNI, MAX_CODICI_EMAIL_ORA, MAX_TENTATIVI, SESSIONE_GIORNI } from '../src/accesso';
import { d1Locale } from './d1-locale';

const ORIGINE = 'http://localhost';
const GIORNO = 24 * 60 * 60 * 1000;

let env: Env;
let sqlite: DatabaseSync;
let posta: { a: string; oggetto: string; testo: string }[];
let emailRotta: boolean;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T09:00:00Z'));
  const db = d1Locale();
  sqlite = db.sqlite;
  posta = [];
  emailRotta = false;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!String(url).startsWith('https://api.resend.com/')) throw new Error('rete non prevista nei test: ' + url);
    if (emailRotta) return new Response('{}', { status: 500 });
    const b = JSON.parse(String(init.body));
    posta.push({ a: b.to[0], oggetto: b.subject, testo: b.text });
    return new Response('{"id":"x"}', { status: 200 });
  });
  env = {
    DB: db.d1,
    FILES: {} as R2Bucket,
    ASSETS: { fetch: async () => new Response('app') } as unknown as Fetcher,
    AMBIENTE: 'dev',
    AUTH_SEGRETO: 'segreto-solo-per-i-test',
    REGISTRAZIONE: 'libera',   // la regola «solo su invito» ha le sue prove (accesso-invito.test.ts)
    RESEND_API_KEY: 're_prova',
    MITTENTE_EMAIL: 'Quadro <prova@esempio.it>',
  };
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/* ------------------------------------------------------------- aiutanti */
function chiama(percorso: string, opz: { metodo?: string; corpo?: unknown; cookie?: string; origine?: string | null; ip?: string } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'CF-Connecting-IP': opz.ip ?? '203.0.113.7' };
  if (opz.origine !== null) headers.Origin = opz.origine ?? ORIGINE;
  if (opz.cookie) headers.Cookie = opz.cookie;
  return app.request(percorso, { method: opz.metodo ?? 'POST', headers, body: opz.corpo === undefined ? undefined : JSON.stringify(opz.corpo) }, env);
}
const chiediCodice = (email: string, ip?: string) => chiama('/api/auth/codice', { corpo: { email }, ...(ip ? { ip } : {}) });
const verifica = (email: string, codice: string) => chiama('/api/auth/verifica', { corpo: { email, codice } });
function ultimoCodice(): string {
  const m = /(\d{6})/.exec(posta.at(-1)?.testo ?? '');
  if (!m) throw new Error('nessun codice nella posta');
  return m[1]!;
}
function cookieDa(res: Response): string {
  const sc = res.headers.get('Set-Cookie') ?? '';
  return sc.split(';')[0]!;
}
async function entra(email = 'mario@esempio.it'): Promise<{ cookie: string; io: Io }> {
  expect((await chiediCodice(email)).status).toBe(202);
  const res = await verifica(email, ultimoCodice());
  expect(res.status).toBe(200);
  return { cookie: cookieDa(res), io: Io.parse(await res.json()) };
}
const sbagliato = (c: string) => String((Number(c) + 1) % 1_000_000).padStart(6, '0');

/* --------------------------------------------------------------- flusso */
describe('accesso con codice', () => {
  it('flusso completo: codice, verifica, sessione, chi sono, uscita', async () => {
    const r1 = await chiediCodice('Mario@Esempio.it ');
    expect(r1.status).toBe(202);
    expect(posta).toHaveLength(1);
    expect(posta[0]!.a).toBe('mario@esempio.it');

    const r2 = await verifica('mario@esempio.it', ultimoCodice());
    expect(r2.status).toBe(200);
    const io = Io.parse(await r2.json());
    expect(io.email).toBe('mario@esempio.it');

    const sc = r2.headers.get('Set-Cookie') ?? '';
    expect(sc).toMatch(/^__Host-quadro=/);
    for (const attr of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) expect(sc).toContain(attr);
    expect(sc).not.toMatch(/Domain=/i);

    const cookie = cookieDa(r2);
    const r3 = await chiama('/api/auth/io', { metodo: 'GET', cookie });
    expect(r3.status).toBe(200);
    expect(Io.parse(await r3.json())).toEqual({ ...io, maggiorenne: false });

    expect((await chiama('/api/auth/esci', { cookie })).status).toBe(200);
    expect((await chiama('/api/auth/io', { metodo: 'GET', cookie })).status).toBe(401);
  });

  it("l'email scritta in modi diversi porta allo stesso utente", async () => {
    const a = await entra('Anna@Esempio.it');
    const b = await entra('  anna@esempio.IT');
    expect(b.io.id).toBe(a.io.id);
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM utenti').get()).toEqual({ n: 1 });
  });

  it("la risposta non rivela se un'email e' gia' registrata", async () => {
    await entra('nota@esempio.it');
    const nota = await chiediCodice('nota@esempio.it');
    const nuova = await chiediCodice('nuova@esempio.it');
    expect(nota.status).toBe(nuova.status);
    expect(await nota.json()).toEqual(await nuova.json());
  });

  it("nell'email c'e' solo il codice, nessun altro dato", async () => {
    await chiediCodice('mario@esempio.it');
    const m = posta[0]!;
    expect(m.oggetto).toMatch(/codice/i);
    expect(m.testo).toContain(`${CODICE_MINUTI} minuti`);
    expect(m.testo).not.toMatch(/mario/i);
  });
});

/* ------------------------------------------------------- codici: regole */
describe('regole dei codici', () => {
  it('il codice vale una volta sola', async () => {
    await chiediCodice('mario@esempio.it');
    const c = ultimoCodice();
    expect((await verifica('mario@esempio.it', c)).status).toBe(200);
    expect((await verifica('mario@esempio.it', c)).status).toBe(400);
  });

  it(`scade dopo ${CODICE_MINUTI} minuti`, async () => {
    await chiediCodice('mario@esempio.it');
    vi.setSystemTime(Date.now() + (CODICE_MINUTI + 1) * 60_000);
    expect((await verifica('mario@esempio.it', ultimoCodice())).status).toBe(400);
  });

  it(`dopo ${MAX_TENTATIVI} tentativi sbagliati anche il codice giusto non vale piu'`, async () => {
    await chiediCodice('mario@esempio.it');
    const c = ultimoCodice();
    for (let i = 0; i < MAX_TENTATIVI; i++) expect((await verifica('mario@esempio.it', sbagliato(c))).status).toBe(400);
    expect((await verifica('mario@esempio.it', c)).status).toBe(400);
  });

  it('un nuovo codice annulla il precedente', async () => {
    await chiediCodice('mario@esempio.it');
    const vecchio = ultimoCodice();
    await chiediCodice('mario@esempio.it');
    const nuovo = ultimoCodice();
    if (vecchio !== nuovo) expect((await verifica('mario@esempio.it', vecchio)).status).toBe(400);
    expect((await verifica('mario@esempio.it', nuovo)).status).toBe(200);
  });

  it('il codice di un altro utente non funziona', async () => {
    await chiediCodice('a@esempio.it');
    const codiceDiA = ultimoCodice();
    await chiediCodice('b@esempio.it');
    expect((await verifica('b@esempio.it', codiceDiA === ultimoCodice() ? sbagliato(codiceDiA) : codiceDiA)).status).toBe(400);
  });

  it(`al massimo ${MAX_CODICI_EMAIL_ORA} codici l'ora per la stessa email`, async () => {
    for (let i = 0; i < MAX_CODICI_EMAIL_ORA; i++) expect((await chiediCodice('mario@esempio.it')).status).toBe(202);
    expect((await chiediCodice('mario@esempio.it')).status).toBe(429);
    vi.setSystemTime(Date.now() + 61 * 60_000);
    expect((await chiediCodice('mario@esempio.it')).status).toBe(202);
  });

  it('limite anche per indirizzo IP, su email diverse', async () => {
    let ultimo = 0;
    for (let i = 0; i < 25; i++) ultimo = (await chiediCodice(`utente${i}@esempio.it`, '198.51.100.1')).status;
    expect(ultimo).toBe(429);
    expect((await chiediCodice('altro@esempio.it', '198.51.100.2')).status).toBe(202);
  });

  it("se l'email non parte, il codice non e' utilizzabile", async () => {
    emailRotta = true;
    expect((await chiediCodice('mario@esempio.it')).status).toBe(502);
    const riga = sqlite.prepare('SELECT usato FROM codici_accesso').get() as { usato: number };
    expect(riga.usato).toBe(1);
  });

  it('senza segreti configurati risponde 503 e non invia nulla', async () => {
    delete env.AUTH_SEGRETO;
    expect((await chiediCodice('mario@esempio.it')).status).toBe(503);
    expect(posta).toHaveLength(0);
  });

  it('richieste malformate: 400 senza dettagli', async () => {
    expect((await chiama('/api/auth/codice', { corpo: { email: 'non-una-email' } })).status).toBe(400);
    expect((await chiama('/api/auth/verifica', { corpo: { email: 'a@esempio.it', codice: '12ab56' } })).status).toBe(400);
    expect((await chiama('/api/auth/codice', { corpo: 'x'.repeat(10_000) })).status).toBe(413);
  });
});

/* ---------------------------------------------------------- sessioni */
describe('sessioni', () => {
  it('senza cookie: 401', async () => {
    expect((await chiama('/api/auth/io', { metodo: 'GET' })).status).toBe(401);
  });

  it('cookie inventato: 401', async () => {
    expect((await chiama('/api/auth/io', { metodo: 'GET', cookie: '__Host-quadro=inventato' })).status).toBe(401);
  });

  it(`scade dopo ${INATTIVITA_GIORNI} giorni senza uso`, async () => {
    const { cookie } = await entra();
    vi.setSystemTime(Date.now() + (INATTIVITA_GIORNI + 1) * GIORNO);
    expect((await chiama('/api/auth/io', { metodo: 'GET', cookie })).status).toBe(401);
  });

  it(`scade comunque dopo ${SESSIONE_GIORNI} giorni anche se usata`, async () => {
    const { cookie } = await entra();
    for (let g = 0; g < SESSIONE_GIORNI + 2; g += 5) {
      vi.setSystemTime(Date.now() + 5 * GIORNO);
      await chiama('/api/auth/io', { metodo: 'GET', cookie });
    }
    expect((await chiama('/api/auth/io', { metodo: 'GET', cookie })).status).toBe(401);
  });

  it("un utente sospeso non entra piu', nemmeno con una sessione aperta", async () => {
    const { cookie, io } = await entra();
    sqlite.prepare("UPDATE utenti SET stato = 'sospeso' WHERE id = ?").run(io.id);
    expect((await chiama('/api/auth/io', { metodo: 'GET', cookie })).status).toBe(401);
    await chiediCodice(io.email);
    expect((await verifica(io.email, ultimoCodice())).status).toBe(403);
  });
});

/* --------------------------------------------------- difese trasversali */
describe('difese', () => {
  it('POST senza Origin o da un altro sito: 403', async () => {
    expect((await chiama('/api/auth/codice', { corpo: { email: 'a@esempio.it' }, origine: null })).status).toBe(403);
    expect((await chiama('/api/auth/codice', { corpo: { email: 'a@esempio.it' }, origine: 'https://sito-cattivo.example' })).status).toBe(403);
    expect(posta).toHaveLength(0);
  });

  it("uscita forgiata da un altro sito non chiude la sessione", async () => {
    const { cookie } = await entra();
    expect((await chiama('/api/auth/esci', { cookie, origine: 'https://sito-cattivo.example' })).status).toBe(403);
    expect((await chiama('/api/auth/io', { metodo: 'GET', cookie })).status).toBe(200);
  });

  it('nel database solo impronte: niente codici ne token in chiaro', async () => {
    await chiediCodice('mario@esempio.it');
    const codice = ultimoCodice();
    const res = await verifica('mario@esempio.it', codice);
    const token = cookieDa(res).split('=')[1]!;
    const dump = JSON.stringify([
      sqlite.prepare('SELECT * FROM codici_accesso').all(),
      sqlite.prepare('SELECT * FROM sessioni').all(),
    ]);
    expect(dump).not.toContain(codice);
    expect(dump).not.toContain(token);
    expect(dump).not.toContain('203.0.113.7');
  });

  it('il registro traccia gli accessi senza indirizzi email', async () => {
    const { cookie } = await entra();
    await chiama('/api/auth/esci', { cookie });
    const voci = sqlite.prepare('SELECT azione, esito, dettaglio FROM registro_accessi ORDER BY quando').all() as { azione: string }[];
    expect(voci.map((v) => v.azione)).toEqual(['accesso', 'accesso', 'uscita']);
    expect(JSON.stringify(voci)).not.toContain('@');
  });
});
