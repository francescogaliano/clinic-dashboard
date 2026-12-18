/*
 * Raccontare una visita: un salvataggio solo (0042). Dati inventati.
 * Le tre promesse: entra tutto o niente; premere due volte non raddoppia; niente di ciò che si è scritto si perde.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { Persona, Spazio, VERSIONI_DOCUMENTI, VisitaSalvata, type Domanda, type Evento, type Farmaco, type Impegno, type Medico } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';
import { oggiRoma } from '../src/comuni';

let b: Banco;
beforeEach(() => { b = nuovoBanco(); });
afterEach(() => vi.unstubAllGlobals());

const conta = (t: string, dove = '1') => (b.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE ${dove}`).get() as { n: number }).n;
const TABELLE = ['eventi', 'scadenze', 'farmaci', 'farmaci_fasi', 'problemi', 'medici', 'domande', 'eventi_medici', 'passaggi', 'provenienze', 'collegamenti', 'eventi_collegati', 'problemi_eventi', 'nomi_percorso', 'salvataggi'];
const fotografia = () => Object.fromEntries(TABELLE.map((t) => [t, b.sqlite.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all()]));
const json = async <T>(r: Response | Promise<Response>) => (await (await r).json()) as T;
const CHIAVE = 'racconto-di-prova-0001';

async function prepara(email = 'anna@esempio.it') {
  const anna = await entraConConsensi(b, email);
  const c = client(b, anna.cookie);
  const spazio = Spazio.parse(await json(c.post('/api/spazi', { nome: 'Famiglia Rossi' })));
  const p = Persona.parse(await json(c.post(`/api/spazi/${spazio.id}/persone`, {
    nome: 'Mario', cognome: 'Rossi', nato: '1950-03-12', senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute,
  })));
  return { c, P: `/api/persone/${p.id}`, personaId: p.id };
}

/** La storia del canvas: visita di giugno, ecocardiogramma di luglio, controllo in agenda, due medicine, una domanda. */
async function storia() {
  const x = await prepara();
  const { c, P } = x;
  const bianchi = await json<Medico>(c.post(`${P}/medici`, { nome: 'Dott. Marco Bianchi', specialita: 'cardiologo' }));
  const prima = await json<Evento>(c.post(`${P}/eventi`, { tipo: 'visita', data: '2026-06-12', tit: 'Visita cardiologica', medico_id: bianchi.id, aree: ['cardio'] }));
  const eco = await json<Evento>(c.post(`${P}/eventi`, { tipo: 'esame', data: '2026-07-03', tit: 'Ecocardiogramma', origine_id: prima.id, aree: ['cardio'] }));
  const referto = await json<{ id: string }>(c.carica(`/api/eventi/${eco.id}/allegati?nome=eco.pdf&tipo_doc=referto`, new TextEncoder().encode('%PDF-1.4 x')));
  const controllo = await json<Impegno>(c.post(`${P}/agenda`, { tit: 'Controllo cardiologico', tipo: 'visita', entro: '2026-12-31', origine_id: prima.id, medico_id: bianchi.id, domande: 'Serve rifare l’eco?' }));
  const ecoMarzo = await json<Impegno>(c.post(`${P}/agenda`, { tit: 'Eco di marzo', tipo: 'esame', entro: '2027-03-31', origine_id: prima.id }));
  const vecchia = await json<Farmaco>(c.post(`${P}/farmaci`, { nome: 'Atorvastatina', dal: '2026-06-12', dose: '1 compressa', orari: ['20:00'] }));
  const tolta = await json<Farmaco>(c.post(`${P}/farmaci`, { nome: 'Enalapril', dal: '2026-01-10' }));
  const pressione = await json<{ id: string }>(c.post(`${P}/condizioni`, { nome: 'Pressione alta', area: 'cardio', dal: '2023-01-01' }));
  return { ...x, bianchi, prima, eco, referto, controllo, ecoMarzo, vecchia, tolta, pressione };
}

