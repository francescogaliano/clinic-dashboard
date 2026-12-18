/* La logica del percorso della visita (apps/web/src/clinica/racconto.ts): dalla bozza a ciò che si salva. Dati inventati. */
import { describe, expect, it } from 'vitest';
import { NuovaVisita, type Evento, type Farmaco, type Impegno } from '@quadro/shared';
import { aggancio, bozzaVuota, corpoVisita, daCompletare, dataOrdine, domandeDi, passiDi, passiDopo, piuMesi, staSotto, type Bozza, type Contesto, type Extra, type PassoK } from '../../web/src/clinica/racconto';

const OGGI = '2026-12-16';
const ev = (id: string, data: string, x: Partial<Evento> = {}) => ({ id, data, ora: '', tit: id, tipo: 'visita', medico_id: null, altri_medici: [], origine_id: null, anche_da: [], percorso_id: null, percorso_suo: false, ...x }) as unknown as Evento;
const imp = (id: string, x: Partial<Impegno> = {}) => ({ id, tit: id, tipo: 'visita', genere: '', data: null, entro: null, fatto: false, non_si_fa: null, medico_id: null, origine_id: null, anche_da: [], domande: '', ...x }) as unknown as Impegno;
const giugno = ev('giugno', '2026-06-12', { medico_id: 'bianchi' }), luglio = ev('luglio', '2026-07-03', { tipo: 'esame', origine_id: 'giugno' }), ottobre = ev('ottobre', '2026-10-08', { medico_id: 'bianchi', origine_id: 'luglio' });
const ctx = (x: Partial<Contesto> = {}): Contesto => ({ oggi: OGGI, percorsi: [{ id: 'giugno', nome: 'Cuore', chiuso: false, passi: [giugno, luglio, ottobre] }], agenda: [], farmaci: [], domande: [], daEvento: null, ...x });
const b = (x: Partial<Bozza> = {}): Bozza => ({ ...bozzaVuota(), genere: 'visita', tit: 'Visita cardiologica', quandoK: 'oggi', ...x });
const EXTRA: Extra = { aree: ['cardio'], areaDiagnosi: 'cardio', nomeIo: 'Laura', domande: [], riprende: null, condizioniRisolte: new Set(), controlloGia: null };
const corpo = (z: Bozza, x = ctx(), e: Partial<Extra> = {}, visti: PassoK[] = ['cosa', 'quando', 'chi', 'percorso', 'detto', 'deciso', 'cose', 'riepilogo'], file = 0) =>
  corpoVisita('chiave-di-prova-0001', z, x, aggancio(z, x), { ...EXTRA, ...e }, new Set(visti), file);
/** Ogni corpo deve passare dal contratto dell'API: altrimenti la schermata lascerebbe scrivere ciò che poi si rifiuta. */
const valido = (v: ReturnType<typeof corpo>) => { const r = NuovaVisita.safeParse(v); expect(r.success ? [] : r.error.issues).toEqual([]); return r.data!; };

describe('date', () => {
  it('un mese dopo il 31 gennaio è l’ultimo di febbraio', () => expect(piuMesi(1, '2026-01-31')).toBe('2026-02-28'));
  it('di un mese senza giorno conta la fine, o oggi se non è finito', () => {
    expect(dataOrdine(b({ quandoK: 'mese', mese: '2026-06' }), OGGI)).toBe('2026-06-30');
    expect(dataOrdine(b({ quandoK: 'mese', mese: '2026-12' }), OGGI)).toBe(OGGI);
    expect(valido(corpo(b({ quandoK: 'mese', mese: '2026-06' }))).evento).toMatchObject({ data: '2026-06-01', data_precisa: 'mese' });
  });
});

