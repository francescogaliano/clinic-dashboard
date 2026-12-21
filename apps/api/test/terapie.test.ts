/* Terapie a cicli (0060, doc 40): lo schema fa il calendario, la seduta fatta entra nell'archivio, un rinvio non decide niente
   da solo e una medicina «da decidere» sta ferma. Dati inventati. */
import { aggiungiGiorni as piu, calendario, giornoDelCiclo, type Farmaco, type Impegno, type Terapia } from '@quadro/shared';
import { comeSiPrende, previsteIl } from '../../web/src/clinica/scorte';
import { beforeEach, describe, expect, it } from 'vitest';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco, c: ReturnType<typeof client>, p: string, visita: string, nausea: string;
const oggi = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());
const leggi = async <T,>(r: Response | Promise<Response>, st = 200): Promise<T> => { const x = await r; const t = await x.text(); expect(x.status, t).toBe(st); return JSON.parse(t) as T; };
const agenda = () => leggi<Impegno[]>(c.get(`/api/persone/${p}/agenda?stato=tutti`));
const farmaco = async () => (await leggi<Farmaco[]>(c.get(`/api/persone/${p}/farmaci`))).find((f) => f.id === nausea)!;
const crea = (x: object = {}) => leggi<Terapia>(c.post(`/api/persone/${p}/terapie`, { nome: 'chemioterapia', genere: 'chemio', farmaci: 'come nella lettera', ritmo: 'ogni', ogni: 21, cicli: 6, dal: piu(oggi, -39), gia_fatte: 2,
  origine_id: visita, accompagna: 'Anna', prima: [{ tit: 'Esami del sangue', tipo: 'esame', giorni: 3 }], medicine: [{ farmaco_id: nausea, dopo: 1, per: 3 }], ...x }), 201);
const prossima = (t: Terapia) => t.lista.find((s) => s.stato === 'in_agenda')!;
const giorno = (id: string, x: object, st = 200) => leggi<Terapia>(c.post(`/api/sedute/${id}/giorno`, x), st);

beforeEach(async () => {
  b = nuovoBanco();
  c = client(b, (await entraConConsensi(b, 'anna@esempio.it')).cookie);
  await c.post('/api/famiglia-di-prova', {});
  p = (b.sqlite.prepare("SELECT id FROM persone WHERE nome = 'Ada'").get() as { id: string }).id;
  visita = (await leggi<{ id: string }>(c.post(`/api/persone/${p}/eventi`, { tipo: 'visita', tit: 'Visita dall’oncologo', data: piu(oggi, -50) }), 201)).id;
  nausea = (await leggi<{ id: string }>(c.post(`/api/persone/${p}/farmaci`, { nome: 'Per la nausea', orari: ['08:00'], dal: piu(oggi, -50) }), 201)).id;
});

describe('il calendario', () => {
  it('un giorno ogni N, più giorni per ciclo, i feriali, di volta in volta', () => {
    const base = { ogni: 21, giorni: [1, 8], cicli: 2 };
    expect(calendario({ ...base, ritmo: 'ogni' }, '2027-01-04').map((x) => x.data)).toEqual(['2027-01-04', '2027-01-25']);
    expect(calendario({ ...base, ritmo: 'giorni' }, '2027-01-04').map((x) => [x.ciclo, x.giorno, x.data])).toEqual([[1, 1, '2027-01-04'], [1, 8, '2027-01-11'], [2, 1, '2027-01-25'], [2, 8, '2027-02-01']]);
    expect(calendario({ ...base, ritmo: 'feriali', cicli: 3 }, '2027-01-08').map((x) => x.data)).toEqual(['2027-01-08', '2027-01-11', '2027-01-12']);
    expect(calendario({ ...base, ritmo: 'volta', cicli: 3 }, '2027-01-04').map((x) => x.data)).toEqual(['2027-01-04', null, null]);
    /* il cambio dell'ora non sposta il giorno */
    expect(calendario({ ...base, ritmo: 'ogni' }, '2027-03-20')[1]!.data).toBe('2027-04-10');
  });
});

