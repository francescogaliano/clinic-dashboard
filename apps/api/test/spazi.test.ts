import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Consenso, InvitoCreato, Membro, Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { INVITO_GIORNI } from '../src/spazi';
import { client, entra, entraConConsensi, nuovoBanco, type Banco, type Utente } from './aiuti';

let b: Banco;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T09:00:00Z'));
  b = nuovoBanco();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const PERSONA = {
  nome: 'Giulio',
  cognome: 'Bianchi',
  nato: '1950-03-12',
  senza_cf: true,
  base_giuridica: 'consenso_interessato',
  versione_documento: VERSIONI_DOCUMENTI.dati_salute,
} as const;

async function creaSpazio(u: Utente, nome = 'Famiglia Bianchi'): Promise<Spazio> {
  const r = await client(b, u.cookie).post('/api/spazi', { nome });
  expect(r.status).toBe(201);
  return Spazio.parse(await r.json());
}
async function invitaEAccetta(titolare: Utente, spazio: Spazio, email: string, ruolo: 'caregiver' | 'lettore'): Promise<Utente> {
  const r = await client(b, titolare.cookie).post(`/api/spazi/${spazio.id}/inviti`, { email, ruolo });
  expect(r.status).toBe(201);
  const { link } = InvitoCreato.parse(await r.json());
  const ospite = await entraConConsensi(b, email);
  const acc = await client(b, ospite.cookie).post('/api/inviti/accetta', { token: link.split('#')[1] });
  expect(acc.status).toBe(200);
  return ospite;
}

/* ================================================================ consensi */
describe('consensi', () => {
  it('senza termini e informativa non si crea uno spazio', async () => {
    const u = await entra(b, 'anna@esempio.it');
    expect((await client(b, u.cookie).post('/api/spazi', { nome: 'X' })).status).toBe(403);
  });

  it('si accetta solo la versione corrente del documento', async () => {
    const u = await entra(b, 'anna@esempio.it');
    expect((await client(b, u.cookie).post('/api/consensi', { tipo: 'privacy', versione_documento: 'vecchia' })).status).toBe(409);
  });

  it('la revoca lascia la traccia e blocca le nuove operazioni', async () => {
    const u = await entraConConsensi(b, 'anna@esempio.it');
    const c = client(b, u.cookie);
    const lista = Consenso.array().parse(await (await c.get('/api/consensi')).json());
    const privacy = lista.find((x) => x.tipo === 'privacy')!;
    expect((await c.post(`/api/consensi/${privacy.id}/revoca`)).status).toBe(200);
    expect((await c.post('/api/spazi', { nome: 'X' })).status).toBe(403);
    const riga = b.sqlite.prepare('SELECT revocato FROM consensi WHERE id = ?').get(privacy.id) as { revocato: string };
    expect(riga.revocato).toBe('2026-12-10T09:00:00.000Z');
  });

  it("non si revoca il consenso di un altro", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const bruno = await entraConConsensi(b, 'bruno@esempio.it');
    const suoi = Consenso.array().parse(await (await client(b, anna.cookie).get('/api/consensi')).json());
    expect((await client(b, bruno.cookie).post(`/api/consensi/${suoi[0]!.id}/revoca`)).status).toBe(404);
  });
});

