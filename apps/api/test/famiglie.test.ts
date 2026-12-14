/*
 * Famiglie e gruppi: piu' persone in un gruppo, piu' gruppi per utente, il proprio
 * profilo, le parentele nei due versi, ruoli, spostamenti e richieste d'aiuto.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Famiglia, InvitoCreato, Persona, PersonaSeguita, RELAZIONI, VERSIONI_DOCUMENTI, inversa, scelteRelazione, sessoDaRelazione, tuo } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T09:00:00Z')); b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/* codici fiscali inventati ma validi */
const CF = { Giulio: 'BNCGLI40T10F205G', Maria: 'BNCNNA85M52F205W', Io: 'BNCGLU50C12F205R' } as const;
const base = { base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute } as const;
type C = ReturnType<typeof client>;
const famiglie = async (c: C) => Famiglia.array().parse(await (await c.get('/api/famiglie')).json());
const aggiungi = async (c: C, corpo: Record<string, unknown>) => {
  const r = await c.post('/api/persone', { ...base, ...corpo });
  if (r.status !== 201) throw new Error(`${r.status} ${await r.text()}`);
  return Persona.parse(await r.json());
};
const conta = (sql: string, ...v: unknown[]) => (b.sqlite.prepare(sql).get(...(v as string[])) as { n: number }).n;

describe('parentele: le parole', () => {
  it('verso opposto, genere, possessivo', () => {
    expect(inversa('figlia', 'M')).toBe('padre');
    expect(inversa('figlia', 'F')).toBe('madre');
    expect(inversa('padre', '')).toBe('');            // il sesso di chi aggiunge non si sa
    expect(inversa('nipote', 'M')).toBe('');          // nonno o zio? non si dice
    expect(inversa('infermiera', 'M')).toBe('assistito');
    expect(sessoDaRelazione('madre')).toBe('F');
    expect(sessoDaRelazione('nipote')).toBe('');
    expect(tuo('madre')).toBe('tua madre');
    expect(tuo('io')).toBe('sei tu');
    expect(scelteRelazione('F').principali).toEqual(['io', 'madre', 'figlia', 'moglie', 'nonna']);
  });

  it('il database accetta esattamente le parole del codice (stesso elenco nel CHECK)', async () => {
    const anna = client(b, (await entraConConsensi(b, 'anna@esempio.it')).cookie);
    const p = await aggiungi(anna, { nome: 'Giulio', cognome: 'Bianchi', codice_fiscale: CF.Giulio });
    const u = (b.sqlite.prepare('SELECT id FROM utenti').get() as { id: string }).id;
    const prova = b.sqlite.prepare('INSERT INTO parentele (persona_id, utente_id, relazione, inversa) VALUES (?, ?, ?, ?) ON CONFLICT (persona_id, utente_id) DO UPDATE SET relazione = excluded.relazione');
    for (const r of RELAZIONI.filter((x) => x !== 'io')) expect(() => prova.run(p.id, u, r, '')).not.toThrow();
  });
});

