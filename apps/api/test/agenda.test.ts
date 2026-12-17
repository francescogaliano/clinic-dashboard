import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Allegato, Evento, Impegno, InvitoCreato, Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, dopoGiorni, entraConConsensi, nuovoBanco, type Banco, type Utente } from './aiuti';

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
    // fissare l'appuntamento spunta anche «prenotazione» (e la ricetta e il ticket che la precedono), con la data di oggi
    expect(Impegno.parse(await r.json())).toEqual({ ...da, data: '2027-02-15', entro: null, ora: '09:30', dove: 'Ospedale di prova',
      passaggi: da.passaggi.map((p) => (['prenotazione', 'impegnativa', 'ticket'].includes(p.chiave) && p.stato === 'da_fare' ? { ...p, stato: 'fatto', fatto_il: '2026-12-10' } : p)) });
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
    // chiuso con un evento: «riapri» non lo lascerebbe orfano (si usa «non e' stato fatto» sull'evento)
    expect((await a.c.post(`/api/agenda/${i.id}/riapri`)).status).toBe(409);
    // un promemoria chiuso senza evento si riapre
    const p = await a.nuovo({ tit: 'Rinnovare il certificato', tipo: 'certificato' });
    await a.c.post(`/api/agenda/${p.id}/fatto`, {});
    const r = Impegno.parse(await (await a.c.post(`/api/agenda/${p.id}/riapri`)).json());
    expect(r).toMatchObject({ fatto: false, evento_id: null });
  });

  it("«non e' stato fatto»: l'evento torna impegno (riaperto o creato) e sparisce; se ha qualcosa di suo non si tocca", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const a = await prepara(anna);
    const P = `/api/persone/${a.persona.id}`;
    const eventi = async () => Evento.array().parse(await (await a.c.get(`${P}/eventi`)).json());
    // 1. chiuso per sbaglio con «segna fatto il …»: l'impegno si riapre, con i passaggi di nuovo da fare
    const i = await a.nuovo({ tit: 'Controllo', tipo: 'visita', data: '2026-12-09', origine_id: a.visita.id });
    const f = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/fatto`, { crea: { data: '2026-12-09' } })).json());
    const r = Impegno.parse(await (await a.c.post(`/api/eventi/${f.evento_id}/da-fare`)).json());
    expect(r).toMatchObject({ id: i.id, fatto: false, evento_id: null, data: '2026-12-09' });
    expect(r.passaggi.filter((p) => ['fatto', 'referto'].includes(p.chiave)).every((p) => p.stato === 'da_fare')).toBe(true);
    expect((await eventi()).some((e) => e.id === f.evento_id)).toBe(false);
    // 2. un evento senza impegno, con la data ancora da venire: diventa un impegno prenotato quel giorno, con origini e aree
    const fut = Evento.parse(await (await a.c.post(`${P}/eventi`, { data: '2026-12-10', tipo: 'visita', tit: 'Controllo cardiologico', dove: 'Centro Verdi', origine_id: a.visita.id, aree: ['cardio'] })).json());
    b.sqlite.prepare("UPDATE eventi SET data = '2027-01-29' WHERE id = ?").run(fut.id); // com'era prima del controllo sulle date
    const n = Impegno.parse(await (await a.c.post(`/api/eventi/${fut.id}/da-fare`)).json());
    expect(n).toMatchObject({ tit: 'Controllo cardiologico', tipo: 'visita', data: '2027-01-29', dove: 'Centro Verdi', origine_id: a.visita.id, aree: ['cardio'], fatto: false });
    expect((await eventi()).some((e) => e.id === fut.id)).toBe(false);
    // 3. con qualcosa di suo (qui il testo, o un passo nato da lui): 409 e resta tutto com'era
    const pieno = Evento.parse(await (await a.c.post(`${P}/eventi`, { data: '2026-12-01', tipo: 'visita', tit: 'Con referto', testo: 'Tutto stabile' })).json());
    const r3 = await a.c.post(`/api/eventi/${pieno.id}/da-fare`);
    expect(r3.status).toBe(409);
    expect(((await r3.json()) as { errore: string }).errore).toMatch(/testo/);
    expect((await a.c.post(`/api/eventi/${a.visita.id}/da-fare`)).status).toBe(409); // da lei e' nato l'impegno del punto 1
    expect((await eventi()).map((e) => e.id)).toEqual(expect.arrayContaining([pieno.id, a.visita.id]));
    // 4. un'altra persona: no
    const z = await prepara(await entraConConsensi(b, 'zeno@esempio.it'), 'Famiglia Z');
    expect((await z.c.post(`/api/eventi/${pieno.id}/da-fare`)).status).toBe(404);
  });

  it("niente «fatto» a meta': senza evento se ne crea uno, un evento puo' chiudere anche un doppione, eliminarlo riapre tutti, la spunta «fatto» non si tocca a mano", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const a = await prepara(anna);
    const P = `/api/persone/${a.persona.id}`;
    const eventi = async () => Evento.array().parse(await (await a.c.get(`${P}/eventi`)).json());
    // «✓ fatto» senza dire altro: la visita finisce comunque nell'archivio, al giorno fissato
    const i = await a.nuovo({ tit: 'Controllo', tipo: 'visita', data: '2026-12-05' });
    const f = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/fatto`, {})).json());
    expect(f.evento_id).toBeTruthy();
    expect((await eventi()).find((e) => e.id === f.evento_id)).toMatchObject({ data: '2026-12-05', tit: 'Controllo' });
    // un promemoria (non una visita) si chiude e basta
    const r = await a.nuovo({ tit: 'Rinnovare il certificato', tipo: 'certificato' });
    expect(Impegno.parse(await (await a.c.post(`/api/agenda/${r.id}/fatto`, {})).json()).evento_id).toBeNull();
    // lo stesso evento chiude anche un secondo impegno (un doppione, o due cose fatte in una volta)
    const j = await a.nuovo({ tit: 'Controllo bis', tipo: 'visita' });
    expect((await a.c.post(`/api/agenda/${j.id}/fatto`, { evento_id: f.evento_id })).status).toBe(200);
    // la spunta «fatto» del passaggio non si cambia a mano
    const pf = f.passaggi.find((p) => p.chiave === 'fatto');
    if (pf) expect((await a.c.patch(`/api/passaggi/${pf.id}`, { stato: 'da_fare' })).status).toBe(400);
    // eliminare l'evento riapre l'impegno che chiudeva
    expect((await a.c.del(`/api/eventi/${f.evento_id}`)).status).toBe(200);
    const ri = Impegno.array().parse(await (await a.c.get(`${P}/agenda?stato=tutti`)).json()).find((x) => x.id === i.id)!;
    expect(ri).toMatchObject({ fatto: false, evento_id: null });
    expect(Impegno.array().parse(await (await a.c.get(`${P}/agenda?stato=tutti`)).json()).find((x) => x.id === j.id)).toMatchObject({ fatto: false, evento_id: null });
    expect(ri.passaggi.filter((p) => p.chiave === 'fatto').every((p) => p.stato === 'da_fare')).toBe(true);
  });

  it("prenotare salva insieme giorno, posto, indirizzo, telefono e codice (una scrittura sola)", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const a = await prepara(anna);
    const i = await a.nuovo({ tit: 'Ecocardiogramma', tipo: 'esame', dove: 'Vecchio posto' });
    const s = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/fissa`, { data: '2027-01-15', ora: '08:30', dove: 'Centro Verdi',
      indirizzo: 'corso Francia 20, Torino', telefono: '011 000 2222', codice: 'PR-77' })).json());
    expect(s).toMatchObject({ data: '2027-01-15', ora: '08:30', dove: 'Centro Verdi', indirizzo: 'corso Francia 20, Torino', telefono: '011 000 2222', codice: 'PR-77' });
    // senza dirli, restano com'erano
    const t = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/fissa`, { data: '2027-01-16' })).json());
    expect(t).toMatchObject({ data: '2027-01-16', dove: 'Centro Verdi', indirizzo: 'corso Francia 20, Torino', codice: 'PR-77' });
  });

  it("«l'appuntamento e' saltato»: la data si toglie e la prenotazione torna da fare", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const a = await prepara(anna);
    const i = await a.nuovo({ tit: 'Ecocardiogramma', tipo: 'esame', entro: '2027-03-31' });
    await a.c.post(`/api/agenda/${i.id}/fissa`, { data: '2027-01-15', ora: '08:30' });
    const s = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/sfissa`)).json());
    expect(s).toMatchObject({ data: null, ora: '' });
    expect(s.passaggi.find((p) => p.chiave === 'prenotazione')).toMatchObject({ stato: 'da_fare', fatto_il: null });
  });

  it("dopo mezzanotte in Italia «oggi» e' gia' il giorno nuovo (anche se in UTC e' ancora ieri)", async () => {
    vi.setSystemTime(new Date('2026-12-10T23:30:00Z')); // 00:30 dell'11 a Roma
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const a = await prepara(anna);
    const i = await a.nuovo({ tit: 'Prelievo', tipo: 'esame' });
    expect((await a.c.post(`/api/agenda/${i.id}/fatto`, { crea: { data: '2026-12-11' } })).status).toBe(200);
    expect((await a.c.post(`/api/persone/${a.persona.id}/eventi`, { data: '2026-12-12', tipo: 'nota', tit: 'domani' })).status).toBe(400);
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
    await dopoGiorni(b, 31);   // il cestino tiene i file 30 giorni
    expect(b.file.size).toBe(0);
    expect(b.sqlite.prepare('SELECT COUNT(*) AS n FROM allegati').get()).toEqual({ n: 0 });
  });

  it('lo stesso esame serve a due visite (0046): la seconda non lo toglie alla prima, e niente giri', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const a = await prepara(anna, 'Famiglia 1'), z = await prepara(anna, 'Famiglia 2');
    const nefro = await a.nuovo({ tit: 'Controllo nefrologo' }), urine = await a.nuovo({ tit: 'Urine', tipo: 'esame', per_id: nefro.id }), eco = await a.nuovo({ tit: 'Eco', tipo: 'imaging' });
    const diab = await a.nuovo({ tit: 'Diabetologo', aspetta: [urine.id, eco.id] });
    const rileggi = async (id: string) => Impegno.array().parse(await (await a.c.get(`/api/persone/${a.persona.id}/agenda?stato=tutti`)).json()).find((x) => x.id === id)!;
    expect(await rileggi(urine.id)).toMatchObject({ per_id: nefro.id, anche_per: [diab.id] });
    expect(await rileggi(eco.id)).toMatchObject({ per_id: diab.id, anche_per: [] });
    // giri: il diabetologo aspetta le urine, quindi non può venire prima di loro, per nessuna strada
    for (const m of [{ per_id: urine.id }, { anche_per: [urine.id] }, { anche_per: [diab.id] }]) expect((await a.c.patch(`/api/agenda/${diab.id}`, m)).status).toBe(400);
    expect((await a.c.post(`/api/persone/${a.persona.id}/agenda`, { tit: 'X', per_id: urine.id, aspetta: [diab.id] })).status).toBe(400);
    // di un'altra persona, o già fatto: no
    const altrui = await z.nuovo({ tit: 'Altrui' });
    for (const m of [{ aspetta: [altrui.id] }, { anche_per: [altrui.id] }]) expect((await a.c.post(`/api/persone/${a.persona.id}/agenda`, { tit: 'X', ...m })).status).toBe(400);
    // si cambia e si toglie
    expect(Impegno.parse(await (await a.c.patch(`/api/agenda/${urine.id}`, { per_id: diab.id, anche_per: [] })).json())).toMatchObject({ per_id: diab.id, anche_per: [] });
    expect(Impegno.parse(await (await a.c.patch(`/api/agenda/${urine.id}`, { anche_per: [nefro.id] })).json())).toMatchObject({ per_id: diab.id, anche_per: [nefro.id] });
    // tolta la visita, l'esame resta per l'altra
    expect((await a.c.del(`/api/agenda/${nefro.id}`)).status).toBe(200);
    expect(await rileggi(urine.id)).toMatchObject({ per_id: diab.id, anche_per: [] });
  });

  it('segnata fatta senza raccontarla, la visita nasce anche dagli esami già fatti che la preparavano', async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const ctrl = await a.nuovo({ tit: 'Controllo', tipo: 'visita', origine_id: a.visita.id });
    const e1 = await a.nuovo({ tit: 'Urine', tipo: 'esame', origine_id: a.visita.id, per_id: ctrl.id }), e2 = await a.nuovo({ tit: 'Eco', tipo: 'imaging', origine_id: a.visita.id, per_id: ctrl.id });
    await a.nuovo({ tit: 'Mai fatto', tipo: 'esame', origine_id: a.visita.id, per_id: ctrl.id });
    const fatti: string[] = [];
    for (const [x, data] of [[e1, '2026-10-01'], [e2, '2026-10-05'], [ctrl, '2026-12-01']] as const) fatti.push(Impegno.parse(await (await a.c.post(`/api/agenda/${x.id}/fatto`, { crea: { data } })).json()).evento_id!);
    const ev = Evento.array().parse(await (await a.c.get(`/api/persone/${a.persona.id}/eventi`)).json()).find((e) => e.id === fatti[2])!;
    expect(ev.origine_id).toBe(a.visita.id);
    expect([...ev.anche_da].sort()).toEqual([fatti[0], fatti[1]].sort());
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

/* =================================================================== le combinazioni trovate dall'analisi */
describe('fatto e da fare: niente stati a meta\' (analisi dei flussi, 11/12)', () => {
  const ev = async (c: ReturnType<typeof client>, p: string, corpo: Record<string, unknown>) => Evento.parse(await (await c.post(`/api/persone/${p}/eventi`, corpo)).json());
  const agenda = async (c: ReturnType<typeof client>, p: string) => Impegno.array().parse(await (await c.get(`/api/persone/${p}/agenda?stato=tutti`)).json());

  it('unire due eventi che chiudono ciascuno un impegno: chi resta li chiude tutti e due; unire non crea giri e non perde esito, collegamenti, nome', async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const P = a.persona.id;
    const i1 = await a.nuovo({ tit: 'Esame A', tipo: 'esame', data: '2026-12-01' }), i2 = await a.nuovo({ tit: 'Esame B', tipo: 'esame', data: '2026-12-02' });
    const f1 = Impegno.parse(await (await a.c.post(`/api/agenda/${i1.id}/fatto`, {})).json()), f2 = Impegno.parse(await (await a.c.post(`/api/agenda/${i2.id}/fatto`, {})).json());
    expect((await a.c.post(`/api/eventi/${f1.evento_id}/fondi`, { da: f2.evento_id })).status).toBe(200);
    const dopo = Impegno.array().parse(await (await a.c.get(`/api/persone/${P}/agenda?stato=tutti`)).json());
    expect(dopo.filter((x) => x.id === i1.id || x.id === i2.id).map((x) => [x.fatto, x.evento_id])).toEqual([[true, f1.evento_id], [true, f1.evento_id]]);
    // rimettere da fare l'evento unito riapre tutti e due
    expect((await a.c.post(`/api/eventi/${f1.evento_id}/da-fare`)).status).toBe(200);
    const riaperti = Impegno.array().parse(await (await a.c.get(`/api/persone/${P}/agenda?stato=tutti`)).json()).filter((x) => x.id === i1.id || x.id === i2.id);
    expect(riaperti.map((x) => x.fatto)).toEqual([false, false]);
    // giro: E1 -> X -> D, poi E1 assorbe D: E1 non deve nascere da X
    const e1 = await ev(a.c, P, { data: '2026-10-01', tipo: 'visita', tit: 'E1' });
    const x = await ev(a.c, P, { data: '2026-10-05', tipo: 'esame', tit: 'X', origine_id: e1.id });
    const dd = await ev(a.c, P, { data: '2026-10-09', tipo: 'visita', tit: 'D', origine_id: x.id });
    await a.c.put(`/api/persone/${P}/esiti/${x.id}`, { stato: 'non_arriva' });
    await a.c.put(`/api/persone/${P}/percorsi/${dd.id}`, { nome: 'Percorso D' });
    const u = Evento.parse(await (await a.c.post(`/api/eventi/${e1.id}/fondi`, { da: dd.id })).json());
    expect(u.origine_id).toBeNull();
    const tutti = Evento.array().parse(await (await a.c.get(`/api/persone/${P}/eventi`)).json());
    expect(tutti.find((y) => y.id === x.id)!.origine_id).toBe(e1.id);
    // l'esito di chi resta non si tocca; quello di chi sparisce si sposta (qui era su x, che resta)
    expect(b.sqlite.prepare('SELECT stato FROM esiti_evento WHERE evento_id = ?').get(x.id)).toEqual({ stato: 'non_arriva' });
  });

  it("«non e' stato fatto» non cancella in silenzio l'esito segnato; fatto due volte no; date dell'origine e dell'evento collegato", async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const P = a.persona.id;
    const i = await a.nuovo({ tit: 'Ecografia', tipo: 'imaging', data: '2026-12-05', origine_id: a.visita.id });
    const f = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/fatto`, {})).json());
    await a.c.put(`/api/persone/${P}/esiti/${f.evento_id}`, { stato: 'ricevuto' });
    const r = await a.c.post(`/api/eventi/${f.evento_id}/da-fare`);
    expect(r.status).toBe(409);
    expect(((await r.json()) as { errore: string }).errore).toMatch(/esito/);
    // gia' fatto: un secondo «fatto» con un altro evento e' rifiutato (niente orfani)
    const altro = await ev(a.c, P, { data: '2026-12-06', tipo: 'imaging', tit: 'Altra ecografia' });
    expect((await a.c.post(`/api/agenda/${i.id}/fatto`, { evento_id: altro.id })).status).toBe(400);
    // «segna fatto il …» prima della visita che l'ha prescritto: no
    const h = await a.nuovo({ tit: 'Holter', tipo: 'esame', origine_id: a.visita.id });
    expect((await a.c.post(`/api/agenda/${h.id}/fatto`, { crea: { data: '2026-01-15' } })).status).toBe(400);
    // chiuso con un evento: il passo «fatto» prende il giorno dell'evento, non quello fissato
    const k = await a.nuovo({ tit: 'Esame K', tipo: 'esame', data: '2026-12-20', canale: 'pubblico' });
    const ek = await ev(a.c, P, { data: '2026-12-08', tipo: 'esame', tit: 'Esame K' });
    const fk = Impegno.parse(await (await a.c.post(`/api/agenda/${k.id}/fatto`, { evento_id: ek.id })).json());
    expect(fk.passaggi.find((p) => p.chiave === 'fatto')?.fatto_il).toBe('2026-12-08');
    // una visita non si chiude con una nota
    const v = await a.nuovo({ tit: 'Controllo', tipo: 'visita' });
    const nota = await ev(a.c, P, { data: '2026-12-08', tipo: 'nota', tit: 'Una nota' });
    expect((await a.c.post(`/api/agenda/${v.id}/fatto`, { evento_id: nota.id })).status).toBe(400);
  });

  it('su un impegno fatto non si cambiano giorno e tipo; la data cambiata dal modulo tiene coerente la prenotazione', async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const i = await a.nuovo({ tit: 'Controllo', tipo: 'visita', data: '2026-12-05' });
    await a.c.post(`/api/agenda/${i.id}/fatto`, {});
    expect((await a.c.post(`/api/agenda/${i.id}/fissa`, { data: '2027-03-01' })).status).toBe(400);
    expect((await a.c.patch(`/api/agenda/${i.id}`, { data: '2027-03-01' })).status).toBe(400);
    expect((await a.c.patch(`/api/agenda/${i.id}`, { tipo: 'esame' })).status).toBe(400);
    expect((await a.c.patch(`/api/agenda/${i.id}`, { note: 'si puo\' ancora scrivere' })).status).toBe(200);
    // fissare nel passato: no
    const j = await a.nuovo({ tit: 'Ecocardiogramma', tipo: 'esame', canale: 'pubblico' });
    expect((await a.c.post(`/api/agenda/${j.id}/fissa`, { data: '2020-01-01' })).status).toBe(400);
    // data messa dal modulo: prenotazione spuntata; tolta: di nuovo da fare
    let s = Impegno.parse(await (await a.c.patch(`/api/agenda/${j.id}`, { data: '2027-01-15' })).json());
    expect(s.passaggi.find((p) => p.chiave === 'prenotazione')?.stato).toBe('fatto');
    s = Impegno.parse(await (await a.c.patch(`/api/agenda/${j.id}`, { data: null })).json());
    expect(s.passaggi.find((p) => p.chiave === 'prenotazione')?.stato).toBe('da_fare');
  });

  it("segnato fatto senza passare da «prenotato»: ricetta e prenotazione si chiudono, mai dopo il giorno in cui e' stato fatto; «sentire il medico» diventa una visita a distanza", async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const P = a.persona.id;
    const i = await a.nuovo({ tit: 'Biopsia', tipo: 'esame', canale: 'pubblico' });
    const f = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/fatto`, { crea: { data: '2026-12-05' } })).json());
    for (const k of ['impegnativa', 'prenotazione']) expect(f.passaggi.find((p) => p.chiave === k)).toMatchObject({ stato: 'fatto', fatto_il: '2026-12-05' });
    const sm = await a.nuovo({ tit: 'Sentire il medico', tipo: 'sentire' });
    const fs = Impegno.parse(await (await a.c.post(`/api/agenda/${sm.id}/fatto`, {})).json());
    const evs = Evento.array().parse(await (await a.c.get(`/api/persone/${P}/eventi`)).json());
    expect(evs.find((e) => e.id === fs.evento_id)).toMatchObject({ tipo: 'visita', modalita: 'telefono', tit: 'Sentire il medico' });
  });

  it('le date degli eventi non rovesciano il percorso; un passaggio non e\' fatto nel futuro; l\'esito chiude il referto', async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const P = a.persona.id;
    const figlio = await ev(a.c, P, { data: '2026-10-01', tipo: 'esame', tit: 'Figlio', origine_id: a.visita.id });
    expect((await a.c.patch(`/api/eventi/${figlio.id}`, { data: '2026-08-01' })).status).toBe(400);   // prima dell'origine
    expect((await a.c.patch(`/api/eventi/${a.visita.id}`, { data: '2026-11-01' })).status).toBe(400); // dopo il figlio
    expect((await a.c.patch(`/api/eventi/${figlio.id}`, { data: '2026-10-02' })).status).toBe(200);
    const i = await a.nuovo({ tit: 'Esame', tipo: 'esame', data: '2026-12-05', canale: 'pubblico' });
    const pr = i.passaggi.find((p) => p.chiave === 'prenotazione');
    expect(pr).toBeTruthy();
    expect((await a.c.patch(`/api/passaggi/${pr!.id}`, { fatto_il: '2027-06-01' })).status).toBe(400);
    const f = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/fatto`, {})).json());
    await a.c.put(`/api/persone/${P}/esiti/${f.evento_id}`, { stato: 'non_arriva' });
    const dopo = (await agenda(a.c, P)).find((x) => x.id === i.id)!;
    const ref = dopo.passaggi.find((p) => p.chiave === 'referto');
    expect(ref?.stato).toBe('saltato');
  });
});