describe('le proposte', () => {
  it('dalla fermata toccata: quel percorso, quella fermata', () => expect(aggancio(b(), ctx({ daEvento: 'luglio' }))).toMatchObject({ parte: 'p:giugno', nasce: ['luglio'] }));
  it('stesso medico, un percorso solo: l’ultimo passo prima del giorno, non l’ultimo in assoluto', () => {
    expect(aggancio(b({ medici: ['bianchi'] }), ctx()).nasce).toEqual(['ottobre']);
    expect(aggancio(b({ medici: ['bianchi'], quandoK: 'altro', data: '2026-07-20' }), ctx()).nasce).toEqual(['luglio']);
  });
  it('stesso medico in due percorsi: non si sceglie, si dice perché', () => {
    const x = ctx({ percorsi: [...ctx().percorsi, { id: 'altro', nome: 'Altro', chiuso: false, passi: [ev('altro', '2026-05-01', { medico_id: 'bianchi' })] }] });
    expect(aggancio(b({ medici: ['bianchi'] }), x)).toMatchObject({ parte: 'se', nasce: [], perche: expect.stringContaining('2 percorsi') });
  });
  it('un controllo fissato per un altro giorno non si chiude mai da solo; uno per oggi sì, e uno da prenotare dello stesso medico sì', () => {
    const z = b({ medici: ['bianchi'] });
    expect(aggancio(z, ctx({ agenda: [imp('poi', { data: '2027-02-07', medico_id: 'bianchi' })] })).chiude).toEqual([]);
    expect(aggancio(z, ctx({ agenda: [imp('adesso', { data: OGGI })] })).chiude).toEqual(['adesso']);
    expect(aggancio(z, ctx({ agenda: [imp('entro', { entro: '2027-01-31', medico_id: 'bianchi' })] })).chiude).toEqual(['entro']);
  });
  it('ciò che è stato scelto a mano vince sempre, anche «niente»', () => {
    const x = ctx({ agenda: [imp('adesso', { data: OGGI })], daEvento: 'luglio' });
    expect(aggancio(b({ chiude: [], parte: 'se', nasce: [] }), x)).toMatchObject({ chiude: [], parte: 'se', nasce: [] });
  });
});

describe('un passo in mezzo', () => {
  const z = b({ quandoK: 'altro', data: '2026-06-20' }), x = ctx({ daEvento: 'giugno', agenda: [imp('eco', { origine_id: 'giugno' })] });
  it('si chiede solo di ciò che nasceva dalla stessa fermata e viene dopo', () => {
    expect(passiDopo(z, x, aggancio(z, x)).map((q) => q.id)).toEqual(['luglio', 'eco']);
    expect(passiDopo(b(), x, aggancio(b(), x)).map((q) => q.id)).toEqual(['eco']);
  });
  it('si sposta solo con «questa visita»; «non lo so» e nessuna risposta lasciano tutto com’è', () => {
    expect(valido(corpo(z, x)).poi).toEqual({ eventi: [], impegni: [] });
    expect(valido(corpo({ ...z, poi: { luglio: 'questa', eco: 'nonso' } }, x)).poi).toEqual({ eventi: ['luglio'], impegni: [] });
  });
});

describe('cosa resta da completare', () => {
  const tutti = new Set<PassoK>(['cosa', 'quando', 'chi', 'percorso', 'detto', 'deciso']);
  it('«Basta così» dopo il giorno: resta segnato ciò che non si è visto', () => expect(daCompletare(b(), new Set<PassoK>(['cosa', 'quando']), OGGI, 0)).toEqual(['chi', 'detto', 'deciso']));
  it('un passo visto e lasciato vuoto senza saltarlo non si segna; saltato sì; «non lo so» sì', () => {
    expect(daCompletare(b(), tutti, OGGI, 0)).toEqual([]);
    expect(daCompletare(b({ saltati: ['detto'] }), tutti, OGGI, 0)).toEqual(['detto']);
    expect(daCompletare(b({ saltati: ['detto'] }), tutti, OGGI, 1)).toEqual([]);
    expect(daCompletare(b({ nonSoChi: true, parte: 'nonso' }), tutti, OGGI, 0)).toEqual(['chi', 'percorso']);
  });
  it('una decisione spuntata e non scritta non si perde', () => {
    const v = valido(corpo(b({ deciso: ['medicine', 'esami', 'diagnosi', 'controllo'] })));
    expect(v.evento.da_scrivere).toBe('cure diagnosi');
    expect(v.da_fare.map((q) => [q.impegno.tit, q.impegno.da_completare])).toEqual([['Esame chiesto: Visita cardiologica', ['cosa', 'quando']], ['Controllo: Visita cardiologica', ['quando']]]);
  });
});

