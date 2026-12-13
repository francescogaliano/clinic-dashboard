import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dose, Evento, Farmaco, InvitoCreato, Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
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
  const visita = Evento.parse(await (await c.post(`/api/persone/${persona.id}/eventi`, { data: '2026-09-03', tipo: 'visita', tit: 'Visita cardiologica' })).json());
  return { c, spazio, persona, visita };
}
/* medicina d'esempio, inventata */
const MEDICINA = { nome: 'Farmaco A', principio: 'principio di prova', perche: 'pressione', dose: '1 compressa', freq: '1 volta al giorno', orari: ['08:00'], unita: 'compresse', aree: ['cardio'] };

describe('medicine', () => {
  it('si crea una terapia collegata alla visita che l\'ha prescritta e la si rilegge', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, visita } = await prepara(anna);
    const r = await c.post(`/api/persone/${persona.id}/farmaci`, { ...MEDICINA, origine_id: visita.id, dal: '2026-09-03', scorta_quantita: 28, scorta_data: '2026-12-01' });
    expect(r.status).toBe(201);
    const f = Farmaco.parse(await r.json());
    expect(f).toMatchObject({ nome: 'Farmaco A', orari: ['08:00'], aree: ['cardio'], origine_id: visita.id, scorta_quantita: 28, sospeso: null, fasi: [] });
    expect(Farmaco.array().parse(await (await c.get(`/api/persone/${persona.id}/farmaci`)).json())).toEqual([f]);
  });

  it('modifica parziale: cambiare la dose non tocca nient\'altro', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const f = Farmaco.parse(await (await c.post(`/api/persone/${persona.id}/farmaci`, { ...MEDICINA, nota: 'dopo colazione' })).json());
    const m = Farmaco.parse(await (await c.patch(`/api/farmaci/${f.id}`, { dose: '2 compresse' })).json());
    expect(m).toEqual({ ...f, dose: '2 compresse' });
    const o = Farmaco.parse(await (await c.patch(`/api/farmaci/${f.id}`, { orari: ['08:00', '20:00'] })).json());
    expect(o).toEqual({ ...m, orari: ['08:00', '20:00'] });
  });

  it('orari e date non validi sono rifiutati', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    for (const extra of [{ orari: ['8'] }, { orari: ['25:00'] }, { orari: ['08:00', '08:00'] }, { dal: '3/9/2026' }, { scorta_quantita: -1 }, { nome: '' }]) {
      expect((await c.post(`/api/persone/${persona.id}/farmaci`, { ...MEDICINA, ...extra })).status).toBe(400);
    }
  });

  it("la visita di prescrizione e le aree devono essere della stessa persona", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const a = await prepara(anna, 'Famiglia 1');
    const z = await prepara(anna, 'Famiglia 2');
    expect((await a.c.post(`/api/persone/${a.persona.id}/farmaci`, { ...MEDICINA, origine_id: z.visita.id })).status).toBe(400);
    expect((await a.c.post(`/api/persone/${a.persona.id}/farmaci`, { ...MEDICINA, aree: ['inventata'] })).status).toBe(400);
  });

  it('sospensione definitiva e ripresa; le sospese finiscono in fondo all\'elenco', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const f1 = Farmaco.parse(await (await c.post(`/api/persone/${persona.id}/farmaci`, { ...MEDICINA, nome: 'Alfa' })).json());
    await c.post(`/api/persone/${persona.id}/farmaci`, { ...MEDICINA, nome: 'Beta' });
    const s = Farmaco.parse(await (await c.post(`/api/farmaci/${f1.id}/sospendi`, { data: '2026-12-01', motivo: 'indicazione del medico' })).json());
    expect(s.sospeso).toEqual({ data: '2026-12-01', motivo: 'indicazione del medico' });
    expect(Farmaco.array().parse(await (await c.get(`/api/persone/${persona.id}/farmaci`)).json()).map((x) => x.nome)).toEqual(['Beta', 'Alfa']);
    expect(Farmaco.parse(await (await c.post(`/api/farmaci/${f1.id}/riprendi`)).json()).sospeso).toBeNull();
  });
});

