/*
 * Scaricare i propri dati (doc 19, blocco 3): niente deve mancare, niente di segreto deve uscire.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';
import { ESCLUSE, FIGLIE, TABELLE_PERSONA } from '../src/esporta';

let b: Banco;
beforeEach(() => { b = nuovoBanco(); });
afterEach(() => vi.unstubAllGlobals());

type Esportazione = { formato: string; persona_id: string; tabelle: Record<string, Record<string, unknown>[]>; file: { id: string; scarica: string }[] };

describe('la mappa delle tabelle', () => {
  it('coincide con lo schema: ogni tabella con persona_id è esportata o esclusa di proposito; le figlie senza persona_id ci sono', () => {
    const tab = (b.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name);
    const conP = tab.filter((t) => (b.sqlite.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).some((c) => c.name === 'persona_id'));
    expect([...TABELLE_PERSONA, ...ESCLUSE].sort()).toEqual(conP.sort());
    const figlie = new Set<string>();
    for (const t of tab) {
      if (conP.includes(t) || t === 'persone') continue;
      for (const f of b.sqlite.prepare(`PRAGMA foreign_key_list(${t})`).all() as { table: string; on_delete: string }[]) {
        if (conP.includes(f.table) && f.on_delete === 'CASCADE') figlie.add(t);
      }
    }
    expect([...figlie].sort()).toEqual(Object.keys(FIGLIE).sort());
  });
});

describe('esportare una persona', () => {
  it('tutto ciò che c’è, senza impronte segrete; resta nel registro e gli altri responsabili lo sanno', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const c = client(b, anna.cookie);
    const s = Spazio.parse(await (await c.post('/api/spazi', { nome: 'Famiglia' })).json());
    const p = Persona.parse(await (await c.post(`/api/spazi/${s.id}/persone`, { nome: 'Mario', cognome: 'Rossi', nato: '1950-03-12', senza_cf: true,
      base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute })).json());
    const P = `/api/persone/${p.id}`;
    const ev = (await (await c.post(`${P}/eventi`, { tipo: 'visita', data: '2026-11-02', tit: 'Visita cardiologica' })).json()) as { id: string };
    await c.carica(`/api/eventi/${ev.id}/allegati?nome=referto.pdf`, new TextEncoder().encode('%PDF-1.4 x'));
    const fa = (await (await c.post(`${P}/farmaci`, { nome: 'Ramipril', orari: ['08:00'] })).json()) as { id: string };
    await c.post(`/api/farmaci/${fa.id}/fasi`, { dal: '2026-12-20', dose: '½ compressa' });
    await c.post(`${P}/condizioni`, { nome: 'Pressione alta', area: 'cardio' });
    const luca = await entraConConsensi(b, 'luca@esempio.it');
    b.sqlite.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto) VALUES (?, ?, 'caregiver', ?)").run(p.spazio_id, luca.io.id, new Date().toISOString());
    const giulia = await entraConConsensi(b, 'giulia@esempio.it');
    b.sqlite.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto, titolare_dal) VALUES (?, ?, 'titolare', ?, ?)").run(p.spazio_id, giulia.io.id, new Date().toISOString(), new Date().toISOString());

    expect((await client(b, luca.cookie).get(`${P}/esporta`)).status).toBe(403);
    const r = await c.get(`${P}/esporta`);
    expect(r.status).toBe(200);
    const e = (await r.json()) as Esportazione;
    expect(e.formato).toBe('quadro-esportazione-1');
    /* ogni riga della persona c'è: per persona_id, e per le tabelle figlie */
    for (const t of TABELLE_PERSONA) {
      const n = (b.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE persona_id = ?`).get(p.id) as { n: number }).n;
      /* nel registro, dopo, c'è anche la riga di questa esportazione */
      expect([t, e.tabelle[t]?.length ?? 0]).toEqual([t, t === 'registro_accessi' ? n - 1 : n]);
    }
    expect(e.tabelle.farmaci_fasi?.length).toBeGreaterThan(0);
    expect(e.tabelle.persone?.[0]).toMatchObject({ id: p.id, nome: 'Mario' });
    expect(JSON.stringify(e)).not.toMatch(/_hash"|_hmac"/);
    /* i file: uno per allegato, scaricabili */
    expect(e.file).toHaveLength(1);
    expect((await c.get(e.file[0]!.scarica)).status).toBe(200);
    /* registro e avviso (solo agli altri responsabili, senza nomi) */
    expect((b.sqlite.prepare("SELECT COUNT(*) AS n FROM registro_accessi WHERE azione = 'esportazione' AND persona_id = ?").get(p.id) as { n: number }).n).toBe(1);
    const avvisi = b.posta.filter((m) => m.oggetto === 'Sono stati scaricati i dati di una scheda che segui');
    expect(avvisi.map((m) => m.a)).toEqual(['giulia@esempio.it']);
    expect(avvisi[0]!.testo).not.toMatch(/Mario|Rossi|Anna/);
  });
});

describe('esportare il proprio account', () => {
  it('i propri dati, senza token né impronte', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const c = client(b, anna.cookie);
    await c.post('/api/persone', { nome: 'Mario', cognome: 'Rossi', nato: '1950-03-12', senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute });
    const e = (await (await c.get('/api/auth/esporta')).json()) as Record<string, unknown>;
    expect(e).toMatchObject({ formato: 'quadro-esportazione-1', account: { email: 'anna@esempio.it' } });
    expect((e.consensi as unknown[]).length).toBeGreaterThan(0);
    expect((e.famiglie as unknown[]).length).toBe(1);
    expect(JSON.stringify(e)).not.toMatch(/token|_hash|chiave_pubblica/);
  });
});
