/*
 * Persone seguite «per persona»: ogni persona nasce con il suo gruppo; chi aiuta con una non vede le altre.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InvitoCreato, Persona, PersonaSeguita, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, entra, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T09:00:00Z')); b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const nuova = (nome: string, cognome = 'Bianchi') => ({ nome, cognome, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute });
const elenco = async (c: ReturnType<typeof client>) => PersonaSeguita.array().parse(await (await c.get('/api/persone')).json());

describe('persone seguite', () => {
  it('una persona nuova nasce con il suo gruppo, di cui sei responsabile, con consenso e aree', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const c = client(b, anna.cookie);
    const r = await c.post('/api/persone', nuova('Giulio'));
    expect(r.status).toBe(201);
    const p = Persona.parse(await r.json());
    const gruppo = b.sqlite.prepare('SELECT s.nome, m.ruolo FROM spazi s JOIN membri m ON m.spazio_id = s.id WHERE s.id = ?').get(p.spazio_id) as { nome: string; ruolo: string };
    expect(gruppo).toEqual({ nome: 'Giulio Bianchi', ruolo: 'titolare' });
    const cons = b.sqlite.prepare('SELECT tipo, persona_id FROM consensi WHERE id = (SELECT consenso_id FROM persone WHERE id = ?)').get(p.id) as { tipo: string; persona_id: string };
    expect(cons).toEqual({ tipo: 'dati_salute', persona_id: p.id });
    expect((b.sqlite.prepare('SELECT COUNT(*) AS n FROM aree WHERE persona_id = ?').get(p.id) as { n: number }).n).toBe(14);
    expect(await elenco(c)).toEqual([{ ...p, ruolo: 'titolare', aiutanti: [] }]);
  });

  it('senza termini e informativa accettati non si aggiunge nessuno', async () => {
    const u = await entra(b, 'nuovo@esempio.it');
    const r = await client(b, u.cookie).post('/api/persone', nuova('Giulio'));
    expect(r.status).toBe(403);
    expect((b.sqlite.prepare('SELECT COUNT(*) AS n FROM spazi').get() as { n: number }).n).toBe(0);
  });

  it('chi aiuta con una persona vede solo quella; ognuno vede chi altro aiuta', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const c = client(b, anna.cookie);
    const giulio = Persona.parse(await (await c.post('/api/persone', nuova('Giulio'))).json());
    await c.post('/api/persone', nuova('Maria'));
    const { link } = InvitoCreato.parse(await (await c.post(`/api/spazi/${giulio.spazio_id}/inviti`, { email: 'laura@esempio.it', ruolo: 'caregiver' })).json());
    const laura = client(b, (await entraConConsensi(b, 'laura@esempio.it')).cookie);
    await laura.post('/api/inviti/accetta', { token: link.split('#')[1] });

    const suoi = await elenco(laura);
    expect(suoi.map((p) => p.nome)).toEqual(['Giulio']);
    expect(suoi[0]!.ruolo).toBe('caregiver');
    expect(suoi[0]!.aiutanti).toEqual([expect.objectContaining({ email: 'anna@esempio.it', ruolo: 'titolare' })]);

    const di = await elenco(c);
    expect(di.map((p) => [p.nome, p.aiutanti.map((a) => a.email)])).toEqual([['Giulio', ['laura@esempio.it']], ['Maria', []]]);

    const estraneo = client(b, (await entraConConsensi(b, 'estraneo@esempio.it')).cookie);
    expect(await elenco(estraneo)).toEqual([]);
  });

  it('l\'elenco finisce nel registro delle letture', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    await client(b, anna.cookie).get('/api/persone');
    expect((b.sqlite.prepare("SELECT COUNT(*) AS n FROM registro_accessi WHERE azione = 'lettura' AND risorsa = 'persone'").get() as { n: number }).n).toBe(1);
  });
});
