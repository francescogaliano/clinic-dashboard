import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Analita, Evento, InvitoCreato, Misura, Persona, Risoluzione, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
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
  const ldl = Analita.parse(await (await c.post(`/api/persone/${persona.id}/analiti`, { nome: 'Colesterolo LDL', aree: ['cardio'], um: 'mg/dL' })).json());
  const evento = Evento.parse(await (await c.post(`/api/persone/${persona.id}/eventi`, { data: '2026-11-20', tipo: 'esame', tit: 'Esami del sangue' })).json());
  return { c, spazio, persona, ldl, evento };
}
const valore = (analita_id: string, v: number, data = '2026-11-20', extra: Record<string, unknown> = {}) => ({ analita_id, data, valore: v, um: 'mg/dL', ...extra });

/* ================================================================ parametri */
describe('parametri', () => {
  it('si creano, si elencano con il numero di misure, si rinominano senza perdere le misure', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, ldl } = await prepara(anna);
    await c.post(`/api/persone/${persona.id}/misure`, { misure: [valore(ldl.id, 112)] });
    const r = await c.patch(`/api/analiti/${ldl.id}`, { nome: 'LDL' });
    expect(r.status).toBe(200);
    const lista = Analita.array().parse(await (await c.get(`/api/persone/${persona.id}/analiti`)).json());
    expect(lista).toEqual([{ ...ldl, nome: 'LDL', misure: 1, unita: ['mg/dL'] }]);
    const m = Misura.array().parse(await (await c.get(`/api/persone/${persona.id}/misure?analita=${ldl.id}`)).json());
    expect(m).toHaveLength(1);
  });

  it('niente due parametri con lo stesso nome sulla stessa persona (409), anche rinominando', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    expect((await c.post(`/api/persone/${persona.id}/analiti`, { nome: 'Colesterolo LDL', aree: ['cardio'] })).status).toBe(409);
    const hdl = Analita.parse(await (await c.post(`/api/persone/${persona.id}/analiti`, { nome: 'Colesterolo HDL', aree: ['cardio'] })).json());
    expect((await c.patch(`/api/analiti/${hdl.id}`, { nome: 'Colesterolo LDL' })).status).toBe(409);
  });

  it("un parametro con misure non si elimina; senza misure si'", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, ldl } = await prepara(anna);
    await c.post(`/api/persone/${persona.id}/misure`, { misure: [valore(ldl.id, 112)] });
    expect((await c.del(`/api/analiti/${ldl.id}`)).status).toBe(409);
    const vuoto = Analita.parse(await (await c.post(`/api/persone/${persona.id}/analiti`, { nome: 'Glicemia', aree: ['metab'] })).json());
    expect((await c.del(`/api/analiti/${vuoto.id}`)).status).toBe(200);
  });

  it('area inesistente: 400', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, ldl } = await prepara(anna);
    expect((await c.post(`/api/persone/${persona.id}/analiti`, { nome: 'X', aree: ['inventata'] })).status).toBe(400);
    expect((await c.patch(`/api/analiti/${ldl.id}`, { aree: ['inventata'] })).status).toBe(400);
  });
});

