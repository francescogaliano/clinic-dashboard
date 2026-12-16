import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Analita, Condizione, Evento, Farmaco, Impegno, InvitoCreato, Medico, Persona, Presidio, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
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
  const referto = Evento.parse(await (await c.post(`/api/persone/${persona.id}/eventi`, { data: '2026-09-03', tipo: 'visita', tit: 'Visita cardiologica' })).json());
  const crea = async <T>(cosa: 'condizioni' | 'medici' | 'presidi', corpo: Record<string, unknown>, schema: { parse: (x: unknown) => T }) => {
    const r = await c.post(`/api/persone/${persona.id}/${cosa}`, corpo);
    expect(r.status).toBe(201);
    return schema.parse(await r.json());
  };
  return { c, spazio, persona, referto, crea };
}
const errore = async (r: Response) => ((await r.json()) as { errore: string }).errore;

/* ============================================================ condizioni */

describe('condizioni', () => {
  it('si crea con i valori predefiniti e la risposta e\' cio\' che e\' stato salvato', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { persona, referto, crea } = await prepara(anna);
    const p = await crea('condizioni', { nome: '  Pressione alta ', area: 'cardio', dal: '2025-06-17', origine_id: referto.id }, Condizione);
    expect(p).toEqual({ id: p.id, nome: 'Pressione alta', area: 'cardio', disciplina: '', dal: '2025-06-17', stato: 'attivo', tipo_esito: '', note: '', origine_id: referto.id, analita_id: null, deciso_da: null, certezza: '', risolta_il: null, chiedi_dal: null, volte: [], referti: [referto.id], scartati: [] });
    const riga = b.sqlite.prepare('SELECT persona_id, stato, font_id FROM problemi WHERE id = ?').get(p.id);
    expect(riga).toEqual({ persona_id: persona.id, stato: 'attivo', font_id: referto.id });
  });

  it('stato e tipo di esito solo fra i valori ammessi; nome e area obbligatori', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    for (const corpo of [
      { nome: 'X', area: 'cardio', stato: 'Attivo' },
      { nome: 'X', area: 'cardio', stato: 'esito', tipo_esito: 'grave' },
      { nome: '   ', area: 'cardio' },
      { nome: 'X' },
      { nome: 'X', area: 'cardio', dal: '17/06/2025' },
    ]) expect((await c.post(`/api/persone/${persona.id}/condizioni`, corpo)).status).toBe(400);
    expect(b.sqlite.prepare('SELECT COUNT(*) AS n FROM problemi').get()).toEqual({ n: 0 });
  });

  it("area e referto d'origine solo della stessa persona", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const altra = await prepara(anna, 'Famiglia Rossi');
    expect(await errore(await c.post(`/api/persone/${persona.id}/condizioni`, { nome: 'X', area: 'inventata' }))).toBe('Area non valida');
    const r = await c.post(`/api/persone/${persona.id}/condizioni`, { nome: 'X', area: 'cardio', origine_id: altra.referto.id });
    expect(r.status).toBe(400);
    expect(await errore(r)).toMatch(/origine/);
  });

  it('modifica parziale: cambiare lo stato non cancella note, data e origine', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, referto, crea } = await prepara(anna);
    const p = await crea('condizioni', { nome: 'Frattura del polso', area: 'ossa', dal: '2026-01-10', note: 'gesso per sei settimane', origine_id: referto.id }, Condizione);
    const r = await c.patch(`/api/condizioni/${p.id}`, { stato: 'esito', tipo_esito: 'deficit funzionale' });
    expect(r.status).toBe(200);
    expect(Condizione.parse(await r.json())).toEqual({ ...p, stato: 'esito', tipo_esito: 'deficit funzionale' });
    expect((await c.patch(`/api/condizioni/${p.id}`, {})).status).toBe(400);
  });

  it('elenco: in corso prima, risolte in fondo; filtro per stato; lettura registrata', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, crea } = await prepara(anna);
    await crea('condizioni', { nome: 'Influenza', area: 'polmoni', dal: '2026-02-01', stato: 'risolto' }, Condizione);
    await crea('condizioni', { nome: 'Diabete tipo 2', area: 'metab', dal: '2020-05-01', stato: 'cronico' }, Condizione);
    await crea('condizioni', { nome: 'Pressione alta', area: 'cardio', dal: '2025-06-17' }, Condizione);
    await crea('condizioni', { nome: 'Emicrania', area: 'mente', dal: '2026-07-02' }, Condizione);
    const tutte = (await (await c.get(`/api/persone/${persona.id}/condizioni`)).json()) as Condizione[];
    expect(tutte.map((x) => x.nome)).toEqual(['Emicrania', 'Pressione alta', 'Diabete tipo 2', 'Influenza']);
    const attive = (await (await c.get(`/api/persone/${persona.id}/condizioni?stato=attivo`)).json()) as Condizione[];
    expect(attive.map((x) => x.nome)).toEqual(['Emicrania', 'Pressione alta']);
    expect((await c.get(`/api/persone/${persona.id}/condizioni?stato=boh`)).status).toBe(400);
    expect(b.sqlite.prepare("SELECT COUNT(*) AS n FROM registro_accessi WHERE azione = 'lettura' AND risorsa = ?").get(`persone/${persona.id}/condizioni`)).toEqual({ n: 2 });
  });

  it("eliminare il referto d'origine lascia la condizione, senza collegamento", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, referto, crea, persona } = await prepara(anna);
    const p = await crea('condizioni', { nome: 'Pressione alta', area: 'cardio', origine_id: referto.id }, Condizione);
    expect((await c.del(`/api/eventi/${referto.id}`)).status).toBe(200);
    const [dopo] = (await (await c.get(`/api/persone/${persona.id}/condizioni`)).json()) as Condizione[];
    expect(dopo).toEqual({ ...p, origine_id: null, referti: [] });
    expect((await c.del(`/api/condizioni/${p.id}`)).status).toBe(200);
    expect(b.sqlite.prepare('SELECT COUNT(*) AS n FROM problemi').get()).toEqual({ n: 0 });
  });
  it('il valore da seguire: della stessa persona, si toglie, segue il parametro nelle fusioni', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, crea } = await prepara(anna);
    const P = `/api/persone/${persona.id}`;
    const parametro = async (nome: string, pid = persona.id) =>
      Analita.parse(await (await c.post(`/api/persone/${pid}/analiti`, { nome, aree: ['cardio'] })).json());
    const ldl = await parametro('Colesterolo LDL');
    const p = await crea('condizioni', { nome: 'Colesterolo alto', area: 'cardio' }, Condizione);
    expect(p.analita_id).toBeNull();
    // si sceglie, e la risposta è ciò che è stato salvato
    const r = await c.patch(`/api/condizioni/${p.id}`, { analita_id: ldl.id });
    expect(r.status).toBe(200);
    expect(Condizione.parse(await r.json()).analita_id).toBe(ldl.id);
    // un parametro di un'altra persona no
    const altra = await prepara(anna, 'Famiglia Rossi');
    const suo = Analita.parse(await (await altra.c.post(`/api/persone/${altra.persona.id}/analiti`, { nome: 'LDL', aree: ['cardio'] })).json());
    const no = await c.patch(`/api/condizioni/${p.id}`, { analita_id: suo.id });
    expect(no.status).toBe(400);
    expect(await errore(no)).toBe('Parametro non valido');
    // fondendo il parametro in un altro, la condizione segue la destinazione
    const ldl2 = await parametro('LDL calcolato');
    expect((await c.post(`/api/analiti/${ldl.id}/fondi`, { in: ldl2.id })).status).toBe(200);
    let [ora] = (await (await c.get(`${P}/condizioni`)).json()) as Condizione[];
    expect(ora!.analita_id).toBe(ldl2.id);
    // tornare all'ultimo referto
    expect(Condizione.parse(await (await c.patch(`/api/condizioni/${p.id}`, { analita_id: null })).json()).analita_id).toBeNull();
    // eliminato il parametro scelto, la condizione resta e torna all'ultimo referto
    await c.patch(`/api/condizioni/${p.id}`, { analita_id: ldl2.id });
    expect((await c.del(`/api/analiti/${ldl2.id}`)).status).toBe(200);
    [ora] = (await (await c.get(`${P}/condizioni`)).json()) as Condizione[];
    expect(ora).toEqual({ ...p, analita_id: null });
  });

  it('i legami (0024): cura per una condizione o «non lo so», referti anche per più condizioni, «no» ricordato, tutto della stessa persona', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, referto, crea } = await prepara(anna);
    const P = `/api/persone/${persona.id}`;
    const pre = await crea('condizioni', { nome: 'Pressione alta', area: 'cardio' }, Condizione);
    const col = await crea('condizioni', { nome: 'Colesterolo alto', area: 'cardio' }, Condizione);
    const cura = Farmaco.parse(await (await c.post(`${P}/farmaci`, { nome: 'Atorvastatina', origine_id: referto.id })).json());
    expect(cura).toMatchObject({ condizione_id: null, condizione_da_chiedere: false });
    // «non lo so»: resta una domanda; scegliere poi la condizione la chiude
    let f = Farmaco.parse(await (await c.patch(`/api/farmaci/${cura.id}`, { condizione_da_chiedere: true })).json());
    expect(f).toMatchObject({ condizione_id: null, condizione_da_chiedere: true });
    f = Farmaco.parse(await (await c.patch(`/api/farmaci/${cura.id}`, { condizione_id: col.id })).json());
    expect(f).toMatchObject({ condizione_id: col.id, condizione_da_chiedere: false });
    // le due cose insieme no; una condizione di un'altra persona no
    const due = await c.patch(`/api/farmaci/${cura.id}`, { condizione_id: col.id, condizione_da_chiedere: true });
    expect(due.status).toBe(400);
    const altra = await prepara(anna, 'Famiglia Rossi');
    const sua = await altra.crea('condizioni', { nome: 'Altro', area: 'cardio' }, Condizione);
    const fuori = await c.patch(`/api/farmaci/${cura.id}`, { condizione_id: sua.id });
    expect(fuori.status).toBe(400);
    expect(await errore(fuori)).toBe('Condizione non valida');
    // un prelievo collegato a due condizioni; la risposta è la condizione riletta
    const prelievo = Evento.parse(await (await c.post(`${P}/eventi`, { data: '2026-11-29', tipo: 'esame', tit: 'Prelievo' })).json());
    let r = await c.put(`/api/condizioni/${col.id}/referti/${prelievo.id}`, {});
    expect(r.status).toBe(200);
    expect(Condizione.parse(await r.json()).referti).toEqual([prelievo.id]);
    expect(Condizione.parse(await (await c.put(`/api/condizioni/${pre.id}/referti/${prelievo.id}`, {})).json()).referti).toEqual([prelievo.id]);
    // due volte non fa doppioni
    expect(Condizione.parse(await (await c.put(`/api/condizioni/${col.id}/referti/${prelievo.id}`, {})).json()).referti).toEqual([prelievo.id]);
    // un referto di un'altra persona no
    const suoRef = Evento.parse(await (await altra.c.post(`/api/persone/${altra.persona.id}/eventi`, { data: '2026-11-01', tipo: 'esame' })).json());
    expect((await c.put(`/api/condizioni/${col.id}/referti/${suoRef.id}`, {})).status).toBe(400);
    // «no» alla proposta: ricordato; collegare dopo lo toglie dagli scartati
    expect(Condizione.parse(await (await c.put(`/api/condizioni/${pre.id}/scartati/${cura.id}`, {})).json()).scartati).toEqual([cura.id]);
    await c.del(`/api/condizioni/${pre.id}/referti/${prelievo.id}`);
    expect(Condizione.parse(await (await c.put(`/api/condizioni/${pre.id}/scartati/${prelievo.id}`, {})).json()).scartati).toEqual([cura.id, prelievo.id].sort());
    const ripreso = Condizione.parse(await (await c.put(`/api/condizioni/${pre.id}/referti/${prelievo.id}`, {})).json());
    expect(ripreso).toMatchObject({ referti: [prelievo.id], scartati: [cura.id] });
    // la visita d'origine scelta dopo, modificando, entra fra i referti; una già scartata no (0025)
    const visita = Evento.parse(await (await c.post(`${P}/eventi`, { data: '2026-10-01', tipo: 'visita', tit: 'Cardiologo' })).json());
    expect(Condizione.parse(await (await c.patch(`/api/condizioni/${col.id}`, { origine_id: visita.id })).json()).referti.sort()).toEqual([prelievo.id, visita.id].sort());
    await c.put(`/api/condizioni/${pre.id}/scartati/${visita.id}`, {});
    expect(Condizione.parse(await (await c.patch(`/api/condizioni/${pre.id}`, { origine_id: visita.id })).json()).referti).toEqual([prelievo.id]);
    await c.del(`/api/condizioni/${col.id}/referti/${visita.id}`);
    expect((await c.put(`/api/condizioni/${pre.id}/scartati/${suoRef.id}`, {})).status).toBe(400);
    // togliere un referto
    expect(Condizione.parse(await (await c.del(`/api/condizioni/${col.id}/referti/${prelievo.id}`)).json()).referti).toEqual([]);
    // eliminata la condizione, la cura resta senza condizione
    expect((await c.del(`/api/condizioni/${col.id}`)).status).toBe(200);
    const [dopo] = (await (await c.get(`${P}/farmaci`)).json()) as Farmaco[];
    expect(dopo).toMatchObject({ id: cura.id, condizione_id: null, condizione_da_chiedere: false });
  });
});