/** La visita intera del canvas PV10: tutto ciò che il percorso può chiedere. */
const visitaIntera = (s: Awaited<ReturnType<typeof storia>>) => ({
  chiave: CHIAVE,
  evento: {
    tipo: 'visita', data: '2026-12-10', momento: 'mattina', tit: 'Visita cardiologica', dove: 'Ospedale San Raffaele', indirizzo: 'via Olgettina 60', telefono: '02 1234', codice: 'ABC1',
    canale: 'pubblico', accompagna: 'Con me', testo: 'Il cuore va bene, la pressione è ancora alta la sera.', modalita: 'presenza',
    medico_id: s.bianchi.id, altri_medici: ['n:rossi'], origine_id: s.eco.id, aree: ['cardio'], da_completare: ['referto'],
  },
  medici: [{ k: 'rossi', medico: { nome: 'Dott.ssa Anna Rossi', specialita: 'nefrologa' } }],
  chiude: [s.controllo.id],
  domande: [
    { testo: 'Serve rifare l’eco?', stato: 'risposta', risposta: 'no, tra un anno', scadenza_id: s.controllo.id },
    { testo: 'Si può fare sport?', stato: 'aperta' },
  ],
  guardato: { documenti: [s.referto.id], eventi: [s.eco.id] },
  diagnosi: { nuove: [{ k: 'reni', condizione: { nome: 'Insufficienza renale lieve', area: 'cardio', certezza: 'da_escludere', deciso_da: 'n:rossi' } }], nominate: [s.pressione.id] },
  medicine: {
    nuove: [
      { k: 'ram', farmaco: { nome: 'Ramipril 5 mg', dal: '2026-12-11', orari: ['20:00'], quantita: { '20:00': 1 }, unita: 'compresse', condizione_id: s.pressione.id } },
      { k: 'bis', farmaco: { nome: 'Bisoprololo', da_completare: ['come', 'dose'], condizione_id: 'n:reni' } },
    ],
    cambi: [{ farmaco_id: s.vecchia.id, fase: { dal: '2026-12-11', dose: '2 compresse' } }],
    smesse: [{ farmaco_id: s.tolta.id, data: '2026-12-10', motivo: 'sostituita dal Ramipril' }],
  },
  da_fare: [
    { k: 'holter', impegno: { tit: 'Holter pressorio 24 ore', tipo: 'esame', entro: '2027-01-10', per_id: 'n:controllo', ricetta_gruppo: 'r1', aree: ['cardio'] } },
    { k: 'sangue', impegno: { tit: 'Creatinina e potassio', tipo: 'esame', entro: '2027-01-10', per_id: 'n:controllo', ricetta_gruppo: 'r1' } },
    { k: 'controllo', impegno: { tit: 'Controllo cardiologico', tipo: 'visita', medico_id: s.bianchi.id } },
    { k: 'nefro', impegno: { tit: 'Visita nefrologica', tipo: 'visita', entro: '2027-03-10', percorso_nome: 'Reni', deciso_da: 'n:rossi', da_completare: ['chi'] } },
  ],
  agenda: { non_si_fa: [{ id: s.ecoMarzo.id, motivo: 'non_serve', nota: 'lo ha detto il medico' }] },
});