/* ======================================================= spazi e persone */
describe('spazi e persone', () => {
  it('chi crea lo spazio ne e il titolare e lo vede nel suo elenco', async () => {
    const u = await entraConConsensi(b, 'anna@esempio.it');
    const s = await creaSpazio(u);
    expect(s.ruolo).toBe('titolare');
    const lista = Spazio.array().parse(await (await client(b, u.cookie).get('/api/spazi')).json());
    expect(lista).toEqual([s]);
  });

  it('una persona nasce sempre con il suo consenso, nella stessa operazione', async () => {
    const u = await entraConConsensi(b, 'anna@esempio.it');
    const s = await creaSpazio(u);
    const r = await client(b, u.cookie).post(`/api/spazi/${s.id}/persone`, PERSONA);
    expect(r.status).toBe(201);
    const p = Persona.parse(await r.json());
    const riga = b.sqlite.prepare(
      'SELECT c.tipo, c.persona_id, c.spazio_id FROM persone p JOIN consensi c ON c.id = p.consenso_id WHERE p.id = ?',
    ).get(p.id);
    expect(riga).toEqual({ tipo: 'dati_salute', persona_id: p.id, spazio_id: s.id });
  });

  it('senza base giuridica la persona non si crea', async () => {
    const u = await entraConConsensi(b, 'anna@esempio.it');
    const s = await creaSpazio(u);
    const { base_giuridica: _, ...senza } = PERSONA;
    expect((await client(b, u.cookie).post(`/api/spazi/${s.id}/persone`, senza)).status).toBe(400);
  });

  it('un rappresentante legale deve indicare gli estremi della nomina', async () => {
    const u = await entraConConsensi(b, 'anna@esempio.it');
    const s = await creaSpazio(u);
    const c = client(b, u.cookie);
    const rapp = { ...PERSONA, base_giuridica: 'rappresentante_legale', versione_documento: VERSIONI_DOCUMENTI.rappresentanza };
    expect((await c.post(`/api/spazi/${s.id}/persone`, rapp)).status).toBe(400);
    const ok = await c.post(`/api/spazi/${s.id}/persone`, { ...rapp, estremi: 'Decreto Trib. Milano n. 123/2026' });
    expect(ok.status).toBe(201);
    const p = Persona.parse(await ok.json());
    const c2 = b.sqlite.prepare('SELECT c.tipo, c.note FROM consensi c JOIN persone p ON p.consenso_id = c.id WHERE p.id = ?').get(p.id);
    expect(c2).toEqual({ tipo: 'rappresentanza', note: 'Decreto Trib. Milano n. 123/2026' });
  });

  it('se la persona non si puo creare, non resta nemmeno il consenso (transazione)', async () => {
    const u = await entraConConsensi(b, 'anna@esempio.it');
    const s = await creaSpazio(u);
    const prima = (b.sqlite.prepare('SELECT COUNT(*) AS n FROM consensi').get() as { n: number }).n;
    // si fa fallire di proposito l'inserimento della persona, dopo quello del consenso
    b.sqlite.exec("CREATE TRIGGER blocca BEFORE INSERT ON persone BEGIN SELECT RAISE(ABORT, 'bloccato'); END;");
    await expect(client(b, u.cookie).post(`/api/spazi/${s.id}/persone`, PERSONA)).resolves.toHaveProperty('status', 500);
    const dopo = (b.sqlite.prepare('SELECT COUNT(*) AS n FROM consensi').get() as { n: number }).n;
    expect(dopo).toBe(prima);
  });

  it('le letture delle persone finiscono nel registro', async () => {
    const u = await entraConConsensi(b, 'anna@esempio.it');
    const s = await creaSpazio(u);
    const p = Persona.parse(await (await client(b, u.cookie).post(`/api/spazi/${s.id}/persone`, PERSONA)).json());
    await client(b, u.cookie).get(`/api/persone/${p.id}`);
    const voce = b.sqlite.prepare("SELECT utente_id, persona_id, risorsa FROM registro_accessi WHERE azione = 'lettura' AND persona_id = ?").get(p.id);
    expect(voce).toEqual({ utente_id: u.io.id, persona_id: p.id, risorsa: 'persone/' + p.id });
    expect(JSON.stringify(b.sqlite.prepare('SELECT * FROM registro_accessi').all())).not.toContain('Giulio');
  });
});