/* ================================================================ medici */

describe('medici', () => {
  it('rubrica: creazione con i soli campi inviati, email controllata, modifica parziale', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, crea } = await prepara(anna);
    const m = await crea('medici', { nome: 'Dott.ssa Esempio', specialita: 'Cardiologia', tel: '02 0000000' }, Medico);
    expect(m).toMatchObject({ nome: 'Dott.ssa Esempio', specialita: 'Cardiologia', tel: '02 0000000', email: '', note: '', eventi: 0, impegni: 0 });
    expect((await c.patch(`/api/medici/${m.id}`, { email: 'non-una-email' })).status).toBe(400);
    const agg = Medico.parse(await (await c.patch(`/api/medici/${m.id}`, { email: 'studio@esempio.it' })).json());
    expect(agg).toEqual({ ...m, email: 'studio@esempio.it' });
  });

  it('eventi e impegni indicano un medico solo della stessa persona', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, referto, crea } = await prepara(anna);
    const altra = await prepara(anna, 'Famiglia Rossi');
    const mio = await crea('medici', { nome: 'Dott. Uno' }, Medico);
    const suo = await altra.crea('medici', { nome: 'Dott. Due' }, Medico);
    expect(await errore(await c.patch(`/api/eventi/${referto.id}`, { medico_id: suo.id }))).toBe('Medico non valido');
    expect(await errore(await c.post(`/api/persone/${persona.id}/eventi`, { data: '2026-10-01', tipo: 'visita', medico_id: suo.id }))).toBe('Medico non valido');
    expect(await errore(await c.post(`/api/persone/${persona.id}/agenda`, { tit: 'Controllo', medico_id: suo.id }))).toBe('Medico non valido');
    const ev = Evento.parse(await (await c.patch(`/api/eventi/${referto.id}`, { medico_id: mio.id })).json());
    expect(ev).toMatchObject({ medico_id: mio.id, tit: 'Visita cardiologica' });
    const imp = Impegno.parse(await (await c.post(`/api/persone/${persona.id}/agenda`, { tit: 'Controllo', entro: '2027-03-31', medico_id: mio.id })).json());
    expect(imp.medico_id).toBe(mio.id);
    const imp2 = Impegno.parse(await (await c.post(`/api/persone/${persona.id}/agenda`, { tit: 'Ecografia', entro: '2027-03-31' })).json());
    expect(await errore(await c.post(`/api/agenda/${imp2.id}/fissa`, { data: '2027-02-01', medico_id: suo.id }))).toBe('Medico non valido');
    const fissato = Impegno.parse(await (await c.post(`/api/agenda/${imp2.id}/fissa`, { data: '2027-02-01', medico_id: mio.id })).json());
    expect(fissato).toMatchObject({ data: '2027-02-01', medico_id: mio.id });
    const [m] = (await (await c.get(`/api/persone/${persona.id}/medici`)).json()) as Medico[];
    expect(m).toMatchObject({ id: mio.id, eventi: 1, impegni: 2 });
  });

  it('modificare un evento senza toccare il medico non lo scollega', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, crea } = await prepara(anna);
    const m = await crea('medici', { nome: 'Dott. Uno' }, Medico);
    const ev = Evento.parse(await (await c.post(`/api/persone/${persona.id}/eventi`, { data: '2026-10-01', tipo: 'visita', medico_id: m.id })).json());
    expect(Evento.parse(await (await c.patch(`/api/eventi/${ev.id}`, { tit: 'Controllo' })).json()).medico_id).toBe(m.id);
    const imp = Impegno.parse(await (await c.post(`/api/persone/${persona.id}/agenda`, { tit: 'Controllo', entro: '2027-03-31', medico_id: m.id })).json());
    expect(Impegno.parse(await (await c.post(`/api/agenda/${imp.id}/fissa`, { data: '2027-02-01' })).json()).medico_id).toBe(m.id);
  });

  it('eliminare un medico lascia eventi e impegni (con il nome scritto), senza collegamento', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, referto, crea } = await prepara(anna);
    const m = await crea('medici', { nome: 'Dott. Uno' }, Medico);
    await c.patch(`/api/eventi/${referto.id}`, { medico_id: m.id, chi: 'Dott. Uno' });
    const r = await c.del(`/api/medici/${m.id}`);
    expect(await r.json()).toEqual({ eliminato: true, scollegati: { eventi: 1, impegni: 0 } });
    const ev = Evento.parse(await (await c.get(`/api/eventi/${referto.id}`)).json());
    expect(ev).toMatchObject({ medico_id: null, chi: 'Dott. Uno', tit: 'Visita cardiologica' });
    expect((await c.get(`/api/persone/${persona.id}/medici`)).status).toBe(200);
  });
});

