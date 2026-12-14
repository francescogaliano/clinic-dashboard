/*
 * Il nome facoltativo di un percorso (0016).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Evento, InvitoCreato, NomePercorso, Persona, StatoPercorsi, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T09:00:00Z')); b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); });

async function prepara(email: string, nato: string) {
  const c = client(b, (await entraConConsensi(b, email)).cookie);
  const p = Persona.parse(await (await c.post('/api/persone', {
    nome: 'Giulio', cognome: 'Bianchi', nato, senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute,
  })).json());
  const radice = Evento.parse(await (await c.post(`/api/persone/${p.id}/eventi`, { tipo: 'visita', tit: 'Visita ortopedica', data: '2026-12-02' })).json());
  return { c, p, radice, P: `/api/persone/${p.id}/percorsi` };
}

describe('nome di un percorso', () => {
  it('si da\', si cambia, si toglie; si legge con il resto', async () => {
    const { c, radice, P } = await prepara('anna@esempio.it', '1940-01-01');
    expect(await (await c.get(P)).json()).toEqual([]);
    expect(await (await c.put(`${P}/${radice.id}`, { nome: '  Spalla destra ' })).json()).toEqual({ radice_id: radice.id, nome: 'Spalla destra' });
    expect(await (await c.put(`${P}/${radice.id}`, { nome: 'Spalla' })).json()).toEqual({ radice_id: radice.id, nome: 'Spalla' });
    expect(NomePercorso.array().parse(await (await c.get(P)).json())).toEqual([{ radice_id: radice.id, nome: 'Spalla' }]);
    expect(await (await c.put(`${P}/${radice.id}`, { nome: '' })).json()).toEqual({ radice_id: radice.id, nome: '' });
    expect(await (await c.get(P)).json()).toEqual([]);
    expect((await c.put(`${P}/${radice.id}`, { nome: 'x'.repeat(81) })).status).toBe(400);
  });

  it('solo su eventi della stessa persona; chi guarda soltanto non lo cambia', async () => {
    const a = await prepara('anna@esempio.it', '1940-01-01');
    const l = await prepara('luca@esempio.it', '1941-01-01');
    expect((await a.c.put(`${a.P}/${l.radice.id}`, { nome: 'Rubato' })).status).toBe(404);
    expect((await l.c.put(`${a.P}/${a.radice.id}`, { nome: 'Rubato' })).status).toBe(404);
    const { link } = InvitoCreato.parse(await (await a.c.post(`/api/spazi/${a.p.spazio_id}/inviti`, { email: 'sara@esempio.it', ruolo: 'lettore' })).json());
    const sara = client(b, (await entraConConsensi(b, 'sara@esempio.it')).cookie);
    await sara.post('/api/inviti/accetta', { token: link.split('#')[1] });
    expect((await sara.put(`${a.P}/${a.radice.id}`, { nome: 'Mio' })).status).toBe(403);
    expect((await sara.get(a.P)).status).toBe(200);
  });

  it('se si elimina la radice, il nome se ne va con lei', async () => {
    const { c, radice, P } = await prepara('anna@esempio.it', '1940-01-01');
    await c.put(`${P}/${radice.id}`, { nome: 'Spalla' });
    expect((await c.del(`/api/eventi/${radice.id}`)).status).toBe(200);
    expect(await (await c.get(P)).json()).toEqual([]);
  });
});

describe('percorsi conclusi a mano e unioni (0018)', () => {
  it('concluso e riaperto, solo sull\'inizio di un percorso', async () => {
    const { c, p, radice, P } = await prepara('anna@esempio.it', '1940-01-01');
    const dopo = Evento.parse(await (await c.post(`/api/persone/${p.id}/eventi`, { tipo: 'esame', tit: 'Risonanza', data: '2026-12-09', origine_id: radice.id })).json());
    const s = StatoPercorsi.parse(await (await c.put(`${P}/${radice.id}/concluso`, { concluso: true })).json());
    expect(s.conclusi.map((x) => x.radice_id)).toEqual([radice.id]);
    expect((await c.put(`${P}/${radice.id}/concluso`, { concluso: true })).status).toBe(200); // due volte: resta uno
    expect((await c.put(`${P}/${dopo.id}/concluso`, { concluso: true })).status).toBe(400);
    expect(StatoPercorsi.parse(await (await c.put(`${P}/${radice.id}/concluso`, { concluso: false })).json()).conclusi).toEqual([]);
  });

  it('0029: «continua nel tempo» e la pausa di chi riprende', async () => {
    const { c, radice, P } = await prepara('anna@esempio.it', '1940-01-01');
    let s = StatoPercorsi.parse(await (await c.put(`${P}/${radice.id}/continuo`, { continuo: true })).json());
    expect(s.continui.map((x) => x.radice_id)).toEqual([radice.id]);
    // chiuderlo toglie «continua»; riaprirlo lascia la pausa
    s = StatoPercorsi.parse(await (await c.put(`${P}/${radice.id}/concluso`, { concluso: true })).json());
    expect([s.continui.length, s.conclusi.length]).toEqual([0, 1]);
    s = StatoPercorsi.parse(await (await c.put(`${P}/${radice.id}/concluso`, { concluso: false })).json());
    expect(s.conclusi).toEqual([]);
    expect(s.riaperti.map((x) => x.radice_id)).toEqual([radice.id]);
    expect(s.riaperti[0]!.riaperto >= s.riaperti[0]!.concluso).toBe(true);
    // riaprire un percorso che non era chiuso non lascia pause
    s = StatoPercorsi.parse(await (await c.put(`${P}/${radice.id}/concluso`, { concluso: false })).json());
    expect(s.riaperti.length).toBe(1);
  });

  it('due percorsi diventano uno: in ordine di data, nome, e si separano di nuovo', async () => {
    const { c, p, radice: orto, P } = await prepara('anna@esempio.it', '1940-01-01'); // 2 dic
    const E = `/api/persone/${p.id}/eventi`;
    const ev = async (tit: string, data: string, origine_id?: string) => Evento.parse(await (await c.post(E, { tipo: 'visita', tit, data, origine_id })).json());
    const rx = await ev('Radiografia', '2026-12-05', orto.id);
    await ev('Controllo', '2026-12-09', rx.id);
    const fisio = await ev('Visita fisiatrica', '2026-12-08');       // l'altro percorso, comincia dopo
    await c.put(`${P}/${orto.id}`, { nome: 'Spalla' });
    await c.put(`${P}/${fisio.id}`, { nome: 'Fisioterapia' });
    await c.put(`${P}/${fisio.id}/concluso`, { concluso: true });
    // si scrive in un ordine qualsiasi: il tronco e' quello che comincia prima
    const s = StatoPercorsi.parse(await (await c.post(`${P}/unisci`, { a: fisio.id, b: orto.id })).json());
    expect(s.unioni).toEqual([expect.objectContaining({ tronco_id: orto.id, ramo_id: fisio.id, attacco_id: rx.id, separabile: true })]);
    expect(s.conclusi).toEqual([]);
    const ora = Evento.array().parse(await (await c.get(E)).json());
    expect(ora.find((x) => x.id === fisio.id)!.origine_id).toBe(rx.id); // l'ultimo passo prima dell'8 dic, non il controllo del 9
    expect(await (await c.get(P)).json()).toEqual([{ radice_id: orto.id, nome: 'Spalla' }]);
    // separare: tutto torna com'era
    const u = s.unioni[0]!;
    const s2 = StatoPercorsi.parse(await (await c.post(`/api/unioni-percorso/${u.id}/separa`, {})).json());
    expect(s2.unioni).toEqual([]);
    expect(s2.conclusi.map((x) => x.radice_id)).toEqual([fisio.id]);
    expect(Evento.array().parse(await (await c.get(E)).json()).find((x) => x.id === fisio.id)!.origine_id).toBeNull();
    expect(NomePercorso.array().parse(await (await c.get(P)).json()).map((x) => x.nome).sort()).toEqual(['Fisioterapia', 'Spalla']);
    expect((await c.post(`/api/unioni-percorso/${u.id}/separa`, {})).status).toBe(409);
  });

  it('il nome scelto vince; dopo 30 giorni o se il ramo e\' cambiato non si separa piu\'', async () => {
    const { c, p, radice: orto, P } = await prepara('anna@esempio.it', '1940-01-01');
    const E = `/api/persone/${p.id}/eventi`;
    const fisio = Evento.parse(await (await c.post(E, { tipo: 'visita', tit: 'Fisiatra', data: '2026-12-08' })).json());
    const s = StatoPercorsi.parse(await (await c.post(`${P}/unisci`, { a: orto.id, b: fisio.id, nome: 'Spalla destra' })).json());
    expect(await (await c.get(P)).json()).toEqual([{ radice_id: orto.id, nome: 'Spalla destra' }]);
    const altra = Evento.parse(await (await c.post(E, { tipo: 'visita', tit: 'Altra', data: '2026-12-01' })).json());
    // il ramo ora nasce da un altro passo: separare a mano
    expect((await c.patch(`/api/eventi/${fisio.id}`, { origine_id: altra.id })).status).toBe(200);
    expect((await c.post(`/api/unioni-percorso/${s.unioni[0]!.id}/separa`, {})).status).toBe(409);
    expect(StatoPercorsi.parse(await (await c.get(`${P}/stato`)).json()).unioni[0]!.separabile).toBe(false);
    // trenta giorni dopo
    const g = Evento.parse(await (await c.post(E, { tipo: 'visita', tit: 'G', data: '2026-12-09' })).json());
    const h = Evento.parse(await (await c.post(E, { tipo: 'visita', tit: 'H', data: '2026-12-10' })).json());
    const s3 = StatoPercorsi.parse(await (await c.post(`${P}/unisci`, { a: g.id, b: h.id })).json());
    const u = s3.unioni.find((x) => x.ramo_id === h.id)!;
    b.sqlite.prepare('UPDATE unioni_percorso SET creato = ? WHERE id = ?').run('2026-11-01T09:00:00Z', u.id); // 39 giorni fa
    expect((await c.post(`/api/unioni-percorso/${u.id}/separa`, {})).status).toBe(409);
    expect(StatoPercorsi.parse(await (await c.get(`${P}/stato`)).json()).unioni.find((x) => x.id === u.id)!.separabile).toBe(false);
  });

  it('solo percorsi della stessa persona, solo dall\'inizio; chi guarda non unisce', async () => {
    const a = await prepara('anna@esempio.it', '1940-01-01');
    const l = await prepara('luca@esempio.it', '1941-01-01');
    expect((await a.c.post(`${a.P}/unisci`, { a: a.radice.id, b: l.radice.id })).status).toBe(400);
    expect((await l.c.post(`${a.P}/unisci`, { a: a.radice.id, b: l.radice.id })).status).toBe(404);
    expect((await a.c.post(`${a.P}/unisci`, { a: a.radice.id, b: a.radice.id })).status).toBe(400);
    const figlio = Evento.parse(await (await a.c.post(`/api/persone/${a.p.id}/eventi`, { tipo: 'esame', tit: 'Rx', data: '2026-12-05', origine_id: a.radice.id })).json());
    const altro = Evento.parse(await (await a.c.post(`/api/persone/${a.p.id}/eventi`, { tipo: 'visita', tit: 'Altro', data: '2026-12-06' })).json());
    expect((await a.c.post(`${a.P}/unisci`, { a: figlio.id, b: altro.id })).status).toBe(400);
    const { link } = InvitoCreato.parse(await (await a.c.post(`/api/spazi/${a.p.spazio_id}/inviti`, { email: 'sara@esempio.it', ruolo: 'lettore' })).json());
    const sara = client(b, (await entraConConsensi(b, 'sara@esempio.it')).cookie);
    await sara.post('/api/inviti/accetta', { token: link.split('#')[1] });
    expect((await sara.post(`${a.P}/unisci`, { a: a.radice.id, b: altro.id })).status).toBe(403);
    expect((await sara.put(`${a.P}/${a.radice.id}/concluso`, { concluso: true })).status).toBe(403);
    expect((await sara.get(`${a.P}/stato`)).status).toBe(200);
    const s = StatoPercorsi.parse(await (await a.c.post(`${a.P}/unisci`, { a: a.radice.id, b: altro.id })).json());
    expect((await l.c.post(`/api/unioni-percorso/${s.unioni[0]!.id}/separa`, {})).status).toBe(404);
    expect((await sara.post(`/api/unioni-percorso/${s.unioni[0]!.id}/separa`, {})).status).toBe(403);
  });
});

describe("esito di un esame chiuso a mano (0019)", () => {
  it("arrivato o non arrivera', poi di nuovo da ricevere; solo esami della stessa persona", async () => {
    const a = await prepara('anna@esempio.it', '1940-01-01');
    const l = await prepara('luca@esempio.it', '1941-01-01');
    const E = `/api/persone/${a.p.id}/esiti`;
    const esame = Evento.parse(await (await a.c.post(`/api/persone/${a.p.id}/eventi`, { tipo: 'esame', tit: 'Ecocardiogramma', data: '2026-12-08', origine_id: a.radice.id })).json());
    let s = StatoPercorsi.parse(await (await a.c.put(`${E}/${esame.id}`, { stato: 'ricevuto' })).json());
    expect(s.esiti.map((x) => [x.evento_id, x.stato])).toEqual([[esame.id, 'ricevuto']]);
    s = StatoPercorsi.parse(await (await a.c.put(`${E}/${esame.id}`, { stato: 'non_arriva' })).json());
    expect(s.esiti.map((x) => x.stato)).toEqual(['non_arriva']);
    expect(StatoPercorsi.parse(await (await a.c.get(`${a.P}/stato`)).json()).esiti).toHaveLength(1);
    s = StatoPercorsi.parse(await (await a.c.put(`${E}/${esame.id}`, { stato: null })).json());
    expect(s.esiti).toEqual([]);
    // una visita non aspetta un esito; uno stato inventato no
    expect((await a.c.put(`${E}/${a.radice.id}`, { stato: 'ricevuto' })).status).toBe(400);
    expect((await a.c.put(`${E}/${esame.id}`, { stato: 'forse' })).status).toBe(400);
    // l'esame di un'altra persona non si tocca, ne' passando dalla propria persona ne' dall'altra
    expect((await a.c.put(`${E}/${l.radice.id}`, { stato: 'ricevuto' })).status).toBe(404);
    expect((await l.c.put(`${E}/${esame.id}`, { stato: 'ricevuto' })).status).toBe(404);
    // eliminato l'esame, l'esito se ne va con lui
    await a.c.put(`${E}/${esame.id}`, { stato: 'ricevuto' });
    expect((await a.c.del(`/api/eventi/${esame.id}`)).status).toBe(200);
    expect(StatoPercorsi.parse(await (await a.c.get(`${a.P}/stato`)).json()).esiti).toEqual([]);
  });
});

describe('cose decise in visita e non ancora scritte (0030)', () => {
  it('restano salvate sulla visita, si tolgono una per volta, il database rifiuta i valori inventati', async () => {
    const { c, p } = await prepara('dascrivere@esempio.it', '1940-01-01');
    const v = Evento.parse(await (await c.post(`/api/persone/${p.id}/eventi`, { tipo: 'visita', tit: 'Visita cardiologica', data: '2026-12-09', da_scrivere: 'cure diagnosi' })).json());
    expect(v.da_scrivere).toBe('cure diagnosi');
    const dopo = Evento.parse(await (await c.patch(`/api/eventi/${v.id}`, { da_scrivere: 'diagnosi' })).json());
    expect(dopo.da_scrivere).toBe('diagnosi');
    expect((await c.post(`/api/persone/${p.id}/eventi`, { tipo: 'visita', tit: 'x', data: '2026-12-09', da_scrivere: 'medicine' })).status).toBe(400);
    expect(Evento.parse(await (await c.post(`/api/persone/${p.id}/eventi`, { tipo: 'visita', tit: 'y', data: '2026-12-09' })).json()).da_scrivere).toBe('');
  });
});

describe('il referto è un documento (13/12/2026)', () => {
  it('una diagnosi nuova nasce da una visita, non da un esame', async () => {
    const { c, p, radice } = await prepara('referto@esempio.it', '1940-01-01');
    const esame = Evento.parse(await (await c.post(`/api/persone/${p.id}/eventi`, { tipo: 'esame', tit: 'Esami del sangue', data: '2026-12-05' })).json());
    expect((await c.post(`/api/persone/${p.id}/condizioni`, { nome: 'Colesterolo alto', area: 'generale', origine_id: esame.id })).status).toBe(400);
    expect((await c.post(`/api/persone/${p.id}/condizioni`, { nome: 'Colesterolo alto', area: 'generale', origine_id: radice.id })).status).toBe(201);
  });
});

describe('eliminare un passo in mezzo (prova caregiver 14/12/2026)', () => {
  it('i passi e gli impegni nati da lui passano al passo prima', async () => {
    const { c, p, radice } = await prepara('mezzo@esempio.it', '1940-01-01');
    const mezzo = Evento.parse(await (await c.post(`/api/persone/${p.id}/eventi`, { tipo: 'esame', tit: 'Dimissione', data: '2026-12-04', origine_id: radice.id })).json());
    const dopo = Evento.parse(await (await c.post(`/api/persone/${p.id}/eventi`, { tipo: 'visita', tit: 'Controllo', data: '2026-12-08', origine_id: mezzo.id })).json());
    const imp = (await (await c.post(`/api/persone/${p.id}/agenda`, { tit: 'Ecografia', entro: '2027-02-01', origine_id: mezzo.id })).json()) as { id: string };
    expect((await c.del(`/api/eventi/${mezzo.id}`)).status).toBe(200);
    const ev = (await (await c.get(`/api/persone/${p.id}/eventi`)).json()) as { id: string; origine_id: string | null }[];
    expect(ev.find((x) => x.id === dopo.id)?.origine_id).toBe(radice.id);
    const ag = (await (await c.get(`/api/persone/${p.id}/agenda`)).json()) as { id: string; origine_id: string | null }[];
    expect(ag.find((x) => x.id === imp.id)?.origine_id).toBe(radice.id);
  });
});

describe('una medicina insieme a un\'altra (0031)', () => {
  it('dopo_giorni: 1 di partenza, 0 = insieme, fuori da 0–7 rifiutato', async () => {
    const { c, p } = await prepara('insieme@esempio.it', '1940-01-01');
    const a = (await (await c.post(`/api/persone/${p.id}/farmaci`, { nome: 'Metotrexato', modo: 'giorni', giorni: ['lun'], orari: ['08:00'] })).json()) as { id: string; dopo_giorni: number };
    expect(a.dopo_giorni).toBe(1);
    const b = (await (await c.post(`/api/persone/${p.id}/farmaci`, { nome: 'Folina', modo: 'dopo', dopo_id: a.id, dopo_giorni: 0, orari: ['08:00'] })).json()) as { dopo_giorni: number };
    expect(b.dopo_giorni).toBe(0);
    expect((await c.post(`/api/persone/${p.id}/farmaci`, { nome: 'X', modo: 'dopo', dopo_id: a.id, dopo_giorni: 9, orari: ['08:00'] })).status).toBe(400);
  });
});

describe('il ritmo in un cambio di dose (0032)', () => {
  it('si salva nel cambio, si toglie, e la medicina collegata deve essere della stessa persona', async () => {
    const { c, p } = await prepara('ritmo@esempio.it', '1940-01-01');
    const a = (await (await c.post(`/api/persone/${p.id}/farmaci`, { nome: 'Reumaflex', modo: 'giorni', giorni: ['lun'], orari: ['08:00'] })).json()) as { id: string };
    const b = (await (await c.post(`/api/persone/${p.id}/farmaci`, { nome: 'Folina', orari: ['08:00'] })).json()) as { id: string };
    const come = { modo: 'dopo', giorni: [], giorno_mese: null, ogni: null, ciclo_si: null, ciclo_no: null, dopo_id: a.id, dopo_giorni: 0, bisogno_se: '', bisogno_max: null, bisogno_per: '', bisogno_ore: null, orari: ['08:00'] };
    expect((await c.post(`/api/farmaci/${b.id}/fasi`, { dal: '2026-12-15', dose: '1 compressa', come })).status).toBe(201);
    const f = (await (await c.get(`/api/persone/${p.id}/farmaci`)).json()) as { id: string; modo: string; fasi: { id: string; come: { dopo_giorni: number } | null }[] }[];
    const fb = f.find((x) => x.id === b.id)!;
    expect(fb.modo).toBe(''); // la medicina resta com'era: il ritmo nuovo è nel cambio
    expect(fb.fasi[0]!.come?.dopo_giorni).toBe(0);
    expect((await c.post(`/api/farmaci/${b.id}/fasi`, { dal: '2026-12-15', dose: 'x' })).status).toBe(409);
    const { c: c2, p: p2 } = await prepara('altra@esempio.it', '1940-01-01');
    const z2 = (await (await c2.post(`/api/persone/${p2.id}/farmaci`, { nome: 'X', orari: ['08:00'] })).json()) as { id: string };
    expect((await c2.post(`/api/farmaci/${z2.id}/fasi`, { dal: '2026-12-16', dose: 'x', come: { ...come, dopo_id: a.id } })).status).toBe(400);
    expect((await c.del(`/api/fasi/${fb.fasi[0]!.id}`)).status).toBe(200);
  });
});

describe('quantità per orario (0034)', () => {
  it('si salva nella medicina e nei cambi, e si rilegge', async () => {
    const { c, p } = await prepara('quantita@esempio.it', '1940-01-01');
    const r = await c.post(`/api/persone/${p.id}/farmaci`, { nome: 'Novalgina gocce', unita: 'gocce', orari: ['08:00', '20:00'], quantita: { '08:00': 20, '20:00': 30 } });
    expect(r.status).toBe(201);
    const f = (await r.json()) as { id: string; quantita: Record<string, number> };
    expect(f.quantita).toEqual({ '08:00': 20, '20:00': 30 });
    const come = { modo: '', giorni: [], giorno_mese: null, ogni: null, ciclo_si: null, ciclo_no: null, dopo_id: null, dopo_giorni: 1, bisogno_se: '', bisogno_max: null, bisogno_per: '', bisogno_ore: null, orari: ['08:00'], quantita: { '08:00': 15 } };
    expect((await c.post(`/api/farmaci/${f.id}/fasi`, { dal: '2026-12-20', dose: '15 gocce', come })).status).toBe(201);
    const l = (await (await c.get(`/api/persone/${p.id}/farmaci`)).json()) as { fasi: { come: { quantita: Record<string, number> } }[] }[];
    expect(l[0]!.fasi[0]!.come.quantita).toEqual({ '08:00': 15 });
    expect((await c.post(`/api/persone/${p.id}/farmaci`, { nome: 'X', quantita: { '8:00': 1 } })).status).toBe(400);
    expect((await c.post(`/api/persone/${p.id}/farmaci`, { nome: 'X', quantita: { '08:00': -1 } })).status).toBe(400);
  });
});
