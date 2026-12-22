/*
 * Copie di sicurezza (doc 19, blocco 6): cifrate, illeggibili senza la chiave privata, e ripristinabili.
 * La prova di ripristino è completa: copia del giorno -> decifrata -> SQL -> database nuovo -> stessi dati.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import { Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, codiceConferma, dopoGiorni, entraConConsensi, nuovoBanco, r2Locale, type Banco } from './aiuti';
import { d1Locale } from './d1-locale';
// @ts-expect-error: script in JavaScript, senza tipi
import { decifra, sqlDaCopia } from '../../../scripts/leggi-copia.mjs';

let b: Banco;
let copie: ReturnType<typeof r2Locale>;
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
beforeEach(() => { b = nuovoBanco(); copie = r2Locale(); b.env.COPIE = copie.r2; b.env.BACKUP_CHIAVE_PUBBLICA = publicKey; });
afterEach(() => vi.unstubAllGlobals());

const PDF = new TextEncoder().encode('%PDF-1.4\n% referto di prova\n%%EOF');
async function leggi(chiave: string): Promise<Uint8Array> {
  const o = copie.oggetti.get(chiave);
  if (!o) throw new Error('manca ' + chiave);
  return decifra(privateKey, o.byte) as Promise<Uint8Array>;
}

async function prepara() {
  const u = await entraConConsensi(b, 'anna@esempio.it');
  const c = client(b, u.cookie);
  const s = Spazio.parse(await (await c.post('/api/spazi', { nome: 'Famiglia' })).json());
  const p = Persona.parse(await (await c.post(`/api/spazi/${s.id}/persone`, { nome: 'Mario', cognome: 'Rossi', nato: '1950-03-12', senza_cf: true,
    base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute })).json());
  const al = (await (await c.carica(`/api/persone/${p.id}/documenti?nome=referto.pdf&etichetta=Referto`, PDF)).json()) as { id: string };
  await c.post(`/api/persone/${p.id}/farmaci`, { nome: 'Ramipril', orari: ['08:00'] });
  return { c, p, al };
}

describe('copie dei file', () => {
  it('ogni file caricato ha una copia cifrata: illeggibile così com’è, identica con la chiave privata', async () => {
    const { p } = await prepara();
    const chiavi = [...copie.oggetti.keys()].filter((k) => k.startsWith('file/'));
    expect(chiavi).toHaveLength(1);
    expect(chiavi[0]).toMatch(new RegExp(`^file/persone/${p.id}/.+\\.qcb$`));
    const grezzo = copie.oggetti.get(chiavi[0]!)!.byte;
    expect(Buffer.from(grezzo).includes(Buffer.from('referto di prova'))).toBe(false);
    expect(new TextDecoder().decode(await leggi(chiavi[0]!))).toContain('referto di prova');
  });

  it('i file caricati prima delle copie si recuperano col lavoro programmato', async () => {
    b.env.COPIE = undefined;
    const { p } = await prepara();
    b.env.COPIE = copie.r2;
    expect([...copie.oggetti.keys()].filter((k) => k.startsWith('file/'))).toEqual([]);
    await dopoGiorni(b, 0);
    const k = [...copie.oggetti.keys()].filter((x) => x.startsWith(`file/persone/${p.id}/`));
    expect(k).toHaveLength(1);
    expect(new TextDecoder().decode(await leggi(k[0]!))).toContain('referto di prova');
  });

  it('eliminata la persona, le copie dei suoi file spariscono subito', async () => {
    const { c, p } = await prepara();
    await c.del(`/api/persone/${p.id}`, { prova: await codiceConferma(b, c) });
    await dopoGiorni(b, 8);
    expect([...copie.oggetti.keys()].filter((k) => k.startsWith(`file/persone/${p.id}/`))).toEqual([]);
  });
});

describe('copia del database e ripristino', () => {
  it('una copia al giorno; decifrata e rimessa in un database vuoto, i dati sono gli stessi', async () => {
    const { p } = await prepara();
    const tutte = (b.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((x) => x.name);
    const prima = Object.fromEntries(tutte.map((t) => [t, (b.sqlite.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get() as { n: number }).n]));
    const r = await dopoGiorni(b, 0);
    expect(r.copia).toMatch(/^db\/\d{4}-\d{2}-\d{2}\.qcb$/);
    expect((await dopoGiorni(b, 0)).copia).toBeNull();   // lo stesso giorno non si ripete
    const dump = JSON.parse(new TextDecoder().decode(await leggi(r.copia!))) as { formato: string; tabelle: Record<string, unknown[]> };
    expect(dump.formato).toBe('quadro-db-1');
    expect(Buffer.from(copie.oggetti.get(r.copia!)!.byte).includes(Buffer.from('Ramipril'))).toBe(false);

    /* ripristino in un database nuovo (migrazioni applicate, nessun dato) */
    const nuovo = d1Locale();
    nuovo.sqlite.exec('BEGIN;' + sqlDaCopia(dump) + 'COMMIT;');   // D1 esegue il file in una transazione: qui la si apre a mano
    const conta = (db: typeof b.sqlite, t: string) => (db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get() as { n: number }).n;
    /* tutte le righe della copia, e gli stessi numeri di prima (il lavoro programmato, che copia per ultimo, scrive solo registro e sigilli) */
    for (const [t, righe] of Object.entries(dump.tabelle)) {
      expect([t, conta(nuovo.sqlite, t)]).toEqual([t, righe.length]);
      if (!/^(registro_accessi|sigilli)/.test(t)) expect([t, righe.length]).toEqual([t, prima[t]]);
    }
    expect(nuovo.sqlite.prepare('SELECT nome FROM farmaci WHERE persona_id = ?').get(p.id)).toEqual({ nome: 'Ramipril' });
    expect((nuovo.sqlite.prepare('PRAGMA foreign_key_check').all() as unknown[]).length).toBe(0);

    /* una persona eliminata dopo la copia non torna con il ripristino */
    const senza = d1Locale();
    senza.sqlite.exec('BEGIN;' + sqlDaCopia(dump, { senza: [p.id] }) + 'COMMIT;');
    expect(conta(senza.sqlite, 'persone')).toBe(0);
    expect(conta(senza.sqlite, 'farmaci')).toBe(0);
  });

  it('compressa; e se da due giorni non ce n’è una nuova, chi amministra lo sa (una volta al giorno)', async () => {
    await prepara();
    const k = (await dopoGiorni(b, 0)).copia!;
    expect((await leggi(k)).byteLength).toBeGreaterThan(copie.oggetti.get(k)!.byte.byteLength * 2);
    const vera = copie.r2.put.bind(copie.r2);
    copie.r2.put = (async () => { throw new Error('spento'); }) as typeof vera;
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 3 * 86_400_000 });
    await dopoGiorni(b, 0); await dopoGiorni(b, 0);
    vi.useRealTimers();
    expect(b.posta.filter((m) => /copie di sicurezza sono ferme/.test(m.oggetto))).toHaveLength(1);
    copie.r2.put = vera;
  });

  it('un database grande si legge a pagine: la copia è la stessa', async () => {
    await prepara();
    const k = (await dopoGiorni(b, 0)).copia!;
    const testo = async () => { const d = JSON.parse(new TextDecoder().decode(await leggi(k))) as { tabelle: Record<string, unknown[]> }; delete d.tabelle.registro_accessi; delete d.tabelle.registro_sigilli; return d.tabelle; };
    const intera = await testo();
    copie.oggetti.delete(k);
    const vera = b.env.DB.prepare.bind(b.env.DB);
    b.env.DB.prepare = ((q: string) => {
      const p = vera(q);
      if (!q.startsWith('SELECT name FROM sqlite_master')) return p;
      return { all: async () => { const r = await p.all(); return { ...r, meta: { ...r.meta, size_after: 900 * 1024 * 1024 } }; } };
    }) as typeof vera;
    const { copiaDatabase } = await import('../src/copie');
    expect(await copiaDatabase(b.env)).toBe(k);
    expect(await testo()).toEqual(intera);
  });

  it('senza bucket o senza chiave non si copia niente e niente si rompe', async () => {
    b.env.COPIE = undefined;
    await prepara();
    expect((await dopoGiorni(b, 0)).copia).toBeNull();
  });
});