/* =============================================================== presidi */

describe('presidi', () => {
  it('apparecchio con garanzia e area; date e area controllate; modifica parziale', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, crea } = await prepara(anna);
    const altra = await prepara(anna, 'Famiglia Rossi');
    const p = await crea('presidi', { nome: 'Apparecchio acustico', tipo: 'protesi acustica', lato: 'orecchio destro', dal: '2025-03-01', garanzia: '2028-03-01', area: 'udito' }, Presidio);
    expect(p).toEqual({ id: p.id, nome: 'Apparecchio acustico', tipo: 'protesi acustica', lato: 'orecchio destro', dal: '2025-03-01', garanzia: '2028-03-01', fornitore: '', note: '', area: 'udito' });
    expect((await c.post(`/api/persone/${persona.id}/presidi`, { nome: 'Occhiali', garanzia: '01/03/2028' })).status).toBe(400);
    expect(await errore(await c.post(`/api/persone/${persona.id}/presidi`, { nome: 'Occhiali', area: 'inventata' }))).toBe('Area non valida');
    expect(await errore(await c.patch(`/api/presidi/${p.id}`, { area: 'inventata' }))).toBe('Area non valida');
    const agg = Presidio.parse(await (await c.patch(`/api/presidi/${p.id}`, { note: 'batterie ogni 7 giorni' })).json());
    expect(agg).toEqual({ ...p, note: 'batterie ogni 7 giorni' });
    const senzaArea = Presidio.parse(await (await c.patch(`/api/presidi/${p.id}`, { area: null })).json());
    expect(senzaArea).toEqual({ ...agg, area: null });
    expect((await (await altra.c.get(`/api/persone/${altra.persona.id}/presidi`)).json())).toEqual([]);
    expect((await c.del(`/api/presidi/${p.id}`)).status).toBe(200);
    expect((await (await c.get(`/api/persone/${persona.id}/presidi`)).json())).toEqual([]);
  });
});

