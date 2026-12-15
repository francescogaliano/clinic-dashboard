/*
 * Catalogo nell'API: parametri collegati, coda «Da sistemare», collega, separa, fondi.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Analita, DaSistemare, FusioneFatta, InvitoCreato, Persona, Risoluzione, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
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
  const parametro = async (nome: string, extra: Record<string, unknown> = {}) =>
    Analita.parse(await (await c.post(`${P}/analiti`, { nome, aree: ['generale'], ...extra })).json());
  const misure = async (analita_id: string, ...valori: [number, string][]) => {
    const r = await c.post(`${P}/misure`, { misure: valori.map(([valore, um], i) => ({ analita_id, data: `2026-0${i + 1}-10`, valore, um })) });
    expect(r.status).toBe(201);
  };
  const coda = async () => DaSistemare.array().parse(await (await c.get(`${P}/analiti/da-sistemare`)).json());
  const elenco = async () => Analita.array().parse(await (await c.get(`${P}/analiti`)).json());
  return { c, spazio, persona, P, parametro, misure, coda, elenco };
}

describe('parametri dal catalogo', () => {
  it('nascono con LOINC e unita\' della voce; una voce, un parametro solo', async () => {
    const { c, P, parametro } = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const ast = await parametro('AST (GOT)', { catalogo: 'ast' });
    expect(ast).toMatchObject({ catalogo: 'ast', loinc: '1920-8', um: 'U/L' });
    const r = await c.post(`${P}/analiti`, { nome: 'SGOT', aree: ['generale'], catalogo: 'ast' });
    expect(r.status).toBe(409);
    expect(((await r.json()) as { errore: string }).errore).toMatch(/fusi/);
    expect((await c.post(`${P}/analiti`, { nome: 'X', aree: ['generale'], catalogo: 'inventata' })).status).toBe(400);
  });

  it('il risolutore usa l\'unita\' per separare lo stesso nome', async () => {
    const { c, P, parametro } = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const pct = await parametro('Neutrofili %', { catalogo: 'neutrofili_pct' });
    const risolvi = async (q: string) => Risoluzione.parse(await (await c.get(`${P}/analiti/risolvi?${q}`)).json());
    expect(await risolvi('nome=Neutrofili&um=%25')).toEqual({ analita_id: pct.id, tramite: 'catalogo', proposta: null, ambiguo: false });
    expect(await risolvi(`nome=Neutrofili&um=${encodeURIComponent('x10^3/µL')}`)).toEqual({ analita_id: null, tramite: null, proposta: 'neutrofili_n', ambiguo: false });
  });
});

describe('da sistemare', () => {
  it('propone di collegare, di fondere i doppioni e di separare le grandezze diverse; ignora il resto', async () => {
    const { parametro, misure, coda } = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const got = await parametro('GOT');
    await misure(got.id, [31, 'UI/L']);
    const ldl = await parametro('Colesterolo LDL', { um: 'mg/dL' });
    const ldl2 = await parametro('LDL-Colesterolo (calc.)');
    await misure(ldl2.id, [118, 'mg/dL']);
    const neu = await parametro('Neutrofili');
    await misure(neu.id, [58, '%'], [3.1, 'x10^3/µL'], [61, '%']);
    const gli = await parametro('Glicemia');
    await misure(gli.id, [5.4, 'mmol/L']);                // nessuna voce in moli: resta com'e'
    await parametro('Calprotectina');                      // sconosciuta: resta com'e'

    const q = await coda();
    expect(q).toContainEqual({ tipo: 'collega', analita_id: got.id, catalogo: 'ast' });
    expect(q).toContainEqual({ tipo: 'fondi', analiti: [ldl.id, ldl2.id], catalogo: 'ldl', sicuro: true });
    expect(q).toContainEqual({ tipo: 'separa', analita_id: neu.id, gruppi: [
      { grandezza: 'frazione', unita: ['%'], misure: 2, catalogo: 'neutrofili_pct' },
      { grandezza: 'numero_volume', unita: ['x10^3/µL'], misure: 1, catalogo: 'neutrofili_n' },
    ] });
    expect(q).toHaveLength(3);
  });

  it('collegare: tutti o nessuno; mai due parametri sulla stessa voce; mai misure di un\'altra grandezza', async () => {
    const { c, P, parametro, misure, coda } = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const got = await parametro('GOT');
    const gpt = await parametro('GPT');
    const r = await c.post(`${P}/analiti/collega`, { coppie: [{ analita_id: got.id, catalogo: 'ast' }, { analita_id: gpt.id, catalogo: 'alt' }] });
    expect(r.status).toBe(200);
    const collegati = Analita.array().parse(await r.json());
    expect(collegati.map((a) => [a.catalogo, a.loinc, a.um])).toEqual([['ast', '1920-8', 'U/L'], ['alt', '1742-6', 'U/L']]);
    expect(await coda()).toEqual([]);

    const sgot = await parametro('SGOT');
    expect(await coda()).toEqual([{ tipo: 'fondi', analiti: [got.id, sgot.id], catalogo: 'ast', sicuro: true }]); // mai «collega» su una voce gia' presa
    const hb = await parametro('Hb');
    expect((await c.post(`${P}/analiti/collega`, { coppie: [{ analita_id: hb.id, catalogo: 'emoglobina' }, { analita_id: sgot.id, catalogo: 'ast' }] })).status).toBe(409);
    expect((await c.get(`${P}/analiti`)).ok).toBe(true);
    const dopo = Analita.array().parse(await (await c.get(`${P}/analiti`)).json());
    expect(dopo.find((a) => a.id === hb.id)!.catalogo).toBeNull(); // tutti o nessuno

    const pcr = await parametro('PCR');
    await misure(pcr.id, [5, 'mmol/L']);
    expect((await c.post(`${P}/analiti/collega`, { coppie: [{ analita_id: pcr.id, catalogo: 'pcr' }] })).status).toBe(409);
    expect((await c.patch(`/api/analiti/${pcr.id}`, { catalogo: 'pcr' })).status).toBe(409);
  });

  it('separare porta le misure di una grandezza nel parametro della voce, creandolo', async () => {
    const { c, parametro, misure, coda, elenco } = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const neu = await parametro('Neutrofili', { aree: ['generale', 'cardio'] });
    await misure(neu.id, [58, '%'], [3.1, 'x10^3/µL'], [2.9, '10^9/L']);
    const r = await c.post(`/api/analiti/${neu.id}/separa`, { grandezza: 'numero_volume', catalogo: 'neutrofili_n' });
    expect(r.status).toBe(200);
    const { da, a } = (await r.json()) as { da: Analita; a: Analita };
    expect(da).toMatchObject({ misure: 1, unita: ['%'] });
    expect(a).toMatchObject({ nome: 'Neutrofili (conteggio)', catalogo: 'neutrofili_n', loinc: '751-8', misure: 2, aree: ['generale', 'cardio'] });
    expect((await c.post(`/api/analiti/${neu.id}/separa`, { grandezza: 'numero_volume', catalogo: 'neutrofili_n' })).status).toBe(400);
    expect(await coda()).toEqual([{ tipo: 'collega', analita_id: neu.id, catalogo: 'neutrofili_pct' }]);
    expect((await elenco()).length).toBe(2);
  });

  it('separare senza voce: un parametro nuovo con il nome scelto', async () => {
    const { c, parametro, misure } = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const gli = await parametro('Glicemia', { catalogo: 'glicemia' });
    await misure(gli.id, [92, 'mg/dL'], [5.4, 'mmol/L']);
    expect((await c.post(`/api/analiti/${gli.id}/separa`, { grandezza: 'sostanza_volume', catalogo: 'glicemia' })).status).toBe(400);
    expect((await c.post(`/api/analiti/${gli.id}/separa`, { grandezza: 'massa_volume', nome: 'Altro' })).status).toBe(400); // gia' nel parametro giusto
    const r = await c.post(`/api/analiti/${gli.id}/separa`, { grandezza: 'sostanza_volume', nome: 'Glicemia (mmol/L)' });
    expect(r.status).toBe(200);
    expect(((await r.json()) as { a: Analita }).a).toMatchObject({ nome: 'Glicemia (mmol/L)', catalogo: null, um: 'mmol/L', misure: 1 });
  });

  it('fondere passa il collegamento al catalogo a chi resta', async () => {
    const { c, parametro, elenco } = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const coll = await parametro('Ferritina', { catalogo: 'ferritina' });
    const mio = await parametro('Ferritina sierica');
    const r = await c.post(`/api/analiti/${coll.id}/fondi`, { in: mio.id });
    expect(r.status).toBe(200);
    expect(await elenco()).toMatchObject([{ id: mio.id, catalogo: 'ferritina', loinc: '2276-4', alias: ['Ferritina'] }]);
  });

  it('solo i parametri della persona; il lettore vede la coda ma non applica', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const a = await prepara(anna, 'Famiglia 1');
    const z = await prepara(anna, 'Famiglia 2');
    const suo = await z.parametro('GOT');
    expect((await a.c.post(`${a.P}/analiti/collega`, { coppie: [{ analita_id: suo.id, catalogo: 'ast' }] })).status).toBe(400);
    const { link } = InvitoCreato.parse(await (await a.c.post(`/api/spazi/${a.spazio.id}/inviti`, { email: 'medico@esempio.it', ruolo: 'lettore' })).json());
    const medico = await entraConConsensi(b, 'medico@esempio.it');
    const cm = client(b, medico.cookie);
    await cm.post('/api/inviti/accetta', { token: link.split('#')[1] });
    const got = await a.parametro('GOT');
    expect((await cm.get(`${a.P}/analiti/da-sistemare`)).status).toBe(200);
    expect((await cm.post(`${a.P}/analiti/collega`, { coppie: [{ analita_id: got.id, catalogo: 'ast' }] })).status).toBe(403);
    expect((await cm.post(`/api/analiti/${got.id}/separa`, { grandezza: 'frazione', nome: 'x' })).status).toBe(403);
  });

  it('sicuro solo se al piu\' uno ha misure; mai se compaiono nello stesso referto', async () => {
    const { c, P, parametro, coda } = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const referto = async () => ((await (await c.post(`${P}/eventi`, { tipo: 'esame', tit: 'Esami del sangue', data: '2026-03-01' })).json()) as { id: string }).id;
    const mis = async (analita_id: string, evento_id: string | null, valore: number) =>
      expect((await c.post(`${P}/misure`, { misure: [{ analita_id, evento_id, data: '2026-03-01', valore, um: 'U/L' }] })).status).toBe(201);
    const got = await parametro('GOT'); const sgot = await parametro('SGOT');
    await mis(got.id, null, 30); await mis(sgot.id, null, 31);
    expect(await coda()).toEqual([{ tipo: 'fondi', analiti: [got.id, sgot.id], catalogo: 'ast', sicuro: false }]);
    const ev = await referto();
    await mis(got.id, ev, 29); await mis(sgot.id, ev, 28);   // stesso referto: sono per forza diversi
    expect(await coda()).toEqual([]);
  });

  it('un\'unione si annulla entro 30 giorni e rimette tutto com\'era', async () => {
    const { c, P, parametro, misure, elenco } = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const tieni = await parametro('Ferritina sierica', { aree: ['generale'] });
    const togli = await parametro('Ferritina', { catalogo: 'ferritina', aree: ['generale', 'cardio'] });
    await c.post(`/api/analiti/${togli.id}/alias`, { alias: 'FERR' });
    await misure(togli.id, [120, 'ng/mL'], [98, 'µg/L']);
    await misure(tieni.id, [101, 'ng/mL']);
    expect((await c.post(`/api/analiti/${togli.id}/fondi`, { in: tieni.id })).status).toBe(200);
    expect(await elenco()).toMatchObject([{ id: tieni.id, misure: 3, catalogo: 'ferritina', alias: ['FERR', 'Ferritina'] }]);
    const fatte = FusioneFatta.array().parse(await (await c.get(`${P}/fusioni`)).json());
    expect(fatte).toMatchObject([{ verso_id: tieni.id, origine_id: togli.id, nome: 'Ferritina', misure: 2 }]);

    const r = await c.post(`/api/fusioni/${fatte[0]!.id}/annulla`, {});
    expect(r.status).toBe(200);
    const dopo = await elenco();
    expect(dopo.find((a) => a.id === tieni.id)).toMatchObject({ misure: 1, catalogo: null, loinc: null, alias: [], aree: ['generale'] });
    expect(dopo.find((a) => a.id === togli.id)).toMatchObject({ nome: 'Ferritina', misure: 2, catalogo: 'ferritina', loinc: '2276-4', alias: ['FERR'], aree: ['generale', 'cardio'] });
    expect((await c.post(`/api/fusioni/${fatte[0]!.id}/annulla`, {})).status).toBe(409);
    expect(FusioneFatta.array().parse(await (await c.get(`${P}/fusioni`)).json())).toEqual([]);
  });

  it('dopo 30 giorni non si annulla piu\'; il lettore non annulla', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, P, spazio, parametro } = await prepara(anna);
    const a1 = await parametro('A1'); const a2 = await parametro('A2');
    await c.post(`/api/analiti/${a2.id}/fondi`, { in: a1.id });
    const [f] = FusioneFatta.array().parse(await (await c.get(`${P}/fusioni`)).json());
    const { link } = InvitoCreato.parse(await (await c.post(`/api/spazi/${spazio.id}/inviti`, { email: 'medico@esempio.it', ruolo: 'lettore' })).json());
    const medico = await entraConConsensi(b, 'medico@esempio.it');
    const cm = client(b, medico.cookie);
    await cm.post('/api/inviti/accetta', { token: link.split('#')[1] });
    expect((await cm.post(`/api/fusioni/${f!.id}/annulla`, {})).status).toBe(403);
    // un'unione di 31 giorni fa (la sessione resta quella di oggi)
    await b.env.DB.prepare('UPDATE fusioni SET creato = ? WHERE id = ?').bind('2026-11-09T09:00:00.000Z', f!.id).run();
    expect((await c.post(`/api/fusioni/${f!.id}/annulla`, {})).status).toBe(409);
    expect(FusioneFatta.array().parse(await (await c.get(`${P}/fusioni`)).json())).toEqual([]);
  });
});


describe('valori «da seguire» (0040)', () => {
  it('nasce non seguito; il flag si accende, si spegne e non tocca il resto', async () => {
    const { c, P, parametro, elenco } = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const ldl = await parametro('LDL', { comune: 'colesterolo cattivo' });
    expect(ldl.seguito).toBe(false);
    const segui = async (v: boolean) => Analita.parse(await (await c.patch(`/api/analiti/${ldl.id}`, { seguito: v })).json());
    const acceso = await segui(true);
    expect(acceso.seguito).toBe(true);
    expect(acceso.comune).toBe('colesterolo cattivo');
    expect((await elenco()).find((a) => a.id === ldl.id)?.seguito).toBe(true);
    expect((await segui(false)).seguito).toBe(false);
  });
});