/* =================================================================== misure */
describe('misure', () => {
  it('i valori di un referto entrano tutti insieme, collegati all\'evento', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, ldl, evento } = await prepara(anna);
    const hdl = Analita.parse(await (await c.post(`/api/persone/${persona.id}/analiti`, { nome: 'Colesterolo HDL', aree: ['cardio'], um: 'mg/dL' })).json());
    const r = await c.post(`/api/persone/${persona.id}/misure`, {
      misure: [
        valore(ldl.id, 112, '2026-11-20', { evento_id: evento.id, min: 0, max: 115, lab: 'Laboratorio di prova' }),
        valore(hdl.id, 48, '2026-11-20', { evento_id: evento.id }),
        { analita_id: hdl.id, data: '2026-11-20', testo: 'emolizzato', evento_id: evento.id, spec: 'ripetere' },
      ],
    });
    expect(r.status).toBe(201);
    const create = Misura.array().parse(await r.json());
    expect(create).toHaveLength(3);
    expect(create[0]).toMatchObject({ valore: 112, min: 0, max: 115, lab: 'Laboratorio di prova', evento_id: evento.id });
  });

  it('se una sola misura non va bene, non entra nessuna', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, ldl } = await prepara(anna);
    const r = await c.post(`/api/persone/${persona.id}/misure`, { misure: [valore(ldl.id, 112), { analita_id: ldl.id, data: '2026-11-21' }] });
    expect(r.status).toBe(400);
    expect(Misura.array().parse(await (await c.get(`/api/persone/${persona.id}/misure`)).json())).toEqual([]);
  });

  it('serie nel tempo, filtrabile per parametro e per date, in ordine cronologico', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, ldl } = await prepara(anna);
    await c.post(`/api/persone/${persona.id}/misure`, { misure: [valore(ldl.id, 140, '2026-03-01'), valore(ldl.id, 120, '2026-07-01'), valore(ldl.id, 112, '2026-11-20')] });
    const tutte = Misura.array().parse(await (await c.get(`/api/persone/${persona.id}/misure?analita=${ldl.id}`)).json());
    expect(tutte.map((m) => m.valore)).toEqual([140, 120, 112]);
    const estate = Misura.array().parse(await (await c.get(`/api/persone/${persona.id}/misure?analita=${ldl.id}&dal=2026-06-01&al=2026-08-31`)).json());
    expect(estate.map((m) => m.valore)).toEqual([120]);
    expect((await c.get(`/api/persone/${persona.id}/misure?dal=01/06/2026`)).status).toBe(400);
  });

  it('modifica parziale: cambia solo cio\' che si invia; togliere il valore senza esito e\' rifiutato', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, ldl } = await prepara(anna);
    const [m] = Misura.array().parse(await (await c.post(`/api/persone/${persona.id}/misure`, { misure: [valore(ldl.id, 112, '2026-11-20', { lab: 'Lab', min: 0, max: 115 })] })).json());
    const r = await c.patch(`/api/misure/${m!.id}`, { valore: 110 });
    expect(Misura.parse(await r.json())).toEqual({ ...m, valore: 110 });
    expect((await c.patch(`/api/misure/${m!.id}`, { valore: null })).status).toBe(400);
    const ok = Misura.parse(await (await c.patch(`/api/misure/${m!.id}`, { valore: null, testo: '<10' })).json());
    expect(ok).toMatchObject({ valore: null, testo: '<10' });
  });

  it('valori non numerici o infiniti: 400', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, ldl } = await prepara(anna);
    for (const v of ['112', Infinity, NaN]) {
      expect((await c.post(`/api/persone/${persona.id}/misure`, { misure: [{ analita_id: ldl.id, data: '2026-11-20', valore: v }] })).status).toBe(400);
    }
  });

  it("niente riferimenti ai dati di un'altra persona: parametro ed evento devono essere suoi", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const a = await prepara(anna, 'Famiglia 1');
    const z = await prepara(anna, 'Famiglia 2');
    expect((await a.c.post(`/api/persone/${a.persona.id}/misure`, { misure: [valore(z.ldl.id, 1)] })).status).toBe(400);
    expect((await a.c.post(`/api/persone/${a.persona.id}/misure`, { misure: [valore(a.ldl.id, 1, '2026-11-20', { evento_id: z.evento.id })] })).status).toBe(400);
    const [m] = Misura.array().parse(await (await a.c.post(`/api/persone/${a.persona.id}/misure`, { misure: [valore(a.ldl.id, 1)] })).json());
    expect((await a.c.patch(`/api/misure/${m!.id}`, { analita_id: z.ldl.id })).status).toBe(400);
    expect((await a.c.patch(`/api/misure/${m!.id}`, { evento_id: z.evento.id })).status).toBe(400);
  });

  it('regola 5: nessuna risposta contiene giudizi sui valori', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, ldl } = await prepara(anna);
    await c.post(`/api/persone/${persona.id}/misure`, { misure: [valore(ldl.id, 300, '2026-11-20', { min: 0, max: 115 })] });
    const testi = [
      await (await c.get(`/api/persone/${persona.id}/misure`)).text(),
      await (await c.get(`/api/persone/${persona.id}/analiti`)).text(),
    ].join(' ')
      // gli identificativi sono casuali («…DiR…», «…aLTo…»): si tolgono, contano solo chiavi e testi
      .replace(/"[a-z]{1,4}_[A-Za-z0-9_-]{8,}"/g, '""');
    expect(testi).not.toMatch(/fuori|alto|basso|anomal|norma|stato|allerta|dir|cut/i);
  });

  it('le letture delle misure finiscono nel registro', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    await c.get(`/api/persone/${persona.id}/misure`);
    const v = b.sqlite.prepare("SELECT COUNT(*) AS n FROM registro_accessi WHERE azione = 'lettura' AND risorsa = ?").get(`persone/${persona.id}/misure`) as { n: number };
    expect(v.n).toBe(1);
  });
});

