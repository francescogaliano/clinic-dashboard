/* Ingresso da un dispositivo nuovo (0062): con una passkey il solo codice via email non apre più niente. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IngressoInAttesa, OpzioniPasskey, ServeConferma } from '@quadro/shared';
import { ORIGINE, client, dopoGiorni, entra, nuovoBanco, type Banco } from './aiuti';
import { pulizia } from '../src/conservazione';
import { eseguiCancellaAccount } from '../src/cancellazioni';
import { crea, firma, type Credenziale } from './autenticatore';

let b: Banco;
const INIZIO = new Date('2026-12-22T09:00:00Z');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(INIZIO); b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const MARCO = 'marco@esempio.it';
const avanti = (ms: number) => vi.setSystemTime(new Date(Date.now() + ms));
const GIORNO = 86_400_000;

async function conPasskey(email = MARCO) {
  const u = await entra(b, email), c = client(b, u.cookie);
  const { sfida, opzioni } = OpzioniPasskey.parse(await (await c.post('/api/auth/passkey/registra/opzioni')).json());
  const { cred, risposta } = await crea(opzioni as never, ORIGINE);
  expect((await c.post('/api/auth/passkey/registra', { sfida, risposta })).status).toBe(201);
  return { u, c, cred };
}
/** scrive il codice giusto, come farebbe chi legge la posta */
async function codice(email = MARCO) {
  const c = client(b);
  expect((await c.post('/api/auth/codice', { email })).status).toBe(202);
  const k = [...b.posta].reverse().map((p) => /(\d{6})/.exec(p.oggetto + p.testo)).find(Boolean)![1]!;
  return c.post('/api/auth/verifica', { email, codice: k });
}
async function prova(c: ReturnType<typeof client>, cred: Credenziale) {
  const o = await (await c.post('/api/auth/conferma/opzioni', {})).json() as { modo: string; sfida: string; opzioni: { challenge: string; rpId: string } };
  expect(o.modo).toBe('passkey');
  return { sfida: o.sfida, risposta: await firma(cred, o.opzioni, ORIGINE) };
}
const stato = async (gettone: string) => { const r = await client(b).post('/api/ingressi/stato', { gettone }); return { r, j: await r.json() as { stato: string; entra_dal?: string | null; io?: { email: string } } }; };
const elenco = async (c: ReturnType<typeof client>) => IngressoInAttesa.array().parse(await (await c.get('/api/ingressi')).json());

describe('codice via email e passkey', () => {
  it('chi non ha una passkey entra come prima', async () => {
    await entra(b, MARCO);
    const r = await codice();
    expect(r.status).toBe(200);
    expect(r.headers.get('Set-Cookie')).toMatch(/__Host-quadro=/);
  });

  it('chi ce l’ha non entra: nessun cookie, nessuna sessione, un avviso via email e uno nell’app', async () => {
    const { c } = await conPasskey();
    const prima = (b.sqlite.prepare('SELECT COUNT(*) AS n FROM sessioni').get() as { n: number }).n;
    const r = await codice();
    expect(r.status).toBe(202);
    expect(r.headers.get('Set-Cookie')).toBeNull();
    const s = ServeConferma.parse(await r.json());
    expect((b.sqlite.prepare('SELECT COUNT(*) AS n FROM sessioni').get() as { n: number }).n).toBe(prima);
    expect(b.posta.at(-1)).toMatchObject({ a: MARCO, oggetto: expect.stringMatching(/altro dispositivo/) });
    expect(await elenco(c)).toHaveLength(1);
    // nel database il gettone non c'è
    expect(JSON.stringify(b.sqlite.prepare('SELECT * FROM ingressi').all())).not.toContain(s.gettone);
    expect((await stato(s.gettone)).j).toEqual({ stato: 'attesa', entra_dal: null });
  });
});