/* ================================================================ permessi */

describe('permessi su condizioni, medici, presidi', () => {
  it('un lettore vede ma non modifica; un estraneo riceve 404', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, spazio, persona, crea } = await prepara(anna);
    const cond = await crea('condizioni', { nome: 'Pressione alta', area: 'cardio' }, Condizione);
    const med = await crea('medici', { nome: 'Dott. Uno' }, Medico);
    const pres = await crea('presidi', { nome: 'Occhiali' }, Presidio);
    const { link } = InvitoCreato.parse(await (await c.post(`/api/spazi/${spazio.id}/inviti`, { email: 'lettore@esempio.it', ruolo: 'lettore' })).json());
    const lettore = await entraConConsensi(b, 'lettore@esempio.it');
    const cl = client(b, lettore.cookie);
    await cl.post('/api/inviti/accetta', { token: link.split('#')[1] });
    const estraneo = await entraConConsensi(b, 'estraneo@esempio.it');
    const ce = client(b, estraneo.cookie);
    for (const [cosa, id, corpo] of [['condizioni', cond.id, { nome: 'X', area: 'cardio' }], ['medici', med.id, { nome: 'X' }], ['presidi', pres.id, { nome: 'X' }]] as const) {
      expect((await cl.get(`/api/persone/${persona.id}/${cosa}`)).status).toBe(200);
      for (const r of [await cl.post(`/api/persone/${persona.id}/${cosa}`, corpo), await cl.patch(`/api/${cosa}/${id}`, { nome: 'Y' }), await cl.del(`/api/${cosa}/${id}`)]) {
        expect(r.status).toBe(403);
      }
      for (const r of [await ce.get(`/api/persone/${persona.id}/${cosa}`), await ce.post(`/api/persone/${persona.id}/${cosa}`, corpo), await ce.patch(`/api/${cosa}/${id}`, { nome: 'Y' }), await ce.del(`/api/${cosa}/${id}`)]) {
        expect(r.status).toBe(404);
      }
    }
    expect(b.sqlite.prepare('SELECT nome FROM problemi').all()).toEqual([{ nome: 'Pressione alta' }]);
  });
});

