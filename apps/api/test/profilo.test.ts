import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Area, InvitoCreato, Persona, Profilo, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T09:00:00Z')); b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function prepara(email = 'anna@esempio.it') {
  const u = await entraConConsensi(b, email);
  const c = client(b, u.cookie);
  const spazio = Spazio.parse(await (await c.post('/api/spazi', { nome: 'Famiglia Bianchi' })).json());
  const persona = Persona.parse(await (await c.post(`/api/spazi/${spazio.id}/persone`, {
    nome: 'Giulio', cognome: 'Bianchi', nato: '1950-03-12', base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute,
  })).json());
  return { c, spazio, persona };
}

describe('profilo della persona', () => {
  it('si legge con i campi vuoti e si modifica solo cio\' che si invia', async () => {
    const { c, persona } = await prepara();
    const p0 = Profilo.parse(await (await c.get(`/api/persone/${persona.id}/profilo`)).json());
    expect(p0).toMatchObject({ nome: 'Giulio', cognome: 'Bianchi', nato: '1950-03-12', riassunto: '', emergenza: [] });
    const r = await c.patch(`/api/persone/${persona.id}/profilo`, { riassunto: 'Pressione in cura.', codice_fiscale: 'bncglu50c12f205x', emergenza: [{ nome: 'Anna', tel: '000' }] });
    expect(r.status).toBe(200);
    const p1 = Profilo.parse(await r.json());
    expect(p1).toEqual({ ...p0, riassunto: 'Pressione in cura.', codice_fiscale: 'BNCGLU50C12F205X', emergenza: [{ nome: 'Anna', tel: '000' }], modificato: p1.modificato });
    const p2 = Profilo.parse(await (await c.patch(`/api/persone/${persona.id}/profilo`, { allergie: 'nessuna nota' })).json());
    expect(p2).toEqual({ ...p1, allergie: 'nessuna nota' });
    expect((await c.patch(`/api/persone/${persona.id}/profilo`, { codice_fiscale: 'corto' })).status).toBe(400);
    expect((await c.patch(`/api/persone/${persona.id}/profilo`, {})).status).toBe(400);
    expect(b.sqlite.prepare("SELECT COUNT(*) AS n FROM registro_accessi WHERE azione = 'lettura' AND risorsa = ?").get(`persone/${persona.id}/profilo`)).toEqual({ n: 1 });
  });

  it('le 14 aree di partenza, con colore', async () => {
    const { c, persona } = await prepara();
    const aree = Area.array().parse(await (await c.get(`/api/persone/${persona.id}/aree`)).json());
    expect(aree).toHaveLength(14);
    expect(aree[1]).toEqual({ id: 'cardio', nome: 'Cuore, Vasi e Circolazione', colore: '#ef4444', gruppo: 'corpo' });
  });

  it('un lettore legge ma non modifica; un estraneo riceve 404', async () => {
    const { c, spazio, persona } = await prepara();
    const { link } = InvitoCreato.parse(await (await c.post(`/api/spazi/${spazio.id}/inviti`, { email: 'lettore@esempio.it', ruolo: 'lettore' })).json());
    const l = client(b, (await entraConConsensi(b, 'lettore@esempio.it')).cookie);
    await l.post('/api/inviti/accetta', { token: link.split('#')[1] });
    expect((await l.get(`/api/persone/${persona.id}/profilo`)).status).toBe(200);
    expect((await l.patch(`/api/persone/${persona.id}/profilo`, { riassunto: 'x' })).status).toBe(403);
    const e = client(b, (await entraConConsensi(b, 'estraneo@esempio.it')).cookie);
    for (const r of [await e.get(`/api/persone/${persona.id}/profilo`), await e.get(`/api/persone/${persona.id}/aree`), await e.patch(`/api/persone/${persona.id}/profilo`, { riassunto: 'x' })]) expect(r.status).toBe(404);
  });
});
