/*
 * Durante la prova si entra solo su invito (doc 19, blocco 9).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Spazio } from '@quadro/shared';
import { apriPannello, client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { b = nuovoBanco(); b.env.REGISTRAZIONE = 'invito'; });
afterEach(() => vi.unstubAllGlobals());

async function prova(email: string) {
  const c = client(b);
  await c.post('/api/auth/codice', { email });
  const codice = /(\d{6})/.exec(b.posta.at(-1)!.testo)![1]!;
  return c.post('/api/auth/verifica', { email, codice });
}
const utenti = () => (b.sqlite.prepare('SELECT COUNT(*) AS n FROM utenti').get() as { n: number }).n;

describe('solo su invito', () => {
  it('un’email sconosciuta riceve il codice ma non crea un account', async () => {
    const r = await prova('sconosciuto@esempio.it');
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ solo_invito: true });
    expect(utenti()).toBe(0);
  });

  it('con un invito aperto in una famiglia si entra; chi ha già un account entra sempre', async () => {
    b.env.REGISTRAZIONE = 'libera';
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    b.env.REGISTRAZIONE = 'invito';
    const ca = client(b, anna.cookie);
    const s = Spazio.parse(await (await ca.post('/api/spazi', { nome: 'Famiglia' })).json());
    expect((await ca.post(`/api/spazi/${s.id}/inviti`, { email: 'Luca@Esempio.it', ruolo: 'caregiver' })).status).toBe(201);
    expect((await prova('luca@esempio.it')).status).toBe(200);
    expect((await prova('anna@esempio.it')).status).toBe(200);
  });

  it('chi amministra aggiunge un’email alla lista: parte l’invito e quella persona può entrare', async () => {
    b.env.REGISTRAZIONE = 'libera';
    const admin = await entraConConsensi(b, 'admin@esempio.it');
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    b.env.REGISTRAZIONE = 'invito';
    const ca = client(b, admin.cookie);
    /* chi non amministra non vede nemmeno che la lista esiste */
    expect((await client(b, anna.cookie).get('/api/ammessi')).status).toBe(404);
    expect((await client(b, anna.cookie).post('/api/ammessi', { email: 'x@esempio.it' })).status).toBe(404);
    expect((await ca.get('/api/ammessi')).status).toBe(401);   // amministra, ma il pannello è chiuso
    await apriPannello(b, ca);
    b.env.REGISTRAZIONE = 'libera';
    expect((await ca.get('/api/ammessi')).status).toBe(404);   // registrazione aperta: la lista non si mostra
    b.env.REGISTRAZIONE = 'invito';
    expect((await ca.post('/api/ammessi', { email: ' Marco@Esempio.it ' })).status).toBe(201);
    expect(b.posta.at(-1)).toMatchObject({ a: 'marco@esempio.it', oggetto: 'Sei invitato a provare Quadro Clinico' });
    expect((await prova('marco@esempio.it')).status).toBe(200);
    const lista = (await (await ca.get('/api/ammessi')).json()) as { email: string; usato: string | null }[];
    expect(lista[0]).toMatchObject({ email: 'marco@esempio.it' });
    expect(lista[0]!.usato).not.toBeNull();
    /* un invito già usato non si toglie; uno non usato sì, e allora non si entra più */
    expect((await ca.post('/api/ammessi/togli', { email: 'marco@esempio.it' })).status).toBe(409);
    await ca.post('/api/ammessi', { email: 'giulia@esempio.it' });
    expect((await ca.post('/api/ammessi/togli', { email: 'giulia@esempio.it' })).status).toBe(200);
    expect((await prova('giulia@esempio.it')).status).toBe(403);
  });
});

describe('chi amministra (doc 33, confronto dei nomi)', () => {
  it('/api/ammessi/io dice solo se chi chiede amministra', async () => {
    b.env.REGISTRAZIONE = 'libera';
    const admin = await entraConConsensi(b, 'admin@esempio.it');
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    expect(await (await client(b, admin.cookie).get('/api/ammessi/io')).json()).toEqual({ amministratore: true });
    expect(await (await client(b, anna.cookie).get('/api/ammessi/io')).json()).toEqual({ amministratore: false });
    expect((await client(b).get('/api/ammessi/io')).status).toBe(401);
  });
});