describe('entra tutto', () => {
  it('la visita intera del canvas: ogni cosa scritta si rilegge dalle rotte di sempre', async () => {
    const s = await storia();
    const r = await s.c.post(`${s.P}/visite`, visitaIntera(s));
    expect(r.status).toBe(201);
    const v = VisitaSalvata.parse(await r.json());
    expect(v.gia).toBe(false);
    const medici = await json<Medico[]>(s.c.get(`${s.P}/medici`));
    const rossi = medici.find((m) => m.nome === 'Dott.ssa Anna Rossi')!;
    expect(rossi.eventi).toBe(1);

    /* niente di ciò che il modulo di prima chiedeva e buttava via */
    const ev = await json<Evento>(s.c.get(`/api/eventi/${v.evento.id}`));
    expect(ev).toMatchObject({
      accompagna: 'Con me', canale: 'pubblico', indirizzo: 'via Olgettina 60', telefono: '02 1234', codice: 'ABC1', momento: 'mattina', ora: '',
      medico_id: s.bianchi.id, altri_medici: [rossi.id], origine_id: s.eco.id, da_completare: ['referto'], collegati: [s.eco.id],
    });

    const agenda = await json<Impegno[]>(s.c.get(`${s.P}/agenda?stato=tutti`));
    const di = (tit: string, aperto = true) => agenda.find((a) => a.tit === tit && a.fatto !== aperto)!;
    expect(di('Controllo cardiologico', false)).toMatchObject({ id: s.controllo.id, evento_id: ev.id, fatto_il: '2026-12-10' });
    const controllo = di('Controllo cardiologico');
    for (const t of ['Holter pressorio 24 ore', 'Creatinina e potassio']) expect(di(t)).toMatchObject({ per_id: controllo.id, ricetta_gruppo: 'r1', origine_id: ev.id });
    expect(di('Holter pressorio 24 ore').passaggi.map((x) => x.chiave)).toContain('impegnativa');
    expect(di('Visita nefrologica')).toMatchObject({ percorso_nome: 'Reni', deciso_da: rossi.id, da_completare: ['chi'], origine_id: ev.id });
    expect(di('Eco di marzo')).toMatchObject({ non_si_fa: oggiRoma(), non_si_fa_motivo: 'non_serve', non_si_fa_nota: 'lo ha detto il medico' });

    const farmaci = await json<Farmaco[]>(s.c.get(`${s.P}/farmaci`));
    const f = (n: string) => farmaci.find((x) => x.nome === n)!;
    const reni = v.condizioni.find((x) => x.nome === 'Insufficienza renale lieve')!;
    expect(reni).toMatchObject({ certezza: 'da_escludere', deciso_da: rossi.id, origine_id: ev.id });
    expect(f('Ramipril 5 mg')).toMatchObject({ origine_id: ev.id, condizione_id: s.pressione.id, quantita: { '20:00': 1 }, da_completare: [] });
    expect(f('Bisoprololo')).toMatchObject({ origine_id: ev.id, condizione_id: reni.id, da_completare: ['come', 'dose'] });
    expect(f('Atorvastatina').fasi).toMatchObject([{ dal: '2026-12-11', dose: '2 compresse', origine_id: ev.id }]);
    expect(f('Enalapril').sospeso).toEqual({ data: '2026-12-10', motivo: 'sostituita dal Ramipril' });
    expect(v.condizioni.map((x) => x.id)).toContain(s.pressione.id);

    const domande = await json<Domanda[]>(s.c.get(`${s.P}/domande`));
    expect(domande.map(({ testo, stato, risposta, risposta_in }) => ({ testo, stato, risposta, risposta_in }))).toEqual([
      { testo: 'Si può fare sport?', stato: 'aperta', risposta: '', risposta_in: null },
      { testo: 'Serve rifare l’eco?', stato: 'risposta', risposta: 'no, tra un anno', risposta_in: ev.id },
    ]);
    expect(conta('collegamenti', `da_evento = '${ev.id}' AND a_allegato = '${s.referto.id}'`)).toBe(1);
  });

  it('una visita con il minimo, e il resto lasciato per dopo da chi scrive', async () => {
    const { c, P } = await prepara();
    const r = await c.post(`${P}/visite`, { chiave: CHIAVE, evento: { tipo: 'visita', data: '2026-06-01', data_precisa: 'mese', tit: 'Visita oculistica', da_completare: ['chi', 'percorso', 'detto', 'deciso'] } });
    expect(r.status).toBe(201);
    expect((VisitaSalvata.parse(await r.json())).evento).toMatchObject({ data: '2026-06-01', data_precisa: 'mese', da_completare: ['chi', 'percorso', 'detto', 'deciso'] });
  });

  it('un mese senza giorno può nascere da un passo di quello stesso mese, non da uno dopo', async () => {
    const s = await storia();
    const corpo = (data: string, chiave: string) => ({ chiave, evento: { tipo: 'visita', data, data_precisa: 'mese', tit: 'x', origine_id: s.prima.id } });
    expect((await s.c.post(`${s.P}/visite`, corpo('2026-06-01', CHIAVE))).status).toBe(201);
    expect((await s.c.post(`${s.P}/visite`, corpo('2026-05-01', CHIAVE + 'b'))).status).toBe(400);
  });

  it('una visita di tempo fa: ciò che è già stato fatto allora entra fatto, senza giorno inventato, e non va fra le cose da fare', async () => {
    const { c, P } = await prepara();
    const r = await c.post(`${P}/visite`, { chiave: 'gia-fatto-allora-0001', evento: { tipo: 'visita', data: '2023-06-20', tit: 'Visita cardiologica' }, da_fare: [
      { k: 'holter', gia_fatto: true, impegno: { tit: 'Holter', tipo: 'esame' } },
      { k: 'eco', impegno: { tit: 'Ecocardiogramma', tipo: 'esame', entro: '2023-09-20' } },
    ] });
    expect(r.status).toBe(201);
    const ag = await json<Impegno[]>(c.get(`${P}/agenda?stato=tutti`));
    expect(ag.map((x) => [x.tit, x.fatto, x.fatto_il, x.entro]).sort()).toEqual([['Ecocardiogramma', false, null, '2023-09-20'], ['Holter', true, null, null]]);
    /* «già fatto» non vale per una visita di oggi, né con una data o un'attesa: lì il giorno c'è */
    const oggi = oggiRoma();
    for (const [i, x] of [[{ data: oggi }, {}], [{ data: '2023-06-20' }, { entro: '2023-09-20' }]].entries())
      expect((await c.post(`${P}/visite`, { chiave: `gia-fatto-no-000${i}`, evento: { tipo: 'visita', tit: 'x', ...x[0] }, da_fare: [{ k: 'a', gia_fatto: true, impegno: { tit: 'Holter', tipo: 'esame', ...x[1] } }] })).status).toBe(400);
  });

  it('un percorso nuovo prende il suo nome, anche quando nasce da un altro; altrimenti il nome è rifiutato', async () => {
    const s = await storia();
    const corpo = (suo: boolean, chiave: string) => ({ chiave, percorso_nome: 'Reni', evento: { tipo: 'visita', data: '2026-12-10', tit: 'Visita nefrologica', origine_id: s.eco.id, percorso_suo: suo } });
    expect((await s.c.post(`${s.P}/visite`, corpo(false, CHIAVE))).status).toBe(400);
    const v = VisitaSalvata.parse(await json(s.c.post(`${s.P}/visite`, corpo(true, CHIAVE))));
    expect(v.evento).toMatchObject({ percorso_suo: true, origine_id: s.eco.id });
    expect(await json(s.c.get(`${s.P}/percorsi`))).toEqual([{ radice_id: v.evento.id, nome: 'Reni' }]);
  });
});

