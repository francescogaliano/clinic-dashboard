/*
 * Passaggi burocratici degli impegni: modello per canale, abitudini, spunte automatiche, permessi.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Evento, Impegno, InvitoCreato, Passaggio, Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco, type Utente } from './aiuti';

/* senza codice fiscale: una data diversa per ogni persona, cosi' non sono doppioni */
let nNascita = 0;
const unaData = () => `19${String(20 + (++nNascita % 70))}-03-12`;
let b: Banco;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T09:00:00Z')); b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const PDF = new TextEncoder().encode('%PDF-1.7\n%%EOF\n');
const qs = (o: Record<string, string>) => new URLSearchParams(o).toString();

async function prepara(u: Utente, nome = 'Famiglia Bianchi') {
  const c = client(b, u.cookie);
  const spazio = Spazio.parse(await (await c.post('/api/spazi', { nome })).json());
  const persona = Persona.parse(await (await c.post(`/api/spazi/${spazio.id}/persone`, {
    nome: 'Giulio', cognome: 'Bianchi', nato: unaData(), senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute,
  })).json());
  const impegno = async (corpo: Record<string, unknown>) => {
    const r = await c.post(`/api/persone/${persona.id}/agenda`, { tit: 'Esame del sangue', tipo: 'esame', ...corpo });
    expect(r.status).toBe(201);
    return Impegno.parse(await r.json());
  };
  return { c, spazio, persona, impegno };
}
const stato = (i: Impegno) => i.passaggi.map((p) => `${p.chiave}:${p.stato}${p.aggiunto ? '+' : ''}`);
const rileggi = async (c: ReturnType<typeof client>, personaId: string, id: string) =>
  Impegno.array().parse(await (await c.get(`/api/persone/${personaId}/agenda?stato=tutti`)).json()).find((x) => x.id === id)!;