describe('fasi di dosaggio', () => {
  it('le fasi si aggiungono in qualsiasi ordine e si leggono in ordine di data', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, visita } = await prepara(anna);
    const f = Farmaco.parse(await (await c.post(`/api/persone/${persona.id}/farmaci`, MEDICINA)).json());
    await c.post(`/api/farmaci/${f.id}/fasi`, { dal: '2026-11-01', dose: '2 compresse', origine_id: visita.id });
    const r = Farmaco.parse(await (await c.post(`/api/farmaci/${f.id}/fasi`, { dal: '2026-10-01', dose: '1/2 compressa' })).json());
    expect(r.fasi.map((x) => [x.dal, x.dose])).toEqual([['2026-10-01', '1/2 compressa'], ['2026-11-01', '2 compresse']]);
    expect(r.fasi[1]!.origine_id).toBe(visita.id);
  });

  it("due fasi con la stessa data non possono esistere (l'errore della vecchia app)", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const f = Farmaco.parse(await (await c.post(`/api/persone/${persona.id}/farmaci`, MEDICINA)).json());
    expect((await c.post(`/api/farmaci/${f.id}/fasi`, { dal: '2026-11-01', dose: 'A' })).status).toBe(201);
    expect((await c.post(`/api/farmaci/${f.id}/fasi`, { dal: '2026-11-01', dose: 'B' })).status).toBe(409);
    const altra = Farmaco.parse(await (await c.post(`/api/farmaci/${f.id}/fasi`, { dal: '2026-12-01', dose: 'C' })).json());
    const id = altra.fasi.find((x) => x.dose === 'C')!.id;
    expect((await c.patch(`/api/fasi/${id}`, { dal: '2026-11-01' })).status).toBe(409);
    const dopo = Farmaco.array().parse(await (await c.get(`/api/persone/${persona.id}/farmaci`)).json())[0]!;
    expect(dopo.fasi.map((x) => x.dose)).toEqual(['A', 'C']); // niente sovrascritto in silenzio
  });

  it('pausa temporanea come fase; modifica parziale; eliminazione', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const f = Farmaco.parse(await (await c.post(`/api/persone/${persona.id}/farmaci`, MEDICINA)).json());
    const r = Farmaco.parse(await (await c.post(`/api/farmaci/${f.id}/fasi`, { dal: '2026-11-10', sospesa: true, causa: 'esame programmato' })).json());
    const fase = r.fasi[0]!;
    expect(fase).toMatchObject({ sospesa: true, causa: 'esame programmato' });
    const m = Farmaco.parse(await (await c.patch(`/api/fasi/${fase.id}`, { nota: 'come da indicazione' })).json());
    expect(m.fasi[0]).toEqual({ ...fase, nota: 'come da indicazione' });
    expect((await c.del(`/api/fasi/${fase.id}`)).status).toBe(200);
  });
});

describe('dosi prese', () => {
  it('dopo mezzanotte (ora di Roma) la dose di oggi compare già', async () => {
    vi.setSystemTime(new Date('2026-12-12T23:30:00Z')); // a Roma sono le 00:30 del 13
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const f = Farmaco.parse(await (await c.post(`/api/persone/${persona.id}/farmaci`, MEDICINA)).json());
    expect((await c.post(`/api/farmaci/${f.id}/dosi`, { giorno: '2026-12-13', slot: '08:00' })).status).toBe(201);
    const lista = Dose.array().parse(await (await c.get(`/api/persone/${persona.id}/dosi`)).json());
    expect(lista.map((x) => x.giorno)).toEqual(['2026-12-13']);
  });

  it('si registra una dose, non due volte la stessa, e si annulla', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const f = Farmaco.parse(await (await c.post(`/api/persone/${persona.id}/farmaci`, MEDICINA)).json());
    const r = await c.post(`/api/farmaci/${f.id}/dosi`, { giorno: '2026-12-10', slot: '08:00' });
    expect(r.status).toBe(201);
    expect(Dose.parse(await r.json())).toMatchObject({ giorno: '2026-12-10', slot: '08:00', chi: anna.io.id });
    expect((await c.post(`/api/farmaci/${f.id}/dosi`, { giorno: '2026-12-10', slot: '08:00' })).status).toBe(409);
    await c.post(`/api/farmaci/${f.id}/dosi`, { giorno: '2026-12-10', slot: 'bisogno1765357200000' });
    const lista = Dose.array().parse(await (await c.get(`/api/persone/${persona.id}/dosi`)).json());
    expect(lista.map((d) => d.slot)).toEqual(['08:00', 'bisogno1765357200000']);
    expect((await c.del(`/api/farmaci/${f.id}/dosi/2026-12-10/${encodeURIComponent('08:00')}`)).status).toBe(200);
    expect(Dose.array().parse(await (await c.get(`/api/persone/${persona.id}/dosi`)).json())).toHaveLength(1);
  });

  it('niente dosi nel futuro e slot inventati', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const f = Farmaco.parse(await (await c.post(`/api/persone/${persona.id}/farmaci`, MEDICINA)).json());
    expect((await c.post(`/api/farmaci/${f.id}/dosi`, { giorno: '2026-12-25', slot: '08:00' })).status).toBe(400);
    expect((await c.post(`/api/farmaci/${f.id}/dosi`, { giorno: '2026-12-10', slot: 'mattina' })).status).toBe(400);
  });

  it("eliminare la medicina elimina fasi e dosi", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const f = Farmaco.parse(await (await c.post(`/api/persone/${persona.id}/farmaci`, MEDICINA)).json());
    await c.post(`/api/farmaci/${f.id}/fasi`, { dal: '2026-11-01', dose: 'A' });
    await c.post(`/api/farmaci/${f.id}/dosi`, { giorno: '2026-12-10', slot: '08:00' });
    expect((await c.del(`/api/farmaci/${f.id}`)).status).toBe(200);
    expect(b.sqlite.prepare('SELECT (SELECT COUNT(*) FROM farmaci_fasi) f, (SELECT COUNT(*) FROM dosi_prese) d, (SELECT COUNT(*) FROM farmaci_aree) a').get()).toEqual({ f: 0, d: 0, a: 0 });
  });

  it('le letture di terapie e dosi finiscono nel registro', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    await c.get(`/api/persone/${persona.id}/farmaci`);
    await c.get(`/api/persone/${persona.id}/dosi`);
    const v = b.sqlite.prepare("SELECT risorsa FROM registro_accessi WHERE azione = 'lettura' ORDER BY quando, risorsa").all().map((r) => (r as { risorsa: string }).risorsa);
    expect(v).toEqual(expect.arrayContaining([`persone/${persona.id}/farmaci`, `persone/${persona.id}/dosi`]));
  });
});