describe('o niente', () => {
  it('un errore in fondo (due cambi di dose nello stesso giorno) non lascia traccia di niente', async () => {
    const s = await storia();
    expect((await s.c.post(`/api/farmaci/${s.vecchia.id}/fasi`, { dal: '2026-12-11', dose: 'mezza' })).status).toBe(201);
    const prima = fotografia();
    const r = await s.c.post(`${s.P}/visite`, visitaIntera(s));
    expect(r.status).toBe(409);
    expect(fotografia()).toEqual(prima);
    /* tolto l'ostacolo, la stessa chiave salva */
    const { medicine, ...resto } = visitaIntera(s);
    expect((await s.c.post(`${s.P}/visite`, { ...resto, medicine: { ...medicine, cambi: [] } })).status).toBe(201);
  });

  it('un guasto del database a metà della scrittura non lascia la visita da sola', async () => {
    const s = await storia();
    b.sqlite.exec("CREATE TRIGGER guasto BEFORE INSERT ON domande BEGIN SELECT RAISE(ABORT, 'guasto di prova'); END");
    const prima = fotografia();
    expect((await s.c.post(`${s.P}/visite`, visitaIntera(s))).status).toBe(500);
    expect(fotografia()).toEqual(prima);
  });

  it('riferimenti rotti, giri e cose impossibili sono rifiutati prima di scrivere', async () => {
    const s = await storia();
    const base = visitaIntera(s);
    const prima = fotografia();
    /* ogni caso con la frase che deve dare: un 400 per un altro motivo non prova niente */
    const casi: [string, unknown, RegExp][] = [
      ['medico nuovo che non c’è', { ...base, medici: [] }, /cosa nuova che non c’è/],
      ['due impegni che si aspettano a vicenda', { ...base, da_fare: [{ k: 'a', impegno: { tit: 'A', per_id: 'n:b' } }, { k: 'b', impegno: { tit: 'B', per_id: 'n:a' } }] }, /circolare/],
      ['visita nel futuro', { ...base, evento: { ...base.evento, data: '2999-01-01' } }, /futuro/],
      ['ora e momento insieme', { ...base, evento: { ...base.evento, ora: '10:30' } }, /o l’ora o il momento/],
      ['la stessa cosa chiusa e annullata', { ...base, agenda: { non_si_fa: [{ id: s.controllo.id, motivo: 'non_serve' }] } }, /chiudere, spostare e annullare insieme/],
      ['un esame raccontato come visita', { ...base, evento: { ...base.evento, tipo: 'esame' } }, /un esame ha il suo modulo/],
      ['risposta a una domanda lasciata aperta', { ...base, domande: [{ testo: 'x', stato: 'aperta', risposta: 'sì' }] }, /solo per una domanda che ha avuto risposta/],
    ];
    for (const [nome, corpo, frase] of casi) {
      const r = await s.c.post(`${s.P}/visite`, corpo);
      expect([nome, r.status]).toEqual([nome, 400]);
      expect(((await r.json()) as { errore: string }).errore).toMatch(frase);
    }
    expect(fotografia()).toEqual(prima);
  });
});