/* ================================================================= permessi */
describe('permessi su parametri e misure', () => {
  it('un lettore legge ma non scrive; un estraneo non vede nulla', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, spazio, persona, ldl } = await prepara(anna);
    const [m] = Misura.array().parse(await (await c.post(`/api/persone/${persona.id}/misure`, { misure: [valore(ldl.id, 112)] })).json());
    const { link } = InvitoCreato.parse(await (await c.post(`/api/spazi/${spazio.id}/inviti`, { email: 'medico@esempio.it', ruolo: 'lettore' })).json());
    const medico = await entraConConsensi(b, 'medico@esempio.it');
    const cm = client(b, medico.cookie);
    await cm.post('/api/inviti/accetta', { token: link.split('#')[1] });
    expect((await cm.get(`/api/persone/${persona.id}/misure`)).status).toBe(200);
    expect((await cm.get(`/api/persone/${persona.id}/analiti`)).status).toBe(200);
    expect((await cm.post(`/api/persone/${persona.id}/misure`, { misure: [valore(ldl.id, 1)] })).status).toBe(403);
    expect((await cm.post(`/api/persone/${persona.id}/analiti`, { nome: 'X', aree: ['cardio'] })).status).toBe(403);
    expect((await cm.patch(`/api/misure/${m!.id}`, { valore: 1 })).status).toBe(403);
    expect((await cm.del(`/api/misure/${m!.id}`)).status).toBe(403);
    expect((await cm.patch(`/api/analiti/${ldl.id}`, { nome: 'X' })).status).toBe(403);

    const estraneo = await entraConConsensi(b, 'estraneo@esempio.it');
    const ce = client(b, estraneo.cookie);
    for (const r of [
      await ce.get(`/api/persone/${persona.id}/misure`), await ce.get(`/api/persone/${persona.id}/analiti`),
      await ce.patch(`/api/misure/${m!.id}`, { valore: 1 }), await ce.del(`/api/misure/${m!.id}`),
      await ce.patch(`/api/analiti/${ldl.id}`, { nome: 'X' }), await ce.del(`/api/analiti/${ldl.id}`),
    ]) expect(r.status).toBe(404);
  });

  it('senza accesso: 401', async () => {
    const c = client(b);
    for (const p of ['/api/persone/p/misure', '/api/persone/p/analiti']) expect((await c.get(p)).status).toBe(401);
    expect((await c.del('/api/misure/m')).status).toBe(401);
  });
});