describe('passaggi', () => {
  it('un esame nasce con i passaggi del servizio pubblico; un vaccino senza passaggi', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { impegno } = await prepara(anna);
    const e = await impegno({ priorita: 'B' });
    expect(e.canale).toBe('pubblico');
    expect(e.priorita).toBe('B');
    expect(stato(e)).toEqual(['impegnativa:da_fare', 'prenotazione:da_fare', 'fatto:da_fare', 'referto:da_fare']);
    const v = await impegno({ tit: 'Vaccino antinfluenzale', tipo: 'vaccino' });
    expect(v.passaggi).toEqual([]);
    expect(v.canale).toBe('');
  });

  it('un impegno scritto con la data gia\' fissata nasce prenotato (e con l\'impegnativa alle spalle)', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { impegno } = await prepara(anna);
    const e = await impegno({ data: '2026-12-20', ora: '08:00' });
    expect(stato(e)).toEqual(['impegnativa:fatto', 'prenotazione:fatto', 'fatto:da_fare', 'referto:da_fare']);
  });

  it('la ricetta detta scrivendo l’impegno: c’è, manca, non serve; e due «non serve» senza disciplina non valgono per le altre visite', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { impegno } = await prepara(anna);
    const visita = (tit: string, corpo: Record<string, unknown> = {}) => impegno({ tit, tipo: 'visita', canale: 'pubblico', ...corpo });
    const r = (i: Impegno) => i.passaggi.find((p) => p.chiave === 'impegnativa')?.stato;
    const ce = await visita('Visita dermatologica', { ricetta: 'c_e' });
    expect([r(ce), ce.passaggi[0]!.fatto_il]).toEqual(['fatto', null]);
    // con un giorno fissato la ricetta nasce fatta; se non serve, o manca, vale la risposta
    expect(r(await visita('Visita fissata', { data: '2026-12-20', ricetta: 'manca' }))).toBe('da_fare');
    expect(r(await visita('Visita ginecologica', { data: '2026-12-20', ricetta: 'non_serve' }))).toBe('saltato');
    expect(r(await visita('Visita in consultorio', { ricetta: 'non_serve' }))).toBe('saltato');
    expect(r(await visita('Visita cardiologica'))).toBe('da_fare');
    // con la stessa disciplina invece l'abitudine vale, e la risposta la supera
    for (const t of ['Prima', 'Seconda']) await visita(t, { disciplina: 'ginecologia', ricetta: 'non_serve' });
    expect(r(await visita('Terza', { disciplina: 'ginecologia' }))).toBe('saltato');
    expect(r(await visita('Quarta', { disciplina: 'ginecologia', ricetta: 'manca' }))).toBe('da_fare');
    // privato: nessuna ricetta, qualunque cosa si dica
    expect(r(await visita('Visita privata', { canale: 'privato', ricetta: 'non_serve' }))).toBeUndefined();
  });

  it('il canale si impara: dopo un privato, lo stesso tipo e disciplina nasce privato', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { impegno } = await prepara(anna);
    const p1 = await impegno({ tit: 'Visita oculistica', tipo: 'visita', disciplina: 'oculistica', canale: 'privato' });
    // una visita non ha il passo «referto»: cosa ha detto il medico si scrive nella visita
    expect(stato(p1)).toEqual(['prenotazione:da_fare', 'fatto:da_fare']);
    const p2 = await impegno({ tit: 'Controllo oculistico', tipo: 'visita', disciplina: 'oculistica' });
    expect(p2.canale).toBe('privato');
    const altra = await impegno({ tit: 'Visita cardiologica', tipo: 'visita', disciplina: 'cardiologia' });
    expect(altra.canale).toBe('pubblico');
  });

  it('le abitudini: cio\' che si salta o si aggiunge in due impegni simili, il terzo lo propone gia\'', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, impegno } = await prepara(anna);
    for (const tit of ['Prelievo 1', 'Prelievo 2']) {
      const i = await impegno({ tit, disciplina: 'laboratorio' });
      const imp = i.passaggi.find((p) => p.chiave === 'impegnativa')!;
      expect((await c.patch(`/api/passaggi/${imp.id}`, { stato: 'saltato' })).status).toBe(200);
      expect((await c.post(`/api/agenda/${i.id}/passaggi`, { chiave: 'ticket', dopo: imp.id })).status).toBe(201);
    }
    const terzo = await impegno({ tit: 'Prelievo 3', disciplina: 'laboratorio' });
    expect(stato(terzo)).toEqual(['impegnativa:saltato', 'prenotazione:da_fare', 'ticket:da_fare+', 'fatto:da_fare', 'referto:da_fare']);
    // una disciplina diversa riparte dal modello
    const altro = await impegno({ tit: 'Ecografia', tipo: 'esame', disciplina: 'radiologia' });
    expect(stato(altro)).toEqual(['impegnativa:da_fare', 'prenotazione:da_fare', 'fatto:da_fare', 'referto:da_fare']);
    void persona;
  });

  it('cambiare canale adegua solo cio\' che non e\' ancora fatto', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, impegno } = await prepara(anna);
    const e = await impegno({});
    const pren = e.passaggi.find((p) => p.chiave === 'prenotazione')!;
    await c.patch(`/api/passaggi/${pren.id}`, { stato: 'fatto' });
    // un passaggio gia' fatto che il nuovo modello non prevede resta: e' storia, non si cancella
    const imp0 = e.passaggi.find((p) => p.chiave === 'impegnativa')!;
    await c.patch(`/api/passaggi/${imp0.id}`, { stato: 'fatto' });
    await c.post(`/api/agenda/${e.id}/passaggi`, { chiave: 'altro', etichetta: 'Telefonata al reparto' });
    const priv = Impegno.parse(await (await c.patch(`/api/agenda/${e.id}`, { canale: 'privato' })).json());
    expect(priv.canale).toBe('privato');
    expect(stato(priv)).toEqual(['impegnativa:fatto', 'prenotazione:fatto', 'fatto:da_fare', 'referto:da_fare', 'altro:da_fare+']);
    const pub = Impegno.parse(await (await c.patch(`/api/agenda/${e.id}`, { canale: 'pubblico' })).json());
    expect(stato(pub)).toEqual(['impegnativa:fatto', 'prenotazione:fatto', 'fatto:da_fare', 'referto:da_fare', 'altro:da_fare+']);
    // e un passaggio del modello non ancora fatto, cambiando canale, sparisce o ritorna
    await c.patch(`/api/passaggi/${imp0.id}`, { stato: 'da_fare' });
    expect(stato(Impegno.parse(await (await c.patch(`/api/agenda/${e.id}`, { canale: 'privato' })).json()))).not.toContain('impegnativa:da_fare');
    expect((await rileggi(c, persona.id, e.id)).passaggi.find((p) => p.chiave === 'prenotazione')!.fatto_il).toBe('2026-12-10');
  });

  it('i passaggi avanzano da soli: impegnativa caricata, appuntamento fissato, esame chiuso con il suo referto', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, impegno } = await prepara(anna);
    const e = await impegno({ entro: '2027-01-31' });
    const up = await c.carica(`/api/agenda/${e.id}/allegati?${qs({ nome: 'impegnativa.pdf', tipo_doc: 'impegnativa', etichetta: 'Impegnativa esame del sangue' })}`, PDF);
    const doc = (await up.json()) as { id: string };
    let ora = await rileggi(c, persona.id, e.id);
    expect(ora.passaggi.find((p) => p.chiave === 'impegnativa')).toMatchObject({ stato: 'fatto', fatto_il: '2026-12-10', allegato_id: doc.id });

    await c.post(`/api/agenda/${e.id}/fissa`, { data: '2026-12-10', ora: '07:45' });
    ora = await rileggi(c, persona.id, e.id);
    expect(ora.passaggi.find((p) => p.chiave === 'prenotazione')).toMatchObject({ stato: 'fatto', fatto_il: '2026-12-10' });

    const ev = Evento.parse(await (await c.post(`/api/persone/${persona.id}/eventi`, { data: '2026-12-10', tipo: 'esame', tit: 'Esame del sangue' })).json());
    await c.carica(`/api/eventi/${ev.id}/allegati?${qs({ nome: 'referto.pdf' })}`, PDF); // sotto un esame: e' un referto
    await c.post(`/api/agenda/${e.id}/fatto`, { evento_id: ev.id });
    ora = await rileggi(c, persona.id, e.id);
    expect(stato(ora)).toEqual(['impegnativa:fatto', 'prenotazione:fatto', 'fatto:fatto', 'referto:fatto']);
    expect(ora.passaggi.find((p) => p.chiave === 'fatto')!.fatto_il).toBe('2026-12-10'); // il giorno dell'esame
  });

  it('il referto caricato dopo la chiusura spunta il passaggio dell\'impegno chiuso da quell\'evento', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, impegno } = await prepara(anna);
    const e = await impegno({});
    const ev = Evento.parse(await (await c.post(`/api/persone/${persona.id}/eventi`, { data: '2026-12-09', tipo: 'esame', tit: 'Esame del sangue' })).json());
    await c.post(`/api/agenda/${e.id}/fatto`, { evento_id: ev.id });
    expect((await rileggi(c, persona.id, e.id)).passaggi.find((p) => p.chiave === 'referto')!.stato).toBe('da_fare');
    await c.carica(`/api/eventi/${ev.id}/allegati?${qs({ nome: 'referto.pdf' })}`, PDF);
    expect((await rileggi(c, persona.id, e.id)).passaggi.find((p) => p.chiave === 'referto')!.stato).toBe('fatto');
  });

  it('niente si «sfa» da solo: un passaggio saltato resta saltato anche se arriva il documento', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, impegno } = await prepara(anna);
    const e = await impegno({});
    const imp = e.passaggi.find((p) => p.chiave === 'impegnativa')!;
    await c.patch(`/api/passaggi/${imp.id}`, { stato: 'saltato' });
    await c.carica(`/api/agenda/${e.id}/allegati?${qs({ nome: 'x.pdf', tipo_doc: 'impegnativa', etichetta: 'Impegnativa' })}`, PDF);
    expect((await rileggi(c, persona.id, e.id)).passaggi.find((p) => p.chiave === 'impegnativa')!.stato).toBe('saltato');
  });

  it('modificare: fatto con data, saltato senza; aggiungere in mezzo; togliere solo cio\' che si e\' aggiunto', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, impegno } = await prepara(anna);
    const e = await impegno({});
    const [imp, pren] = e.passaggi;
    expect(Passaggio.parse(await (await c.patch(`/api/passaggi/${imp!.id}`, { stato: 'fatto', fatto_il: '2026-12-01' })).json())).toMatchObject({ stato: 'fatto', fatto_il: '2026-12-01' });
    expect(Passaggio.parse(await (await c.patch(`/api/passaggi/${imp!.id}`, { stato: 'saltato' })).json())).toMatchObject({ stato: 'saltato', fatto_il: null });
    const mezzo = await c.post(`/api/agenda/${e.id}/passaggi`, { chiave: 'altro', etichetta: 'Seconda impegnativa', dopo: imp!.id });
    expect(mezzo.status).toBe(201);
    const ordine = (await rileggi(c, persona.id, e.id)).passaggi.map((p) => p.etichetta || p.chiave);
    expect(ordine).toEqual(['impegnativa', 'Seconda impegnativa', 'prenotazione', 'fatto', 'referto']);
    expect((await c.post(`/api/agenda/${e.id}/passaggi`, { chiave: 'prenotazione' })).status).toBe(409);
    expect((await c.post(`/api/agenda/${e.id}/passaggi`, { chiave: 'altro', etichetta: '  ' })).status).toBe(400);
    expect((await c.del(`/api/passaggi/${pren!.id}`)).status).toBe(400);
    expect((await c.del(`/api/passaggi/${((await mezzo.json()) as { id: string }).id}`)).status).toBe(200);
    expect((await rileggi(c, persona.id, e.id)).passaggi).toHaveLength(4);
  });

  it('riferimenti e permessi: documento di un\'altra persona no; un lettore non tocca; un estraneo non vede', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, spazio, impegno } = await prepara(anna);
    const e = await impegno({});
    const mario = await entraConConsensi(b, 'mario@esempio.it');
    const altro = await prepara(mario, 'Altra famiglia');
    const r = await altro.c.carica(`/api/persone/${altro.persona.id}/documenti?${qs({ nome: 'x.pdf', tipo_doc: 'impegnativa', etichetta: 'Sua' })}`, PDF);
    const suo = (await r.json()) as { id: string };
    expect((await c.patch(`/api/passaggi/${e.passaggi[0]!.id}`, { allegato_id: suo.id })).status).toBe(400);
    expect((await altro.c.patch(`/api/passaggi/${e.passaggi[0]!.id}`, { stato: 'fatto' })).status).toBe(404);
    const { link } = InvitoCreato.parse(await (await c.post(`/api/spazi/${spazio.id}/inviti`, { email: 'lettore@esempio.it', ruolo: 'lettore' })).json());
    const l = client(b, (await entraConConsensi(b, 'lettore@esempio.it')).cookie);
    await l.post('/api/inviti/accetta', { token: link.split('#')[1] });
    expect((await l.patch(`/api/passaggi/${e.passaggi[0]!.id}`, { stato: 'fatto' })).status).toBe(403);
    expect((await l.post(`/api/agenda/${e.id}/passaggi`, { chiave: 'ticket' })).status).toBe(403);
  });
});