describe('«Sì, sono io»', () => {
  it('con la passkey l’altro dispositivo entra, una volta sola', async () => {
    const { c, cred } = await conPasskey();
    const { gettone } = ServeConferma.parse(await (await codice()).json());
    const [i] = await elenco(c);
    expect((await c.post(`/api/ingressi/${i!.id}/si`, { prova: await prova(c, cred) })).status).toBe(200);
    const { r, j } = await stato(gettone);
    expect(j).toMatchObject({ stato: 'entrato', io: { email: MARCO } });
    const cookie = r.headers.get('Set-Cookie')!.split(';')[0]!;
    expect((await client(b, cookie).get('/api/auth/io')).status).toBe(200);
    const di = await stato(gettone);
    expect(di.j).toEqual({ stato: 'scaduto' });
    expect(di.r.headers.get('Set-Cookie')).toBeNull();
    expect(await elenco(c)).toEqual([]);
  });

  it('senza passkey no; con la passkey di un altro no; l’ingresso di un altro no', async () => {
    const { c } = await conPasskey();
    const anna = await conPasskey('anna@esempio.it');
    const { gettone } = ServeConferma.parse(await (await codice()).json());
    const id = (await elenco(c))[0]!.id;
    expect((await c.post(`/api/ingressi/${id}/si`, {})).status).toBe(403);
    expect((await c.post(`/api/ingressi/${id}/si`, { prova: { codice: '123456' } })).status).toBe(403);
    expect((await c.post(`/api/ingressi/${id}/si`, { prova: await prova(anna.c, anna.cred) })).status).toBe(403);
    expect((await anna.c.post(`/api/ingressi/${id}/si`, { prova: await prova(anna.c, anna.cred) })).status).toBe(409);
    expect((await anna.c.post(`/api/ingressi/${id}/no`)).status).toBe(409);
    expect(await elenco(anna.c)).toEqual([]);
    expect((await stato(gettone)).j.stato).toBe('attesa');
  });

  it('dopo 15 minuti non si conferma più', async () => {
    const { c, cred } = await conPasskey();
    const { gettone } = ServeConferma.parse(await (await codice()).json());
    const id = (await elenco(c))[0]!.id;
    avanti(16 * 60_000);
    expect((await c.post(`/api/ingressi/${id}/si`, { prova: await prova(c, cred) })).status).toBe(409);
    expect((await stato(gettone)).j).toEqual({ stato: 'scaduto' });
  });
});

describe('«No, bloccalo»', () => {
  it('ferma l’ingresso anche senza passkey, e non torna indietro', async () => {
    const { c, cred } = await conPasskey();
    const { gettone } = ServeConferma.parse(await (await codice()).json());
    const id = (await elenco(c))[0]!.id;
    expect((await c.post(`/api/ingressi/${id}/no`)).status).toBe(200);
    expect((await stato(gettone)).j).toEqual({ stato: 'bloccato' });
    expect((await c.post(`/api/ingressi/${id}/si`, { prova: await prova(c, cred) })).status).toBe(409);
    expect((await client(b).post('/api/ingressi/aspetta', { gettone })).status).toBe(409);
  });
});

describe('telefono perso: 3 giorni', () => {
  async function aspetta() {
    const k = await conPasskey();
    const { gettone } = ServeConferma.parse(await (await codice()).json());
    const r = await client(b).post('/api/ingressi/aspetta', { gettone });
    return { ...k, gettone, dal: (await r.json() as { entra_dal: string }).entra_dal };
  }

  it('prima no, dopo sì con un codice nuovo, una volta sola', async () => {
    const { dal } = await aspetta();
    expect(Date.parse(dal) - Date.now()).toBe(3 * GIORNO);
    expect(b.posta.at(-1)!.oggetto).toMatch(/Fra 3 giorni/);
    avanti(3 * GIORNO - 60_000);
    const presto = await codice();
    expect(presto.status).toBe(202);
    expect(ServeConferma.parse(await presto.json()).entra_dal).toBe(dal);
    avanti(2 * 60_000);
    expect((await codice()).status).toBe(200);
    expect((await codice()).status).toBe(202);
  });

  it('chiederlo di nuovo non accorcia e non raddoppia', async () => {
    const { dal } = await aspetta();
    avanti(GIORNO);
    const { gettone } = ServeConferma.parse(await (await codice()).json());
    expect(await (await client(b).post('/api/ingressi/aspetta', { gettone })).json()).toMatchObject({ entra_dal: dal });
    expect((b.sqlite.prepare('SELECT COUNT(*) AS n FROM ingressi WHERE entra_dal IS NOT NULL').get() as { n: number }).n).toBe(1);
  });

  it('se chi è dentro lo blocca, dopo 3 giorni non si entra', async () => {
    const { c } = await aspetta();
    const i = (await elenco(c)).find((x) => x.entra_dal)!;
    expect((await c.post(`/api/ingressi/${i.id}/no`)).status).toBe(200);
    avanti(4 * GIORNO);
    expect((await codice()).status).toBe(202);
  });

  it('se non si presenta entro 7 giorni la porta si richiude, e si può richiedere', async () => {
    await aspetta();
    avanti(11 * GIORNO);
    const r = await codice();
    expect(r.status).toBe(202);
    const s = ServeConferma.parse(await r.json());
    expect(s.entra_dal).toBeNull();
    expect((await client(b).post('/api/ingressi/aspetta', { gettone: s.gettone })).status).toBe(200);
  });

  it('un promemoria al giorno, non di più', async () => {
    await aspetta();
    const quanti = () => b.posta.filter((p) => /Promemoria: un ingresso/.test(p.oggetto)).length;
    await dopoGiorni(b, 0); expect(quanti()).toBe(0);
    await dopoGiorni(b, 1); expect(quanti()).toBe(1);
    await dopoGiorni(b, 1); expect(quanti()).toBe(1);
    await dopoGiorni(b, 2); expect(quanti()).toBe(2);
    await dopoGiorni(b, 5); expect(quanti()).toBe(2);
  });
});