describe('permessi sulle medicine', () => {
  it('un lettore vede terapie e dosi ma non registra ne modifica; un estraneo riceve 404', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, spazio, persona } = await prepara(anna);
    const f = Farmaco.parse(await (await c.post(`/api/persone/${persona.id}/farmaci`, MEDICINA)).json());
    const conFase = Farmaco.parse(await (await c.post(`/api/farmaci/${f.id}/fasi`, { dal: '2026-11-01', dose: 'A' })).json());
    const faseId = conFase.fasi[0]!.id;
    const { link } = InvitoCreato.parse(await (await c.post(`/api/spazi/${spazio.id}/inviti`, { email: 'medico@esempio.it', ruolo: 'lettore' })).json());
    const medico = await entraConConsensi(b, 'medico@esempio.it');
    const cm = client(b, medico.cookie);
    await cm.post('/api/inviti/accetta', { token: link.split('#')[1] });
    expect((await cm.get(`/api/persone/${persona.id}/farmaci`)).status).toBe(200);
    expect((await cm.get(`/api/persone/${persona.id}/dosi`)).status).toBe(200);
    for (const r of [
      await cm.post(`/api/persone/${persona.id}/farmaci`, MEDICINA), await cm.patch(`/api/farmaci/${f.id}`, { dose: 'x' }),
      await cm.post(`/api/farmaci/${f.id}/dosi`, { giorno: '2026-12-10', slot: '08:00' }), await cm.post(`/api/farmaci/${f.id}/fasi`, { dal: '2026-12-01' }),
      await cm.patch(`/api/fasi/${faseId}`, { dose: 'x' }), await cm.del(`/api/fasi/${faseId}`), await cm.post(`/api/farmaci/${f.id}/sospendi`, { data: '2026-12-01' }),
      await cm.del(`/api/farmaci/${f.id}`),
    ]) expect(r.status).toBe(403);
    const estraneo = await entraConConsensi(b, 'estraneo@esempio.it');
    const ce = client(b, estraneo.cookie);
    for (const r of [
      await ce.get(`/api/persone/${persona.id}/farmaci`), await ce.get(`/api/persone/${persona.id}/dosi`), await ce.patch(`/api/farmaci/${f.id}`, { dose: 'x' }),
      await ce.post(`/api/farmaci/${f.id}/dosi`, { giorno: '2026-12-10', slot: '08:00' }), await ce.patch(`/api/fasi/${faseId}`, { dose: 'x' }), await ce.del(`/api/farmaci/${f.id}`),
    ]) expect(r.status).toBe(404);
  });
});