/* =============================================================== permessi */
describe('permessi per ruolo', () => {
  it('chi non e membro non vede nulla, e non scopre nemmeno che esiste (404)', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const estraneo = await entraConConsensi(b, 'estraneo@esempio.it');
    const s = await creaSpazio(anna);
    const p = Persona.parse(await (await client(b, anna.cookie).post(`/api/spazi/${s.id}/persone`, PERSONA)).json());
    const c = client(b, estraneo.cookie);
    expect((await c.get(`/api/spazi/${s.id}/persone`)).status).toBe(404);
    expect((await c.get(`/api/persone/${p.id}`)).status).toBe(404);
    expect((await c.get(`/api/spazi/${s.id}/membri`)).status).toBe(404);
    expect((await c.post(`/api/spazi/${s.id}/persone`, PERSONA)).status).toBe(404);
    expect((await c.post(`/api/spazi/${s.id}/inviti`, { email: 'x@esempio.it', ruolo: 'lettore' })).status).toBe(404);
    expect(Spazio.array().parse(await (await c.get('/api/spazi')).json())).toEqual([]);
  });

  it('un lettore legge ma non scrive e non invita', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const s = await creaSpazio(anna);
    await client(b, anna.cookie).post(`/api/spazi/${s.id}/persone`, PERSONA);
    const lettore = await invitaEAccetta(anna, s, 'medico@esempio.it', 'lettore');
    const c = client(b, lettore.cookie);
    expect(Persona.array().parse(await (await c.get(`/api/spazi/${s.id}/persone`)).json())).toHaveLength(1);
    expect((await c.post(`/api/spazi/${s.id}/persone`, PERSONA)).status).toBe(403);
    expect((await c.post(`/api/spazi/${s.id}/inviti`, { email: 'x@esempio.it', ruolo: 'lettore' })).status).toBe(403);
  });

  it('un caregiver scrive ma non gestisce membri e inviti', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const s = await creaSpazio(anna);
    const cg = await invitaEAccetta(anna, s, 'fratello@esempio.it', 'caregiver');
    const c = client(b, cg.cookie);
    expect((await c.post(`/api/spazi/${s.id}/persone`, PERSONA)).status).toBe(201);
    expect((await c.post(`/api/spazi/${s.id}/inviti`, { email: 'x@esempio.it', ruolo: 'lettore' })).status).toBe(403);
    expect((await c.get(`/api/spazi/${s.id}/inviti`)).status).toBe(403);
    expect((await c.del(`/api/spazi/${s.id}/membri/${anna.io.id}`)).status).toBe(403);
  });

  it("lo spazio non resta mai senza titolare", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const s = await creaSpazio(anna);
    expect((await client(b, anna.cookie).del(`/api/spazi/${s.id}/membri/${anna.io.id}`)).status).toBe(409);
  });

  it('il titolare toglie un membro, e quel membro perde subito accesso', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const s = await creaSpazio(anna);
    const cg = await invitaEAccetta(anna, s, 'fratello@esempio.it', 'caregiver');
    expect((await client(b, anna.cookie).del(`/api/spazi/${s.id}/membri/${cg.io.id}`)).status).toBe(200);
    expect((await client(b, cg.cookie).get(`/api/spazi/${s.id}/persone`)).status).toBe(404);
  });

  it('chiunque puo uscire da uno spazio da solo', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const s = await creaSpazio(anna);
    const lettore = await invitaEAccetta(anna, s, 'medico@esempio.it', 'lettore');
    expect((await client(b, lettore.cookie).del(`/api/spazi/${s.id}/membri/${lettore.io.id}`)).status).toBe(200);
    const membri = Membro.array().parse(await (await client(b, anna.cookie).get(`/api/spazi/${s.id}/membri`)).json());
    expect(membri.map((m) => m.email)).toEqual(['anna@esempio.it']);
  });
});