/* ===================================================== mappatura referto -> parametro */
describe('mappatura dei valori ai parametri', () => {
  it('un parametro puo stare in piu aree; la prima e la principale', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const creat = Analita.parse(await (await c.post(`/api/persone/${persona.id}/analiti`, { nome: 'Creatinina', aree: ['ureno', 'cardio', 'metab'], um: 'mg/dL' })).json());
    expect(creat.aree).toEqual(['ureno', 'cardio', 'metab']);
    const agg = Analita.parse(await (await c.patch(`/api/analiti/${creat.id}`, { aree: ['cardio', 'ureno'] })).json());
    expect(agg.aree).toEqual(['cardio', 'ureno']);
    expect((await c.post(`/api/persone/${persona.id}/analiti`, { nome: 'X', aree: [] })).status).toBe(400);
  });

  it("le unita' diverse si vedono, e nessuna viene convertita", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const gli = Analita.parse(await (await c.post(`/api/persone/${persona.id}/analiti`, { nome: 'Glicemia', aree: ['metab'] })).json());
    await c.post(`/api/persone/${persona.id}/misure`, { misure: [
      { analita_id: gli.id, data: '2026-01-10', valore: 98, um: 'mg/dL', min: 70, max: 100 },
      { analita_id: gli.id, data: '2026-06-10', valore: 5.6, um: 'mmol/L', min: 3.9, max: 5.6 },
    ] });
    const [a] = Analita.array().parse(await (await c.get(`/api/persone/${persona.id}/analiti`)).json()).filter((x) => x.id === gli.id);
    expect(a!.unita).toEqual(['mg/dL', 'mmol/L']);
    const m = Misura.array().parse(await (await c.get(`/api/persone/${persona.id}/misure?analita=${gli.id}`)).json());
    expect(m.map((x) => [x.valore, x.um, x.min, x.max])).toEqual([[98, 'mg/dL', 70, 100], [5.6, 'mmol/L', 3.9, 5.6]]);
  });

  it('il nome come stampato sul referto si conserva su ogni misura', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, ldl } = await prepara(anna);
    const [m] = Misura.array().parse(await (await c.post(`/api/persone/${persona.id}/misure`, { misure: [valore(ldl.id, 112, '2026-11-20', { nome_referto: 'LDL-COLESTEROLO (calc.)' })] })).json());
    expect(m!.nome_referto).toBe('LDL-COLESTEROLO (calc.)');
    // verifica con una lettura separata: conta cio' che e' nel database
    const [letta] = Misura.array().parse(await (await c.get(`/api/persone/${persona.id}/misure`)).json());
    expect(letta).toEqual(m);
  });

  it('nomi che differiscono solo per maiuscole o spazi sono lo stesso nome', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    expect((await c.post(`/api/persone/${persona.id}/analiti`, { nome: '  colesterolo   ldl ', aree: ['cardio'] })).status).toBe(409);
    expect((await c.post(`/api/persone/${persona.id}/analiti`, { nome: 'Colesterolo LDL diretto', aree: ['cardio'] })).status).toBe(201); // simile ma diverso: ammesso
  });

  it('sinonimi: si aggiungono, non possono duplicare un nome, si tolgono', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, ldl } = await prepara(anna);
    const r = await c.post(`/api/analiti/${ldl.id}/alias`, { alias: 'LDL-COLESTEROLO (calc.)' });
    expect(Analita.parse(await r.json()).alias).toEqual(['LDL-COLESTEROLO (calc.)']);
    const hdl = Analita.parse(await (await c.post(`/api/persone/${persona.id}/analiti`, { nome: 'Colesterolo HDL', aree: ['cardio'] })).json());
    expect((await c.post(`/api/analiti/${hdl.id}/alias`, { alias: 'ldl-colesterolo (calc.)' })).status).toBe(409); // gia' sinonimo di LDL
    expect((await c.post(`/api/analiti/${hdl.id}/alias`, { alias: 'Colesterolo LDL' })).status).toBe(409); // e' il nome di LDL
    expect((await c.post(`/api/persone/${persona.id}/analiti`, { nome: 'LDL-Colesterolo (calc.)', aree: ['cardio'] })).status).toBe(409);
    expect((await c.del(`/api/analiti/${ldl.id}/alias/${encodeURIComponent('LDL-COLESTEROLO (calc.)')}`)).status).toBe(200);
  });

  it('il risolutore trova per LOINC, nome o sinonimo; con due candidati non sceglie', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, ldl } = await prepara(anna);
    await c.patch(`/api/analiti/${ldl.id}`, { loinc: '13457-7' });
    await c.post(`/api/analiti/${ldl.id}/alias`, { alias: 'LDL calcolato' });
    const risolvi = async (q: string) => Risoluzione.parse(await (await c.get(`/api/persone/${persona.id}/analiti/risolvi?${q}`)).json());
    expect(await risolvi('loinc=13457-7')).toEqual({ analita_id: ldl.id, tramite: 'loinc', proposta: null, ambiguo: false });
    expect(await risolvi(`nome=${encodeURIComponent('COLESTEROLO  LDL')}`)).toEqual({ analita_id: ldl.id, tramite: 'nome', proposta: null, ambiguo: false });
    expect(await risolvi(`nome=${encodeURIComponent('ldl calcolato.')}`)).toEqual({ analita_id: ldl.id, tramite: 'sinonimo', proposta: null, ambiguo: false });
    expect(await risolvi('nome=Glicemia')).toEqual({ analita_id: null, tramite: null, proposta: 'glicemia', ambiguo: false });
    expect(await risolvi('nome=Calprotectina')).toEqual({ analita_id: null, tramite: null, proposta: null, ambiguo: false });
    expect((await c.patch(`/api/analiti/${ldl.id}`, { loinc: 'abc' })).status).toBe(400);
    // due parametri con lo stesso LOINC: ambiguo, nessuna scelta automatica
    const altro = Analita.parse(await (await c.post(`/api/persone/${persona.id}/analiti`, { nome: 'LDL (altro lab)', aree: ['cardio'], loinc: '13457-7' })).json());
    expect(altro.loinc).toBe('13457-7');
    expect(await risolvi('loinc=13457-7')).toEqual({ analita_id: null, tramite: null, proposta: null, ambiguo: true });
  });

  it("fondere due parametri: le misure passano, unita' invariate, il vecchio nome diventa sinonimo", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, ldl } = await prepara(anna);
    const doppio = Analita.parse(await (await c.post(`/api/persone/${persona.id}/analiti`, { nome: 'LDL calcolato', aree: ['metab'], um: 'mmol/L' })).json());
    await c.post(`/api/persone/${persona.id}/misure`, { misure: [valore(ldl.id, 112), { analita_id: doppio.id, data: '2026-05-01', valore: 2.9, um: 'mmol/L' }] });
    const r = await c.post(`/api/analiti/${doppio.id}/fondi`, { in: ldl.id });
    expect(r.status).toBe(200);
    const f = Analita.parse(await r.json());
    expect(f).toMatchObject({ id: ldl.id, misure: 2, unita: ['mg/dL', 'mmol/L'], alias: ['LDL calcolato'], aree: ['cardio', 'metab'] });
    expect((await c.get(`/api/persone/${persona.id}/analiti`)).ok).toBe(true);
    expect(Analita.array().parse(await (await c.get(`/api/persone/${persona.id}/analiti`)).json()).map((a) => a.id)).toEqual([ldl.id]);
    expect(Risoluzione.parse(await (await c.get(`/api/persone/${persona.id}/analiti/risolvi?nome=LDL%20calcolato`)).json()).analita_id).toBe(ldl.id);
  });

  it("non si fonde con se stessi ne' con il parametro di un'altra persona; il lettore non fonde", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const a = await prepara(anna, 'Famiglia 1');
    const z = await prepara(anna, 'Famiglia 2');
    expect((await a.c.post(`/api/analiti/${a.ldl.id}/fondi`, { in: a.ldl.id })).status).toBe(400);
    expect((await a.c.post(`/api/analiti/${a.ldl.id}/fondi`, { in: z.ldl.id })).status).toBe(400);
    const { link } = InvitoCreato.parse(await (await a.c.post(`/api/spazi/${a.spazio.id}/inviti`, { email: 'medico@esempio.it', ruolo: 'lettore' })).json());
    const medico = await entraConConsensi(b, 'medico@esempio.it');
    const cm = client(b, medico.cookie);
    await cm.post('/api/inviti/accetta', { token: link.split('#')[1] });
    const hdl = Analita.parse(await (await a.c.post(`/api/persone/${a.persona.id}/analiti`, { nome: 'HDL', aree: ['cardio'] })).json());
    expect((await cm.post(`/api/analiti/${hdl.id}/fondi`, { in: a.ldl.id })).status).toBe(403);
    expect((await cm.post(`/api/analiti/${hdl.id}/alias`, { alias: 'x' })).status).toBe(403);
    expect((await cm.get(`/api/persone/${a.persona.id}/analiti/risolvi?nome=HDL`)).status).toBe(200);
  });
});