describe('una terapia', () => {
  it('nasce con le sedute già fatte in archivio, la prossima in agenda con gli esami prima, le altre previste', async () => {
    const t = await crea();
    expect(t.lista.map((s) => s.stato)).toEqual(['fatta', 'fatta', 'in_agenda', 'prevista', 'prevista', 'prevista']);
    expect(t.lista.map((s) => s.data)).toEqual([-39, -18, 3, 24, 45, 66].map((n) => piu(oggi, n)));
    const a = await agenda(), s = a.find((x) => x.id === prossima(t).scadenza_id)!, es = a.find((x) => x.per_id === s.id)!;
    expect(s).toMatchObject({ tit: 'Chemioterapia, ciclo 3', data: piu(oggi, 3), origine_id: visita, accompagna: 'Anna' });
    expect(es).toMatchObject({ tit: 'Esami del sangue', tipo: 'esame', entro: oggi });
    /* la medicina si prende solo nei giorni legati a sedute fatte o in agenda, mai alle previsioni */
    expect((await farmaco()).terapia).toMatchObject({ fermo: false, finestre: [[-38, -36], [-17, -15], [4, 6]].map((x) => x.map((n) => piu(oggi, n))) });
  });

  it('con «Tutte» ogni seduta entra in agenda, con i suoi esami', async () => {
    const t = await crea({ sedute: 'tutte' });
    expect(t.lista.filter((s) => s.stato === 'in_agenda')).toHaveLength(4);
    expect((await agenda()).filter((x) => x.tit === 'Esami del sangue')).toHaveLength(4);
  });

  it('fatta: diventa un passo dell’archivio nato dalla visita, e la successiva si può mettere in agenda', async () => {
    let t = await crea({ dal: piu(oggi, -42) });
    const s = prossima(t);
    await leggi(c.post(`/api/agenda/${s.scadenza_id}/fatto`, {}));
    t = (await leggi<Terapia[]>(c.get(`/api/persone/${p}/terapie`)))[0]!;
    expect(t.lista[2]).toMatchObject({ stato: 'fatta', data: oggi });
    expect(b.sqlite.prepare('SELECT tipo, tit, origine_id FROM eventi WHERE id = ?').get(t.lista[2]!.evento_id!)).toEqual({ tipo: 'terapia', tit: 'Chemioterapia, ciclo 3', origine_id: visita });
    /* lo stesso giorno della previsione non chiede niente dei cicli dopo; un altro giorno sì */
    expect((await c.post(`/api/sedute/${t.lista[3]!.id}/giorno`, { data: piu(oggi, 22) })).status).toBe(400);
    t = await giorno(t.lista[3]!.id, { data: piu(oggi, 21) });
    expect(t.lista[3]!.stato).toBe('in_agenda');
    /* «non è stato fatto»: la seduta torna in agenda */
    await leggi(c.post(`/api/eventi/${t.lista[2]!.evento_id}/da-fare`, {}));
    t = (await leggi<Terapia[]>(c.get(`/api/persone/${p}/terapie`)))[0]!;
    expect(t.lista[2]!.stato).toBe('in_agenda');
  });

  it('un’altra persona: né visita né medicina, e nessuno senza accesso', async () => {
    const altra = (b.sqlite.prepare("SELECT id FROM persone WHERE id <> ? LIMIT 1").get(p) as { id: string }).id;
    const suo = (await leggi<{ id: string }>(c.post(`/api/persone/${altra}/farmaci`, { nome: 'Sua' }), 201)).id;
    expect((await c.post(`/api/persone/${p}/terapie`, { nome: 'x', genere: 'chemio', ritmo: 'volta', medicine: [{ farmaco_id: suo, dopo: 1, per: 1 }] })).status).toBe(400);
    const t = await crea();
    const estraneo = client(b, (await entraConConsensi(b, 'altro@esempio.it')).cookie);
    expect((await estraneo.post(`/api/sedute/${prossima(t).id}/giorno`, { data: null })).status).toBe(404);
    expect((await estraneo.get(`/api/persone/${p}/terapie`)).status).toBe(404);
  });
});