describe('diagnosi nel tempo (0029)', () => {
  it('risolta ha il giorno; «È tornata» tiene la volta passata e riapre', async () => {
    const { c, persona } = await prepara(await entraConConsensi(b, 'tornata@esempio.it'));
    const p = Condizione.parse(await (await c.post(`/api/persone/${persona.id}/condizioni`, { nome: 'Sinusite', area: 'generale', dal: '2026-03-01' })).json());
    expect((await c.post(`/api/condizioni/${p.id}/tornata`, {})).status).toBe(409); // non è risolta
    const r = Condizione.parse(await (await c.patch(`/api/condizioni/${p.id}`, { stato: 'risolto' })).json());
    expect(r.risolta_il).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const t = Condizione.parse(await (await c.post(`/api/condizioni/${p.id}/tornata`, {})).json());
    expect([t.stato, t.risolta_il, t.volte.length, t.volte[0]!.dal, t.volte[0]!.al]).toEqual(['attivo', null, 1, '2026-03-01', r.risolta_il]);
    // «Non ancora»: si rimanda la domanda
    const n = Condizione.parse(await (await c.patch(`/api/condizioni/${p.id}`, { chiedi_dal: '2027-01-10' })).json());
    expect(n.chiedi_dal).toBe('2027-01-10');
  });
});
