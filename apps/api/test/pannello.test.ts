/* Il pannello dell'amministratore: si apre a parte, si chiude da solo, si recupera senza passkey. Dati inventati. */
import { beforeEach, describe, expect, it } from 'vitest';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
const CHIAVE = 'emergenza-di-prova-lunga-abbastanza-1234';
beforeEach(() => { b = nuovoBanco(); b.env.AMMINISTRATORI = 'admin@esempio.it'; b.env.CHIAVE_EMERGENZA_PANNELLO = CHIAVE; });
const admin = async () => client(b, (await entraConConsensi(b, 'admin@esempio.it')).cookie);

describe('pannello', () => {
  it('chi non amministra non lo vede nemmeno: 404 ovunque', async () => {
    const c = client(b, (await entraConConsensi(b, 'anna@esempio.it')).cookie);
    for (const r of [await c.get('/api/pannello/stato'), await c.get('/api/pannello/panoramica'), await c.post('/api/pannello/apri', { emergenza: CHIAVE })]) expect(r.status).toBe(404);
  });

  it('chiuso finché non si apre; la chiave d’emergenza lo apre e avvisa per email', async () => {
    const c = await admin();
    expect((await c.get('/api/pannello/panoramica')).status).toBe(401);
    expect(await (await c.get('/api/pannello/stato')).json()).toMatchObject({ aperto: false, codici_rimasti: 0, emergenza_impostata: true });
    expect((await c.post('/api/pannello/apri', { emergenza: 'sbagliata' })).status).toBe(403);
    expect((await c.post('/api/pannello/apri', { emergenza: CHIAVE })).status).toBe(200);
    expect(b.posta.some((m) => m.oggetto.includes('chiave d’emergenza'))).toBe(true);
    const p = await (await c.get('/api/pannello/panoramica')).json() as { uso: { utenti: number }; servizio: { errori_ieri: number } };
    expect(p.uso.utenti).toBe(1);
    expect(p.servizio.errori_ieri).toBe(0);
  });

  it('dieci codici di recupero, una volta sola ciascuno; i vecchi non valgono più', async () => {
    const c = await admin();
    await c.post('/api/pannello/apri', { emergenza: CHIAVE });
    const { codici } = await (await c.post('/api/pannello/codici', {})).json() as { codici: string[] };
    expect(codici).toHaveLength(10);
    expect(codici[0]).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(JSON.stringify(b.sqlite.prepare('SELECT * FROM codici_recupero').all())).not.toContain(codici[0]!.replace(/-/g, ''));
    await c.post('/api/pannello/chiudi', {});
    expect((await c.get('/api/pannello/panoramica')).status).toBe(401);
    expect((await c.post('/api/pannello/apri', { codice: codici[0]!.toLowerCase() })).status).toBe(200);
    await c.post('/api/pannello/chiudi', {});
    expect((await c.post('/api/pannello/apri', { codice: codici[0] })).status).toBe(403);
    expect(await (await c.get('/api/pannello/stato')).json()).toMatchObject({ codici_rimasti: 9 });
  });

  it('dopo 30 minuti senza usarlo si chiude', async () => {
    const c = await admin();
    await c.post('/api/pannello/apri', { emergenza: CHIAVE });
    b.sqlite.prepare('UPDATE pannello_aperture SET ultimo = ?').run(new Date(Date.now() - 31 * 60_000).toISOString());
    expect((await c.get('/api/pannello/panoramica')).status).toBe(401);
  });

  it('cinque tentativi sbagliati in un’ora bastano: poi 429, anche con la chiave giusta', async () => {
    const c = await admin();
    for (let i = 0; i < 5; i++) expect((await c.post('/api/pannello/apri', { codice: 'AAAA-BBBB-CCCC' })).status).toBe(403);
    expect((await c.post('/api/pannello/apri', { emergenza: CHIAVE })).status).toBe(429);
  });

  it('senza chiave d’emergenza impostata, quella strada non esiste', async () => {
    b.env.CHIAVE_EMERGENZA_PANNELLO = undefined;
    const c = await admin();
    expect((await c.post('/api/pannello/apri', { emergenza: '' })).status).toBe(403);
  });
});