describe('secondo giro dell\'analisi (11/12)', () => {
  const ev = async (c: ReturnType<typeof client>, p: string, corpo: Record<string, unknown>) => Evento.parse(await (await c.post(`/api/persone/${p}/eventi`, corpo)).json());

  it('fatto con un evento prima della prescrizione: no; unire non mette un figlio prima dell\'origine; «sentire» non si chiude con un esame', async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const P = a.persona.id;
    const i = await a.nuovo({ tit: 'Holter', tipo: 'esame', origine_id: a.visita.id });
    const vecchio = await ev(a.c, P, { data: '2026-01-10', tipo: 'esame', tit: 'Holter vecchio' });
    expect((await a.c.post(`/api/agenda/${i.id}/fatto`, { evento_id: vecchio.id })).status).toBe(400);
    const tardo = await ev(a.c, P, { data: '2026-11-20', tipo: 'visita', tit: 'Tardo' });
    const presto = await ev(a.c, P, { data: '2026-11-01', tipo: 'visita', tit: 'Presto' });
    await ev(a.c, P, { data: '2026-11-05', tipo: 'esame', tit: 'Figlio di presto', origine_id: presto.id });
    expect((await a.c.post(`/api/eventi/${tardo.id}/fondi`, { da: presto.id })).status).toBe(409);
    const s = await a.nuovo({ tit: 'Sentire il medico', tipo: 'sentire' });
    const esame = await ev(a.c, P, { data: '2026-12-08', tipo: 'esame', tit: 'Un esame' });
    expect((await a.c.post(`/api/agenda/${s.id}/fatto`, { evento_id: esame.id })).status).toBe(400);
  });

  it('correggere il giorno della visita fatta aggiorna impegno e passi; il modulo non fissa nel passato; scollega rimette da fare senza toccare la visita', async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const P = a.persona.id;
    const i = await a.nuovo({ tit: 'Controllo', tipo: 'visita', data: '2026-12-05', canale: 'pubblico' });
    const f = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/fatto`, {})).json());
    expect((await a.c.patch(`/api/eventi/${f.evento_id}`, { data: '2026-12-03' })).status).toBe(200);
    const dopo = Impegno.array().parse(await (await a.c.get(`/api/persone/${P}/agenda?stato=tutti`)).json()).find((x) => x.id === i.id)!;
    // il giorno del fatto segue la visita; il giorno prenotato resta (se si torna indietro, è ancora lì)
    expect(dopo.fatto_il).toBe('2026-12-03');
    expect(dopo.data).toBe('2026-12-05');
    expect(dopo.passaggi.find((p) => p.chiave === 'fatto')?.fatto_il).toBe('2026-12-03');
    // prenotato quando l'ha scritto: la prenotazione resta com'era (fatta, giorno non noto)
    expect(dopo.passaggi.find((p) => p.chiave === 'prenotazione')).toMatchObject({ stato: 'fatto', fatto_il: null });
    const j = await a.nuovo({ tit: 'Eco', tipo: 'esame' });
    expect((await a.c.patch(`/api/agenda/${j.id}`, { data: '2020-01-01' })).status).toBe(400);
    // scollega
    await a.c.patch(`/api/eventi/${f.evento_id}`, { testo: 'Tutto bene' });
    const sc = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/scollega`)).json());
    expect(sc).toMatchObject({ fatto: false, evento_id: null });
    expect(Evento.parse(await (await a.c.get(`/api/eventi/${f.evento_id}`)).json()).testo).toBe('Tutto bene');
    expect((await a.c.post(`/api/agenda/${i.id}/scollega`)).status).toBe(400);
  });

  it('prenotazione «da fare» con un giorno fissato: no; diventare visita crea i passi; un esame che diventa visita perde l\'esito; data e origine tolta insieme', async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const P = a.persona.id;
    const i = await a.nuovo({ tit: 'Eco', tipo: 'esame', data: '2027-01-15', canale: 'pubblico' });
    const pr = i.passaggi.find((p) => p.chiave === 'prenotazione')!;
    expect((await a.c.patch(`/api/passaggi/${pr.id}`, { stato: 'da_fare' })).status).toBe(400);
    const x = await a.nuovo({ tit: 'Da capire', tipo: 'altro' });
    expect(x.passaggi).toEqual([]);
    const y = Impegno.parse(await (await a.c.patch(`/api/agenda/${x.id}`, { tipo: 'visita' })).json());
    expect(y.passaggi.length).toBeGreaterThan(0);
    const es = await ev(a.c, P, { data: '2026-12-01', tipo: 'esame', tit: 'Esame' });
    await a.c.put(`/api/persone/${P}/esiti/${es.id}`, { stato: 'non_arriva' });
    await a.c.patch(`/api/eventi/${es.id}`, { tipo: 'visita' });
    expect(b.sqlite.prepare('SELECT COUNT(*) AS n FROM esiti_evento WHERE evento_id = ?').get(es.id)).toEqual({ n: 0 });
    const figlio = await ev(a.c, P, { data: '2026-10-01', tipo: 'esame', tit: 'Figlio', origine_id: a.visita.id });
    expect((await a.c.patch(`/api/eventi/${figlio.id}`, { data: '2026-08-01', origine_id: null })).status).toBe(200);
  });
});