describe('ogni cosa chiesta ha un posto dove si salva', () => {
  const voce = (k: string, gruppo: 'esami' | 'visite', x = {}) => ({ k, gruppo, tit: k, tipo: gruppo === 'visite' ? 'visita' as const : 'esame' as const, genere: '' as const, entroK: '3' as const, data: '', ora: '', priorita: '' as const, percorsoNome: '', note: '', decisoDa: '', ...x });
  it('la visita piena: recapiti, medici, esami sulla stessa ricetta, controllo dopo gli esami, percorso nuovo', () => {
    const v = valido(corpo(b({
      ora: '10:30', medici: ['bianchi', 'n:x'], mediciNuovi: [{ k: 'x', nome: 'Dott.ssa Rossi', specialita: 'nefrologa', tel: '02 1' }, { k: 'tolto', nome: 'Tolto', specialita: '', tel: '' }],
      dove: 'San Raffaele', canale: 'privato', indirizzo: 'via 1', telefono: '02 2', codice: 'C1', conChi: 'me', testo: 'tutto bene', domandeNuove: ['Sport?', ' '], referto: 'dopo',
      deciso: ['esami', 'visite', 'controllo'], voci: [voce('holter', 'esami'), voce('sangue', 'esami'), voce('eco', 'esami', { entroK: 'ricetta', priorita: 'B' }), voce('nefro', 'visite', { percorsoNome: 'Reni', decisoDa: 'n:x' })],
      stessaRicetta: 'alcune', perConto: ['eco'], controllo: { ...bozzaVuota().controllo, k: 'esami', appunti: 'diario' },
    })));
    expect(v.evento).toMatchObject({ ora: '10:30', dove: 'San Raffaele', canale: 'privato', indirizzo: 'via 1', telefono: '02 2', codice: 'C1', accompagna: 'Laura', testo: 'tutto bene', medico_id: 'bianchi', altri_medici: ['n:x'] });
    expect(v.medici.map((m) => m.medico.nome)).toEqual(['Dott.ssa Rossi']);
    const di = (k: string) => v.da_fare.find((q) => q.k === k)!.impegno;
    expect(di('holter').ricetta_gruppo).toBe(di('sangue').ricetta_gruppo);
    expect(di('holter').ricetta_gruppo).not.toBe('');
    expect(di('eco')).toMatchObject({ ricetta_gruppo: '', priorita: 'B', entro: '2026-12-26', per_id: 'n:controllo' });
    expect(di('nefro')).toMatchObject({ percorso_nome: 'Reni', deciso_da: 'n:x', entro: '2027-03-16', per_id: null });
    expect(di('controllo')).toMatchObject({ note: 'diario', medico_id: 'bianchi', da_completare: [] });
    expect(di('referto').tit).toContain('Ritirare il referto');
    expect(v.domande).toEqual([expect.objectContaining({ testo: 'Sport?', stato: 'aperta' })]);
  });
  it('una visita di tempo fa: «già fatto» entra fatto e non aspetta il controllo; per una visita di oggi non vale', () => {
    const z = b({ quandoK: 'altro', data: '2023-06-20', deciso: ['esami', 'controllo'], voci: [{ ...voce('holter', 'esami'), entroK: 'fatto' }, { ...voce('eco', 'esami'), entroK: '3' }],
      controllo: { ...bozzaVuota().controllo, k: 'fatto' } });
    const v = valido(corpo(z));
    expect(v.da_fare!.map((x) => [x.k, x.gia_fatto, x.impegno.entro ?? null, x.impegno.per_id ?? null, x.impegno.da_completare ?? []])).toEqual([
      ['holter', true, null, null, []], ['eco', false, '2023-09-20', null, []], ['controllo', true, null, null, []]]);
    expect(valido(corpo(b({ deciso: ['esami'], voci: [{ ...voce('holter', 'esami'), entroK: 'fatto' }] }))).da_fare![0]!.gia_fatto).toBe(false);
  });
  it('una decisione tolta non lascia dietro le sue voci', () => expect(valido(corpo(b({ deciso: ['niente'], voci: [voce('holter', 'esami')], diagnosi: [{ k: 'd', nome: 'x', area: '', certezza: '', decisoDa: '' }] }))).da_fare).toEqual([]));
  it('ogni genere passa dal contratto', () => {
    for (const g of ['visita', 'sentito', 'pronto_soccorso', 'ricovero', 'intervento', 'fisioterapia', 'vaccino', 'certificato', 'altro'] as const)
      expect(valido(corpo(b({ genere: g, tit: g === 'altro' ? 'x' : '', piuGiorni: true, quandoK: 'altro', data: '2026-12-10', fine: '2026-12-14' }))).evento).toMatchObject({ genere: g === 'visita' || g === 'sentito' ? '' : g, data_fine: '2026-12-14', modalita: g === 'sentito' ? 'telefono' : 'presenza' });
  });
  it('le domande scritte sull’impegno chiuso restano tutte: con la risposta, o aperte', () => {
    const x = ctx({ agenda: [imp('adesso', { data: OGGI, domande: 'Eco?\nSport?\nA cosa serve Ramipril?' })], farmaci: [{ id: 'f', nome: 'Ramipril', sospeso: null, condizione_da_chiedere: true } as unknown as Farmaco] });
    const domande = domandeDi(x, ['adesso']);
    expect(domande.map((q) => q.testo)).toEqual(['Eco?', 'Sport?', 'A cosa serve Ramipril?']);
    const v = valido(corpo(b({ risposte: { [domande[0]!.k]: { stato: 'risposta', testo: 'no' }, 'f:f': { stato: 'risposta', testo: 'cond' } } }), x, { domande }));
    expect(v.domande.map((q) => [q.testo, q.stato, q.risposta])).toEqual([['Eco?', 'risposta', 'no'], ['Sport?', 'aperta', '']]);
    expect(v.cure_per).toEqual([{ farmaco_id: 'f', condizione_id: 'cond' }]);
  });
  it('percorso nuovo che nasce da un passo, e percorso diverso da quello del passo', () => {
    const x = ctx({ percorsi: [...ctx().percorsi, { id: 'reni', nome: 'Reni', chiuso: false, passi: [ev('reni', '2026-05-01')] }] });
    expect(valido(corpo(b({ parte: 'nuovo', percorsoNome: 'Nuovo', nasce: ['luglio'] }), x))).toMatchObject({ percorso_nome: 'Nuovo', evento: { origine_id: 'luglio', percorso_suo: true, percorso_id: null } });
    expect(valido(corpo(b({ parte: 'p:reni', nasce: ['luglio'] }), x)).evento).toMatchObject({ origine_id: 'luglio', percorso_id: 'reni', percorso_suo: false });
    expect(valido(corpo(b({ parte: 'p:reni', nasce: ['luglio', 'reni'] }), x)).evento).toMatchObject({ origine_id: 'reni', anche_da: ['luglio'], percorso_id: null });
  });
});

