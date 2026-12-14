/*
 * Il cestino (doc 19, blocco 2 bis; mockup Del11): ciò che si toglie resta 30 giorni e si rimette.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, dopoGiorni, entraConConsensi, nuovoBanco, type Banco } from './aiuti';
import { FIGLI } from '../src/cestino';

let b: Banco;
beforeEach(() => { b = nuovoBanco(); });
afterEach(() => vi.unstubAllGlobals());

const conta = (t: string, dove = '1') => (b.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE ${dove}`).get() as { n: number }).n;

async function prepara() {
  const anna = await entraConConsensi(b, 'anna@esempio.it');
  const c = client(b, anna.cookie);
  const spazio = Spazio.parse(await (await c.post('/api/spazi', { nome: 'Famiglia Rossi' })).json());
  const p = Persona.parse(await (await c.post(`/api/spazi/${spazio.id}/persone`, {
    nome: 'Mario', cognome: 'Rossi', nato: '1950-03-12', senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute,
  })).json());
  return { anna, c, spazio, p };
}

describe('la mappa dei riferimenti', () => {
  it('coincide con lo schema: ogni tabella che il cestino copia e chi la richiama', () => {
    const daSchema: Record<string, [string, string, string, string][]> = {};
    const tab = (b.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name);
    for (const t of tab) for (const f of b.sqlite.prepare(`PRAGMA foreign_key_list(${t})`).all() as { table: string; from: string; to: string | null; on_delete: string }[]) {
      (daSchema[f.table] ??= []).push([t, f.from, f.to ?? 'id', f.on_delete === 'CASCADE' ? 'cascata' : f.on_delete === 'SET NULL' ? 'null' : f.on_delete]);
    }
    /* tutte le tabelle raggiungibili a cascata dalle sei del cestino */
    const viste = new Set<string>();
    const pila = ['eventi', 'allegati', 'farmaci', 'scadenze', 'misure', 'problemi'];
    while (pila.length) {
      const t = pila.pop()!;
      if (viste.has(t)) continue;
      viste.add(t);
      for (const a of daSchema[t] ?? []) if (a[3] === 'cascata') pila.push(a[0]);
    }
    for (const t of viste) {
      const attesi = (daSchema[t] ?? []).filter((a) => a[0] !== 'cestino' && a[0] !== 'avvisi_cestino').map((a) => a.join('.')).sort();
      expect([t, (FIGLI[t] ?? []).map((a) => a.join('.')).sort()]).toEqual([t, attesi]);
    }
  });
});

