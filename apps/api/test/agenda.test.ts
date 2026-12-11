import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Allegato, Evento, Impegno, InvitoCreato, Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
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
  const nuovo = async (corpo: Record<string, unknown>) => {
    const r = await c.post(`/api/persone/${persona.id}/agenda`, corpo);
    expect(r.status).toBe(201);
    return Impegno.parse(await r.json());
  };
  return { c, spazio, persona, visita, nuovo };
}
const PDF = new TextEncoder().encode('%PDF-1.7\n%%EOF\n');

describe('agenda: data fissata contro finestra indicativa', () => {
  it('un impegno ha una data fissata oppure una scadenza indicativa, mai entrambe', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, nuovo } = await prepara(anna);
    expect((await c.post(`/api/persone/${persona.id}/agenda`, { tit: 'Controllo', data: '2027-01-10', entro: '2027-03-31' })).status).toBe(400);
    const da = await nuovo({ tit: 'Ecocardiogramma', tipo: 'esame', entro: '2027-03-31', note: 'controllo annuale' });
    expect(da).toMatchObject({ data: null, entro: '2027-03-31', fatto: false });
    // aggiungere la data con una modifica, lasciando la finestra: rifiutato con un messaggio chiaro
    const r = await c.patch(`/api/agenda/${da.id}`, { data: '2027-02-15' });
    expect(r.status).toBe(400);
    expect(((await r.json()) as { errore: string }).errore).toMatch(/fissa/);
  });

  it("«ho preso l'appuntamento»: la data si fissa e la finestra sparisce, il resto resta", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, nuovo } = await prepara(anna);
    const da = await nuovo({ tit: 'Ecocardiogramma', tipo: 'esame', entro: '2027-03-31', note: 'controllo annuale', porta: 'referti precedenti', dove: 'da decidere' });
    const r = await c.post(`/api/agenda/${da.id}/fissa`, { data: '2027-02-15', ora: '09:30', dove: 'Ospedale di prova' });
    expect(r.status).toBe(200);
    // fissare l'appuntamento spunta anche il passaggio «prenotazione», con la data di oggi
    expect(Impegno.parse(await r.json())).toEqual({ ...da, data: '2027-02-15', entro: null, ora: '09:30', dove: 'Ospedale di prova',
      passaggi: da.passaggi.map((p) => (p.chiave === 'prenotazione' ? { ...p, stato: 'fatto', fatto_il: '2026-12-10' } : p)) });
  });

  it("fissare senza indicare luogo e medico li lascia com'erano", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, nuovo } = await prepara(anna);
    const da = await nuovo({ tit: 'Visita', entro: '2027-03-31', dove: 'Ambulatorio di prova', chi: 'Dott. Esempio' });
    const f = Impegno.parse(await (await c.post(`/api/agenda/${da.id}/fissa`, { data: '2027-02-15' })).json());
    expect(f).toMatchObject({ data: '2027-02-15', entro: null, dove: 'Ambulatorio di prova', chi: 'Dott. Esempio' });
  });

  it('motivo e documenti da portare restano separati', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { nuovo } = await prepara(anna);
    const i = await nuovo({ tit: 'Visita neurologica', note: 'rivalutazione dopo la terapia', porta: 'ultima risonanza; elenco medicine' });
    expect(i.note).toBe('rivalutazione dopo la terapia');
    expect(i.porta).toBe('ultima risonanza; elenco medicine');
  });

  it('modifica parziale: cambiare il titolo non cancella motivo, documenti, domande, aree', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, nuovo } = await prepara(anna);
    const i = await nuovo({ tit: 'Visita', note: 'motivo', porta: 'documenti', domande: 'domande al medico', aree: ['cardio'], data: '2027-01-10' });
    const m = Impegno.parse(await (await c.patch(`/api/agenda/${i.id}`, { tit: 'Visita cardiologica' })).json());
    expect(m).toEqual({ ...i, tit: 'Visita cardiologica' });
  });
});