describe('i passi e le linee', () => {
  it('«Le cose decise» compare solo se c’è qualcosa di deciso', () => { expect(passiDi(b())).not.toContain('cose'); expect(passiDi(b({ deciso: ['niente'] }))).not.toContain('cose'); expect(passiDi(b({ deciso: ['esami'] }))).toContain('cose'); });
  it('un passo sta sotto la sua origine, salvo che apra un percorso suo o stia in un altro', () => {
    const per = new Map([giugno, luglio, ottobre, ev('reni', '2026-05-01')].map((e) => [e.id, e]));
    expect(staSotto(luglio, per)).toBe('giugno');
    expect(staSotto(ev('a', OGGI, { origine_id: 'luglio', percorso_suo: true }), per)).toBeNull();
    expect(staSotto(ev('a', OGGI, { origine_id: 'luglio', percorso_id: 'reni' }), per)).toBe('reni');
    expect(staSotto(ev('a', OGGI, { origine_id: 'luglio', percorso_id: 'giugno' }), per)).toBe('luglio');
    expect(staSotto(ev('a', OGGI, { origine_id: 'luglio', percorso_id: 'sparito' }), per)).toBe('luglio');
  });
});

describe('dalla lettura con AI al racconto già compilato (doc 26, tappa 2)', () => {
  it('la bozza nata da un documento letto si salva come una visita valida, con tutti i dettagli nelle note', async () => {
    const { bozzaDaLettura } = await import('../../web/src/clinica/daLettura');
    /* documento inventato */
    const letto = { documento: { tipo: 'visita', data: '2026-12-10', struttura: 'Ambulatorio Inventato', disciplina: 'Cardiologia', medico_firma: 'Luisa Neri' },
      visita: { motivo: 'Controllo', conclusione: 'Quadro stabile.', indicazioni: ['Misurare la pressione a casa'] },
      diagnosi: [{ nome: 'Ipertensione arteriosa', certezza: 'certa', gia_nota: true }],
      medicine: [{ nome: 'Ramipril', dose: '5 mg', schema: '1 cp al mattino', azione: 'inizia' }],
      da_fare: [{ tipo: 'esami_sangue', cosa: 'Esami del sangue', parametri: ['emocromo', 'creatinina', 'TSH'], quando_testo: 'tra 3 mesi', entro: '2027-03-10', preparazione: 'a digiuno' },
        { tipo: 'visita', cosa: 'Visita cardiologica di controllo', quando_testo: 'tra 6 mesi', entro: '2027-06-10' }],
      valori: [] };
    const d = { medici: [], condizioni: [], farmaci: [] } as never;
    const x = bozzaDaLettura(letto as never, d);
    expect(x.voci![0]!.parametri).toEqual(['emocromo', 'creatinina', 'TSH']);
    expect(x.voci![0]!.prep).toBe('a digiuno');
    expect(x.voci!.map((v) => [v.gruppo, v.entroK, v.data])).toEqual([['esami', 'data', '2027-03-10'], ['visite', 'data', '2027-06-10']]);
    expect(x.mediciNuovi![0]!.nome).toBe('Luisa Neri');
    expect(x.deciso).toEqual(expect.arrayContaining(['medicine', 'esami', 'visite', 'diagnosi']));
    const z = { ...b(), ...x };
    const corpo = corpoVisita('chiave-di-prova-0002', z, ctx(), aggancio(z, ctx()), EXTRA, new Set(passiDi(z)), 1);
    expect(NuovaVisita.safeParse(corpo).success).toBe(true);
    expect(NuovaVisita.parse(corpo).da_fare[0]!.impegno.note).toContain('Da misurare: emocromo, creatinina, TSH');
  });
});