describe('premere due volte', () => {
  it('la stessa richiesta ripetuta restituisce la visita di prima e non raddoppia niente', async () => {
    const s = await storia();
    const uno = VisitaSalvata.parse(await json(s.c.post(`${s.P}/visite`, visitaIntera(s))));
    const dopo = fotografia();
    const r = await s.c.post(`${s.P}/visite`, visitaIntera(s));
    expect(r.status).toBe(200);
    const due = VisitaSalvata.parse(await r.json());
    expect([due.gia, due.evento.id]).toEqual([true, uno.evento.id]);
    expect(fotografia()).toEqual(dopo);
  });

  it('se nel frattempo il contenuto è cambiato lo dice, invece di perdere la modifica in silenzio', async () => {
    const s = await storia();
    const uno = VisitaSalvata.parse(await json(s.c.post(`${s.P}/visite`, visitaIntera(s))));
    const corpo = visitaIntera(s);
    const r = await s.c.post(`${s.P}/visite`, { ...corpo, evento: { ...corpo.evento, testo: 'un’altra cosa' } });
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ evento_id: uno.evento.id });
  });
});

describe('di chi sono i dati', () => {
  it('niente riferimenti a cose di un’altra persona, e la chiave di un’altra persona non apre la sua visita', async () => {
    const s = await storia();
    const altra = await prepara('bruno@esempio.it');
    await s.c.post(`${s.P}/visite`, visitaIntera(s));
    const prima = fotografia();
    const ev = { tipo: 'visita', data: '2026-12-10', tit: 'x' };
    const casi: Record<string, unknown>[] = [
      { evento: { ...ev, medico_id: s.bianchi.id } }, { evento: { ...ev, altri_medici: [s.bianchi.id] } }, { evento: { ...ev, origine_id: s.eco.id } }, { evento: { ...ev, percorso_id: s.prima.id } },
      { evento: ev, chiude: [s.controllo.id] }, { evento: ev, riprende: s.prima.id }, { evento: ev, diagnosi: { nominate: [s.pressione.id] } },
      { evento: ev, medicine: { cambi: [{ farmaco_id: s.vecchia.id, fase: { dal: '2026-12-12' } }] } }, { evento: ev, medicine: { smesse: [{ farmaco_id: s.vecchia.id, data: '2026-12-10' }] } },
      { evento: ev, medicine: { nuove: [{ k: 'a', farmaco: { nome: 'X', dopo_id: s.vecchia.id } }] } }, { evento: ev, cure_per: [{ farmaco_id: s.vecchia.id, condizione_id: s.pressione.id }] },
      { evento: ev, da_fare: [{ k: 'a', impegno: { tit: 'x', per_id: s.ecoMarzo.id } }] }, { evento: ev, da_fare: [{ k: 'a', impegno: { tit: 'x', percorso_id: s.prima.id } }] },
      { evento: ev, da_fare: [{ k: 'a', impegno: { tit: 'x', deciso_da: s.bianchi.id } }] }, { evento: ev, agenda: { sposta: [{ id: s.ecoMarzo.id, data: null, entro: null }] } },
      { evento: ev, guardato: { documenti: [s.referto.id] } }, { evento: ev, guardato: { eventi: [s.eco.id] } }, { evento: ev, domande: [{ testo: 'x', stato: 'aperta', scadenza_id: s.controllo.id }] },
    ];
    for (const [i, x] of casi.entries()) {
      const r = await altra.c.post(`${altra.P}/visite`, { chiave: `altra-persona-caso-${i}`, ...x });
      expect([i, r.status]).toEqual([i, 400]);
      expect(((await r.json()) as { errore: string }).errore).toMatch(/^(Medico|Evento d'origine|Passo d'origine|Percorso|Impegno|Impegno collegato|Diagnosi|Medicina|L’altra medicina|Documento|Passo) non (è )?valid[oa]$/);
    }
    expect((await altra.c.post(`${altra.P}/visite`, { chiave: CHIAVE, evento: ev })).status).toBe(400);
    expect((await altra.c.post(`${s.P}/visite`, { chiave: CHIAVE, evento: ev })).status).toBe(404);
    const d = await json<Domanda[]>(s.c.get(`${s.P}/domande`));
    expect((await altra.c.patch(`/api/domande/${d[0]!.id}`, { stato: 'chiusa' })).status).toBe(404);
    expect(fotografia()).toEqual(prima);
  });
});

