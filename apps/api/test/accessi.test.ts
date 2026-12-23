/* 0049 · Chi vede quale scheda: la famiglia non apre niente, il delegato dà e toglie accessi, la persona decide su tutti. */
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Emergenza, Famiglia, INFORMATIVA_ASSISTITO, InvitoCreato, Persona, PersonaSeguita, VERSIONI_CON_DELEGA, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { apriPannello, client, codiceConferma, dopoGiorni, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-17T09:00:00Z')); b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const CF = { Giulio: 'BNCGLI40T10F205G', Maria: 'BNCNNA85M52F205W', Anna: 'BNCGLU50C12F205R' } as const;
const base = { base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute } as const;
type C = ReturnType<typeof client>;
type U = { c: C; id: string; email: string };
const entra = async (nome: string): Promise<U> => {
  const email = `${nome}@esempio.it`, u = await entraConConsensi(b, email), c = client(b, u.cookie);
  await c.patch('/api/auth/io', { nome: nome[0]!.toUpperCase() + nome.slice(1) });
  return { c, id: u.io.id, email };
};
const crea = async (u: U, corpo: Record<string, unknown>) => {
  vi.setSystemTime(Date.now() + 1000);   // l'orologio è fermo: un secondo fra una scheda e l'altra, o l'ordine sarebbe a caso
  const r = await u.c.post('/api/persone', { ...base, ...corpo });
  if (r.status !== 201) throw new Error(await r.text());
  return Persona.parse(await r.json());
};
const famiglie = async (u: U) => Famiglia.array().parse(await (await u.c.get('/api/famiglie')).json());
const schede = async (u: U) => (await famiglie(u)).flatMap((f) => f.persone);
const famDi = (p: { id: string }) => (b.sqlite.prepare('SELECT (SELECT MIN(x.famiglia_id) FROM spazi_famiglie x WHERE x.spazio_id = s.id) AS f FROM spazi s JOIN persone p ON p.spazio_id = s.id WHERE p.id = ?').get(p.id) as { f: string }).f;
const livello = async (u: U, p: { id: string }, chi: U) => (await schede(u)).find((x) => x.id === p.id)?.accessi.find((a) => a.utente_id === chi.id)?.livello;
const da = (u: U, p: { id: string }, a: U, l: string, altro = {}) => u.c.put(`/api/persone/${p.id}/accessi/${a.id}`, { livello: l, ...altro });
async function invita(da1: U, email: string, famiglia_id: string, s: { persona_id: string; livello?: string; e_lei?: boolean }[]) {
  const r = await da1.c.post('/api/inviti', { email, famiglia_id, schede: s });
  if (r.status !== 201) throw new Error(`${r.status} ${await r.text()}`);
  return InvitoCreato.parse(await r.json()).link.split('#')[1]!;
}

/** Luca segue Giulio (suo padre) e ha la sua scheda; Anna e Marta sono in famiglia, senza accessi. */
async function casa() {
  const luca = await entra('luca');
  const giulio = await crea(luca, { nome: 'Giulio', cognome: 'Bianchi', codice_fiscale: CF.Giulio, relazione: 'padre', famiglia: 'Famiglia Bianchi' });
  const f = famDi(giulio);
  const sua = await crea(luca, { nome: 'Luca', cognome: 'Bianchi', senza_cf: true, nato: '1991-05-20', relazione: 'io', base_giuridica: 'se_stesso', famiglia_id: f });
  const entraIn = async (nome: string) => {
    const t = await invita(luca, `${nome}@esempio.it`, f, []);
    const u = await entra(nome);
    expect((await u.c.post('/api/inviti/accetta', { token: t })).status).toBe(200);
    return u;
  };
  return { luca, giulio, sua, f, anna: await entraIn('anna'), marta: await entraIn('marta') };
}

describe('essere in famiglia non apre nessuna scheda', () => {
  it('chi è in famiglia senza accesso non la trova da nessuna parte e riceve 404 da ogni rotta', async () => {
    const { luca, giulio, anna, marta } = await casa();
    expect((await famiglie(anna)).map((f) => [f.nome, f.persone.length, f.membri.length])).toEqual([['Famiglia Bianchi', 0, 3]]);
    expect(await (await anna.c.get('/api/persone')).json()).toEqual([]);
    for (const r of ['', '/eventi', '/farmaci', '/profilo', '/documenti', '/emergenza', '/registro', '/esporta', '/consenso']) {
      expect((await anna.c.get(`/api/persone/${giulio.id}${r}`)).status, r).toBe(404);
    }
    expect((await da(anna, giulio, anna, 'lettore')).status).toBe(404);
    expect((await anna.c.post('/api/inviti', { email: 'x@esempio.it', famiglia_id: famDi(giulio), schede: [{ persona_id: giulio.id, livello: 'lettore' }] })).status).toBe(403);
    expect(JSON.stringify(await (await anna.c.get('/api/famiglie')).json())).not.toMatch(/Giulio/);
    expect((await schede(luca)).every((x) => x.accessi.length === 1)).toBe(true);
    void marta;
  });

  it('una scheda nuova in famiglia la vede solo chi la crea, anche la propria', async () => {
    const { anna, luca, f } = await casa();
    const mia = await crea(anna, { nome: 'Anna', cognome: 'Bianchi', senza_cf: true, nato: '1988-01-30', relazione: 'io', base_giuridica: 'se_stesso', famiglia_id: f });
    expect((await luca.c.get(`/api/persone/${mia.id}`)).status).toBe(404);
    expect((await schede(anna)).map((x) => [x.nome, x.mia, x.accessi.length])).toEqual([['Anna', true, 1]]);
    expect((await schede(luca)).some((x) => x.nome === 'Anna')).toBe(false);
  });

  it('uscire dalla famiglia, o toglierne qualcuno, non cambia gli accessi; l’ultimo che esce la chiude', async () => {
    const { anna, luca, marta, giulio, f } = await casa();
    await da(luca, giulio, anna, 'caregiver');
    expect((await marta.c.del(`/api/famiglie/${f}/membri/${anna.id}`)).status).toBe(403);
    expect((await anna.c.del(`/api/famiglie/${f}/membri/${anna.id}`)).status).toBe(200);
    expect((await anna.c.get(`/api/persone/${giulio.id}`)).status).toBe(200);
    expect((await famiglie(anna)).map((x) => [x.id, x.persone.map((p) => p.nome)])).toEqual([['', ['Giulio']]]);
    await luca.c.del(`/api/famiglie/${f}/membri/${marta.id}`);
    await luca.c.del(`/api/famiglie/${f}/membri/${luca.id}`);
    expect(b.sqlite.prepare('SELECT COUNT(*) AS n FROM famiglie').get()).toEqual({ n: 0 });
    expect((await schede(luca)).length).toBe(2);
  });
});

describe('il delegato dà e toglie accessi', () => {
  it('da «guarda» a «aiuta» a delegato, senza un altro permesso; gli altri delegati e chi entra lo sanno, senza nomi', async () => {
    const { luca, giulio, anna, marta } = await casa();
    const n = b.posta.length;
    expect((await da(luca, giulio, anna, 'titolare')).status).toBe(201);
    expect((await da(anna, giulio, marta, 'lettore')).status).toBe(201);          // anche l'altra delegata decide
    expect((await marta.c.post(`/api/persone/${giulio.id}/eventi`, { tipo: 'visita', data: '2026-11-02', tit: 'x' })).status).toBe(403);
    expect((await da(luca, giulio, marta, 'caregiver')).status).toBe(200);
    expect((await marta.c.post(`/api/persone/${giulio.id}/eventi`, { tipo: 'visita', data: '2026-11-02', tit: 'x' })).status).toBe(201);
    expect((await da(marta, giulio, marta, 'titolare')).status).toBe(403);        // nessuno si promuove da sé
    const posta = b.posta.slice(n);
    expect(posta.filter((m) => m.a === 'luca@esempio.it').length).toBe(1);        // Anna ha fatto entrare Marta
    expect(posta.some((m) => m.a === 'marta@esempio.it')).toBe(true);
    expect(posta.map((m) => m.oggetto + m.testo).join()).not.toMatch(/Giulio|Bianchi|Marta|Anna/);
    expect((await luca.c.del(`/api/persone/${giulio.id}/accessi/${marta.id}`)).status).toBe(200);
    expect((await marta.c.get(`/api/persone/${giulio.id}`)).status).toBe(404);
  });

  it('chi è fuori dalla famiglia non entra con un id: si invita', async () => {
    const { luca, giulio } = await casa();
    const estraneo = await entra('paolo');
    expect((await da(luca, giulio, estraneo, 'lettore')).status).toBe(404);
  });

  it('l’unico delegato non può uscire né declassarsi; fra due, togliere l’altro è una richiesta', async () => {
    const { luca, giulio, anna } = await casa();
    expect((await luca.c.del(`/api/persone/${giulio.id}/accessi/${luca.id}`)).status).toBe(409);
    expect((await da(luca, giulio, luca, 'lettore')).status).toBe(409);
    await da(luca, giulio, anna, 'titolare');
    expect((await luca.c.del(`/api/persone/${giulio.id}/accessi/${anna.id}`, { prova: await codiceConferma(b, luca.c) })).status).toBe(202);
    expect(await livello(luca, giulio, anna)).toBe('titolare');
    expect((await luca.c.del(`/api/persone/${giulio.id}/accessi/${luca.id}`)).status).toBe(200);
  });

  it('con un permesso di prima si tiene chi c’è, ma per far entrare altri serve il testo nuovo', async () => {
    const { luca, giulio, anna, f } = await casa();
    await da(luca, giulio, anna, 'lettore');
    b.sqlite.prepare("UPDATE consensi SET versione_documento = 'assistito-beta-2026-12c' WHERE persona_id = ?").run(giulio.id);
    const marta = await entra('carla');
    void marta;
    expect((await schede(luca)).find((x) => x.id === giulio.id)!.far_entrare).toBe('permesso');
    const r = await da(luca, giulio, anna, 'caregiver');                          // anche allargare è una cosa nuova
    expect([r.status, ((await r.json()) as { serve_permesso: boolean }).serve_permesso]).toEqual([409, true]);
    expect((await luca.c.post('/api/inviti', { email: 'x@esempio.it', famiglia_id: f, schede: [{ persona_id: giulio.id, livello: 'lettore' }] })).status).toBe(409);
    expect((await anna.c.get(`/api/persone/${giulio.id}`)).status).toBe(200);
    expect((await luca.c.del(`/api/persone/${giulio.id}/accessi/${anna.id}`)).status).toBe(200);   // togliere si può sempre
    expect(VERSIONI_CON_DELEGA).toContain(INFORMATIVA_ASSISTITO.versione);
  });

  it('con un rappresentante legale decide lui chi entra: un altro delegato no (0058)', async () => {
    const { luca, anna, marta, f } = await casa();
    const t = await crea(luca, { nome: 'Tommaso', cognome: 'Bianchi', senza_cf: true, nato: '1990-01-01', famiglia_id: f, base_giuridica: 'rappresentante_legale',
      versione_documento: VERSIONI_DOCUMENTI.rappresentanza, estremi: 'Tribunale di Milano, decreto 1234/2025', rappresentante: 'amministratore_sostegno' });
    expect((await da(luca, t, anna, 'titolare')).status).toBe(201);
    expect((await schede(anna)).find((x) => x.id === t.id)!.far_entrare).toBe('rappresentante');
    // Anna propone Marta: la richiesta arriva a Luca, il rappresentante, e non a lei
    expect((await da(anna, t, marta, 'lettore')).status).toBe(202);
    const richieste = async (u: U) => (await schede(u)).find((x) => x.id === t.id)!.richieste.map((r) => [r.nome, r.proposta_da]);
    expect(await richieste(luca)).toEqual([['Marta', 'Anna']]);
    expect(await richieste(anna)).toEqual([]);
    expect(b.posta.some((m) => m.a === 'luca@esempio.it' && /rappresenti per legge/.test(m.testo))).toBe(true);
    const r = await anna.c.post('/api/inviti', { email: 'nuovo@esempio.it', schede: [{ persona_id: t.id, livello: 'lettore' }] });
    expect([r.status, await r.json()]).toEqual([202, { proposta: true }]);   // chiede a Luca (0059)
    expect((await da(luca, t, marta, 'lettore')).status).toBe(201);
    const rap = (u: U) => schede(u).then((x) => x.find((y) => y.id === t.id)!.rappresentanti.map((r) => [r.nome, r.tipo, r.tu, r.email]));
    expect(await rap(luca)).toEqual([['Luca', 'amministratore_sostegno', true, 'luca@esempio.it']]);
    expect(await rap(anna)).toEqual([['Luca', 'amministratore_sostegno', false, 'luca@esempio.it']]);
    expect(await rap(marta)).toEqual([['Luca', 'amministratore_sostegno', false, '']]);
  });

  it('un rappresentante ne indica un altro: entra con l’invito e decide anche lui (0058)', async () => {
    const { luca, anna, f } = await casa();
    const t = await crea(luca, { nome: 'Leo', cognome: 'Bianchi', senza_cf: true, nato: '2018-01-01', relazione: 'figlio', famiglia_id: f, base_giuridica: 'rappresentante_legale',
      versione_documento: VERSIONI_DOCUMENTI.rappresentanza, estremi: 'Genitore di un minore (responsabilità genitoriale)' });
    const nuovo = { nome: 'Sara', email: 'sara@esempio.it', tipo: 'genitore', estremi: 'responsabilità genitoriale' };
    expect((await anna.c.post(`/api/persone/${t.id}/rappresentanti`, nuovo)).status).toBe(404);   // non lo vede
    expect((await luca.c.post(`/api/persone/${t.id}/rappresentanti`, nuovo)).status).toBe(201);
    expect((await luca.c.post(`/api/persone/${t.id}/rappresentanti`, nuovo)).status).toBe(409);
    const tok = await invita(luca, 'sara@esempio.it', f, [{ persona_id: t.id, livello: 'caregiver' }]);
    const sara = await entra('sara');
    expect((await sara.c.post('/api/inviti/accetta', { token: tok })).status).toBe(200);
    const x = (await schede(sara)).find((y) => y.id === t.id)!;
    expect([x.mio, x.far_entrare, x.rappresentanti.map((r) => [r.nome, r.tipo, r.tu, r.account])]).toEqual(['titolare', 'si', [['Luca', 'genitore', false, true], ['Sara', 'genitore', true, true]]]);
    // chi non è ancora entrato si toglie; chi è entrato no
    const id = x.rappresentanti[1]!.id;
    expect((await luca.c.del(`/api/persone/${t.id}/rappresentanti/${id}`)).status).toBe(409);
  });

  it('il rappresentante decide dal link dell’email, anche senza account (0059)', async () => {
    const { luca, anna, marta, f } = await casa();
    const t = await crea(luca, { nome: 'Tommaso', cognome: 'Bianchi', senza_cf: true, nato: '1990-01-01', famiglia_id: f, base_giuridica: 'rappresentante_legale',
      versione_documento: VERSIONI_DOCUMENTI.rappresentanza, estremi: 'Tribunale di Milano, decreto 1234/2025', rappresentante: 'tutore' });
    await da(luca, t, anna, 'titolare');
    expect((await luca.c.post(`/api/persone/${t.id}/rappresentanti`, { nome: 'Sara', email: 'sara@esempio.it', tipo: 'tutore', estremi: 'decreto 99/2025' })).status).toBe(201);
    const link = (a: string) => { const m = [...b.posta].reverse().find((x) => x.a === a && /decidi#/.test(x.testo)); return m ? /decidi#(\S+)/.exec(m.testo)![1]! : ''; };
    const pub = (u: string, corpo: unknown) => client(b).post(u, corpo);
    // Anna (delegata, non rappresentante) propone Marta: Luca la trova in «Richieste», Sara riceve il link
    expect((await da(anna, t, marta, 'caregiver')).status).toBe(202);
    const tok = link('sara@esempio.it');
    expect(tok).not.toBe('');
    expect(b.posta.filter((m) => m.a === 'sara@esempio.it').every((m) => !/Tommaso|Marta|Anna/.test(m.testo))).toBe(true);   // nelle email niente nomi
    expect(await (await pub('/api/decidi/vedi', { token: tok })).json()).toEqual({ persona: 'Tommaso', chiede: 'Anna', entra: 'Marta', livello: 'caregiver' });
    expect((await pub('/api/decidi', { token: tok, esito: 'si' })).status).toBe(200);
    expect(await livello(luca, t, marta)).toBe('caregiver');
    expect((await pub('/api/decidi', { token: tok, esito: 'si' })).status).toBe(404);   // una volta sola
    // un indirizzo nuovo: Anna chiede, Luca dice sì dal link, l'invito parte e funziona
    expect((await anna.c.post('/api/inviti', { email: 'nuovo@esempio.it', schede: [{ persona_id: t.id, livello: 'lettore' }] })).status).toBe(202);
    expect(b.posta.some((m) => m.a === 'nuovo@esempio.it')).toBe(false);
    expect((await pub('/api/decidi', { token: link('luca@esempio.it'), esito: 'si' })).status).toBe(200);
    const inv = [...b.posta].reverse().find((m) => m.a === 'nuovo@esempio.it')!;
    const nuovo = await entra('nuovo');
    expect((await nuovo.c.post('/api/inviti/accetta', { token: /invito#(\S+)/.exec(inv.testo)![1] })).status).toBe(200);
    expect(await livello(luca, t, nuovo)).toBe('lettore');
    expect((await pub('/api/decidi/vedi', { token: 'x'.repeat(40) })).status).toBe(404);
  });

  it('a 18 anni decide lui: niente nuovi ingressi finché non dà il suo permesso, poi i genitori non lo rappresentano più', async () => {
    const { luca, f } = await casa();
    const leo = await crea(luca, { nome: 'Leo', cognome: 'Bianchi', senza_cf: true, nato: '2008-12-18', relazione: 'figlio', famiglia_id: f, base_giuridica: 'rappresentante_legale',
      versione_documento: VERSIONI_DOCUMENTI.rappresentanza, estremi: 'Genitore di un minore (responsabilità genitoriale)' });
    const x = async () => (await schede(luca)).find((y) => y.id === leo.id)!;
    expect([(await x()).maggiorenne_dal, (await x()).far_entrare]).toEqual([null, 'si']);
    vi.setSystemTime(new Date('2026-12-18T09:00:00Z'));
    expect([(await x()).maggiorenne_dal, (await x()).far_entrare]).toEqual(['2026-12-18', 'permesso']);
    expect((await luca.c.post('/api/inviti', { email: 'zia@esempio.it', schede: [{ persona_id: leo.id, livello: 'lettore' }] })).status).toBe(409);
    // il suo permesso, con il codice alla sua email
    const email = 'leo@esempio.it', aut = [{ utente_id: luca.id, ruolo: 'titolare' }];
    expect((await luca.c.post(`/api/persone/${leo.id}/consenso/codice`, { versione: INFORMATIVA_ASSISTITO.versione, firmatario: 'persona', email, autorizzati: aut })).status).toBe(200);
    expect((await luca.c.post(`/api/persone/${leo.id}/consenso/conferma`, { email, codice: /(\d{6})/.exec(b.posta.filter((m) => m.a === email).at(-1)!.oggetto)![1] })).status).toBe(201);
    const dopo = await x();
    expect([dopo.maggiorenne_dal, dopo.rappresentata, dopo.rappresentanti.length, dopo.far_entrare]).toEqual([null, false, 0, 'si']);
  });

  it('«chi la vede» sa il giorno del permesso con una prova, e chi vede solo le emergenze no', async () => {
    const { luca, giulio, anna } = await casa();
    await da(luca, giulio, anna, 'emergenze');
    const dato = (b.sqlite.prepare("SELECT MAX(dato) AS d FROM consensi WHERE persona_id = ? AND prova <> '' AND revocato IS NULL").get(giulio.id) as { d: string }).d;
    expect(dato).toBeTruthy();
    expect((await schede(luca)).find((x) => x.id === giulio.id)!.permesso_dal).toBe(dato);
    expect((await schede(anna)).find((x) => x.id === giulio.id)!.permesso_dal).toBeNull();
    b.sqlite.prepare("UPDATE consensi SET revocato = '2026-12-20' WHERE persona_id = ?").run(giulio.id);
    expect((await schede(luca)).find((x) => x.id === giulio.id)!.permesso_dal).toBeNull();
  });

  it('il permesso indica tutti quelli che vedono la scheda, con quello che possono fare davvero', async () => {
    const { luca, giulio, anna } = await casa();
    await da(luca, giulio, anna, 'emergenze');
    const chiedi = (autorizzati: unknown) => luca.c.post(`/api/persone/${giulio.id}/consenso/codice`, { versione: INFORMATIVA_ASSISTITO.versione, firmatario: 'persona', email: 'giulio@esempio.it', autorizzati });
    const io = { utente_id: luca.id, ruolo: 'titolare' };
    expect((await chiedi([io])).status).toBe(400);
    expect((await chiedi([io, { utente_id: anna.id, ruolo: 'caregiver' }])).status).toBe(400);
    expect((await chiedi([io, { utente_id: anna.id, ruolo: 'emergenze' }])).status).toBe(200);
  });
});

describe('solo le emergenze', () => {
  it('vede il foglio d’emergenza e nient’altro, nemmeno chi altro vede la scheda', async () => {
    const { luca, giulio, marta } = await casa();
    await luca.c.patch(`/api/persone/${giulio.id}/profilo`, { allergie: 'penicillina' });
    const med = await (await luca.c.post(`/api/persone/${giulio.id}/farmaci`, { nome: 'Ramipril', dose: '1 compressa', freq: 'ogni giorno', orari: ['08:00'], dal: '2026-01-01' })).json() as { id: string };
    /* dopo un cambio, chi vede solo le emergenze deve leggere la dose di adesso */
    expect((await luca.c.post(`/api/persone/${giulio.id}/farmaci/${med.id}/fasi`, { dal: '2026-02-01', dose: '2 compresse', freq: 'ogni giorno' })).status).toBe(201);
    await luca.c.post(`/api/persone/${giulio.id}/condizioni`, { nome: 'Demenza', area: 'mente' });
    expect((await da(luca, giulio, marta, 'emergenze')).status).toBe(201);
    const e = await (await marta.c.get(`/api/persone/${giulio.id}/emergenza`)).json();
    expect(Emergenza.parse(e)).toMatchObject({ nome: 'Giulio', allergie: 'penicillina', farmaci: [{ nome: 'Ramipril', dose: '2 compresse' }] });
    expect(JSON.stringify(e)).not.toMatch(/Demenza|BNCGLI/);
    for (const r of ['', '/eventi', '/farmaci', '/profilo', '/documenti', '/registro', '/esporta', '/consenso', '/condizioni', '/agenda', '/misure', '/medici']) {
      expect((await marta.c.get(`/api/persone/${giulio.id}${r}`)).status, r).toBe(404);
    }
    const s = (await schede(marta))[0]!;
    expect([s.mio, s.accessi, s.codice_fiscale, s.di_utente]).toEqual(['emergenze', [], '', null]);
    const p = PersonaSeguita.array().parse(await (await marta.c.get('/api/persone')).json())[0]!;
    expect([p.emergenze, p.aiutanti]).toEqual([true, []]);
    expect((await marta.c.del(`/api/persone/${giulio.id}/accessi/${marta.id}`)).status).toBe(200);   // può rinunciare
  });
});

describe('inviti', () => {
  it('apre solo le schede scelte, ognuna col suo livello', async () => {
    const { luca, giulio, sua, f } = await casa();
    const t = await invita(luca, 'sara@esempio.it', f, [{ persona_id: giulio.id, livello: 'caregiver' }, { persona_id: sua.id, livello: 'emergenze' }]);
    const sara = await entra('sara');
    expect(await (await sara.c.post('/api/inviti/accetta', { token: t })).json()).toEqual({ persone: expect.arrayContaining([giulio.id, sua.id]) });
    expect((await schede(sara)).map((x) => [x.nome, x.mio])).toEqual([['Giulio', 'caregiver'], ['Luca', 'emergenze']]);
  });

  it('se intanto chi ha invitato non è più delegato, la scheda non si apre', async () => {
    const { luca, giulio, anna, f } = await casa();
    await da(luca, giulio, anna, 'titolare');
    const t = await invita(anna, 'sara@esempio.it', f, [{ persona_id: giulio.id, livello: 'caregiver' }]);
    b.sqlite.prepare("UPDATE membri SET ruolo = 'lettore', titolare_dal = NULL WHERE utente_id = ?").run(anna.id);
    const sara = await entra('sara');
    expect(await (await sara.c.post('/api/inviti/accetta', { token: t })).json()).toEqual({ persone: [] });
    expect((await sara.c.get(`/api/persone/${giulio.id}`)).status).toBe(404);
  });

  it('chi aiuta o guarda soltanto non invita nessuno, e non apre schede che non gestisce', async () => {
    const { luca, giulio, sua, anna, f } = await casa();
    await da(luca, giulio, anna, 'caregiver');
    expect((await anna.c.post('/api/inviti', { email: 'x@esempio.it', famiglia_id: f, schede: [] })).status).toBe(403);
    await crea(anna, { nome: 'Teo', cognome: 'Bianchi', senza_cf: true, nato: '1980-06-11', famiglia_id: f });   // adesso è delegata di una scheda
    expect((await anna.c.post('/api/inviti', { email: 'x@esempio.it', famiglia_id: f, schede: [{ persona_id: giulio.id, livello: 'lettore' }] })).status).toBe(403);
    expect((await anna.c.post('/api/inviti', { email: 'x@esempio.it', famiglia_id: f, schede: [{ persona_id: sua.id, livello: 'lettore' }] })).status).toBe(404);
    expect((await luca.c.post('/api/inviti', { email: 'x@esempio.it', famiglia_id: f, schede: [{ persona_id: giulio.id, livello: 'titolare' }] })).status).toBe(400);
  });
});

describe('una scheda senza famiglia, o in più famiglie (0050)', () => {
  it('chi è invitato solo a una scheda non entra in famiglia, e di chi la segue vede i nomi, non le email', async () => {
    const { luca, giulio, anna, marta, f } = await casa();
    await da(luca, giulio, anna, 'caregiver');
    const r = await luca.c.post('/api/inviti', { email: 'rosa@esempio.it', schede: [{ persona_id: giulio.id, livello: 'caregiver' }] });
    expect(r.status).toBe(201);
    const rosa = await entra('rosa');
    expect((await rosa.c.post('/api/inviti/accetta', { token: InvitoCreato.parse(await r.json()).link.split('#')[1] })).status).toBe(200);
    const sue = await famiglie(rosa);
    expect(sue.map((x) => [x.id, x.membri, x.persone.map((p) => p.nome)])).toEqual([['', [], ['Giulio']]]);
    expect(sue[0]!.persone[0]!.accessi.map((a) => [a.nome, a.email]).sort()).toEqual([['Anna', ''], ['Luca', ''], ['Rosa', 'rosa@esempio.it']]);
    for (const u of ['/api/famiglie', '/api/persone', `/api/persone/${giulio.id}/consenso`]) {
      const testo = JSON.stringify(await (await rosa.c.get(u)).json());
      expect(testo, u).not.toMatch(/luca@|anna@|marta@/);
      expect(testo, u).not.toContain('Famiglia Bianchi');
    }
    /* il delegato sa a chi ha dato accesso; Anna, che aiuta soltanto, di Rosa vede solo il nome; Marta non la vede affatto */
    expect((await schede(luca)).find((x) => x.id === giulio.id)!.accessi.some((a) => a.email === 'rosa@esempio.it')).toBe(true);
    expect((await schede(anna))[0]!.accessi.map((a) => a.email).sort()).toEqual(['', 'anna@esempio.it', 'luca@esempio.it']);
    expect(JSON.stringify(await famiglie(marta))).not.toMatch(/[Rr]osa/);
    expect((await famiglie(luca)).find((x) => x.id === f)!.membri.some((m) => m.utente_id === rosa.id)).toBe(false);
  });

  it('senza scheda e senza famiglia l’invito non parte; due inviti per schede diverse valgono tutti e due', async () => {
    const { luca, giulio, sua } = await casa();
    expect((await luca.c.post('/api/inviti', { email: 'rosa@esempio.it', schede: [] })).status).toBe(400);
    const manda = async (id: string) => InvitoCreato.parse(await (await luca.c.post('/api/inviti', { email: 'rosa@esempio.it', schede: [{ persona_id: id, livello: 'lettore' }] })).json()).link.split('#')[1];
    const a = await manda(giulio.id), b2 = await manda(sua.id), a2 = await manda(giulio.id);
    const rosa = await entra('rosa');
    const stati = []; for (const t of [a, b2, a2]) stati.push((await rosa.c.post('/api/inviti/accetta', { token: t })).status);
    expect(stati).toEqual([400, 200, 200]);
    expect((await schede(rosa)).length).toBe(2);
  });

  it('la stessa scheda in due famiglie: compare in tutte e due, e chi la vede resta lo stesso', async () => {
    const { luca, sua, anna, marta, f } = await casa();
    const nostra = ((await (await luca.c.post('/api/famiglie', { nome: 'Casa nostra' })).json()) as { id: string }).id;
    expect((await luca.c.put(`/api/persone/${sua.id}/famiglie`, { famiglie: [f, nostra] })).status).toBe(200);
    expect((await famiglie(luca)).map((x) => [x.nome, x.persone.some((p) => p.id === sua.id)])).toEqual([['Famiglia Bianchi', true], ['Casa nostra', true]]);
    expect((await schede(anna)).length + (await schede(marta)).length).toBe(0);
    /* Anna vede la scheda ma non è in «Casa nostra»: non scopre che c'è */
    await da(luca, sua, anna, 'titolare');
    expect((await schede(anna))[0]!.famiglie).toEqual([f]);
    expect(JSON.stringify([await famiglie(anna), await (await anna.c.get('/api/persone')).json()])).not.toContain('Casa nostra');
    /* e cambiando le sue etichette non tocca quella che non vede */
    expect(await (await anna.c.put(`/api/persone/${sua.id}/famiglie`, { famiglie: [] })).json()).toEqual({ id: sua.id, famiglie: [] });
    expect((await schede(luca)).find((x) => x.id === sua.id)!.famiglie).toEqual([nostra]);
    expect((await anna.c.put(`/api/persone/${sua.id}/famiglie`, { famiglie: [nostra] })).status).toBe(404);
    /* tolta da «Famiglia Bianchi», Marta non è più nelle sue famiglie: per farla entrare si invita */
    expect((await da(luca, sua, marta, 'lettore')).status).toBe(404);
  });

  it('chi si fa riconoscere titolare non entra da sé in nessuna famiglia', async () => {
    const { luca, giulio } = await casa();
    const g = await entra('giulio');
    await g.c.post('/api/scheda-mia/chiedi', { codice_fiscale: CF.Giulio });
    const r = (await schede(luca)).find((x) => x.id === giulio.id)!.richieste[0]!;
    expect((await luca.c.post(`/api/richieste/${r.id}/accetta`)).status).toBe(200);
    expect((await famiglie(g)).map((x) => [x.id, x.membri.length, x.persone[0]!.mia])).toEqual([['', 0, true]]);
  });
});

describe('la persona decide su tutti', () => {
  /** Giulio ha dato il permesso con un codice alla sua email. */
  const conPermesso = async (luca: U, giulio: { id: string }, email = 'giulio@esempio.it', avvisi = false) => {
    const aut = (await schede(luca)).find((x) => x.id === giulio.id)!.accessi.map((a) => ({ utente_id: a.utente_id, ruolo: a.livello }));
    expect((await luca.c.post(`/api/persone/${giulio.id}/consenso/codice`, { versione: INFORMATIVA_ASSISTITO.versione, firmatario: 'persona', email, autorizzati: aut, avvisi })).status).toBe(200);
    expect((await luca.c.post(`/api/persone/${giulio.id}/consenso/conferma`, { email, codice: /(\d{6})/.exec(b.posta.filter((m) => m.a === email).at(-1)!.oggetto)![1] })).status).toBe(201);
  };

  it('il codice fiscale non basta: risposta uguale con o senza scheda; con il codice alla sua email diventa titolare', async () => {
    const { luca, giulio, anna } = await casa();
    await conPermesso(luca, giulio);
    await da(luca, giulio, anna, 'titolare');
    const g = await entra('giulio2');
    const n = b.posta.length;
    for (const x of [{ codice_fiscale: CF.Maria, email: 'giulio@esempio.it' }, { codice_fiscale: CF.Giulio, email: 'giulio2@esempio.it' }]) {
      expect(await (await g.c.post('/api/scheda-mia/codice', x)).json()).toEqual({ ok: true });
    }
    expect(b.posta.length).toBe(n);
    const chi = { codice_fiscale: CF.Giulio, email: 'giulio@esempio.it' };
    expect(await (await g.c.post('/api/scheda-mia/codice', chi)).json()).toEqual({ ok: true });
    const codice = /(\d{6})/.exec(b.posta.at(-1)!.oggetto)![1]!;
    expect((await g.c.get(`/api/persone/${giulio.id}`)).status).toBe(404);
    expect((await g.c.post('/api/scheda-mia/conferma', { ...chi, codice: codice === '000000' ? '111111' : '000000' })).status).toBe(400);
    expect((await anna.c.post('/api/scheda-mia/conferma', { ...chi, codice })).status).toBe(400);      // il codice vale solo per chi l'ha chiesto
    expect((await g.c.post('/api/scheda-mia/conferma', { ...chi, codice })).status).toBe(200);
    expect((await schede(g)).map((x) => [x.nome, x.mia, x.accessi.length])).toEqual([['Giulio', true, 3]]);

    /* decide su tutti, subito, delegati compresi; nessuno può togliere lui */
    expect((await luca.c.del(`/api/persone/${giulio.id}/accessi/${g.id}`, { prova: await codiceConferma(b, luca.c) })).status).toBe(409);
    expect((await g.c.del(`/api/persone/${giulio.id}/accessi/${anna.id}`)).status).toBe(200);
    expect((await da(g, giulio, luca, 'emergenze')).status).toBe(200);
    expect((await luca.c.get(`/api/persone/${giulio.id}`)).status).toBe(404);
  });

  it('i tentativi sono contati tutti, anche quelli che non trovano niente', async () => {
    const g = await entra('giulio');
    for (let i = 0; i < 5; i++) expect((await g.c.post('/api/scheda-mia/chiedi', { codice_fiscale: CF.Giulio })).status).toBe(200);
    expect((await g.c.post('/api/scheda-mia/chiedi', { codice_fiscale: CF.Giulio })).status).toBe(429);
  });

  it('lo conferma un delegato: per 7 giorni verso gli altri delegati valgono ancora le conferme', async () => {
    const { luca, giulio, anna, marta } = await casa();
    await da(luca, giulio, anna, 'titolare'); await da(luca, giulio, marta, 'caregiver');
    const g = await entra('giulio');
    await crea(g, { nome: 'Giulio', cognome: 'Bianchi', codice_fiscale: CF.Giulio, relazione: 'io', base_giuridica: 'se_stesso', bozza: true });   // si era aperto la sua
    await g.c.post('/api/scheda-mia/chiedi', { codice_fiscale: CF.Giulio });
    const r = (await schede(anna))[0]!.richieste;
    expect(r.map((x) => [x.email, x.e_lei])).toEqual([['giulio@esempio.it', true]]);
    expect((await marta.c.post(`/api/richieste/${r[0]!.id}/accetta`)).status).toBe(404);
    expect((await anna.c.post(`/api/richieste/${r[0]!.id}/accetta`)).status).toBe(200);
    expect((await schede(g)).map((x) => [x.id, x.mia])).toEqual([[giulio.id, true]]);                  // la bozza vuota ha lasciato il posto
    expect((await g.c.del(`/api/persone/${giulio.id}/accessi/${marta.id}`)).status).toBe(200);
    expect((await g.c.del(`/api/persone/${giulio.id}/accessi/${luca.id}`, { prova: await codiceConferma(b, g.c) })).status).toBe(202);
    expect(await livello(g, giulio, luca)).toBe('titolare');
    b.sqlite.prepare("UPDATE membri SET titolare_dal = '2026-12-01T00:00:00Z' WHERE utente_id = ?").run(g.id);
    expect((await g.c.del(`/api/persone/${giulio.id}/accessi/${luca.id}`)).status).toBe(200);
  });

  it('«sono io» scritto da sé non dà nessun potere', async () => {
    const { luca, giulio, anna, marta } = await casa();
    await da(luca, giulio, anna, 'titolare'); await da(luca, giulio, marta, 'lettore');
    expect((await marta.c.put(`/api/persone/${giulio.id}/parentela`, { relazione: 'io' })).status).toBe(200);
    expect((await schede(marta))[0]!.mia).toBe(false);
    expect((await marta.c.del(`/api/persone/${giulio.id}/accessi/${luca.id}`)).status).toBe(403);
  });

  it('«Solo se dico di sì io»: il delegato propone, la persona decide', async () => {
    const { luca, anna, f } = await casa();
    const g = await entra('giulio');
    const t = await invita(luca, 'anna2@esempio.it', f, []); void t;
    const giulio = (await schede(luca)).find((x) => x.nome === 'Giulio')!;
    const inv = await invita(luca, 'giulio@esempio.it', f, [{ persona_id: giulio.id, e_lei: true }]);
    expect((await g.c.post('/api/inviti/accetta', { token: inv })).status).toBe(200);
    expect((await luca.c.put(`/api/persone/${giulio.id}/delega`, { libera: false })).status).toBe(403);
    expect(await (await g.c.put(`/api/persone/${giulio.id}/delega`, { libera: false })).json()).toEqual({ libera: false });
    const r = await da(luca, giulio, anna, 'caregiver');
    expect([r.status, await r.json()]).toEqual([202, { proposta: true }]);
    expect((await anna.c.get(`/api/persone/${giulio.id}`)).status).toBe(404);
    expect((await luca.c.post('/api/inviti', { email: 'x@esempio.it', famiglia_id: f, schede: [{ persona_id: giulio.id, livello: 'lettore' }] })).status).toBe(409);
    expect((await schede(luca)).find((x) => x.id === giulio.id)!.richieste).toEqual([]);
    const rq = (await schede(g))[0]!.richieste[0]!;
    expect([rq.email, rq.proposta_da]).toEqual(['anna@esempio.it', 'Luca']);
    expect((await g.c.post(`/api/richieste/${rq.id}/accetta`, { livello: 'lettore' })).status).toBe(200);
    expect(await livello(g, giulio, anna)).toBe('lettore');
  });

  it('la sua scheda la elimina lei: 7 giorni per ripensarci, e un delegato non può fermarla', async () => {
    const { luca, sua, anna } = await casa();
    await da(luca, sua, anna, 'titolare');
    const r = (await (await luca.c.del(`/api/persone/${sua.id}`, { prova: await codiceConferma(b, luca.c) })).json()) as { id: string; stato: string };
    expect(r.stato).toBe('in_attesa');
    expect((await anna.c.post(`/api/richieste-gestione/${r.id}/ferma`)).status).toBe(403);
    await dopoGiorni(b, 8);
    expect(b.sqlite.prepare('SELECT 1 FROM persone WHERE id = ?').get(sua.id)).toBeUndefined();
  });

  it('l’eliminazione chiesta da un delegato la conferma solo la persona', async () => {
    const { luca, sua, anna, marta } = await casa();
    await da(luca, sua, anna, 'titolare'); await da(luca, sua, marta, 'titolare');
    b.sqlite.prepare("UPDATE membri SET titolare_dal = '2026-01-01T00:00:00Z' WHERE utente_id = ?").run(marta.id);
    const r = (await (await anna.c.del(`/api/persone/${sua.id}`, { prova: await codiceConferma(b, anna.c) })).json()) as { id: string; stato: string };
    expect(r.stato).toBe('attesa_conferma');
    expect((await marta.c.post(`/api/richieste-gestione/${r.id}/conferma`, { prova: await codiceConferma(b, marta.c) })).status).toBe(403);
    expect((await luca.c.post(`/api/richieste-gestione/${r.id}/ferma`)).status).toBe(200);
  });

  it('se ha lasciato l’email la persona sa che è entrato qualcuno; se no, non la si conserva', async () => {
    const { luca, giulio, anna, marta } = await casa();
    await conPermesso(luca, giulio);
    expect(b.sqlite.prepare('SELECT email_avvisi FROM persone WHERE id = ?').get(giulio.id)).toEqual({ email_avvisi: '' });
    let n = b.posta.length;
    await da(luca, giulio, anna, 'lettore');
    expect(b.posta.slice(n).some((m) => m.a === 'giulio@esempio.it')).toBe(false);
    await conPermesso(luca, giulio, 'giulio@esempio.it', true);
    n = b.posta.length;
    await da(luca, giulio, marta, 'lettore');
    expect(b.posta.slice(n).filter((m) => m.a === 'giulio@esempio.it').map((m) => m.oggetto)).toEqual(['Qualcuno è entrato nella tua scheda']);
  });

  it('con un documento: solo chi amministra, e solo per chi ha già un account', async () => {
    const { luca, giulio } = await casa();
    const g = await entra('giulio'), adm = await entra('admin');
    const corpo = { persona_id: giulio.id, email: 'giulio@esempio.it', riferimento: 'email del 17/12' };
    expect((await luca.c.post('/api/amministrazione/riconosci', corpo)).status).toBe(404);
    expect((await adm.c.post('/api/amministrazione/riconosci', corpo)).status).toBe(401);   // il pannello è chiuso
    await apriPannello(b, adm.c);
    expect((await adm.c.post('/api/amministrazione/riconosci', { ...corpo, email: 'nessuno@esempio.it' })).status).toBe(409);
    expect((await adm.c.post('/api/amministrazione/riconosci', corpo)).status).toBe(200);
    expect((await schede(g))[0]!.mia).toBe(true);
    expect((await adm.c.get(`/api/persone/${giulio.id}`)).status).toBe(404);
  });

  it('con un rappresentante legale il titolare non si riconosce dall’app', async () => {
    const luca = await entra('luca');
    const p = await crea(luca, { nome: 'Giulio', cognome: 'Bianchi', codice_fiscale: CF.Giulio, base_giuridica: 'rappresentante_legale', estremi: 'Decreto n. 12', versione_documento: VERSIONI_DOCUMENTI.rappresentanza });
    expect((await luca.c.post('/api/inviti', { email: 'giulio@esempio.it', famiglia_id: famDi(p), schede: [{ persona_id: p.id, e_lei: true }] })).status).toBe(409);
  });
});

describe('le migrazioni 0049 e 0050 su dati di prima', () => {
  const dir = new URL('../../../db/migrations/', import.meta.url);
  const file = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  it('chi vedeva una scheda la vede ancora, nessuno in più; le richieste e gli inviti aperti valgono per ogni scheda', () => {
    const db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON');
    for (const f of file.filter((x) => x < '0049')) db.exec(readFileSync(new URL(f, dir), 'utf8'));
    const T = "'2026-11-01T00:00:00Z'";
    db.exec(`INSERT INTO utenti (id, email, creato) VALUES ('a','a@x.it',${T}),('l','l@x.it',${T}),('g','g@x.it',${T}),('z','z@x.it',${T});
      INSERT INTO spazi (id, nome, creato, creato_da) VALUES ('s1','Famiglia Rossi',${T},'a'),('s2','Altra',${T},'z'),('s3','Vuota',${T},'a');
      INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto, titolare_dal) VALUES ('s1','a','titolare',${T},${T}),('s1','l','titolare',${T},${T}),('s1','g','lettore',${T},NULL),('s2','z','titolare',${T},${T}),('s3','a','titolare',${T},${T});
      INSERT INTO persone (id, spazio_id, nome, base_giuridica, creato, modificato) VALUES ('p1','s1','Uno','consenso_interessato','2026-11-01T00:00:00Z',${T}),('p2','s1','Due','se_stesso','2026-11-02T00:00:00Z',${T}),('p3','s1','Tre','consenso_interessato','2026-11-02T00:00:00Z',${T}),('p4','s2','Quattro','consenso_interessato',${T},${T});
      INSERT INTO consensi (id, utente_id, spazio_id, persona_id, tipo, versione_documento, dato, metodo) VALUES ('c2','l','s1','p2','dati_salute','v',${T},'web'),('c1','a','s1','p1','dati_salute','v',${T},'web');
      INSERT INTO parentele (persona_id, utente_id, relazione, inversa) VALUES ('p2','l','io','io'),('p1','g','io','io');
      INSERT INTO inviti (id, spazio_id, email, ruolo, token_hash, creato, creato_da, scade) VALUES ('i1','s1','n@x.it','caregiver','h',${T},'a','2027-01-01T00:00:00Z');
      INSERT INTO richieste_gestione (id, tipo, spazio_id, bersaglio_id, dati, richiesto_da, creato, serve_conferma, scade, stato) VALUES ('r1','ruolo','s1','l','{"ruolo":"fuori"}','a',${T},1,'2027-01-01T00:00:00Z','attesa_conferma');
      INSERT INTO richieste_gestione (id, tipo, spazio_id, persona_id, dati, richiesto_da, creato, serve_conferma, scade, stato) VALUES ('r2','elimina_persona','s1','p3','{}','a',${T},1,'2027-01-01T00:00:00Z','attesa_conferma');`);
    const VEDE = 'SELECT p.id AS p, m.utente_id AS u, m.ruolo AS r, m.titolare_dal AS t FROM persone p JOIN membri m ON m.spazio_id = p.spazio_id ORDER BY 1, 2';
    const prima = db.prepare(VEDE).all();
    db.exec(readFileSync(new URL(file.find((x) => x.startsWith('0049'))!, dir), 'utf8'));
    const famiglieDopo49 = db.prepare('SELECT p.id, s.famiglia_id AS f FROM persone p JOIN spazi s ON s.id = p.spazio_id ORDER BY 1').all();
    db.exec(readFileSync(new URL(file.find((x) => x.startsWith('0050'))!, dir), 'utf8'));
    expect(db.prepare('SELECT p.id, x.famiglia_id AS f FROM persone p JOIN spazi_famiglie x ON x.spazio_id = p.spazio_id ORDER BY 1').all()).toEqual(famiglieDopo49);
    expect(db.prepare(VEDE).all()).toEqual(prima);
    expect(db.prepare('SELECT COUNT(DISTINCT spazio_id) AS n FROM persone').get()).toEqual({ n: 4 });
    expect(db.prepare("SELECT DISTINCT f.nome FROM persone p JOIN spazi s ON s.id = p.spazio_id JOIN spazi_famiglie x ON x.spazio_id = s.id JOIN famiglie f ON f.id = x.famiglia_id WHERE p.id IN ('p1','p2','p3')").all()).toEqual([{ nome: 'Famiglia Rossi' }]);
    /* titolare solo chi ha creato la propria scheda come «se stesso»: «sono io» scritto da g su p1 non vale */
    expect(db.prepare('SELECT id, di_utente FROM persone WHERE di_utente IS NOT NULL').all()).toEqual([{ id: 'p2', di_utente: 'l' }]);
    expect(db.prepare('SELECT p.id FROM inviti_schede x JOIN persone p ON p.spazio_id = x.spazio_id ORDER BY 1').all()).toEqual([{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM richieste_gestione r JOIN persone p ON p.spazio_id = r.spazio_id WHERE r.tipo = 'ruolo'").get()).toEqual({ n: 3 });
    expect(db.prepare("SELECT r.spazio_id = p.spazio_id AS ok FROM richieste_gestione r JOIN persone p ON p.id = r.persona_id WHERE r.id = 'r2'").get()).toEqual({ ok: 1 });
    expect(db.prepare("SELECT k.spazio_id = p.spazio_id AS ok FROM consensi k JOIN persone p ON p.id = k.persona_id").all()).toEqual([{ ok: 1 }, { ok: 1 }]);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });
});
