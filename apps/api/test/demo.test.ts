/* La demo prima di registrarsi (0064): si entra senza email, si tocca solo la famiglia inventata, sparisce tutto. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../src/index';
import { MAX_DEMO_IP_ORA, MAX_SCRITTURE_DEMO, ospitePuo, togliDemoVecchie } from '../src/demo';
import { client, entraConConsensi, nuovoBanco, ORIGINE, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-23T09:00:00Z')); b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const n = (q: string, ...a: string[]) => (b.sqlite.prepare(q).get(...a) as { n: number }).n;
const chiedi = (ip = '1.2.3.4', cookie = '') => app.request('/api/auth/demo', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGINE, 'CF-Connecting-IP': ip, ...(cookie ? { Cookie: cookie } : {}) }, body: '{}' }, b.env);
async function apri(ip?: string) {
  const r = await chiedi(ip); expect(r.status).toBe(201);
  const cookie = r.headers.get('set-cookie')!.split(';')[0]!;
  const io = await r.json() as { id: string; ospite: boolean };
  const c = client(b, cookie), persone = await (await c.get('/api/persone')).json() as { id: string; nome: string; prova: boolean }[];
  return { c, cookie, io, persone, intestazione: r.headers.get('set-cookie')! };
}
const nota = { data: '2026-12-20', tipo: 'visita', tit: 'Visita di prova', aree: ['cardio'] };

describe('la demo', () => {
  it('si apre senza email, piena, e dura un giorno', async () => {
    const { io, persone, intestazione } = await apri();
    expect(io.ospite).toBe(true);
    expect(persone.map((p) => [p.nome, p.prova])).toEqual([['Ada', true], ['Leo', true]]);
    expect(intestazione).toMatch(/Max-Age=86400/); expect(intestazione).toMatch(/HttpOnly/); expect(intestazione).toMatch(/SameSite=Strict/);
    expect(n("SELECT COUNT(*) AS n FROM consensi")).toBe(0);
  });
  it('ognuno ha la sua copia: si scrive nella propria, l’altra non si vede', async () => {
    const x = await apri(), y = await apri();
    const r = await x.c.post(`/api/persone/${x.persone[0]!.id}/eventi`, nota); expect(r.status).toBe(201);
    const ev = await r.json() as { id: string };
    expect((await y.c.get(`/api/persone/${x.persone[0]!.id}/eventi`)).status).toBe(404);
    expect((await y.c.get(`/api/eventi/${ev.id}`)).status).toBe(404);
    expect((await y.c.post(`/api/persone/${x.persone[0]!.id}/eventi`, nota)).status).toBe(404);
  });
  it('tutto ciò che non è la scheda inventata è chiuso, su ogni rotta', async () => {
    const { c, persone } = await apri(), p = persone[0]!.id;
    for (const [m, via] of [['post', '/api/persone'], ['post', '/api/famiglie'], ['post', '/api/inviti'], ['post', '/api/consensi'], ['post', '/api/auth/maggiorenne'], ['post', '/api/segnalazioni'], ['post', '/api/auth/passkey/registra/opzioni'],
      ['post', `/api/persone/${p}/documenti`], ['post', `/api/persone/${p}/importa`], ['post', `/api/persone/${p}/lettura-ai`], ['post', `/api/persone/${p}/consenso/codice`], ['post', '/api/scheda-mia/codice'], ['post', '/api/sviluppo/profili'],
      ['get', `/api/persone/${p}/esporta`], ['get', '/api/auth/esporta'], ['get', '/api/pannello/utenti'], ['get', '/api/ingressi'], ['get', '/api/sviluppo/note']] as const) {
      const r = m === 'get' ? await c.get(via) : await c.post(via, {});
      expect(r.status, via).toBe(403); expect(await r.json(), via).toMatchObject({ demo: true });
    }
    /* l'elenco è di ciò che si può: di tutte le rotte che scrivono, quelle aperte sono solo cose della scheda */
    const aperte = [...new Set(app.routes.filter((r) => !['GET', 'ALL'].includes(r.method) && !r.path.includes('*')).map((r) => r.path))].filter((r) => ospitePuo('POST', r.replace(/:\w+/g, 'x')));
    for (const r of aperte) expect(r).not.toMatch(/allegati|accessi|delega|famigli|parentela|rappresentant|invit|consens|lettura-ai|importa|assistenz|segnalaz|pannello\/|amministr|passkey|cancella|sviluppo|richieste-gestione/);
    expect(aperte.length).toBeGreaterThan(40);
  });
  it('il database fa lo stesso controllo: mai in una scheda vera, mai un account, mai un’email', async () => {
    const { io } = await apri(); const v = await entraConConsensi(b, 'anna@esempio.it');
    b.sqlite.prepare("INSERT INTO spazi (id, nome, creato, creato_da) SELECT 'sp_vero', 'V', '2026-12-23', id FROM utenti WHERE email = 'anna@esempio.it'").run();
    const prova = (q: string, ...a: string[]) => expect(() => b.sqlite.prepare(q).run(...a)).toThrow(/constraint failed/);
    prova("INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto) VALUES ('sp_vero', ?, 'lettore', '2026-12-23')", io.id);
    prova('UPDATE utenti SET ospite = 0 WHERE id = ?', io.id);
    prova("UPDATE utenti SET email = 'x@esempio.it' WHERE id = ?", io.id);
    prova("INSERT INTO utenti (id, email, creato, ospite) VALUES ('u_z', 'z@esempio.it', '2026-12-23', 1)");
    prova("INSERT INTO consensi (id, utente_id, tipo, versione_documento, dato) VALUES ('k', ?, 'termini', 'x', '2026-12-23')", io.id);
    expect(v.cookie).toBeTruthy();
  });
  it('entrando con il proprio account la demo sparisce e si comincia puliti', async () => {
    const { c, cookie, io } = await apri();
    const vera = await entraConConsensi(b, 'nuova@esempio.it', cookie);
    expect(await (await client(b, vera.cookie).get('/api/persone')).json()).toEqual([]);
    expect((await c.get('/api/persone')).status).toBe(401);
    expect([n('SELECT COUNT(*) AS n FROM persone'), n('SELECT COUNT(*) AS n FROM spazi'), n("SELECT COUNT(*) AS n FROM utenti WHERE id = ? AND stato = 'cancellato'", io.id)]).toEqual([0, 0, 1]);
    expect(n(`SELECT COUNT(*) AS n FROM registro_accessi WHERE dettaglio LIKE '%"dopo":"demo"%'`)).toBe(1);
  });
  it('dopo 24 ore se ne va da sola, e con lei l’impronta dell’indirizzo; un account vero resta', async () => {
    await apri(); await entraConConsensi(b, 'anna@esempio.it');
    expect(await togliDemoVecchie(b.env, Date.now() + 23 * 3_600_000)).toBe(0);
    vi.setSystemTime(new Date('2026-12-24T09:00:01Z'));
    expect(await togliDemoVecchie(b.env)).toBe(1);
    expect([n('SELECT COUNT(*) AS n FROM persone'), n('SELECT COUNT(*) AS n FROM demo_aperte'), n("SELECT COUNT(*) AS n FROM utenti WHERE email = 'anna@esempio.it'")]).toEqual([0, 0, 1]);
  });
  it('uscendo si cancella subito', async () => {
    const { c } = await apri(); expect((await c.post('/api/auth/esci', {})).status).toBe(200);
    expect(n('SELECT COUNT(*) AS n FROM persone')).toBe(0);
  });
  it('limiti: per indirizzo, e quante cose si scrivono', async () => {
    const r = await Promise.all(Array.from({ length: MAX_DEMO_IP_ORA + 5 }, () => chiedi('9.9.9.9')));
    expect(r.filter((x) => x.status === 201).length).toBe(MAX_DEMO_IP_ORA); expect(r.filter((x) => x.status === 429).length).toBe(5);
    expect((await chiedi('8.8.8.8')).status).toBe(201);
    const { c, io, persone } = await apri('7.7.7.7');
    b.sqlite.prepare('UPDATE demo_aperte SET scritture = ? WHERE utente_id = ?').run(MAX_SCRITTURE_DEMO, io.id);
    expect((await c.post(`/api/persone/${persone[0]!.id}/eventi`, nota)).status).toBe(429);
    expect((await c.get(`/api/persone/${persone[0]!.id}/eventi`)).status).toBe(200);
  });
});