/* ================================================================= inviti */
describe('inviti', () => {
  it("l'invito arriva per email e il token non e salvato in chiaro", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const s = await creaSpazio(anna);
    const r = await client(b, anna.cookie).post(`/api/spazi/${s.id}/inviti`, { email: 'Fratello@Esempio.it', ruolo: 'caregiver' });
    const { link } = InvitoCreato.parse(await r.json());
    const token = link.split('#')[1]!;
    expect(b.posta.at(-1)!.a).toBe('fratello@esempio.it');
    expect(b.posta.at(-1)!.testo).toContain(link);
    expect(JSON.stringify(b.sqlite.prepare('SELECT * FROM inviti').all())).not.toContain(token);
  });

  it('un link inoltrato a un altro indirizzo non apre lo spazio', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const s = await creaSpazio(anna);
    const { link } = InvitoCreato.parse(await (await client(b, anna.cookie).post(`/api/spazi/${s.id}/inviti`, { email: 'fratello@esempio.it', ruolo: 'caregiver' })).json());
    const intruso = await entraConConsensi(b, 'intruso@esempio.it');
    expect((await client(b, intruso.cookie).post('/api/inviti/accetta', { token: link.split('#')[1] })).status).toBe(400);
    expect((await client(b, intruso.cookie).get(`/api/spazi/${s.id}/persone`)).status).toBe(404);
  });

  it(`scade dopo ${INVITO_GIORNI} giorni`, async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const s = await creaSpazio(anna);
    const { link } = InvitoCreato.parse(await (await client(b, anna.cookie).post(`/api/spazi/${s.id}/inviti`, { email: 'fratello@esempio.it', ruolo: 'caregiver' })).json());
    vi.setSystemTime(Date.now() + (INVITO_GIORNI + 1) * 86_400_000);
    const f = await entraConConsensi(b, 'fratello@esempio.it');
    expect((await client(b, f.cookie).post('/api/inviti/accetta', { token: link.split('#')[1] })).status).toBe(400);
  });

  it('un invito revocato o gia usato non vale piu', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const s = await creaSpazio(anna);
    const c = client(b, anna.cookie);
    const i1 = InvitoCreato.parse(await (await c.post(`/api/spazi/${s.id}/inviti`, { email: 'f@esempio.it', ruolo: 'caregiver' })).json());
    expect((await c.post(`/api/spazi/${s.id}/inviti/${i1.id}/revoca`)).status).toBe(200);
    const f = await entraConConsensi(b, 'f@esempio.it');
    expect((await client(b, f.cookie).post('/api/inviti/accetta', { token: i1.link.split('#')[1] })).status).toBe(400);

    const i2 = InvitoCreato.parse(await (await c.post(`/api/spazi/${s.id}/inviti`, { email: 'g@esempio.it', ruolo: 'lettore' })).json());
    const g = await entraConConsensi(b, 'g@esempio.it');
    expect((await client(b, g.cookie).post('/api/inviti/accetta', { token: i2.link.split('#')[1] })).status).toBe(200);
    expect((await client(b, g.cookie).post('/api/inviti/accetta', { token: i2.link.split('#')[1] })).status).toBe(400);
  });

  it("senza termini e informativa l'invito non si accetta", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const s = await creaSpazio(anna);
    const { link } = InvitoCreato.parse(await (await client(b, anna.cookie).post(`/api/spazi/${s.id}/inviti`, { email: 'f@esempio.it', ruolo: 'caregiver' })).json());
    const f = await entra(b, 'f@esempio.it');
    expect((await client(b, f.cookie).post('/api/inviti/accetta', { token: link.split('#')[1] })).status).toBe(403);
    expect((await client(b, f.cookie).get(`/api/spazi/${s.id}/persone`)).status).toBe(404);
  });

  it("un nuovo invito alla stessa email annulla il precedente", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const s = await creaSpazio(anna);
    const c = client(b, anna.cookie);
    const vecchio = InvitoCreato.parse(await (await c.post(`/api/spazi/${s.id}/inviti`, { email: 'f@esempio.it', ruolo: 'lettore' })).json());
    await c.post(`/api/spazi/${s.id}/inviti`, { email: 'f@esempio.it', ruolo: 'caregiver' });
    const f = await entraConConsensi(b, 'f@esempio.it');
    expect((await client(b, f.cookie).post('/api/inviti/accetta', { token: vecchio.link.split('#')[1] })).status).toBe(400);
  });

  it("non si invita chi e gia nello spazio", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const s = await creaSpazio(anna);
    expect((await client(b, anna.cookie).post(`/api/spazi/${s.id}/inviti`, { email: 'anna@esempio.it', ruolo: 'lettore' })).status).toBe(409);
  });

  it("non si puo invitare come titolare", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const s = await creaSpazio(anna);
    expect((await client(b, anna.cookie).post(`/api/spazi/${s.id}/inviti`, { email: 'x@esempio.it', ruolo: 'titolare' })).status).toBe(400);
  });
});

describe('senza accesso', () => {
  it('tutte le rotte degli spazi rispondono 401 senza sessione', async () => {
    const c = client(b);
    for (const p of ['/api/spazi', '/api/consensi', '/api/persone/p_x', '/api/spazi/s/persone']) expect((await c.get(p)).status).toBe(401);
    expect((await c.post('/api/inviti/accetta', { token: 'x'.repeat(30) })).status).toBe(401);
  });

  it('salute e login restano pubblici', async () => {
    const c = client(b);
    expect((await c.post('/api/auth/codice', { email: 'a@esempio.it' })).status).toBe(202);
    expect((await c.get('/api/inesistente')).status).toBe(404);
  });
});
