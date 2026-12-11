/*
 * Percorsi, secondo rilascio (0017): «chi» nei passaggi, esame chiesto da piu' medici,
 * collegamenti a cose gia' registrate.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Analita, Collegamento, Evento, Farmaco, Impegno, InvitoCreato, Medico, Passaggio, Persona, RichiestaValore, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
let n = 0;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T09:00:00Z')); b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); });

async function prepara(email: string) {
  const c = client(b, (await entraConConsensi(b, email)).cookie);
  const p = Persona.parse(await (await c.post('/api/persone', {
    nome: 'Giulio', cognome: 'Bianchi', nato: `19${30 + (++n)}-01-01`, senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute,
  })).json());
  const P = `/api/persone/${p.id}`;
  const evento = async (tit: string, extra: Record<string, unknown> = {}) => {
    const r = await c.post(`${P}/eventi`, { tipo: 'visita', tit, data: '2026-09-02', ...extra });
    expect(r.status).toBe(201);
    return Evento.parse(await r.json());
  };
  const impegno = async (tit: string, extra: Record<string, unknown> = {}) => {
    const r = await c.post(`${P}/agenda`, { tit, tipo: 'imaging', canale: 'pubblico', ...extra });
    expect(r.status).toBe(201);
    return Impegno.parse(await r.json());
  };
  const medico = async (nome: string) => Medico.parse(await (await c.post(`${P}/medici`, { nome })).json());
  const analita = async (nome: string) => Analita.parse(await (await c.post(`${P}/analiti`, { nome, aree: ['metab'], um: 'mg/dL' })).json());
  return { c, p, P, evento, impegno, medico, analita };
}

describe('chi e come di un passaggio', () => {
  it('la ricetta la fa il medico di base: si scrive, si legge, si toglie', async () => {
    const { c, P, impegno, medico } = await prepara("anna@esempio.it");
    const neri = await medico('dott.ssa Neri');
    const s = await impegno('Risonanza alla spalla');
    const ricetta = s.passaggi.find((x) => x.chiave === 'impegnativa')!;
    expect(ricetta).toMatchObject({ medico_id: null, modalita: '', nota: '' });
    const r = Passaggio.parse(await (await c.patch(`/api/passaggi/${ricetta.id}`, { medico_id: neri.id, modalita: 'telefono', nota: ' basta il numero (NRE) ' })).json());
    expect(r).toMatchObject({ medico_id: neri.id, modalita: 'telefono', nota: 'basta il numero (NRE)' });
    // un passaggio aggiunto nasce gia' con chi e come
    const sentire = Passaggio.parse(await (await c.post(`/api/agenda/${s.id}/passaggi`, { chiave: 'altro', etichetta: 'Sentire il medico di base', medico_id: neri.id, modalita: 'telefono', dopo: null })).json());
    expect(sentire).toMatchObject({ medico_id: neri.id, modalita: 'telefono', aggiunto: true });
    // «prima» di un passaggio: sentire il medico di base va prima della ricetta
    const prima = Passaggio.parse(await (await c.post(`/api/agenda/${s.id}/passaggi`, { chiave: 'altro', etichetta: 'Sentire lo specialista', prima: ricetta.id })).json());
    const [ora] = Impegno.array().parse(await (await c.get(`${P}/agenda`)).json());
    expect(ora!.passaggi.map((x) => x.id).slice(0, 2)).toEqual([prima.id, ricetta.id]);
    expect((await c.post(`/api/agenda/${s.id}/passaggi`, { chiave: 'altro', etichetta: 'x', prima: 'nessuno' })).status).toBe(400);
    expect(Passaggio.parse(await (await c.patch(`/api/passaggi/${ricetta.id}`, { medico_id: null })).json()).medico_id).toBeNull();
    expect((await c.patch(`/api/passaggi/${ricetta.id}`, { modalita: 'piccione' })).status).toBe(400);
    expect((await c.patch(`/api/passaggi/${ricetta.id}`, { nota: 'x'.repeat(201) })).status).toBe(400);
  });

  it('il medico deve essere della stessa persona; eliminato il medico, il passaggio resta senza', async () => {
    const a = await prepara('anna@esempio.it');
    const l = await prepara('luca@esempio.it');
    const suo = await l.medico('dott. Altro');
    const s = await a.impegno('Risonanza');
    const ricetta = s.passaggi.find((x) => x.chiave === 'impegnativa')!;
    expect((await a.c.patch(`/api/passaggi/${ricetta.id}`, { medico_id: suo.id })).status).toBe(400);
    expect((await a.c.post(`/api/agenda/${s.id}/passaggi`, { chiave: 'altro', etichetta: 'Sentire', medico_id: suo.id })).status).toBe(400);
    const mio = await a.medico('dott.ssa Neri');
    await a.c.patch(`/api/passaggi/${ricetta.id}`, { medico_id: mio.id });
    expect((await a.c.del(`/api/medici/${mio.id}`)).status).toBe(200);
    const [dopo] = Impegno.array().parse(await (await a.c.get(`${a.P}/agenda`)).json());
    expect(dopo!.passaggi.find((x) => x.chiave === 'impegnativa')!.medico_id).toBeNull();
  });
});

describe('un esame chiesto da piu\' medici', () => {
  it('ogni richiesta dice cosa chiedeva; solo origini vere; togliendo l\'origine se ne va la sua richiesta', async () => {
    const { c, P, evento, analita } = await prepara('anna@esempio.it');
    const rossi = await evento('Visita cardiologica', { data: '2026-09-03' });
    const bianchi = await evento('Visita neurologica', { data: '2026-09-02' });
    const altra = await evento('Visita oculistica', { data: '2026-09-01' });
    const sangue = await evento('Esami del sangue', { tipo: 'esame', data: '2026-09-20', origine_id: rossi.id, anche_da: [bianchi.id] });
    const [ldl, gli, b12] = [await analita('Colesterolo LDL'), await analita('Glicemia'), await analita('Vitamina B12')];
    const R = `/api/eventi/${sangue.id}/richieste`;
    expect(RichiestaValore.array().parse(await (await c.put(`${R}/${rossi.id}`, { analiti: [ldl.id, gli.id, gli.id] })).json())).toHaveLength(2);
    await c.put(`${R}/${bianchi.id}`, { analiti: [gli.id, b12.id] });
    const tutte = RichiestaValore.array().parse(await (await c.get(`${P}/richieste`)).json());
    expect(tutte.filter((x) => x.analita_id === gli.id).map((x) => x.da_id).sort()).toEqual([rossi.id, bianchi.id].sort());
    // sostituisce
    expect(await (await c.put(`${R}/${rossi.id}`, { analiti: [ldl.id] })).json()).toEqual([{ evento_id: sangue.id, da_id: rossi.id, analita_id: ldl.id }]);
    // non e' un'origine dell'esame
    expect((await c.put(`${R}/${altra.id}`, { analiti: [ldl.id] })).status).toBe(400);
    // togliendo la neurologa dalle origini, la sua richiesta se ne va; quella del cardiologo resta
    expect((await c.patch(`/api/eventi/${sangue.id}`, { anche_da: [] })).status).toBe(200);
    expect(RichiestaValore.array().parse(await (await c.get(`${P}/richieste`)).json())).toEqual([{ evento_id: sangue.id, da_id: rossi.id, analita_id: ldl.id }]);
    // eliminando l'origine principale, anche
    expect((await c.del(`/api/eventi/${rossi.id}`)).status).toBe(200);
    expect(await (await c.get(`${P}/richieste`)).json()).toEqual([]);
  });

  it('parametri ed esami solo della stessa persona; chi guarda non scrive', async () => {
    const a = await prepara('anna@esempio.it');
    const l = await prepara('luca@esempio.it');
    const v = await a.evento('Visita');
    const es = await a.evento('Esami', { tipo: 'esame', data: '2026-09-20', origine_id: v.id });
    const suo = await l.analita('Glicemia');
    expect((await a.c.put(`/api/eventi/${es.id}/richieste/${v.id}`, { analiti: [suo.id] })).status).toBe(400);
    expect((await l.c.put(`/api/eventi/${es.id}/richieste/${v.id}`, { analiti: [] })).status).toBe(404);
    expect((await l.c.get(`${a.P}/richieste`)).status).toBe(404);
    const { link } = InvitoCreato.parse(await (await a.c.post(`/api/spazi/${a.p.spazio_id}/inviti`, { email: 'sara@esempio.it', ruolo: 'lettore' })).json());
    const sara = client(b, (await entraConConsensi(b, 'sara@esempio.it')).cookie);
    await sara.post('/api/inviti/accetta', { token: link.split('#')[1] });
    expect((await sara.put(`/api/eventi/${es.id}/richieste/${v.id}`, { analiti: [] })).status).toBe(403);
    expect((await sara.get(`${a.P}/richieste`)).status).toBe(200);
  });

  it('unendo due parametri le richieste passano al parametro che resta; separando tornano', async () => {
    const { c, P, evento, analita } = await prepara('anna@esempio.it');
    const v = await evento('Visita');
    const w = await evento('Visita due', { data: '2026-09-01' });
    const es = await evento('Esami', { tipo: 'esame', data: '2026-09-20', origine_id: v.id, anche_da: [w.id] });
    const gli = await analita('Glicemia'), gli2 = await analita('Glucosio');
    await c.put(`/api/eventi/${es.id}/richieste/${v.id}`, { analiti: [gli2.id] });
    await c.put(`/api/eventi/${es.id}/richieste/${w.id}`, { analiti: [gli.id, gli2.id] });
    expect((await c.post(`/api/analiti/${gli2.id}/fondi`, { in: gli.id })).status).toBe(200);
    const dopo = RichiestaValore.array().parse(await (await c.get(`${P}/richieste`)).json());
    expect(dopo.map((x) => `${x.da_id}:${x.analita_id}`).sort()).toEqual([`${v.id}:${gli.id}`, `${w.id}:${gli.id}`].sort());
    const [f] = (await (await c.get(`${P}/fusioni`)).json()) as { id: string }[];
    expect((await c.post(`/api/fusioni/${f!.id}/annulla`, {})).status).toBe(200);
    const torna = RichiestaValore.array().parse(await (await c.get(`${P}/richieste`)).json());
    expect(torna.map((x) => `${x.da_id}:${x.analita_id}`).sort()).toEqual([`${v.id}:${gli2.id}`, `${w.id}:${gli.id}`, `${w.id}:${gli2.id}`].sort());
  });
});

describe('collegare a cose gia\' registrate', () => {
  it('passo con impegno, documento, medicina: un verso solo, niente doppioni', async () => {
    const { c, P, evento, impegno } = await prepara('anna@esempio.it');
    const v = await evento('Visita neurologica');
    const patente = await impegno('Rinnovo patente', { tipo: 'altro' });
    const eco = await impegno('Ecodoppler');
    const f = Farmaco.parse(await (await c.post(`${P}/farmaci`, { nome: 'Atorvastatina', dose: '20 mg', dal: '2026-09-03', aree: [] })).json());
    // scritto dal lato dell'impegno: si salva dal lato dell'evento
    const k = Collegamento.parse(await (await c.post(`${P}/collegamenti`, { da: { tipo: 'impegno', id: patente.id }, a: { tipo: 'evento', id: v.id } })).json());
    expect(k).toMatchObject({ da: { tipo: 'evento', id: v.id }, a: { tipo: 'impegno', id: patente.id } });
    expect((await c.post(`${P}/collegamenti`, { da: { tipo: 'evento', id: v.id }, a: { tipo: 'impegno', id: patente.id } })).status).toBe(409);
    // medicina dal lato della medicina
    expect(Collegamento.parse(await (await c.post(`${P}/collegamenti`, { da: { tipo: 'medicina', id: f.id }, a: { tipo: 'impegno', id: eco.id } })).json()))
      .toMatchObject({ da: { tipo: 'impegno', id: eco.id }, a: { tipo: 'medicina', id: f.id } });
    // due impegni: in un verso solo
    const ss = Collegamento.parse(await (await c.post(`${P}/collegamenti`, { da: { tipo: 'impegno', id: eco.id }, a: { tipo: 'impegno', id: patente.id } })).json());
    expect((await c.post(`${P}/collegamenti`, { da: { tipo: 'impegno', id: ss.a.id }, a: { tipo: 'impegno', id: ss.da.id } })).status).toBe(409);
    expect(Collegamento.array().parse(await (await c.get(`${P}/collegamenti`)).json())).toHaveLength(3);
    // non validi
    expect((await c.post(`${P}/collegamenti`, { da: { tipo: 'impegno', id: eco.id }, a: { tipo: 'impegno', id: eco.id } })).status).toBe(400);
    expect((await c.post(`${P}/collegamenti`, { da: { tipo: 'evento', id: v.id }, a: { tipo: 'evento', id: v.id } })).status).toBe(400);
    expect((await c.post(`${P}/collegamenti`, { da: { tipo: 'documento', id: 'x' }, a: { tipo: 'medicina', id: f.id } })).status).toBe(400);
    // togliere; eliminato l'impegno, i suoi collegamenti se ne vanno
    expect((await c.del(`/api/collegamenti/${k.id}`)).status).toBe(200);
    expect((await c.del(`/api/agenda/${eco.id}`)).status).toBe(200);
    expect(await (await c.get(`${P}/collegamenti`)).json()).toEqual([]);
  });

  it('solo cose della stessa persona; un documento del passo e\' gia\' suo; chi guarda non collega', async () => {
    const a = await prepara('anna@esempio.it');
    const l = await prepara('luca@esempio.it');
    const v = await a.evento('Visita');
    const suo = await l.impegno('Suo impegno');
    expect((await a.c.post(`${a.P}/collegamenti`, { da: { tipo: 'evento', id: v.id }, a: { tipo: 'impegno', id: suo.id } })).status).toBe(400);
    expect((await l.c.post(`${a.P}/collegamenti`, { da: { tipo: 'evento', id: v.id }, a: { tipo: 'impegno', id: suo.id } })).status).toBe(404);
    const doc = (await (await a.c.carica(`/api/eventi/${v.id}/allegati?nome=a.pdf`, new TextEncoder().encode('%PDF-1.7\n%%EOF\n'))).json()) as { id: string };
    expect((await a.c.post(`${a.P}/collegamenti`, { da: { tipo: 'evento', id: v.id }, a: { tipo: 'documento', id: doc.id } })).status).toBe(400);
    const altro = await a.evento('Altra visita');
    const k = Collegamento.parse(await (await a.c.post(`${a.P}/collegamenti`, { da: { tipo: 'documento', id: doc.id }, a: { tipo: 'evento', id: altro.id } })).json());
    expect(k).toMatchObject({ da: { tipo: 'evento', id: altro.id }, a: { tipo: 'documento', id: doc.id } });
    expect((await l.c.del(`/api/collegamenti/${k.id}`)).status).toBe(404);
    const { link } = InvitoCreato.parse(await (await a.c.post(`/api/spazi/${a.p.spazio_id}/inviti`, { email: 'sara@esempio.it', ruolo: 'lettore' })).json());
    const sara = client(b, (await entraConConsensi(b, 'sara@esempio.it')).cookie);
    await sara.post('/api/inviti/accetta', { token: link.split('#')[1] });
    expect((await sara.del(`/api/collegamenti/${k.id}`)).status).toBe(403);
    expect((await sara.post(`${a.P}/collegamenti`, { da: { tipo: 'evento', id: v.id }, a: { tipo: 'documento', id: doc.id } })).status).toBe(403);
  });
});
