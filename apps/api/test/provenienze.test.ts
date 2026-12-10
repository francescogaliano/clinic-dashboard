/*
 * Passi che nascono da piu' passi (0012) e medico sentito a distanza.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Evento, Impegno, Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco, type Utente } from './aiuti';

/* senza codice fiscale: una data diversa per ogni persona, cosi' non sono doppioni */
let nNascita = 0;
const unaData = () => `19${String(20 + (++nNascita % 70))}-03-12`;
let b: Banco;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T09:00:00Z'));
  b = nuovoBanco();
});
afterEach(() => { vi.useRealTimers(); });

async function prepara(u: Utente, nomeSpazio = 'Famiglia Bianchi') {
  const c = client(b, u.cookie);
  const spazio = Spazio.parse(await (await c.post('/api/spazi', { nome: nomeSpazio })).json());
  const persona = Persona.parse(await (await c.post(`/api/spazi/${spazio.id}/persone`, {
    nome: 'Giulio', cognome: 'Bianchi', nato: unaData(), senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute,
  })).json());
  const P = `/api/persone/${persona.id}`;
  const evento = async (tit: string, extra: Record<string, unknown> = {}) => {
    const r = await c.post(`${P}/eventi`, { tipo: 'esame', tit, data: '2026-09-10', ...extra });
    expect(r.status).toBe(201);
    return Evento.parse(await r.json());
  };
  return { c, P, evento };
}

describe('passi che confluiscono', () => {
  it('un consulto nasce da piu\' risultati; senza origine principale la prima fa da ramo', async () => {
    const { c, P, evento } = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const visita = await evento('Visita cardiologica', { tipo: 'visita' });
    const eco = await evento('Ecocardiogramma', { origine_id: visita.id });
    const holter = await evento('Holter ECG', { origine_id: visita.id });
    const sangue = await evento('Esami del sangue', { origine_id: visita.id });
    const sentita = await evento('Sentita la cardiologa', { tipo: 'visita', modalita: 'email', anche_da: [eco.id, holter.id, sangue.id] });
    expect(sentita).toMatchObject({ modalita: 'email', origine_id: eco.id, anche_da: [holter.id, sangue.id].sort() });
    const riletto = Evento.parse(await (await c.get(`/api/eventi/${sentita.id}`)).json());
    expect(riletto.anche_da).toEqual([holter.id, sangue.id].sort());

    const r = await c.post(`${P}/agenda`, { tit: 'Visita di controllo', tipo: 'visita', origine_id: sentita.id, anche_da: [eco.id] });
    expect(r.status).toBe(201);
    expect(Impegno.parse(await r.json())).toMatchObject({ origine_id: sentita.id, anche_da: [eco.id] });
  });

  it('modificare le origini in piu\' le sostituisce; l\'origine principale non si ripete', async () => {
    const { c, evento } = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const a = await evento('A'); const b1 = await evento('B'); const b2 = await evento('C');
    const x = await evento('X', { origine_id: a.id, anche_da: [b1.id] });
    const r = await c.patch(`/api/eventi/${x.id}`, { anche_da: [a.id, b2.id] });
    expect(r.status).toBe(200);
    expect(Evento.parse(await r.json())).toMatchObject({ origine_id: a.id, anche_da: [b2.id] });
    expect(Evento.parse(await (await c.patch(`/api/eventi/${x.id}`, { anche_da: [] })).json()).anche_da).toEqual([]);
  });

  it('mai da se stesso, mai un giro, mai da un\'altra persona', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, P, evento } = await prepara(anna, 'Famiglia 1');
    const altra = await prepara(anna, 'Famiglia 2');
    const a = await evento('A'); const b1 = await evento('B', { origine_id: a.id }); const c1 = await evento('C', { anche_da: [b1.id] });
    expect((await c.patch(`/api/eventi/${a.id}`, { anche_da: [a.id] })).status).toBe(400);
    expect((await c.patch(`/api/eventi/${a.id}`, { anche_da: [c1.id] })).status).toBe(400);      // A -> B -> C -> A
    expect((await c.patch(`/api/eventi/${a.id}`, { origine_id: c1.id })).status).toBe(400);      // anche con l'origine principale
    const suo = await altra.evento('Di un\'altra persona');
    expect((await c.post(`${P}/eventi`, { tipo: 'nota', data: '2026-10-01', anche_da: [suo.id] })).status).toBe(400);
    expect((await c.post(`${P}/agenda`, { tit: 'X', anche_da: [suo.id] })).status).toBe(400);
    expect((await c.post(`${P}/eventi`, { tipo: 'visita', data: '2026-10-01', modalita: 'piccione' })).status).toBe(400);
  });

  it('togliere un risultato lo toglie dalle origini; unire due eventi tiene i collegamenti', async () => {
    const { c, evento } = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const a = await evento('A'); const doppio = await evento('A bis'); const b1 = await evento('B');
    const x = await evento('X', { origine_id: b1.id, anche_da: [doppio.id] });
    expect((await c.post(`/api/eventi/${a.id}/fondi`, { da: doppio.id })).status).toBe(200);
    expect(Evento.parse(await (await c.get(`/api/eventi/${x.id}`)).json()).anche_da).toEqual([a.id]);
    expect((await c.del(`/api/eventi/${a.id}`)).status).toBe(200);
    expect(Evento.parse(await (await c.get(`/api/eventi/${x.id}`)).json()).anche_da).toEqual([]);
  });
});