describe('dalla lettura con AI al modulo guidato di un esame (doc 26)', () => {
  it('i valori diventano righe come stampate, con la virgola; data e dove compilati', async () => {
    const { righeDaLettura, campiDaLettura, moduloPer } = await import('../../web/src/clinica/daLettura');
    const letto = { documento: { tipo: 'esami', data: '2026-11-15', struttura: 'Laboratorio Inventato' }, diagnosi: [], medicine: [], da_fare: [],
      valori: [{ stampa: 'Emoglobina', valore: 12.7, um: 'g/dL', min: 13.5, max: 17.5 }, { stampa: 'Glucosio urine', testo: 'Negativo' }] };
    expect(moduloPer(letto as never)).toBe('esame');
    expect(righeDaLettura(letto as never)).toEqual([{ nome: 'Emoglobina', valore: '12,7', um: 'g/dL', min: '13,5', max: '17,5' }, { nome: 'Glucosio urine', valore: 'Negativo', um: '', min: '', max: '' }]);
    expect(campiDaLettura(letto as never, { medici: [], condizioni: [], farmaci: [] })).toMatchObject({ tit: 'Esami del sangue', giorno: 'altro', dataF: '2026-11-15', dove: 'Laboratorio Inventato' });
  });
});

describe('dalla lettura con AI di una ricetta alle cose da fare (doc 26)', () => {
  it('ogni prestazione diventa una cosa da fare, con NRE, priorità e la data dalla priorità e dal giorno della ricetta', async () => {
    const { campiDaRicetta, moduloPer, prestazioni, tipoPrestazione } = await import('../../web/src/clinica/daLettura');
    const letto = { documento: { tipo: 'ricetta', data: '2026-12-02' }, diagnosi: [], medicine: [], da_fare: [], valori: [],
      ricetta: { nre: '1200A4012345678', priorita: 'D', quesito: 'controllo steatosi', prestazioni: [{ codice: '88.74.1', descrizione: 'ECOGRAFIA DELL ADDOME SUPERIORE' }, { codice: '89.7', descrizione: 'Visita generale' }] } };
    expect(moduloPer(letto as never)).toBe('da-esame');
    expect(prestazioni(letto as never).map(tipoPrestazione)).toEqual(['imaging', 'visita']);
    expect(campiDaRicetta(letto as never, 0)).toMatchObject({ tit: 'Ecografia dell addome superiore', tipo: 'imaging', nre: '1200A4012345678', priorita: 'D', entroK: 'data', entro: '2027-01-31' });
    expect(campiDaRicetta(letto as never, 1)).toMatchObject({ tipo: 'visita', entro: '2027-01-01' });
    expect(campiDaRicetta(letto as never, 0).note).toContain('Sulla stessa ricetta anche: Visita generale');
  });
});