describe('dopo', () => {
  it('unire due visite non perde medici, domande, accompagnatore e percorso', async () => {
    const s = await storia();
    const v = VisitaSalvata.parse(await json(s.c.post(`${s.P}/visite`, visitaIntera(s))));
    const neri = await json<Medico>(s.c.post(`${s.P}/medici`, { nome: 'Dott.ssa Neri' }));
    const doppia = await json<Evento>(s.c.post(`${s.P}/eventi`, { tipo: 'visita', data: '2026-12-10', tit: 'Cardiologo', medico_id: neri.id }));
    const u = await json<Evento>(s.c.post(`/api/eventi/${doppia.id}/fondi`, { da: v.evento.id }));
    expect(u).toMatchObject({ accompagna: 'Con me', canale: 'pubblico', momento: 'mattina', medico_id: neri.id });
    expect(u.altri_medici).toHaveLength(2);
    expect((await json<Domanda[]>(s.c.get(`${s.P}/domande`))).find((x) => x.stato === 'risposta')!.risposta_in).toBe(doppia.id);
  });

  it('tolta e rimessa dal cestino, la visita torna con i suoi medici e le risposte', async () => {
    const s = await storia();
    const v = VisitaSalvata.parse(await json(s.c.post(`${s.P}/visite`, visitaIntera(s))));
    expect((await s.c.del(`/api/eventi/${v.evento.id}`)).status).toBe(200);
    expect((await json<Domanda[]>(s.c.get(`${s.P}/domande`))).find((x) => x.stato === 'risposta')!.risposta_in).toBeNull();
    const [ces] = await json<{ id: string }[]>(s.c.get(`${s.P}/cestino`));
    expect((await s.c.post(`/api/cestino/${ces!.id}/rimetti`)).status).toBe(200);
    expect((await json<Evento>(s.c.get(`/api/eventi/${v.evento.id}`))).altri_medici).toEqual(v.evento.altri_medici);
    expect((await json<Domanda[]>(s.c.get(`${s.P}/domande`))).find((x) => x.stato === 'risposta')!.risposta_in).toBe(v.evento.id);
  });

  it('l’impegno che apriva un percorso nuovo, fatto, apre quel percorso; e torna da fare senza perdere il nome', async () => {
    const s = await storia();
    const v = VisitaSalvata.parse(await json(s.c.post(`${s.P}/visite`, visitaIntera(s))));
    const nefro = v.impegni.find((x) => x.percorso_nome === 'Reni')!;
    const f = await json<Impegno>(s.c.post(`/api/agenda/${nefro.id}/fatto`, { crea: { data: oggiRoma() } }));
    expect(await json<Evento>(s.c.get(`/api/eventi/${f.evento_id}`))).toMatchObject({ percorso_suo: true, origine_id: v.evento.id });
    expect(await json(s.c.get(`${s.P}/percorsi`))).toEqual([{ radice_id: f.evento_id, nome: 'Reni' }]);
    expect(await json(s.c.post(`/api/eventi/${f.evento_id}/da-fare`))).toMatchObject({ id: nefro.id, fatto: false, percorso_nome: 'Reni' });
  });

  it('correggere il giorno di un mese senza giorno, e mettere l’ora al posto del momento', async () => {
    const { c, P } = await prepara();
    const e = await json<Evento>(c.post(`${P}/eventi`, { tipo: 'visita', data: '2026-06-01', data_precisa: 'mese', tit: 'x', momento: 'mattina' }));
    expect(await json(c.patch(`/api/eventi/${e.id}`, { data: '2026-06-12', ora: '10:30' }))).toMatchObject({ data: '2026-06-12', data_precisa: 'giorno', ora: '10:30', momento: '' });
    expect((await c.patch(`/api/eventi/${e.id}`, { data_fine: '2026-06-01' })).status).toBe(400);
  });

  it('una domanda si risponde o si chiude; riaperta, perde la risposta', async () => {
    const s = await storia();
    await s.c.post(`${s.P}/visite`, visitaIntera(s));
    const [aperta] = await json<Domanda[]>(s.c.get(`${s.P}/domande`));
    expect(await json(s.c.patch(`/api/domande/${aperta!.id}`, { stato: 'risposta', risposta: 'sì, piano' }))).toMatchObject({ stato: 'risposta', risposta: 'sì, piano' });
    expect(await json(s.c.patch(`/api/domande/${aperta!.id}`, { stato: 'aperta' }))).toMatchObject({ stato: 'aperta', risposta: '', risposta_in: null });
  });
});

