/* «Chi ha visto cosa» (doc 19, blocco 4) */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { b = nuovoBanco(); });
afterEach(() => vi.unstubAllGlobals());

describe('chi ha visto cosa', () => {
  it('il responsabile vede chi ha letto e cambiato, con i titoli di adesso; chi aiuta no', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const c = client(b, anna.cookie);
    const s = Spazio.parse(await (await c.post('/api/spazi', { nome: 'Famiglia' })).json());
    const p = Persona.parse(await (await c.post(`/api/spazi/${s.id}/persone`, { nome: 'Mario', cognome: 'Rossi', nato: '1950-03-12', senza_cf: true,
      base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute })).json());
    const luca = await entraConConsensi(b, 'luca@esempio.it');
    await client(b, luca.cookie).patch('/api/auth/io', { nome: 'Luca' });
    b.sqlite.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto) VALUES (?, ?, 'caregiver', ?)").run(p.spazio_id, luca.io.id, new Date().toISOString());
    const cl = client(b, luca.cookie);
    const ev = (await (await cl.post(`/api/persone/${p.id}/eventi`, { tipo: 'visita', data: '2026-11-02', tit: 'Visita cardiologica' })).json()) as { id: string };
    await cl.get(`/api/eventi/${ev.id}`);
    expect((await cl.get(`/api/persone/${p.id}/registro`)).status).toBe(403);
    const r = (await (await c.get(`/api/persone/${p.id}/registro`)).json()) as { chi: string; azione: string; tipo: string; titolo: string }[];
    expect(r.some((x) => x.chi === 'Luca' && x.azione === 'creazione' && x.tipo === 'eventi' && x.titolo === 'Visita cardiologica · 2026-11-02')).toBe(true);
    expect(r.some((x) => x.chi === 'Luca' && x.azione === 'lettura' && x.tipo === 'eventi')).toBe(true);
    /* anche guardare il registro resta scritto */
    expect((b.sqlite.prepare("SELECT COUNT(*) AS n FROM registro_accessi WHERE risorsa = ?").get(`persone/${p.id}/registro`) as { n: number }).n).toBe(1);
  });

  it('«ultimo a guardare»: solo gli altri, solo nelle schede di cui sono delegato', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it'), luca = await entraConConsensi(b, 'luca@esempio.it');
    const c = client(b, anna.cookie), cl = client(b, luca.cookie);
    const s = Spazio.parse(await (await c.post('/api/spazi', { nome: 'Famiglia' })).json());
    const p = Persona.parse(await (await c.post(`/api/spazi/${s.id}/persone`, { nome: 'Mario', cognome: 'Rossi', nato: '1950-03-12', senza_cf: true,
      base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute })).json());
    b.sqlite.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto) VALUES (?, ?, 'caregiver', ?)").run(p.spazio_id, luca.io.id, new Date().toISOString());
    const ev = (await (await c.post(`/api/persone/${p.id}/eventi`, { tipo: 'visita', data: '2026-11-02', tit: 'Visita' })).json()) as { id: string };
    await c.get(`/api/eventi/${ev.id}`);
    expect(await (await c.get('/api/ultime-letture')).json()).toEqual([]);          // le mie letture non contano
    expect((await cl.get(`/api/eventi/${ev.id}`)).status).toBe(200);
    const r = await (await c.get('/api/ultime-letture')).json() as { persona_id: string; chi: string }[];
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ persona_id: p.id, chi: 'luca' });
    expect(await (await cl.get('/api/ultime-letture')).json()).toEqual([]);         // chi aiuta non vede chi guarda
  });
});