describe('il rinvio', () => {
  it('il giorno non si cambia dall’agenda: si passa sempre dal rinvio', async () => {
    const id = prossima(await crea()).scadenza_id;
    expect((await c.post(`/api/agenda/${id}/sfissa`, {})).status).toBe(409);
    expect((await c.post(`/api/agenda/${id}/fissa`, { data: piu(oggi, 9) })).status).toBe(409);
    expect((await c.patch(`/api/agenda/${id}`, { data: piu(oggi, 9) })).status).toBe(409);
    expect((await c.patch(`/api/agenda/${id}`, { ora: '10:00' })).status).toBe(200);
  });

  it('niente si decide da solo: senza dire dei cicli dopo non si salva, e tutto comincia «da decidere» con la medicina ferma', async () => {
    let t = await crea();
    const s = prossima(t), esame = (await agenda()).find((x) => x.per_id === s.scadenza_id)!;
    expect((await c.post(`/api/sedute/${s.id}/giorno`, { data: piu(oggi, 10) })).status).toBe(400);
    t = await giorno(s.id, { data: piu(oggi, 10), successivi: 'contano' });
    expect(t.lista.slice(2).map((x) => x.data)).toEqual([10, 31, 52, 73].map((n) => piu(oggi, n)));
    expect(t.lista[2]!.scelte.map((x) => [x.cosa, x.esito]).sort()).toEqual([['accompagna', 'da_decidere'], ['impegno', 'da_decidere'], ['medicina', 'da_decidere']]);
    expect((await agenda()).find((x) => x.id === esame.id)!.entro).toBe(oggi);
    const f = await farmaco();
    expect(f.terapia!.fermo).toBe(true);
    expect(f.terapia!.finestre).toHaveLength(2);
    /* i promemoria: ci sono nei giorni delle sedute fatte, non dopo il rinvio finché non si decide */
    expect(previsteIl(f, piu(oggi, -17))).toEqual(['08:00']);
    expect(previsteIl(f, piu(oggi, -10))).toEqual([]);
    expect([4, 5, 6, 11, 12].flatMap((n) => previsteIl(f, piu(oggi, n)))).toEqual([]);
    expect(comeSiPrende(f)).toMatch(/^dal giorno dopo ogni seduta, per 3 giorni .*promemoria fermi/);
    /* si decide dopo, una cosa per volta */
    const di = (cosa: string) => t.lista[2]!.scelte.find((x) => x.cosa === cosa)!;
    t = await leggi<Terapia>(c.put(`/api/scelte-terapia/${di('medicina').id}`, { esito: 'distanza' }));
    expect((await farmaco()).terapia).toMatchObject({ fermo: false });
    expect((await farmaco()).terapia!.finestre.at(-1)).toEqual([piu(oggi, 11), piu(oggi, 13)]);
    t = await leggi<Terapia>(c.put(`/api/scelte-terapia/${di('impegno').id}`, { esito: 'distanza' }));
    expect((await agenda()).find((x) => x.id === esame.id)!.entro).toBe(piu(oggi, 7));
    t = await leggi<Terapia>(c.put(`/api/scelte-terapia/${di('impegno').id}`, { esito: 'non_serve' }));
    expect((await agenda()).find((x) => x.id === esame.id)!.non_si_fa).toBeTruthy();
    /* e si può ripensare: l'esame torna com'era */
    t = await leggi<Terapia>(c.put(`/api/scelte-terapia/${di('impegno').id}`, { esito: 'resta' }));
    expect((await agenda()).find((x) => x.id === esame.id)).toMatchObject({ non_si_fa: null, entro: oggi });
    await leggi(c.put(`/api/scelte-terapia/${di('accompagna').id}`, { esito: 'non_serve' }));
    expect((await agenda()).find((x) => x.id === s.scadenza_id)!.accompagna).toBe('');
  });

  it('«non lo so ancora»: la seduta e i cicli dopo restano senza giorno; quando il giorno arriva, ciò che era deciso resta', async () => {
    let t = await crea();
    const s = prossima(t);
    expect((await c.post(`/api/sedute/${s.id}/giorno`, { data: null, successivi: 'contano' })).status).toBe(400);
    t = await giorno(s.id, { data: null, successivi: 'non_so', scelte: [{ cosa: 'medicina', id: nausea, esito: 'non_serve' }] });
    expect(t.lista.slice(2).map((x) => x.data)).toEqual([null, null, null, null]);
    expect((await farmaco()).terapia!.fermo).toBe(false);
    /* senza un giorno la stessa distanza non si conta */
    expect((await c.put(`/api/scelte-terapia/${t.lista[2]!.scelte.find((x) => x.cosa === 'impegno')!.id}`, { esito: 'distanza' })).status).toBe(400);
    t = await giorno(s.id, { data: piu(oggi, 14), successivi: 'contano' });
    expect(t.lista.slice(2).map((x) => x.data)).toEqual([14, 35, 56, 77].map((n) => piu(oggi, n)));
    expect(t.lista[2]!.scelte.find((x) => x.cosa === 'medicina')!.esito).toBe('non_serve');
  });

  it('con «restano» i cicli dopo non si muovono, ma non possono restare prima di quello rinviato', async () => {
    let t = await crea();
    expect((await c.post(`/api/sedute/${prossima(t).id}/giorno`, { data: piu(oggi, 30), successivi: 'restano' })).status).toBe(400);
    t = await giorno(prossima(t).id, { data: piu(oggi, 10), successivi: 'restano' });
    expect(t.lista.slice(2).map((x) => x.data)).toEqual([10, 24, 45, 66].map((n) => piu(oggi, n)));
  });

  it('con tutte le sedute in agenda si spostano anche gli esami dei cicli dopo; un esame già fatto vale ancora o si rifà', async () => {
    let t = await crea({ sedute: 'tutte' });
    const s = prossima(t), l = await agenda(), es = l.find((x) => x.per_id === s.scadenza_id)!, es4 = l.find((x) => x.per_id === t.lista[3]!.scadenza_id)!;
    await leggi(c.post(`/api/agenda/${es.id}/fatto`, {}));
    expect((await c.post(`/api/sedute/${s.id}/giorno`, { data: piu(oggi, 10), successivi: 'contano', scelte: [{ cosa: 'impegno', id: es.id, esito: 'resta' }] })).status).toBe(400);
    t = await giorno(s.id, { data: piu(oggi, 10), successivi: 'contano', scelte: [{ cosa: 'impegno', id: es.id, esito: 'rifare', dal: piu(oggi, 8) }] });
    const dopo = await agenda();
    expect(dopo.find((x) => x.id === t.lista[3]!.scadenza_id)!.data).toBe(piu(oggi, 31));
    expect(dopo.find((x) => x.id === es4.id)!.entro).toBe(piu(oggi, 28));
    expect(dopo.filter((x) => x.per_id === s.scadenza_id && !x.fatto)).toMatchObject([{ tit: 'Esami del sangue', entro: piu(oggi, 8) }]);
  });

  it('un appuntamento già preso spostato «alla stessa distanza» torna da prenotare', async () => {
    let t = await crea({ dal: piu(oggi, -32) });
    const s = prossima(t), es = (await agenda()).find((x) => x.per_id === s.scadenza_id)!;
    await leggi(c.post(`/api/agenda/${es.id}/fissa`, { data: piu(oggi, 7), ora: '08:00' }));
    t = await giorno(s.id, { data: piu(oggi, 17), successivi: 'contano', scelte: [{ cosa: 'impegno', id: es.id, esito: 'distanza' }] });
    expect((await agenda()).find((x) => x.id === es.id)).toMatchObject({ data: null, entro: piu(oggi, 14), ora: '' });
  });
});