describe('un passo non nasce da un passo che viene dopo', () => {
  it('ne\' alla creazione ne\' aggiungendo un\'origine; il messaggio dice quale passo', async () => {
    const { c, P, evento } = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const visita = await evento('Visita neurologica', { tipo: 'visita', data: '2026-09-02' });
    const pet = await evento('PET cerebrale', { tipo: 'imaging', data: '2026-12-02' });
    // stesso giorno va bene, prima no
    expect((await c.post(`${P}/eventi`, { tipo: 'nota', tit: 'Stesso giorno', data: '2026-12-02', origine_id: pet.id })).status).toBe(201);
    const r = await c.post(`${P}/eventi`, { tipo: 'nota', tit: 'Prima', data: '2026-10-01', origine_id: pet.id });
    expect(r.status).toBe(400);
    expect(((await r.json()) as { errore: string }).errore).toBe("«PET cerebrale» (02/12/2026) viene dopo questo passo: non puo' esserne l'origine");
    expect((await c.post(`${P}/eventi`, { tipo: 'nota', tit: 'Prima', data: '2026-10-01', anche_da: [visita.id, pet.id] })).status).toBe(400);
    expect((await c.patch(`/api/eventi/${visita.id}`, { origine_id: pet.id })).status).toBe(400);
  });

  it('un legame al contrario gia\' presente non impedisce di modificare il resto', async () => {
    const { c, evento } = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const dopo = await evento('Dopo', { data: '2026-12-01' });
    const prima = await evento('Prima', { data: '2026-09-01' });
    // il legame al contrario arriva da dati vecchi (per esempio dall'import), non dall'API
    b.sqlite.prepare('UPDATE eventi SET origine_id = ? WHERE id = ?').run(dopo.id, prima.id);
    const altro = await evento('Altro', { data: '2026-08-01' });
    expect((await c.patch(`/api/eventi/${prima.id}`, { tit: 'Prima (rinominato)' })).status).toBe(200);
    expect((await c.patch(`/api/eventi/${prima.id}`, { origine_id: dopo.id, anche_da: [altro.id] })).status).toBe(200);
  });

  it('il giro chiuso dice quale passo nasce gia\' da questo', async () => {
    const { c, evento } = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const a = await evento('Visita', { data: '2026-09-01' });
    const figlio = await evento('Controllo', { data: '2026-09-01', origine_id: a.id });
    const r = await c.patch(`/api/eventi/${a.id}`, { origine_id: figlio.id });
    expect(r.status).toBe(400);
    expect(((await r.json()) as { errore: string }).errore).toMatch(/^«Controllo» nasce gia' da questo passo/);
  });
});