describe('terzo giro dell\'analisi (11/12)', () => {
  const ev = async (c: ReturnType<typeof client>, p: string, corpo: Record<string, unknown>) => Evento.parse(await (await c.post(`/api/persone/${p}/eventi`, corpo)).json());

  it('un promemoria fatto non diventa un episodio; cambiare tipo toglie i passi che non servono; l\'evento che chiude un impegno non cambia genere; la data non va prima della prescrizione', async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const P = a.persona.id;
    const cert = await a.nuovo({ tit: 'Chiedere il certificato', tipo: 'certificato' });
    const f = Impegno.parse(await (await a.c.post(`/api/agenda/${cert.id}/fatto`, { crea: { data: '2026-12-09' } })).json());
    expect(f).toMatchObject({ fatto: true, evento_id: null });
    expect(Evento.array().parse(await (await a.c.get(`/api/persone/${P}/eventi`)).json()).some((e) => e.tit === 'Chiedere il certificato')).toBe(false);
    // visita -> sentire: via ricetta, prenotazione, referto
    const v = await a.nuovo({ tit: 'Controllo', tipo: 'visita', canale: 'pubblico' });
    expect(v.passaggi.some((p) => p.chiave === 'impegnativa')).toBe(true);
    const sv = Impegno.parse(await (await a.c.patch(`/api/agenda/${v.id}`, { tipo: 'sentire' })).json());
    expect(sv.passaggi.filter((p) => p.stato === 'da_fare')).toEqual([]);
    // un esame fatto non diventa una visita
    const es = await a.nuovo({ tit: 'Prelievo', tipo: 'esame', origine_id: a.visita.id });
    const fe = Impegno.parse(await (await a.c.post(`/api/agenda/${es.id}/fatto`, { crea: { data: '2026-11-10' } })).json());
    expect((await a.c.patch(`/api/eventi/${fe.evento_id}`, { tipo: 'visita' })).status).toBe(400);
    // e non si sposta prima della visita che l'ha prescritto (03/09)
    expect((await a.c.patch(`/api/eventi/${fe.evento_id}`, { data: '2026-01-10' })).status).toBe(400);
    expect((await a.c.patch(`/api/eventi/${fe.evento_id}`, { data: '2026-11-11' })).status).toBe(200);
  });
});