describe('cambiare, finire, togliere', () => {
  it('meno cicli o un ritmo diverso rifanno solo le previsioni', async () => {
    let t = await crea();
    expect((await c.patch(`/api/terapie/${t.id}`, { cicli: 2 })).status).toBe(400);
    t = await leggi<Terapia>(c.patch(`/api/terapie/${t.id}`, { cicli: 5, ogni: 28 }));
    expect(t.lista.map((s) => s.data)).toEqual([-39, -18, 3, 31, 59].map((n) => piu(oggi, n)));
  });

  it('senza sapere quanti cicli sono, il prossimo nasce quando tocca a lui', async () => {
    let t = await crea({ cicli: null, dal: piu(oggi, -42) });
    expect(t.lista).toHaveLength(3);
    expect((await c.post(`/api/terapie/${t.id}/altro-ciclo`, { data: piu(oggi, 21) })).status).toBe(400);
    await leggi(c.post(`/api/agenda/${prossima(t).scadenza_id}/fatto`, {}));
    t = await leggi<Terapia>(c.post(`/api/terapie/${t.id}/altro-ciclo`, { data: piu(oggi, 21) }), 201);
    expect(t.lista[3]).toMatchObject({ ciclo: 4, stato: 'in_agenda', data: piu(oggi, 21) });
  });

  it('finita: le sedute in agenda non si faranno; ripresa, tornano', async () => {
    let t = await crea();
    t = await leggi<Terapia>(c.post(`/api/terapie/${t.id}/finita`, { il: oggi, nota: 'deciso con l’oncologo' }));
    expect(t.lista[2]!.stato).toBe('saltata');
    t = await leggi<Terapia>(c.post(`/api/terapie/${t.id}/riprende`, {}));
    expect(t.lista[2]!.stato).toBe('in_agenda');
  });

  it('tolta va nel cestino con le sedute in agenda e torna intera; quelle fatte restano in archivio', async () => {
    const t = await crea({ sedute: 'tutte' });
    await giorno(prossima(t).id, { data: piu(oggi, 10), successivi: 'contano' });
    const prima = (await leggi<Terapia[]>(c.get(`/api/persone/${p}/terapie`)))[0];
    const r = await leggi<{ cestino: string }>(c.del(`/api/terapie/${t.id}`));
    expect((await agenda()).filter((x) => x.tipo === 'terapia' && /^Chemio/.test(x.tit))).toHaveLength(0);
    expect((b.sqlite.prepare("SELECT count(*) AS n FROM eventi WHERE tit LIKE 'Chemioterapia, ciclo%'").get() as { n: number }).n).toBe(2);
    await leggi(c.post(`/api/cestino/${r.cestino}/rimetti`, {}));
    expect((await leggi<Terapia[]>(c.get(`/api/persone/${p}/terapie`)))[0]).toEqual(prima);
  });

  it('il giorno del ciclo si conta dall’ultima seduta fatta', async () => {
    const t = await crea();
    expect(giornoDelCiclo(t, piu(oggi, -39))).toEqual({ ciclo: 1, giorno: 1 });
    expect(giornoDelCiclo(t, piu(oggi, -13))).toEqual({ ciclo: 2, giorno: 6 });
    expect(giornoDelCiclo(t, piu(oggi, -40))).toBeNull();
  });
});