describe('agenda: ordine, stato e collegamenti', () => {
  it('aperti in ordine di scadenza (senza data in fondo), poi i fatti dal piu recente', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, nuovo } = await prepara(anna);
    const senza = await nuovo({ tit: 'Senza data' });
    await nuovo({ tit: 'Marzo', entro: '2027-03-31' });
    await nuovo({ tit: 'Gennaio', data: '2027-01-10' });
    const f1 = await nuovo({ tit: 'Fatto vecchio', data: '2026-06-01' });
    const f2 = await nuovo({ tit: 'Fatto recente', data: '2026-11-01' });
    await c.post(`/api/agenda/${f1.id}/fatto`, {});
    await c.post(`/api/agenda/${f2.id}/fatto`, {});
    const aperti = Impegno.array().parse(await (await c.get(`/api/persone/${persona.id}/agenda`)).json());
    expect(aperti.map((x) => x.tit)).toEqual(['Gennaio', 'Marzo', 'Senza data']);
    const tutti = Impegno.array().parse(await (await c.get(`/api/persone/${persona.id}/agenda?stato=tutti`)).json());
    expect(tutti.map((x) => x.tit)).toEqual(['Gennaio', 'Marzo', 'Senza data', 'Fatto recente', 'Fatto vecchio']);
    expect((await c.get(`/api/persone/${persona.id}/agenda?stato=boh`)).status).toBe(400);
    expect(senza.data).toBeNull();
  });

  it("si chiude con l'evento che l'ha soddisfatto (della stessa persona) e si riapre", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const a = await prepara(anna, 'Famiglia 1');
    const z = await prepara(anna, 'Famiglia 2');
    const i = await a.nuovo({ tit: 'Visita cardiologica', data: '2026-09-03', origine_id: a.visita.id });
    expect((await a.c.post(`/api/agenda/${i.id}/fatto`, { evento_id: z.visita.id })).status).toBe(400);
    const f = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/fatto`, { evento_id: a.visita.id })).json());
    expect(f).toMatchObject({ fatto: true, evento_id: a.visita.id });
    const r = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/riapri`)).json());
    expect(r).toMatchObject({ fatto: false, evento_id: null });
  });

  it("«segna fatto il …» crea l'evento nell'archivio con i dati, le origini e le aree dell'impegno", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const a = await prepara(anna);
    const altra = Evento.parse(await (await a.c.post(`/api/persone/${a.persona.id}/eventi`, { data: '2026-10-01', tipo: 'visita', tit: 'Visita neurologica' })).json());
    const i = await a.nuovo({ tit: 'Ecocardiogramma', tipo: 'esame', data: '2027-01-11', dove: 'Centro Verdi', origine_id: a.visita.id, anche_da: [altra.id], aree: ['cardio'] });
    expect((await a.c.post(`/api/agenda/${i.id}/fatto`, { crea: { data: '2026-12-11' } })).status).toBe(400); // domani: no
    const f = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/fatto`, { crea: { data: '2026-12-09' } })).json());
    expect(f.fatto).toBe(true);
    expect(f.evento_id).toBeTruthy();
    const ev = Evento.array().parse(await (await a.c.get(`/api/persone/${a.persona.id}/eventi`)).json()).find((e) => e.id === f.evento_id)!;
    expect(ev).toMatchObject({ data: '2026-12-09', tipo: 'esame', tit: 'Ecocardiogramma', dove: 'Centro Verdi', origine_id: a.visita.id, anche_da: [altra.id], aree: ['cardio'] });
    expect(f.passaggi.find((p) => p.chiave === 'fatto')).toMatchObject({ stato: 'fatto', fatto_il: '2026-12-09' });
    // gia' fatto: non se ne crea un secondo
    expect((await a.c.post(`/api/agenda/${i.id}/fatto`, { crea: { data: '2026-12-09' } })).status).toBe(400);
  });

  it("cio' che serve per andarci (0020): si salva, si rilegge, una modifica parziale non cancella il resto", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const a = await prepara(anna);
    const campi = { preparazione: 'A digiuno da 8 ore', indirizzo: 'via Roma 12, Torino', telefono: '011 555 1234', codice: '4F7-22-K',
      nre: '0801A412345', nre_scade: '2027-04-08', accompagna: 'Marco, alle 7:45', costo_cent: 3615 };
    const i = await a.nuovo({ tit: 'Ecocardiogramma', tipo: 'esame', data: '2027-01-12', ora: '08:30', ...campi });
    expect(i).toMatchObject(campi);
    const m = Impegno.parse(await (await a.c.patch(`/api/agenda/${i.id}`, { preparazione: 'Nessuna' })).json());
    expect(m).toMatchObject({ ...campi, preparazione: 'Nessuna' });
    const l = Impegno.array().parse(await (await a.c.get(`/api/persone/${a.persona.id}/agenda`)).json()).find((x) => x.id === i.id)!;
    expect(l).toMatchObject({ ...campi, preparazione: 'Nessuna' });
    expect((await a.c.patch(`/api/agenda/${i.id}`, { costo_cent: -1 })).status).toBe(400);
    expect((await a.c.patch(`/api/agenda/${i.id}`, { nre_scade: '08/04/2027' })).status).toBe(400);
    const vuoto = await a.nuovo({ tit: 'Visita' });
    expect(vuoto).toMatchObject({ preparazione: '', indirizzo: '', telefono: '', codice: '', nre: '', nre_scade: null, accompagna: '', costo_cent: null });
  });

  it("un impegno ne prepara un altro, ma senza giri e senza uscire dalla persona", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const a = await prepara(anna, 'Famiglia 1');
    const z = await prepara(anna, 'Famiglia 2');
    const visita = await a.nuovo({ tit: 'Visita cardiologica', entro: '2027-03-31' });
    const esame = await a.nuovo({ tit: 'Ecocardiogramma', tipo: 'esame', entro: '2027-02-28', per_id: visita.id });
    expect(esame.per_id).toBe(visita.id);
    expect((await a.c.patch(`/api/agenda/${visita.id}`, { per_id: esame.id })).status).toBe(400); // giro
    expect((await a.c.patch(`/api/agenda/${visita.id}`, { per_id: visita.id })).status).toBe(400); // se stesso
    const altrui = await z.nuovo({ tit: 'Altro' });
    expect((await a.c.post(`/api/persone/${a.persona.id}/agenda`, { tit: 'X', per_id: altrui.id })).status).toBe(400);
    expect((await a.c.post(`/api/persone/${a.persona.id}/agenda`, { tit: 'X', origine_id: z.visita.id })).status).toBe(400);
    expect((await a.c.post(`/api/persone/${a.persona.id}/agenda`, { tit: 'X', aree: ['inventata'] })).status).toBe(400);
  });

  it("allegati dell'impegno (es. impegnativa): si caricano, si scaricano, spariscono con l'impegno", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, nuovo } = await prepara(anna);
    const i = await nuovo({ tit: 'Risonanza', tipo: 'imaging', entro: '2027-04-30' });
    const r = await c.carica(`/api/agenda/${i.id}/allegati?nome=impegnativa.pdf&etichetta=Impegnativa`, PDF);
    expect(r.status).toBe(201);
    const al = Allegato.parse(await r.json());
    const riga = b.sqlite.prepare('SELECT chiave, scadenza_id, evento_id FROM allegati WHERE id = ?').get(al.id) as { chiave: string; scadenza_id: string; evento_id: string | null };
    expect(riga).toMatchObject({ scadenza_id: i.id, evento_id: null });
    expect(riga.chiave).toMatch(/^persone\/p_[^/]+\/allegati\/al_[^/]+\.pdf$/);
    expect((await c.get(`/api/allegati/${al.id}`)).status).toBe(200);
    expect((await c.carica(`/api/agenda/${i.id}/allegati?nome=x.pdf`, new Uint8Array([0x4d, 0x5a, 1, 2]))).status).toBe(415);
    expect((await c.del(`/api/agenda/${i.id}`)).status).toBe(200);
    expect(b.file.size).toBe(0);
    expect(b.sqlite.prepare('SELECT COUNT(*) AS n FROM allegati').get()).toEqual({ n: 0 });
  });

  it("eliminare un impegno non elimina quello che preparava: perde solo il collegamento", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, nuovo } = await prepara(anna);
    const visita = await nuovo({ tit: 'Visita' });
    const esame = await nuovo({ tit: 'Esame', per_id: visita.id });
    expect((await c.del(`/api/agenda/${visita.id}`)).status).toBe(200);
    const [rimasto] = Impegno.array().parse(await (await c.get(`/api/persone/${persona.id}/agenda`)).json());
    expect(rimasto).toMatchObject({ id: esame.id, per_id: null });
  });

  it('la lettura dell agenda finisce nel registro', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    await c.get(`/api/persone/${persona.id}/agenda`);
    expect(b.sqlite.prepare("SELECT COUNT(*) AS n FROM registro_accessi WHERE azione = 'lettura' AND risorsa = ?").get(`persone/${persona.id}/agenda`)).toEqual({ n: 1 });
  });
});

describe("permessi sull'agenda", () => {
  it('un lettore vede ma non modifica; un estraneo riceve 404', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, spazio, persona, nuovo } = await prepara(anna);
    const i = await nuovo({ tit: 'Visita', entro: '2027-03-31' });
    const { link } = InvitoCreato.parse(await (await c.post(`/api/spazi/${spazio.id}/inviti`, { email: 'medico@esempio.it', ruolo: 'lettore' })).json());
    const medico = await entraConConsensi(b, 'medico@esempio.it');
    const cm = client(b, medico.cookie);
    await cm.post('/api/inviti/accetta', { token: link.split('#')[1] });
    expect((await cm.get(`/api/persone/${persona.id}/agenda`)).status).toBe(200);
    for (const r of [
      await cm.post(`/api/persone/${persona.id}/agenda`, { tit: 'X' }), await cm.patch(`/api/agenda/${i.id}`, { tit: 'X' }),
      await cm.post(`/api/agenda/${i.id}/fissa`, { data: '2027-01-01' }), await cm.post(`/api/agenda/${i.id}/fatto`, {}),
      await cm.post(`/api/agenda/${i.id}/riapri`), await cm.del(`/api/agenda/${i.id}`), await cm.carica(`/api/agenda/${i.id}/allegati?nome=a.pdf`, PDF),
    ]) expect(r.status).toBe(403);
    const estraneo = await entraConConsensi(b, 'estraneo@esempio.it');
    const ce = client(b, estraneo.cookie);
    for (const r of [
      await ce.get(`/api/persone/${persona.id}/agenda`), await ce.patch(`/api/agenda/${i.id}`, { tit: 'X' }),
      await ce.post(`/api/agenda/${i.id}/fissa`, { data: '2027-01-01' }), await ce.del(`/api/agenda/${i.id}`), await ce.carica(`/api/agenda/${i.id}/allegati?nome=a.pdf`, PDF),
    ]) expect(r.status).toBe(404);
  });
});