describe('togliere e rimettere', () => {
  it('un passo con documento e valori va nel cestino e torna com’era, file compreso', async () => {
    const { c, p } = await prepara();
    const P = `/api/persone/${p.id}`;
    const visita = (await (await c.post(`${P}/eventi`, { tipo: 'visita', data: '2026-11-01', tit: 'Visita cardiologica' })).json()) as { id: string };
    const esame = (await (await c.post(`${P}/eventi`, { tipo: 'esame', data: '2026-11-05', tit: 'Prelievo', origine_id: visita.id })).json()) as { id: string };
    const al = (await (await c.carica(`/api/eventi/${esame.id}/allegati?nome=referto.pdf`, new TextEncoder().encode('%PDF-1.4 x'))).json()) as { id: string };
    expect((await c.del(`/api/eventi/${esame.id}`)).status).toBe(200);
    expect(conta('eventi', `id = '${esame.id}'`)).toBe(0);
    expect(conta('allegati')).toBe(0);
    expect(b.file.size).toBe(1);
    const lista = (await (await c.get(`${P}/cestino`)).json()) as { id: string; tabella: string; titolo: string; tolto_nome: string }[];
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ tabella: 'eventi', titolo: 'Prelievo · 2026-11-05', tolto_nome: 'tu' });
    expect((await c.post(`/api/cestino/${lista[0]!.id}/rimetti`)).status).toBe(200);
    expect(b.sqlite.prepare('SELECT origine_id, tit FROM eventi WHERE id = ?').get(esame.id)).toEqual({ origine_id: visita.id, tit: 'Prelievo' });
    expect((await c.get(`/api/allegati/${al.id}`)).status).toBe(200);
    expect(await (await c.get(`${P}/cestino`)).json()).toEqual([]);
    expect((await c.post(`/api/cestino/${lista[0]!.id}/rimetti`)).status).toBe(409);
    /* rimesso, il file non sparisce col lavoro programmato */
    await dopoGiorni(b, 31);
    expect(b.file.size).toBe(1);
  });

  it('una medicina con le sue dosi torna; dopo 30 giorni sparisce davvero', async () => {
    const { c, p } = await prepara();
    const f = (await (await c.post(`/api/persone/${p.id}/farmaci`, { nome: 'Ramipril', orari: ['08:00'] })).json()) as { id: string };
    expect((await c.post(`/api/farmaci/${f.id}/fasi`, { dal: '2026-12-20', dose: '½ compressa' })).status).toBe(201);
    expect((await c.del(`/api/farmaci/${f.id}`)).status).toBe(200);
    expect(conta('farmaci_fasi')).toBe(0);
    const [x] = (await (await c.get(`/api/persone/${p.id}/cestino`)).json()) as { id: string }[];
    expect((await c.post(`/api/cestino/${x!.id}/rimetti`)).status).toBe(200);
    expect(conta('farmaci_fasi')).toBe(1);
    expect((await c.del(`/api/farmaci/${f.id}`)).status).toBe(200);
    const [y] = (await (await c.get(`/api/persone/${p.id}/cestino`)).json()) as { id: string }[];
    await dopoGiorni(b, 31);
    expect(conta('cestino', `id = '${y!.id}'`)).toBe(0);
    expect((await c.post(`/api/cestino/${y!.id}/rimetti`)).status).toBe(404);
  });

  it('chi guarda soltanto non rimette', async () => {
    const { c, spazio, p } = await prepara();
    const m = await entraConConsensi(b, 'marco@esempio.it');
    b.sqlite.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto) VALUES (?, ?, 'lettore', ?)").run(spazio.id, m.io.id, new Date().toISOString());
    const sc = (await (await c.post(`/api/persone/${p.id}/agenda`, { tipo: 'visita', tit: 'Controllo', data: '2027-02-01' })).json()) as { id: string };
    await c.del(`/api/agenda/${sc.id}`);
    const cm = client(b, m.cookie);
    const [x] = (await (await cm.get(`/api/persone/${p.id}/cestino`)).json()) as { id: string }[];
    expect((await cm.post(`/api/cestino/${x!.id}/rimetti`)).status).toBe(403);
  });

  it('oltre 10 cose tolte in un giorno: un avviso agli altri responsabili, uno solo', async () => {
    const { c, spazio, p } = await prepara();
    const luca = await entraConConsensi(b, 'luca@esempio.it');
    b.sqlite.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto, titolare_dal) VALUES (?, ?, 'titolare', ?, ?)").run(spazio.id, luca.io.id, new Date().toISOString(), new Date().toISOString());
    const avvisi = () => b.posta.filter((m) => m.a === 'luca@esempio.it' && m.oggetto === 'Molte cose tolte da una scheda che segui').length;
    for (let i = 0; i < 12; i++) {
      const sc = (await (await c.post(`/api/persone/${p.id}/agenda`, { tipo: 'visita', tit: `Controllo ${i}`, data: '2027-02-01' })).json()) as { id: string };
      await c.del(`/api/agenda/${sc.id}`);
      expect([i, avvisi()]).toEqual([i, i < 10 ? 0 : 1]);
    }
    expect(b.posta.filter((m) => m.oggetto === 'Molte cose tolte da una scheda che segui').map((m) => m.testo).join(' ')).not.toMatch(/Mario|Controllo/);
  });
});