describe('medicine e diagnosi lette: si propone, non si decide (canvas RL5, RL6)', () => {
  it('ASA si propone come la Cardioaspirin che prende (stesso principio attivo); la diagnosi in scheda è confermata, quella in anamnesi è storia passata', async () => {
    const { bozzaDaLettura } = await import('../../web/src/clinica/daLettura');
    const letto = { documento: { tipo: 'visita', data: '2026-02-09' }, da_fare: [], valori: [],
      medicine: [{ nome: 'ASA', principio: 'acido acetilsalicilico', dose: '100 mg', schema: '1 cp a pranzo', azione: 'continua' }],
      diagnosi: [{ nome: 'Ictus ischemico emisferico sottocorticale', certezza: 'certa' }, { nome: 'Peggioramento cognitivo', gia_nota: true }, { nome: 'Deficit mnestico', certezza: 'certa' }] };
    const d = { medici: [], farmaci: [{ id: 'f1', nome: 'Cardioaspirin', principio: 'Acido acetilsalicilico', sospeso: null }], condizioni: [{ id: 'c1', nome: 'Ictus ischemico' }] };
    const x = bozzaDaLettura(letto as never, d);
    expect(x.medicine![0]!.letta).toMatchObject({ proposta: 'f1', azione: 'continua' });
    expect(x.nominate).toEqual(['c1']);
    expect(x.diagnosi!.map((y) => [y.nome, Boolean(y.storia)])).toEqual([['Peggioramento cognitivo', true], ['Deficit mnestico', false]]);
  });
});
