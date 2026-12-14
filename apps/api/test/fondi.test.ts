import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Condizione, Evento, Farmaco, Impegno, InvitoCreato, Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco, type Utente } from './aiuti';

/* senza codice fiscale: una data diversa per ogni persona, cosi' non sono doppioni */
let nNascita = 0;
const unaData = () => `19${String(20 + (++nNascita % 70))}-03-12`;
let b: Banco;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T09:00:00Z')); b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const PDF = new TextEncoder().encode('%PDF-1.7\n%%EOF\n');

async function prepara(u: Utente, nomeSpazio = 'Famiglia Bianchi') {
  const c = client(b, u.cookie);
  const spazio = Spazio.parse(await (await c.post('/api/spazi', { nome: nomeSpazio })).json());
  const persona = Persona.parse(await (await c.post(`/api/spazi/${spazio.id}/persone`, {
    nome: 'Giulio', cognome: 'Bianchi', nato: unaData(), senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute,
  })).json());
  const ev = async (corpo: Record<string, unknown>) => Evento.parse(await (await c.post(`/api/persone/${persona.id}/eventi`, { data: '2026-11-29', tipo: 'esame', ...corpo })).json());
  return { c, spazio, persona, ev };
}

describe('unione di due eventi', () => {
  it("tutto cio' che riguardava l'evento eliminato passa a quello che resta", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, ev } = await prepara(anna);
    const visita = await ev({ tipo: 'visita', data: '2026-11-01', tit: 'Visita' });
    const a = await ev({ tit: 'Prelievo foglio 1', testo: 'Emocromo', aree: ['sangue'], origine_id: visita.id });
    const bb = await ev({ tit: 'Prelievo foglio 2', testo: 'Lipidi', dove: 'Laboratorio di prova', ora: '08:30', aree: ['cardio', 'sangue'] });
    const altro = await ev({ tit: 'Altro', data: '2026-12-01' });
    await c.post(`/api/eventi/${bb.id}/collegamenti`, { altro: altro.id });
    await c.post(`/api/eventi/${a.id}/collegamenti`, { altro: bb.id });
    const figlio = await ev({ tit: 'Controllo', data: '2026-12-05', origine_id: bb.id });
    const an = (await (await c.post(`/api/persone/${persona.id}/analiti`, { nome: 'LDL', aree: ['cardio'], tipo: 'numero', um: 'mg/dL', loinc: null })).json()) as { id: string };
    await c.post(`/api/persone/${persona.id}/misure`, { misure: [{ analita_id: an.id, evento_id: bb.id, data: '2026-11-29', valore: 128 }] });
    await c.carica(`/api/eventi/${bb.id}/allegati?nome=f2.pdf`, PDF);
    const imp = Impegno.parse(await (await c.post(`/api/persone/${persona.id}/agenda`, { tit: 'Rivedere', entro: '2027-02-01', origine_id: bb.id })).json());
    const far = Farmaco.parse(await (await c.post(`/api/persone/${persona.id}/farmaci`, { nome: 'Statina', origine_id: bb.id })).json());
    /* una diagnosi non nasce più da un esame (13/12/2026): qui si simula una diagnosi di prima, legata al referto dopo */
    const con0 = Condizione.parse(await (await c.post(`/api/persone/${persona.id}/condizioni`, { nome: 'Colesterolo alto', area: 'cardio' })).json());
    const con = Condizione.parse(await (await c.patch(`/api/condizioni/${con0.id}`, { origine_id: bb.id })).json());

    const r = await c.post(`/api/eventi/${a.id}/fondi`, { da: bb.id });
    expect(r.status).toBe(200);
    const unito = Evento.parse(await r.json());
    expect(unito).toMatchObject({ tit: 'Prelievo foglio 1', testo: 'Emocromo\n\nLipidi', dove: 'Laboratorio di prova', ora: '08:30', origine_id: visita.id });
    expect(unito.aree).toEqual(['sangue', 'cardio']);
    expect(unito.collegati).toEqual([altro.id]);
    expect(unito.allegati).toHaveLength(1);
    expect((await c.get(`/api/eventi/${bb.id}`)).status).toBe(404);
    const q = (sql: string, ...v: string[]) => b.sqlite.prepare(sql).get(...v);
    expect(q('SELECT evento_id FROM misure')).toEqual({ evento_id: a.id });
    expect(q('SELECT origine_id FROM eventi WHERE id = ?', figlio.id)).toEqual({ origine_id: a.id });
    expect(q('SELECT origine_id FROM scadenze WHERE id = ?', imp.id)).toEqual({ origine_id: a.id });
    expect(q('SELECT font_id FROM farmaci WHERE id = ?', far.id)).toEqual({ font_id: a.id });
    expect(q('SELECT font_id FROM problemi WHERE id = ?', con.id)).toEqual({ font_id: a.id });
    expect(b.file.size).toBe(1);
  });

  it("se l'evento che resta nasceva da quello unito, non diventa origine di se stesso", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, ev } = await prepara(anna);
    const radice = await ev({ tit: 'Radice', data: '2026-10-01' });
    const bb = await ev({ tit: 'B', origine_id: radice.id });
    const a = await ev({ tit: 'A', origine_id: bb.id });
    const u = Evento.parse(await (await c.post(`/api/eventi/${a.id}/fondi`, { da: bb.id })).json());
    expect(u.origine_id).toBe(radice.id);
  });

  it('mai con se stesso o con un evento di un\'altra persona; un lettore non unisce', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, spazio, ev } = await prepara(anna);
    const altra = await prepara(anna, 'Famiglia Rossi');
    const a = await ev({ tit: 'A' });
    const suo = await altra.ev({ tit: 'Suo' });
    expect((await c.post(`/api/eventi/${a.id}/fondi`, { da: a.id })).status).toBe(400);
    expect((await c.post(`/api/eventi/${a.id}/fondi`, { da: suo.id })).status).toBe(400);
    expect((await c.post(`/api/eventi/${a.id}/fondi`, {})).status).toBe(400);
    expect((await c.get(`/api/eventi/${suo.id}`)).status).toBe(200);
    const { link } = InvitoCreato.parse(await (await c.post(`/api/spazi/${spazio.id}/inviti`, { email: 'l@esempio.it', ruolo: 'lettore' })).json());
    const l = client(b, (await entraConConsensi(b, 'l@esempio.it')).cookie);
    await l.post('/api/inviti/accetta', { token: link.split('#')[1] });
    const bb = await ev({ tit: 'B' });
    expect((await l.post(`/api/eventi/${a.id}/fondi`, { da: bb.id })).status).toBe(403);
  });
});