describe('codice di riserva (0063)', () => {
  const crea_ = async (c: ReturnType<typeof client>, corpo: unknown = {}) => c.post('/api/ingressi/riserva', corpo);
  async function conRiserva() {
    const k = await conPasskey();
    const r = await crea_(k.c);
    expect(r.status).toBe(201);
    return { ...k, riserva: (await r.json() as { codice: string }).codice };
  }
  const usa = (gettone: string, codice_: string) => client(b).post('/api/ingressi/riserva/usa', { gettone, codice: codice_ });
  const inAttesa = async () => ServeConferma.parse(await (await codice()).json()).gettone;

  it('appena attivata la prima passkey nasce senza richiedere Face ID; dopo serve; nel database e nelle email non c’è', async () => {
    const { c, cred, riserva } = await conRiserva();
    expect(riserva).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/);
    expect(JSON.stringify(b.sqlite.prepare('SELECT * FROM codici_riserva').all())).not.toContain(riserva);
    expect(JSON.stringify(b.posta)).not.toContain(riserva);
    expect((await crea_(c)).status).toBe(403);
    const r = await crea_(c, { prova: await prova(c, cred) });
    expect(r.status).toBe(201);
    expect((await r.json() as { codice: string }).codice).not.toBe(riserva);
    // quello di prima non vale più
    expect((await usa(await inAttesa(), riserva)).status).toBe(400);
  });

  it('chi non ha una passkey non ne ha bisogno; dopo 10 minuti la prima passkey non basta più', async () => {
    const u = await entra(b, 'anna@esempio.it');
    expect((await crea_(client(b, u.cookie))).status).toBe(409);
    const { c } = await conPasskey();
    avanti(11 * 60_000);
    expect((await crea_(c)).status).toBe(403);
  });

  it('email e codice: si rientra subito, una volta sola, e se ne riceve un altro', async () => {
    const { riserva } = await conRiserva();
    const r = await usa(await inAttesa(), riserva.toLowerCase().replace(/-/g, ' '));
    expect(r.status).toBe(200);
    const j = await r.json() as { io: { email: string }; codice: string };
    expect(j.io.email).toBe(MARCO);
    expect((await client(b, r.headers.get('Set-Cookie')!.split(';')[0]!).get('/api/auth/io')).status).toBe(200);
    expect((await usa(await inAttesa(), riserva)).status).toBe(400);
    expect((await usa(await inAttesa(), j.codice)).status).toBe(200);
  });

  it('cinque tentativi e basta, anche se il sesto è giusto; il codice di un altro non vale; da solo, senza email, non serve', async () => {
    const { riserva } = await conRiserva();
    const anna = await conPasskey('anna@esempio.it');
    const sua = (await (await crea_(anna.c)).json() as { codice: string }).codice;
    const g = await inAttesa();
    expect((await usa(g, sua)).status).toBe(400);
    for (let i = 0; i < 4; i++) expect((await usa(g, 'AAAA-AAAA-AAAA-AAAA')).status).toBe(400);
    expect((await usa(g, riserva)).status).toBe(409);
    expect((await usa('x'.repeat(43), riserva)).status).toBe(409);
  });

  it('chiude anche l’attesa di 3 giorni', async () => {
    const { riserva } = await conRiserva();
    const g = await inAttesa();
    await client(b).post('/api/ingressi/aspetta', { gettone: g });
    expect((await usa(await inAttesa(), riserva)).status).toBe(200);
    avanti(4 * GIORNO);
    expect((await codice()).status).toBe(202);
  });

  it('un codice finito si cancella dopo 30 giorni; quello che vale resta', async () => {
    const { u, c, cred } = await conRiserva();
    expect((await crea_(c, { prova: await prova(c, cred) })).status).toBe(201);
    const n = () => (b.sqlite.prepare('SELECT COUNT(*) AS n FROM codici_riserva WHERE utente_id = ?').get(u.io.id) as { n: number }).n;
    expect(n()).toBe(2);
    await pulizia(b.env, Date.now() + 29 * GIORNO);
    expect(n()).toBe(2);
    await pulizia(b.env, Date.now() + 31 * GIORNO);
    expect(n()).toBe(1);
    expect(b.sqlite.prepare('SELECT finito FROM codici_riserva WHERE utente_id = ?').get(u.io.id)).toEqual({ finito: null });
  });

  it('cancellato l’account, non restano né l’impronta del codice né gli ingressi', async () => {
    const { u } = await conRiserva();
    await inAttesa();
    const n = (t: string) => (b.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE utente_id = ?`).get(u.io.id) as { n: number }).n;
    expect([n('codici_riserva'), n('ingressi')]).toEqual([1, 1]);
    await eseguiCancellaAccount(b.env, u.io.id);
    expect([n('codici_riserva'), n('ingressi')]).toEqual([0, 0]);
  });
});

it('un gettone inventato non dice niente', async () => {
  expect((await stato('x'.repeat(40))).j).toEqual({ stato: 'scaduto' });
  expect((await stato('')).j).toEqual({ stato: 'scaduto' });
});
