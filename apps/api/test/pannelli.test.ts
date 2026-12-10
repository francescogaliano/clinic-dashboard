import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Analita, Evento, InvitoCreato, Misura, Pannello, Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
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
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function prepara(u: Utente, nomeSpazio = 'Famiglia Bianchi') {
  const c = client(b, u.cookie);
  const spazio = Spazio.parse(await (await c.post('/api/spazi', { nome: nomeSpazio })).json());
  const persona = Persona.parse(await (await c.post(`/api/spazi/${spazio.id}/persone`, {
    nome: 'Giulio', cognome: 'Bianchi', nato: unaData(), senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute,
  })).json());
  const crea = async (nome: string) => Analita.parse(await (await c.post(`/api/persone/${persona.id}/analiti`, { nome, aree: ['cardio'], um: 'mg/dL' })).json());
  const [tot, hdl, ldl, tri] = [await crea('Colesterolo totale'), await crea('Colesterolo HDL'), await crea('Colesterolo LDL'), await crea('Trigliceridi')];
  return { c, spazio, persona, tot: tot!, hdl: hdl!, ldl: ldl!, tri: tri! };
}

describe('pannelli', () => {
  it('si crea un pannello con i parametri in ordine e lo si rilegge', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, tot, hdl, ldl, tri } = await prepara(anna);
    const r = await c.post(`/api/persone/${persona.id}/pannelli`, {
      nome: 'Profilo lipidico', area: 'cardio', umano: 'I grassi nel sangue',
      righe: [{ analita_id: tot.id }, { analita_id: hdl.id }, { analita_id: ldl.id, spec: 'calcolato' }, { analita_id: tri.id }],
    });
    expect(r.status).toBe(201);
    const p = Pannello.parse(await r.json());
    expect(p.righe.map((x) => x.analita_id)).toEqual([tot.id, hdl.id, ldl.id, tri.id]);
    expect(p.righe[2]!.spec).toBe('calcolato');
    expect(Pannello.array().parse(await (await c.get(`/api/persone/${persona.id}/pannelli`)).json())).toEqual([p]);
  });

  it('lo stesso parametro sta in piu pannelli (laboratori diversi raggruppano diversamente)', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, tot, hdl, ldl } = await prepara(anna);
    await c.post(`/api/persone/${persona.id}/pannelli`, { nome: 'Profilo lipidico', area: 'cardio', righe: [{ analita_id: tot.id }, { analita_id: hdl.id }, { analita_id: ldl.id }] });
    const r = await c.post(`/api/persone/${persona.id}/pannelli`, { nome: 'Check-up di base', area: 'generale', righe: [{ analita_id: tot.id }] });
    expect(r.status).toBe(201);
    expect(Pannello.array().parse(await (await c.get(`/api/persone/${persona.id}/pannelli`)).json())).toHaveLength(2);
  });

  it('la modifica parziale cambia solo cio\' che si invia; le righe si sostituiscono in blocco', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, tot, hdl, tri } = await prepara(anna);
    const p = Pannello.parse(await (await c.post(`/api/persone/${persona.id}/pannelli`, { nome: 'Lipidi', area: 'cardio', umano: 'testo', righe: [{ analita_id: tot.id }, { analita_id: hdl.id }] })).json());
    const m = Pannello.parse(await (await c.patch(`/api/pannelli/${p.id}`, { nome: 'Profilo lipidico' })).json());
    expect(m).toEqual({ ...p, nome: 'Profilo lipidico' });
    const r = Pannello.parse(await (await c.patch(`/api/pannelli/${p.id}`, { righe: [{ analita_id: tri.id }, { analita_id: tot.id }] })).json());
    expect(r.righe.map((x) => x.analita_id)).toEqual([tri.id, tot.id]);
    expect(r.umano).toBe('testo');
  });

  it("nomi ripetuti (a meno di maiuscole e spazi), aree e parametri non validi sono rifiutati", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, tot } = await prepara(anna);
    const altra = await prepara(anna, 'Famiglia 2');
    const p = Pannello.parse(await (await c.post(`/api/persone/${persona.id}/pannelli`, { nome: 'Profilo lipidico', area: 'cardio', righe: [{ analita_id: tot.id }] })).json());
    expect((await c.post(`/api/persone/${persona.id}/pannelli`, { nome: '  profilo   LIPIDICO ', area: 'cardio', righe: [{ analita_id: tot.id }] })).status).toBe(409);
    expect((await c.post(`/api/persone/${persona.id}/pannelli`, { nome: 'X', area: 'inventata', righe: [{ analita_id: tot.id }] })).status).toBe(400);
    expect((await c.post(`/api/persone/${persona.id}/pannelli`, { nome: 'X', area: 'cardio', righe: [{ analita_id: altra.tot.id }] })).status).toBe(400);
    expect((await c.post(`/api/persone/${persona.id}/pannelli`, { nome: 'X', area: 'cardio', righe: [] })).status).toBe(400);
    expect((await c.patch(`/api/pannelli/${p.id}`, { righe: [{ analita_id: altra.ldl.id }] })).status).toBe(400);
    expect((await c.patch(`/api/pannelli/${p.id}`, { nome: 'Profilo lipidico' })).status).toBe(200); // rinominarsi uguale: ammesso
  });

  it('eliminare un pannello lascia intatti parametri e misure', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, tot } = await prepara(anna);
    const p = Pannello.parse(await (await c.post(`/api/persone/${persona.id}/pannelli`, { nome: 'Lipidi', area: 'cardio', righe: [{ analita_id: tot.id }] })).json());
    await c.post(`/api/persone/${persona.id}/misure`, { misure: [{ analita_id: tot.id, data: '2026-11-20', valore: 190, um: 'mg/dL' }] });
    expect((await c.del(`/api/pannelli/${p.id}`)).status).toBe(200);
    expect(Analita.array().parse(await (await c.get(`/api/persone/${persona.id}/analiti`)).json())).toHaveLength(4);
    expect(Misura.array().parse(await (await c.get(`/api/persone/${persona.id}/misure`)).json())).toHaveLength(1);
  });

  it('fondere due parametri aggiorna anche i pannelli', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, ldl } = await prepara(anna);
    const doppio = Analita.parse(await (await c.post(`/api/persone/${persona.id}/analiti`, { nome: 'LDL calcolato', aree: ['cardio'] })).json());
    const p = Pannello.parse(await (await c.post(`/api/persone/${persona.id}/pannelli`, { nome: 'Lipidi', area: 'cardio', righe: [{ analita_id: doppio.id }] })).json());
    await c.post(`/api/analiti/${doppio.id}/fondi`, { in: ldl.id });
    const [dopo] = Pannello.array().parse(await (await c.get(`/api/persone/${persona.id}/pannelli`)).json()).filter((x) => x.id === p.id);
    expect(dopo!.righe.map((x) => x.analita_id)).toEqual([ldl.id]);
  });

  it('i valori di un referto si leggono raggruppati per referto', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, tot, hdl } = await prepara(anna);
    const ev1 = Evento.parse(await (await c.post(`/api/persone/${persona.id}/eventi`, { data: '2026-05-01', tipo: 'esame' })).json());
    const ev2 = Evento.parse(await (await c.post(`/api/persone/${persona.id}/eventi`, { data: '2026-11-20', tipo: 'esame' })).json());
    await c.post(`/api/persone/${persona.id}/misure`, { misure: [
      { analita_id: tot.id, data: '2026-05-01', valore: 210, evento_id: ev1.id },
      { analita_id: tot.id, data: '2026-11-20', valore: 190, evento_id: ev2.id },
      { analita_id: hdl.id, data: '2026-11-20', valore: 50, evento_id: ev2.id },
    ] });
    const m = Misura.array().parse(await (await c.get(`/api/persone/${persona.id}/misure?evento=${ev2.id}`)).json());
    expect(m.map((x) => x.valore).sort()).toEqual([190, 50].sort());
  });
});