describe('famiglie e gruppi', () => {
  it('una famiglia con piu\' persone; un secondo gruppo a parte; il proprio profilo', async () => {
    const anna = client(b, (await entraConConsensi(b, 'anna@esempio.it')).cookie);
    const giulio = await aggiungi(anna, { nome: 'Giulio', cognome: 'Bianchi', codice_fiscale: CF.Giulio, relazione: 'padre', famiglia: 'Famiglia Bianchi' });
    const maria = await aggiungi(anna, { nome: 'Maria', cognome: 'Bianchi', codice_fiscale: CF.Maria, relazione: 'madre', spazio_id: giulio.spazio_id });
    expect(maria.spazio_id).toBe(giulio.spazio_id);
    const io = await aggiungi(anna, { nome: 'Anna', cognome: 'Bianchi', codice_fiscale: CF.Io, relazione: 'io', base_giuridica: 'se_stesso', famiglia: 'Casa nostra' });
    expect(io.spazio_id).not.toBe(giulio.spazio_id);

    const f = await famiglie(anna);
    expect(f.map((g) => [g.nome, g.ruolo, g.persone.map((p) => `${p.nome}:${p.relazione}:${p.sesso}`)])).toEqual([
      ['Famiglia Bianchi', 'titolare', ['Giulio:padre:M', 'Maria:madre:F']],
      ['Casa nostra', 'titolare', ['Anna:io:M']],
    ]);
    // il codice fiscale si vede mascherato
    expect(f[0]!.persone[0]!.codice_fiscale).toBe('BNC•••••••••205G');
    const el = PersonaSeguita.array().parse(await (await anna.get('/api/persone')).json());
    expect(el.map((p) => [p.nome, p.famiglia, p.relazione])).toEqual([['Giulio', 'Famiglia Bianchi', 'padre'], ['Maria', 'Famiglia Bianchi', 'madre'], ['Anna', 'Casa nostra', 'io']]);
  });

  it('il proprio profilo e\' uno solo; la parentela deve tornare con il sesso del codice fiscale', async () => {
    const anna = client(b, (await entraConConsensi(b, 'anna@esempio.it')).cookie);
    await aggiungi(anna, { nome: 'Anna', cognome: 'Bianchi', codice_fiscale: CF.Io, relazione: 'io', base_giuridica: 'se_stesso' });
    const r = await anna.post('/api/persone', { ...base, nome: 'Giulio', cognome: 'Bianchi', codice_fiscale: CF.Giulio, relazione: 'io', base_giuridica: 'se_stesso' });
    expect(r.status).toBe(409);
    expect(((await r.json()) as { errore: string }).errore).toMatch(/profilo c'è già/);
    expect((await anna.post('/api/persone', { ...base, nome: 'Giulio', cognome: 'Bianchi', codice_fiscale: CF.Giulio, relazione: 'madre' })).status).toBe(400);
    expect((await anna.post('/api/persone', { ...base, nome: 'Giulio', cognome: 'Bianchi', codice_fiscale: CF.Giulio, relazione: 'cugino di campagna' })).status).toBe(400);
    expect(conta('SELECT COUNT(*) AS n FROM persone')).toBe(1);
  });

  it('senza codice fiscale il sesso viene dalla parentela', async () => {
    const anna = client(b, (await entraConConsensi(b, 'anna@esempio.it')).cookie);
    const p = await aggiungi(anna, { nome: 'Sara', cognome: 'Bianchi', nato: '1990-05-01', senza_cf: true, relazione: 'sorella' });
    expect((b.sqlite.prepare('SELECT sesso FROM persone WHERE id = ?').get(p.id) as { sesso: string }).sesso).toBe('F');
  });

  it('in un gruppo altrui serve poter scrivere; in un gruppo che non vedi, 404', async () => {
    const anna = client(b, (await entraConConsensi(b, 'anna@esempio.it')).cookie);
    const g = await aggiungi(anna, { nome: 'Giulio', cognome: 'Bianchi', codice_fiscale: CF.Giulio });
    const estraneo = client(b, (await entraConConsensi(b, 'x@esempio.it')).cookie);
    expect((await estraneo.post('/api/persone', { ...base, nome: 'Maria', cognome: 'B', codice_fiscale: CF.Maria, spazio_id: g.spazio_id })).status).toBe(404);
    const { link } = InvitoCreato.parse(await (await anna.post(`/api/spazi/${g.spazio_id}/inviti`, { email: 'paolo@esempio.it', ruolo: 'lettore' })).json());
    const paolo = client(b, (await entraConConsensi(b, 'paolo@esempio.it')).cookie);
    await paolo.post('/api/inviti/accetta', { token: link.split('#')[1] });
    expect((await paolo.post('/api/persone', { ...base, nome: 'Maria', cognome: 'B', codice_fiscale: CF.Maria, spazio_id: g.spazio_id })).status).toBe(403);
    // e anche dalla rotta del gruppo valgono le regole del codice fiscale
    expect((await anna.post(`/api/spazi/${g.spazio_id}/persone`, { ...base, nome: 'Maria', cognome: 'B' })).status).toBe(400);
  });
});

describe('inviti con parentela, membri e ruoli', () => {
  async function prepara() {
    const anna = client(b, (await entraConConsensi(b, 'anna@esempio.it')).cookie);
    const giulio = await aggiungi(anna, { nome: 'Giulio', cognome: 'Bianchi', codice_fiscale: CF.Giulio, relazione: 'padre', famiglia: 'Famiglia Bianchi' });
    const maria = await aggiungi(anna, { nome: 'Maria', cognome: 'Bianchi', codice_fiscale: CF.Maria, spazio_id: giulio.spazio_id });
    return { anna, giulio, maria, sp: giulio.spazio_id };
  }
  async function invita(anna: C, sp: string, email: string, corpo: Record<string, unknown> = {}) {
    const { link } = InvitoCreato.parse(await (await anna.post(`/api/spazi/${sp}/inviti`, { email, ruolo: 'caregiver', ...corpo })).json());
    const u = await entraConConsensi(b, email);
    const c = client(b, u.cookie);
    expect((await c.post('/api/inviti/accetta', { token: link.split('#')[1] })).status).toBe(200);
    return { c, id: u.io.id };
  }

  it('chi invita dice chi e\' l\'invitato per ciascuna persona: si salva nei due versi', async () => {
    const { anna, giulio, maria, sp } = await prepara();
    // l'invito aperto mostra le parentele (solo per persone del gruppo)
    await anna.post(`/api/spazi/${sp}/inviti`, { email: 'sara@esempio.it', ruolo: 'caregiver', parentele: { [giulio.id]: 'figlia', [maria.id]: 'figlia', p_altrove: 'amica' } });
    expect((await famiglie(anna))[0]!.inviti[0]!.parentele).toEqual({ [giulio.id]: 'figlia', [maria.id]: 'figlia' });
    const { c: sara, id } = await invita(anna, sp, 'sara@esempio.it', { parentele: { [giulio.id]: 'figlia', [maria.id]: 'figlia' } });
    const suoi = await famiglie(sara);
    expect(suoi[0]!.persone.map((p) => p.relazione)).toEqual(['padre', 'madre']);
    expect(suoi[0]!.inviti).toEqual([]);                 // gli inviti li vede solo il responsabile
    const m = (await famiglie(anna))[0]!.membri.find((x) => x.utente_id === id)!;
    expect(m.parentele).toEqual({ [giulio.id]: 'figlia', [maria.id]: 'figlia' });
  });

  it('parentela indicata da se\': si cambia, si toglie; non su persone che non vedi', async () => {
    const { anna, maria } = await prepara();
    const r = await anna.put(`/api/persone/${maria.id}/parentela`, { relazione: 'madre' });
    expect(await r.json()).toEqual({ relazione: 'madre', inversa: '' });
    expect((await anna.put(`/api/persone/${maria.id}/parentela`, { relazione: 'padre' })).status).toBe(400);  // e' una donna
    expect((await anna.put(`/api/persone/${maria.id}/parentela`, { relazione: 'boh' })).status).toBe(400);
    expect(await (await anna.put(`/api/persone/${maria.id}/parentela`, { relazione: '' })).json()).toEqual({ relazione: '', inversa: '' });
    expect(conta('SELECT COUNT(*) AS n FROM parentele WHERE persona_id = ?', maria.id)).toBe(0);
    const estraneo = client(b, (await entraConConsensi(b, 'x@esempio.it')).cookie);
    expect((await estraneo.put(`/api/persone/${maria.id}/parentela`, { relazione: 'amica' })).status).toBe(404);
  });

  it('«sono io» per una persona sola, e una persona e\' un utente solo', async () => {
    const { anna, giulio, maria, sp } = await prepara();
    expect((await anna.put(`/api/persone/${maria.id}/parentela`, { relazione: 'io' })).status).toBe(200);
    expect((await anna.put(`/api/persone/${giulio.id}/parentela`, { relazione: 'io' })).status).toBe(409);
    const { c: sara } = await invita(anna, sp, 'sara@esempio.it');
    expect((await sara.put(`/api/persone/${maria.id}/parentela`, { relazione: 'io' })).status).toBe(409);
  });

  it('rinominare il gruppo e cambiare ruoli: solo il responsabile; mai senza responsabile', async () => {
    const { anna, sp } = await prepara();
    const { c: sara, id: saraId } = await invita(anna, sp, 'sara@esempio.it');
    expect((await sara.patch(`/api/spazi/${sp}`, { nome: 'Nostra' })).status).toBe(403);
    expect(await (await anna.patch(`/api/spazi/${sp}`, { nome: '  I Bianchi ' })).json()).toMatchObject({ nome: 'I Bianchi' });
    const annaId = (b.sqlite.prepare("SELECT id FROM utenti WHERE email = 'anna@esempio.it'").get() as { id: string }).id;
    // l'unico responsabile non si declassa
    expect((await anna.patch(`/api/spazi/${sp}/membri/${annaId}`, { ruolo: 'caregiver' })).status).toBe(409);
    expect((await sara.patch(`/api/spazi/${sp}/membri/${saraId}`, { ruolo: 'titolare' })).status).toBe(403);
    expect(await (await anna.patch(`/api/spazi/${sp}/membri/${saraId}`, { ruolo: 'titolare' })).json()).toEqual({ utente_id: saraId, ruolo: 'titolare' });
    // ora che c'e' un altro responsabile, Anna puo' passare ad «aiuta»
    expect((await anna.patch(`/api/spazi/${sp}/membri/${annaId}`, { ruolo: 'caregiver' })).status).toBe(200);
    expect((await anna.patch(`/api/spazi/${sp}`, { nome: 'Di nuovo' })).status).toBe(403);
    const estraneo = client(b, (await entraConConsensi(b, 'x@esempio.it')).cookie);
    expect((await estraneo.patch(`/api/spazi/${sp}/membri/${saraId}`, { ruolo: 'lettore' })).status).toBe(404);
  });

  it('chi esce dal gruppo perde anche le sue parentele con quelle persone', async () => {
    const { anna, giulio, sp } = await prepara();
    const { id } = await invita(anna, sp, 'sara@esempio.it', { parentele: { [giulio.id]: 'figlia' } });
    expect(conta('SELECT COUNT(*) AS n FROM parentele WHERE utente_id = ?', id)).toBe(1);
    expect((await anna.del(`/api/spazi/${sp}/membri/${id}`)).status).toBe(200);
    expect(conta('SELECT COUNT(*) AS n FROM parentele WHERE utente_id = ?', id)).toBe(0);
  });
});

describe('spostare persone, eliminare gruppi', () => {
  it('una persona passa da un gruppo all\'altro: chi stava solo nel vecchio non la vede piu\'', async () => {
    const anna = client(b, (await entraConConsensi(b, 'anna@esempio.it')).cookie);
    const giulio = await aggiungi(anna, { nome: 'Giulio', cognome: 'Bianchi', codice_fiscale: CF.Giulio });
    const maria = await aggiungi(anna, { nome: 'Maria', cognome: 'Bianchi', codice_fiscale: CF.Maria, famiglia: 'Famiglia Bianchi' });
    const { link } = InvitoCreato.parse(await (await anna.post(`/api/spazi/${giulio.spazio_id}/inviti`, { email: 'laura@esempio.it', ruolo: 'caregiver', parentele: { [giulio.id]: 'figlia' } })).json());
    const laura = client(b, (await entraConConsensi(b, 'laura@esempio.it')).cookie);
    await laura.post('/api/inviti/accetta', { token: link.split('#')[1] });
    expect((await laura.get(`/api/persone/${giulio.id}`)).status).toBe(200);

    // Laura (non responsabile) non sposta; un gruppo che non vedi: 404
    expect((await laura.post(`/api/persone/${giulio.id}/sposta`, { spazio_id: maria.spazio_id })).status).toBe(404);
    expect((await anna.post(`/api/persone/${giulio.id}/sposta`, { spazio_id: 'sp_nessuno' })).status).toBe(404);
    expect((await anna.post(`/api/persone/${giulio.id}/sposta`, { spazio_id: giulio.spazio_id })).status).toBe(409);
    expect(await (await anna.post(`/api/persone/${giulio.id}/sposta`, { spazio_id: maria.spazio_id })).json()).toEqual({ id: giulio.id, spazio_id: maria.spazio_id });
    expect((await laura.get(`/api/persone/${giulio.id}`)).status).toBe(404);
    expect(conta('SELECT COUNT(*) AS n FROM parentele WHERE persona_id = ?', giulio.id)).toBe(0);

    // il gruppo vecchio e' vuoto: si puo' eliminare; uno con persone no
    expect((await anna.del(`/api/spazi/${maria.spazio_id}`)).status).toBe(409);
    expect((await laura.del(`/api/spazi/${giulio.spazio_id}`)).status).toBe(403);
    expect((await anna.del(`/api/spazi/${giulio.spazio_id}`)).status).toBe(200);
    expect((await famiglie(anna)).map((g) => [g.nome, g.persone.length])).toEqual([['Famiglia Bianchi', 2]]);
  });

  it('verso un gruppo dove si aiuta soltanto non si sposta: servono tutti e due da responsabile', async () => {
    const anna = client(b, (await entraConConsensi(b, 'anna@esempio.it')).cookie);
    const giulio = await aggiungi(anna, { nome: 'Giulio', cognome: 'Bianchi', codice_fiscale: CF.Giulio });
    const luca = client(b, (await entraConConsensi(b, 'luca@esempio.it')).cookie);
    const maria = await aggiungi(luca, { nome: 'Maria', cognome: 'Bianchi', codice_fiscale: CF.Maria });
    const { link } = InvitoCreato.parse(await (await luca.post(`/api/spazi/${maria.spazio_id}/inviti`, { email: 'anna@esempio.it', ruolo: 'caregiver' })).json());
    await anna.post('/api/inviti/accetta', { token: link.split('#')[1] });
    expect((await anna.post(`/api/persone/${giulio.id}/sposta`, { spazio_id: maria.spazio_id })).status).toBe(403);
    expect((b.sqlite.prepare('SELECT spazio_id FROM persone WHERE id = ?').get(giulio.id) as { spazio_id: string }).spazio_id).toBe(giulio.spazio_id);
  });
});

describe('richieste d\'aiuto', () => {
  it('il responsabile le vede, invita o ignora; chi chiede non vede niente', async () => {
    const anna = client(b, (await entraConConsensi(b, 'anna@esempio.it')).cookie);
    const giulio = await aggiungi(anna, { nome: 'Giulio', cognome: 'Bianchi', codice_fiscale: CF.Giulio });
    const luca = client(b, (await entraConConsensi(b, 'luca@esempio.it')).cookie);
    await aggiungi(luca, { nome: 'Giulio', cognome: 'Bianchi', codice_fiscale: CF.Giulio });
    const [g] = await famiglie(anna);
    expect(g!.richieste).toEqual([expect.objectContaining({ persona_id: giulio.id, persona: 'Giulio', email: 'luca@esempio.it' })]);
    /* 19 · blocco 1.6: l'email al responsabile non nomina la persona assistita */
    const avviso = b.posta.find((x) => x.a === 'anna@esempio.it' && /richiesta/i.test(x.oggetto));
    expect(avviso).toBeDefined();
    expect(`${avviso!.oggetto} ${avviso!.testo}`).not.toMatch(/Giulio/);
    expect((await famiglie(luca)).flatMap((x) => x.richieste)).toEqual([]);
    expect((await luca.post(`/api/richieste/${g!.richieste[0]!.id}/ignora`)).status).toBe(404);
    expect((await anna.post(`/api/richieste/${g!.richieste[0]!.id}/ignora`)).status).toBe(200);
    expect((await famiglie(anna))[0]!.richieste).toEqual([]);
  });
});