describe('un passo in mezzo alla linea', () => {
  const nuova = (k: string, x: object, ev: object) => ({ chiave: `in-mezzo-di-prova-${k}`, evento: { tipo: 'visita', data: '2026-06-20', tit: 'Visita in mezzo', ...ev }, ...x });

  it('ciò che veniva dopo nasce dalla visita nuova, anche l’impegno; il resto non si tocca', async () => {
    const s = await storia();
    const v = VisitaSalvata.parse(await json(s.c.post(`${s.P}/visite`, nuova('01', { poi: { eventi: [s.eco.id], impegni: [s.controllo.id] } }, { origine_id: s.prima.id }))));
    expect(await json<Evento>(s.c.get(`/api/eventi/${s.eco.id}`))).toMatchObject({ origine_id: v.evento.id, data: '2026-07-03', tit: 'Ecocardiogramma' });
    const ag = await json<Impegno[]>(s.c.get(`${s.P}/agenda`));
    expect(ag.find((a) => a.id === s.controllo.id)!.origine_id).toBe(v.evento.id);
    expect(ag.find((a) => a.id === s.ecoMarzo.id)!.origine_id).toBe(s.prima.id);
  });

  it('non sposta una cosa più vecchia, né una che nasce da un altro passo, né una di un’altra persona: e non resta niente', async () => {
    const s = await storia();
    const altro = await json<Evento>(s.c.post(`${s.P}/eventi`, { tipo: 'visita', data: '2026-08-01', tit: 'Altro', origine_id: s.eco.id }));
    const prima = fotografia();
    for (const [k, poi, ev, testo] of [
      ['02', { eventi: [s.eco.id] }, { origine_id: s.prima.id, data: '2026-07-10' }, 'è di prima'],
      ['03', { eventi: [altro.id] }, { origine_id: s.prima.id }, 'non viene dallo stesso passo'],
      ['04', { eventi: [s.eco.id] }, {}, 'non viene dallo stesso passo'],
      ['05', { eventi: ['ev_inventato'] }, { origine_id: s.prima.id }, 'Passo non valido'],
    ] as const) {
      const r = await s.c.post(`${s.P}/visite`, nuova(k, { poi }, ev));
      expect(r.status).toBe(400);
      expect((await json<{ errore: string }>(r)).errore).toContain(testo);
    }
    expect(fotografia()).toEqual(prima);
  });

  it('una cosa già in agenda può preparare il controllo nuovo; il cambio di medicina può scrivere l’unità', async () => {
    const s = await storia();
    const v = VisitaSalvata.parse(await json(s.c.post(`${s.P}/visite`, nuova('06', { da_fare: [{ k: 'controllo', impegno: { tit: 'Controllo' } }], agenda: { prepara: [{ id: s.ecoMarzo.id, per_id: 'n:controllo' }] },
      medicine: { cambi: [{ farmaco_id: s.vecchia.id, unita: 'compresse', fase: { dal: '2026-06-21', dose: '2 compresse' } }] } }, {}))));
    expect((await json<Impegno[]>(s.c.get(`${s.P}/agenda`))).find((a) => a.id === s.ecoMarzo.id)!.per_id).toBe(v.impegni[0]!.id);
    expect((await json<Farmaco[]>(s.c.get(`${s.P}/farmaci`))).find((f) => f.id === s.vecchia.id)!.unita).toBe('compresse');
    const r = await s.c.post(`${s.P}/visite`, nuova('07', { agenda: { prepara: [{ id: s.ecoMarzo.id, per_id: s.controllo.id }] } }, {}));
    expect(r.status).toBe(400);
  });

  it('un percorso suo, anche se nasce da un altro passo, si conclude e si riapre', async () => {
    const s = await storia();
    const v = VisitaSalvata.parse(await json(s.c.post(`${s.P}/visite`, nuova('08', { percorso_nome: 'Reni' }, { origine_id: s.prima.id, percorso_suo: true }))));
    expect((await s.c.put(`${s.P}/percorsi/${v.evento.id}/concluso`, { concluso: true })).status).toBe(200);
    expect((await s.c.put(`${s.P}/percorsi/${s.eco.id}/concluso`, { concluso: true })).status).toBe(400);
  });
});