describe('medicine: come si prende (0027) e programma a scalare', () => {
  it('ogni forma salva i suoi dati e li rilegge; senza i dati che servono il database rifiuta', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const nuova = async (x: Record<string, unknown>) => c.post(`/api/persone/${persona.id}/farmaci`, { ...MEDICINA, ...x });
    const giorni = Farmaco.parse(await (await nuova({ modo: 'giorni', giorni: ['lun', 'mer', 'ven'] })).json());
    expect(giorni).toMatchObject({ modo: 'giorni', giorni: ['lun', 'mer', 'ven'] });
    expect(Farmaco.parse(await (await nuova({ modo: 'mese', giorno_mese: 1 })).json())).toMatchObject({ modo: 'mese', giorno_mese: 1 });
    expect(Farmaco.parse(await (await nuova({ modo: 'ogni', ogni: 3, dal: '2026-12-01' })).json())).toMatchObject({ modo: 'ogni', ogni: 3 });
    expect(Farmaco.parse(await (await nuova({ modo: 'ciclo', ciclo_si: 21, ciclo_no: 7, dal: '2026-12-01' })).json())).toMatchObject({ ciclo_si: 21, ciclo_no: 7 });
    const dopo = Farmaco.parse(await (await nuova({ nome: 'Folina', modo: 'dopo', dopo_id: giorni.id })).json());
    expect(dopo.dopo_id).toBe(giorni.id);
    expect(Farmaco.parse(await (await nuova({ modo: 'una_volta', dal: '2026-12-11', fine: '2026-12-11' })).json())).toMatchObject({ modo: 'una_volta' });
    const bis = Farmaco.parse(await (await nuova({ nome: 'Voltafast', orari: [], modo: 'bisogno', bisogno_se: 'se ha dolore', bisogno_max: 2, bisogno_per: 'giorno', bisogno_ore: 8 })).json());
    expect(bis).toMatchObject({ bisogno_se: 'se ha dolore', bisogno_max: 2, bisogno_per: 'giorno', bisogno_ore: 8 });
    // senza i dati che servono: 400 dal database, con un messaggio comprensibile
    for (const x of [{ modo: 'giorni' }, { modo: 'mese' }, { modo: 'ogni' }, { modo: 'ciclo', ciclo_si: 5 }, { modo: 'una_volta' }, { modo: 'bisogno', bisogno_max: 2 }]) {
      const r = await nuova(x);
      expect(r.status).toBe(400);
      expect(((await r.json()) as { errore: string }).errore).toMatch(/come si prende/);
    }
    expect((await nuova({ giorni: ['lunedi'] })).status).toBe(400);
    // modifica parziale: cambiare i giorni non tocca la dose
    const g2 = Farmaco.parse(await (await c.patch(`/api/farmaci/${giorni.id}`, { giorni: ['mar'] })).json());
    expect(g2).toMatchObject({ giorni: ['mar'], dose: '1 compressa', modo: 'giorni' });
    expect((await c.patch(`/api/farmaci/${giorni.id}`, { dopo_id: giorni.id })).status).toBe(400);
  });

  it('«il giorno dopo»: l\'altra medicina deve essere della stessa persona', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const a = await prepara(anna);
    const z = await prepara(anna, 'Famiglia 2');
    const fz = Farmaco.parse(await (await z.c.post(`/api/persone/${z.persona.id}/farmaci`, MEDICINA)).json());
    expect((await a.c.post(`/api/persone/${a.persona.id}/farmaci`, { ...MEDICINA, modo: 'dopo', dopo_id: fz.id })).status).toBe(400);
  });

  it('programma a scalare: gli scalini tutti insieme, in ordine, e la fine; doppioni rifiutati senza salvare metà', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const f = Farmaco.parse(await (await c.post(`/api/persone/${persona.id}/farmaci`, { ...MEDICINA, dal: '2026-12-01' })).json());
    const passi = [{ dal: '2026-12-14', dose: '1 compressa' }, { dal: '2026-12-21', dose: '½ compressa' }, { dal: '2026-12-28', dose: '¼ compressa' }];
    expect((await c.post(`/api/farmaci/${f.id}/programma`, { passi: [...passi].reverse() })).status).toBe(400);
    expect((await c.post(`/api/farmaci/${f.id}/programma`, { passi, fine: '2026-12-20' })).status).toBe(400);
    const r = await c.post(`/api/farmaci/${f.id}/programma`, { passi, fine: '2027-01-04' });
    expect(r.status).toBe(201);
    const g = Farmaco.parse(await r.json());
    expect(g.fasi.map((x) => [x.dal, x.dose])).toEqual(passi.map((x) => [x.dal, x.dose]));
    expect(g.fine).toBe('2027-01-04');
    // un passo nello stesso giorno di uno che c'è: niente salvato, nemmeno gli altri passi
    const conflitto = await c.post(`/api/farmaci/${f.id}/programma`, { passi: [{ dal: '2026-12-15', dose: 'nuovo' }, { dal: '2026-12-21', dose: 'già c\'è' }] });
    expect(conflitto.status).toBe(409);
    const h = Farmaco.parse(await (await c.get(`/api/persone/${persona.id}/farmaci`)).json().then((l) => (l as unknown[])[0]));
    expect(h.fasi.some((x) => x.dal === '2026-12-15')).toBe(false);
  });
});