describe('permessi sui pannelli', () => {
  it('un lettore legge ma non modifica; un estraneo riceve 404', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, spazio, persona, tot } = await prepara(anna);
    const p = Pannello.parse(await (await c.post(`/api/persone/${persona.id}/pannelli`, { nome: 'Lipidi', area: 'cardio', righe: [{ analita_id: tot.id }] })).json());
    const { link } = InvitoCreato.parse(await (await c.post(`/api/spazi/${spazio.id}/inviti`, { email: 'medico@esempio.it', ruolo: 'lettore' })).json());
    const medico = await entraConConsensi(b, 'medico@esempio.it');
    const cm = client(b, medico.cookie);
    await cm.post('/api/inviti/accetta', { token: link.split('#')[1] });
    expect((await cm.get(`/api/persone/${persona.id}/pannelli`)).status).toBe(200);
    expect((await cm.post(`/api/persone/${persona.id}/pannelli`, { nome: 'Y', area: 'cardio', righe: [{ analita_id: tot.id }] })).status).toBe(403);
    expect((await cm.patch(`/api/pannelli/${p.id}`, { nome: 'Y' })).status).toBe(403);
    expect((await cm.del(`/api/pannelli/${p.id}`)).status).toBe(403);
    const estraneo = await entraConConsensi(b, 'estraneo@esempio.it');
    const ce = client(b, estraneo.cookie);
    expect((await ce.get(`/api/persone/${persona.id}/pannelli`)).status).toBe(404);
    expect((await ce.patch(`/api/pannelli/${p.id}`, { nome: 'Y' })).status).toBe(404);
    expect((await ce.del(`/api/pannelli/${p.id}`)).status).toBe(404);
  });
});