describe('la migrazione 0042 sui dati che ci sono già', () => {
  it('le diagnosi tengono certezza, referti collegati e volte', () => {
    const dir = new URL('../../../db/migrations/', import.meta.url);
    const file = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    const db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON');
    const fino = file.findIndex((f) => f.startsWith('0042'));
    expect(fino).toBeGreaterThan(0);
    for (const f of file.slice(0, fino)) db.exec(readFileSync(new URL(f, dir), 'utf8'));
    const T = "'2026-10-15T00:00:00Z'";
    db.exec(`INSERT INTO utenti(id,email,creato) VALUES('u','u@x.it',${T}); INSERT INTO spazi(id,nome,creato,creato_da) VALUES('s','S',${T},'u');
      INSERT INTO persone(id,spazio_id,nome,creato,modificato) VALUES('p','s','Prova',${T},${T}); INSERT INTO aree(persona_id,id,nome) VALUES('p','cardio','Cuore');
      INSERT INTO eventi(id,persona_id,data,tipo) VALUES('e','p','2026-09-03','visita');
      INSERT INTO problemi(id,persona_id,nome,area_id,certezza,font_id) VALUES('a','p','A','cardio','certo','e'),('b','p','B','cardio','da_confermare',NULL),('c','p','C','cardio','',NULL);
      INSERT INTO problemi_eventi(persona_id,problema_id,evento_id) VALUES('p','a','e'); INSERT INTO problemi_volte(id,problema_id,persona_id,dal,al) VALUES('v','b','p','2025-01-01','2025-02-01');`);
    db.exec(readFileSync(new URL(file[fino]!, dir), 'utf8'));
    expect(db.prepare('SELECT id, certezza, font_id FROM problemi ORDER BY id').all().map((x) => ({ ...x }))).toEqual([
      { id: 'a', certezza: 'certo', font_id: 'e' }, { id: 'b', certezza: 'da_confermare', font_id: null }, { id: 'c', certezza: '', font_id: null }]);
    expect((db.prepare('SELECT (SELECT COUNT(*) FROM problemi_eventi) + (SELECT COUNT(*) FROM problemi_volte) AS n').get() as { n: number }).n).toBe(2);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });
});