describe('collaudo, terzo giro (11/12): tornare da fare rimette le cose come erano', () => {
  const stato = (i: { passaggi: { chiave: string; stato: string }[] }, k: string) => i.passaggi.find((p) => p.chiave === k)?.stato;

  it('una visita mai prenotata, segnata fatta e poi scollegata, torna da prenotare e senza giorno', async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const i = await a.nuovo({ tit: 'Dermatologo', tipo: 'visita', canale: 'pubblico' });
    expect(i.data).toBeNull();
    expect(stato(i, 'prenotazione')).toBe('da_fare');
    const f = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/fatto`, { crea: { data: '2026-12-05' } })).json());
    expect(stato(f, 'prenotazione')).toBe('fatto');
    expect(stato(f, 'impegnativa')).toBe('fatto');
    // correggere il giorno della visita non da' un giorno all'impegno che non l'aveva
    expect((await a.c.patch(`/api/eventi/${f.evento_id}`, { data: '2026-12-03' })).status).toBe(200);
    const sc = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/scollega`)).json());
    expect(sc).toMatchObject({ fatto: false, evento_id: null, data: null });
    expect(stato(sc, 'prenotazione')).toBe('da_fare');
    expect(stato(sc, 'impegnativa')).toBe('da_fare');
    expect(stato(sc, 'fatto')).toBe('da_fare');
  });

  it('rimettere da fare (riapri, «non è stato fatto», visita eliminata) riapre solo cio\' che si era chiuso da solo', async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    // ricetta spuntata a mano: resta; prenotazione chiusa dal «fatto»: torna da fare
    const i = await a.nuovo({ tit: 'Cardiologo', tipo: 'visita', canale: 'pubblico' });
    const ric = i.passaggi.find((p) => p.chiave === 'impegnativa')!;
    expect((await a.c.patch(`/api/passaggi/${ric.id}`, { stato: 'fatto', fatto_il: '2026-11-20' })).status).toBe(200);
    const f = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/fatto`, {})).json());
    const r = await a.c.post(`/api/eventi/${f.evento_id}/da-fare`);
    expect(r.status).toBe(200);
    const g = Impegno.parse(await r.json());
    expect(g).toMatchObject({ id: i.id, fatto: false, data: null });
    expect(stato(g, 'impegnativa')).toBe('fatto');
    expect(g.passaggi.find((p) => p.chiave === 'impegnativa')?.fatto_il).toBe('2026-11-20');
    expect(stato(g, 'prenotazione')).toBe('da_fare');
    // prenotata con un giorno: eliminare la visita fatta lascia la prenotazione e il giorno
    const j = await a.nuovo({ tit: 'Eco', tipo: 'esame', data: '2026-12-01', canale: 'pubblico' });
    expect(stato(j, 'prenotazione')).toBe('fatto');
    const fj = Impegno.parse(await (await a.c.post(`/api/agenda/${j.id}/fatto`, {})).json());
    expect((await a.c.del(`/api/eventi/${fj.evento_id}`)).status).toBeLessThan(300);
    const dj = Impegno.array().parse(await (await a.c.get(`/api/persone/${a.persona.id}/agenda?stato=tutti`)).json()).find((x) => x.id === j.id)!;
    expect(dj).toMatchObject({ fatto: false, data: '2026-12-01' });
    expect(stato(dj, 'prenotazione')).toBe('fatto');
    // un promemoria fatto e riaperto: torna com'era
    const p = await a.nuovo({ tit: 'Chiamare il CUP', tipo: 'altro' });
    await a.c.post(`/api/agenda/${p.id}/fatto`, {});
    const rp = Impegno.parse(await (await a.c.post(`/api/agenda/${p.id}/riapri`)).json());
    expect(rp).toMatchObject({ fatto: false, data: null });
  });

  it('una medicina da iniziare, segnata fatta, non diventa un evento dell\'archivio', async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const t = await a.nuovo({ tit: 'Iniziare la cura nuova', tipo: 'terapia' });
    const f = Impegno.parse(await (await a.c.post(`/api/agenda/${t.id}/fatto`, { crea: { data: '2026-12-09' } })).json());
    expect(f).toMatchObject({ fatto: true, evento_id: null });
    expect(Evento.array().parse(await (await a.c.get(`/api/persone/${a.persona.id}/eventi`)).json()).some((e) => e.tit === 'Iniziare la cura nuova')).toBe(false);
  });
});

describe('analisi della logica, quarto giro (11/12): il ritorno non perde niente', () => {
  const passo = (i: { passaggi: { id: string; chiave: string; stato: string; fatto_il: string | null }[] }, k: string) => i.passaggi.find((p) => p.chiave === k);
  const rileggi = async (a: Awaited<ReturnType<typeof prepara>>, id: string) =>
    Impegno.array().parse(await (await a.c.get(`/api/persone/${a.persona.id}/agenda?stato=tutti`)).json()).find((x) => x.id === id)!;

  it('F1: prenotato prima, fatto, giorno della visita corretto, poi scollegato: tornano giorno prenotato e date dei passi', async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const i = await a.nuovo({ tit: 'Eco addome', tipo: 'esame', canale: 'pubblico' });
    const ric = passo(i, 'impegnativa')!;
    await a.c.patch(`/api/passaggi/${ric.id}`, { stato: 'fatto', fatto_il: '2026-12-10' });
    expect((await a.c.post(`/api/agenda/${i.id}/fissa`, { data: '2026-12-20', ora: '09:00' })).status).toBe(200);
    const prima = await rileggi(a, i.id);
    const f = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/fatto`, { crea: { data: '2026-12-08' } })).json());
    expect(f).toMatchObject({ fatto: true, fatto_il: '2026-12-08', data: '2026-12-20' });
    expect((await a.c.patch(`/api/eventi/${f.evento_id}`, { data: '2026-12-07' })).status).toBe(200);
    expect((await rileggi(a, i.id)).fatto_il).toBe('2026-12-07');
    const sc = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/scollega`)).json());
    expect(sc).toMatchObject({ fatto: false, fatto_il: null, data: '2026-12-20', ora: '09:00' });
    for (const k of ['impegnativa', 'prenotazione', 'ticket']) expect(passo(sc, k)).toEqual(passo(prima, k));
  });

  it('F2: da «altro» a visita con canale e giorno: i passi nascono già prenotati, e il ritorno non toglie il giorno', async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const i = await a.nuovo({ tit: 'Controllo', tipo: 'altro', data: '2026-12-20' });
    const v = Impegno.parse(await (await a.c.patch(`/api/agenda/${i.id}`, { tipo: 'visita', canale: 'pubblico' })).json());
    expect(passo(v, 'prenotazione')?.stato).toBe('fatto');
    const f = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/fatto`, { crea: { data: '2026-12-09' } })).json());
    const r = Impegno.parse(await (await a.c.post(`/api/eventi/${f.evento_id}/da-fare`)).json());
    expect(r).toMatchObject({ fatto: false, data: '2026-12-20' });
    expect(passo(r, 'prenotazione')?.stato).toBe('fatto');
  });

  it('F3: un vaccino fatto «il …» conserva il giorno; riaperto lo perde', async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const i = await a.nuovo({ tit: 'Antinfluenzale', tipo: 'vaccino', entro: '2026-12-30' });
    const f = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/fatto`, { crea: { data: '2026-12-03' } })).json());
    expect(f).toMatchObject({ fatto: true, evento_id: null, fatto_il: '2026-12-03' });
    const r = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/riapri`)).json());
    expect(r).toMatchObject({ fatto: false, fatto_il: null, entro: '2026-12-30' });
  });

  it('F4 e F5: un passo chiuso dal «fatto» ma poi provato con un documento, o corretto a mano, non torna da fare', async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const i = await a.nuovo({ tit: 'Holter', tipo: 'esame', canale: 'pubblico' });
    await a.c.post(`/api/agenda/${i.id}/fatto`, { crea: { data: '2026-12-08' } });
    expect((await a.c.carica(`/api/agenda/${i.id}/allegati?nome=impegnativa.pdf&etichetta=Impegnativa`, PDF)).status).toBe(201);
    const pren = passo(await rileggi(a, i.id), 'prenotazione')!;
    expect((await a.c.patch(`/api/passaggi/${pren.id}`, { fatto_il: '2026-11-30' })).status).toBe(200);
    const sc = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/scollega`)).json());
    expect(passo(sc, 'prenotazione')).toMatchObject({ stato: 'fatto', fatto_il: '2026-11-30' });
    expect(passo(sc, 'impegnativa')).toMatchObject({ stato: 'fatto', fatto_il: '2026-12-08' });
    expect(passo(sc, 'fatto')?.stato).toBe('da_fare');
  });

  it('un evento che chiude due impegni non cambia genere se anche uno solo dei due lo vieta', async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const cert = await a.nuovo({ tit: 'Certificato', tipo: 'certificato' });
    const es = await a.nuovo({ tit: 'Esame', tipo: 'esame' });
    const fe = Impegno.parse(await (await a.c.post(`/api/agenda/${es.id}/fatto`, { crea: { data: '2026-12-08' } })).json());
    expect((await a.c.post(`/api/agenda/${cert.id}/fatto`, { evento_id: fe.evento_id })).status).toBe(200);
    expect((await a.c.patch(`/api/eventi/${fe.evento_id}`, { tipo: 'visita' })).status).toBe(400);
    expect((await a.c.patch(`/api/eventi/${fe.evento_id}`, { tipo: 'imaging' })).status).toBe(200);
  });
});

describe('agenda: «non si farà più» (0026)', () => {
  it('chiude l\'impegno con il motivo, lo toglie dagli aperti, non si può segnare fatto né fissare; «si farà» lo rimette com\'era', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, nuovo } = await prepara(anna);
    const i = await nuovo({ tit: 'Ritirare il referto', tipo: 'altro', entro: '2026-12-20' });
    expect((await c.post(`/api/agenda/${i.id}/non-si-fa`, { motivo: 'pigrizia' })).status).toBe(400);
    const r = await c.post(`/api/agenda/${i.id}/non-si-fa`, { motivo: 'referto_perso', nota: 'Il centro l\'ha perso' });
    expect(r.status).toBe(200);
    // la risposta è ciò che è SALVATO (riletto dal database)
    const s = Impegno.parse(await r.json());
    expect(s).toMatchObject({ non_si_fa: '2026-12-10', non_si_fa_motivo: 'referto_perso', non_si_fa_nota: 'Il centro l\'ha perso', fatto: false, entro: '2026-12-20' });
    const aperti = Impegno.array().parse(await (await c.get(`/api/persone/${persona.id}/agenda`)).json());
    expect(aperti.some((x) => x.id === i.id)).toBe(false);
    const tutti = Impegno.array().parse(await (await c.get(`/api/persone/${persona.id}/agenda?stato=tutti`)).json());
    expect(tutti.find((x) => x.id === i.id)?.non_si_fa).toBe('2026-12-10');
    expect((await c.post(`/api/agenda/${i.id}/fatto`, {})).status).toBe(400);
    expect((await c.post(`/api/agenda/${i.id}/fissa`, { data: '2026-12-22' })).status).toBe(400);
    const v = b.sqlite.prepare("SELECT dettaglio FROM registro_accessi WHERE azione = 'modifica' AND risorsa = ? ORDER BY quando DESC").get(`agenda/${i.id}`) as { dettaglio: string };
    expect(v.dettaglio).toContain('referto_perso');
    expect(v.dettaglio).not.toContain('perso\'');
    const t = Impegno.parse(await (await c.post(`/api/agenda/${i.id}/si-fa`)).json());
    expect(t).toMatchObject({ non_si_fa: null, non_si_fa_motivo: '', non_si_fa_nota: '', entro: '2026-12-20', fatto: false });
    expect((await c.post(`/api/agenda/${i.id}/fatto`, {})).status).toBe(200);
    // segnato fatto, non può più diventare «non si farà»
    expect((await c.post(`/api/agenda/${i.id}/non-si-fa`, { motivo: 'deciso' })).status).toBe(400);
  });

  it('un altro spazio non lo può chiudere né riaprire', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { nuovo } = await prepara(anna);
    const i = await nuovo({ tit: 'Visita', tipo: 'visita' });
    const bruno = await entraConConsensi(b, 'bruno@esempio.it');
    const cb = client(b, bruno.cookie);
    expect((await cb.post(`/api/agenda/${i.id}/non-si-fa`, { motivo: 'deciso' })).status).toBe(404);
    expect((await cb.post(`/api/agenda/${i.id}/si-fa`)).status).toBe(404);
  });
});

/* 17/12/2026: registrando l'esito un esame si era ritrovato con la data in cui l'esito è arrivato */
describe("l'esito non sposta mai il giorno dell'esame", () => {
  it('segnato arrivato, referto con un\'altra data, valori, promemoria chiuso: l\'esame resta dov\'era', async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const P = a.persona.id, quando = '2026-12-02';
    const es = Evento.parse(await (await a.c.post(`/api/persone/${P}/eventi`, { data: quando, tipo: 'esame', tit: 'Emocromo' })).json());
    const giorno = async () => Evento.array().parse(await (await a.c.get(`/api/persone/${P}/eventi`)).json()).find((x) => x.id === es.id)!.data;
    expect((await a.c.put(`/api/persone/${P}/esiti/${es.id}`, { stato: 'ricevuto' })).status).toBe(200);
    expect(await giorno()).toBe(quando);
    expect((await a.c.put(`/api/persone/${P}/esiti/${es.id}`, { stato: null })).status).toBe(200);
    expect((await a.c.carica(`/api/eventi/${es.id}/allegati?nome=referto.pdf&tipo_doc=referto&data_doc=2026-12-09`, PDF)).status).toBe(201);
    expect(await giorno()).toBe(quando);
    const an = (await (await a.c.post(`/api/persone/${P}/analiti`, { nome: 'Emoglobina', aree: ['sangue'] })).json()) as { id: string };
    expect((await a.c.post(`/api/persone/${P}/misure`, { misure: [{ analita_id: an.id, evento_id: es.id, data: '2026-12-09', valore: 13 }] })).status).toBe(201);
    expect(await giorno()).toBe(quando);
    const rit = await a.nuovo({ tit: 'Ritirare il referto: Emocromo', tipo: 'altro', origine_id: es.id });
    expect((await a.c.post(`/api/agenda/${rit.id}/fatto`, { evento_id: es.id })).status).toBe(200);
    expect(await giorno()).toBe(quando);
  });
});

describe("un'impegnativa non è un esito", () => {
  it('con solo l\'impegnativa il passo «referto» segue ancora ciò che si segna; con un referto vero non si tocca', async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const P = a.persona.id;
    const i = await a.nuovo({ tit: 'Ecografia', tipo: 'imaging', canale: 'pubblico', data: '2026-12-05', origine_id: a.visita.id });
    const f = Impegno.parse(await (await a.c.post(`/api/agenda/${i.id}/fatto`, { crea: { data: '2026-12-05' } })).json());
    const passo = async () => Impegno.array().parse(await (await a.c.get(`/api/persone/${P}/agenda?stato=tutti`)).json()).find((x) => x.id === i.id)!.passaggi.find((p) => p.chiave === 'referto')!.stato;
    expect(await passo()).toBe('da_fare');
    expect((await a.c.carica(`/api/eventi/${f.evento_id}/allegati?nome=imp.pdf&tipo_doc=impegnativa`, PDF)).status).toBe(201);
    await a.c.put(`/api/persone/${P}/esiti/${f.evento_id}`, { stato: 'ricevuto' });
    expect(await passo()).toBe('fatto');
    await a.c.put(`/api/persone/${P}/esiti/${f.evento_id}`, { stato: null });
    expect(await passo()).toBe('da_fare');
    expect((await a.c.carica(`/api/eventi/${f.evento_id}/allegati?nome=ref.pdf&tipo_doc=referto`, PDF)).status).toBe(201);
    await a.c.put(`/api/persone/${P}/esiti/${f.evento_id}`, { stato: 'non_arriva' });
    expect(await passo()).not.toBe('saltato');
  });
});

describe('ricetta chiesta e arrivata (0048)', () => {
  it('chiesta: resta da fare, con il giorno e il medico; arrivata: fatta, e la richiesta resta scritta', async () => {
    const a = await prepara(await entraConConsensi(b, 'anna@esempio.it'));
    const i = await a.nuovo({ tit: 'Ecografia', tipo: 'imaging', canale: 'pubblico', origine_id: a.visita.id });
    const p = i.passaggi.find((x) => x.chiave === 'impegnativa')!, ref = i.passaggi.find((x) => x.chiave === 'referto')!;
    const leggi = async () => Impegno.array().parse(await (await a.c.get(`/api/persone/${a.persona.id}/agenda?stato=tutti`)).json()).find((x) => x.id === i.id)!.passaggi.find((x) => x.id === p.id)!;
    expect(p.chiesto_il).toBeNull();
    const oggi = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date()), prima = new Date(Date.parse(oggi) - 3 * 864e5).toISOString().slice(0, 10);
    expect((await a.c.patch(`/api/passaggi/${p.id}`, { stato: 'da_fare', chiesto_il: prima })).status).toBe(200);
    expect(await leggi()).toMatchObject({ stato: 'da_fare', chiesto_il: prima, fatto_il: null });
    expect((await a.c.patch(`/api/passaggi/${p.id}`, { stato: 'fatto', fatto_il: oggi })).status).toBe(200);
    expect(await leggi()).toMatchObject({ stato: 'fatto', chiesto_il: prima, fatto_il: oggi });
    expect((await a.c.patch(`/api/passaggi/${ref.id}`, { chiesto_il: prima })).status).toBe(400);
    expect((await a.c.patch(`/api/passaggi/${p.id}`, { chiesto_il: '2099-01-01' })).status).toBe(400);
    expect((await a.c.patch(`/api/passaggi/${p.id}`, { stato: 'fatto', chiesto_il: oggi, fatto_il: prima })).status).toBe(400);
  });
});
