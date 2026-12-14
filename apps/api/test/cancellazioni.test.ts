/*
 * Cancellazione vera (doc 19, blocco 2): dopo aver eliminato una persona, o cancellato un account, non deve restare
 * niente. Non basta che l'API risponda 200: si guardano TUTTE le tabelle con `persona_id` e tutto il bucket.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INFORMATIVA_ASSISTITO, Persona, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, codiceConferma, dopoGiorni, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { b = nuovoBanco(); });
afterEach(() => vi.unstubAllGlobals());

const PDF = (n: number) => new TextEncoder().encode(`%PDF-1.4\n% prova ${n}\n%%EOF`);
const PNG = 'data:image/png;base64,' + btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array.from({ length: 40 }, (_, i) => i)));
const JPEG = 'data:image/jpeg;base64,' + btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, ...Array.from({ length: 40 }, (_, i) => (i * 7) % 256)));

/** Tutte le tabelle che hanno una colonna persona_id. */
const tabellePersona = () => (b.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[])
  .map((t) => t.name).filter((t) => (b.sqlite.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).some((c) => c.name === 'persona_id'));
const restano = (personaId: string) => Object.fromEntries(tabellePersona()
  .map((t) => [t, (b.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE persona_id = ?`).get(personaId) as { n: number }).n]).filter(([, n]) => n));
const fileSotto = async (prefisso: string) => (await b.env.FILES.list({ prefix: prefisso })).objects.length;

/** Una persona con un po' di tutto: consenso con prova e file, visite con referto, medicine, valori, impegni, diagnosi. */
async function piena(c: ReturnType<typeof client>, io: string, spazio?: string) {
  const p = Persona.parse(await (await c.post('/api/persone', { nome: 'Giulio', cognome: 'Bianchi', nato: '1950-03-12', senza_cf: true, base_giuridica: 'consenso_interessato',
    versione_documento: VERSIONI_DOCUMENTI.dati_salute, bozza: true, ...(spazio ? { spazio_id: spazio } : {}) })).json());
  const P = `/api/persone/${p.id}`;
  expect((await c.post(`${P}/consenso/firma`, { versione: INFORMATIVA_ASSISTITO.versione, autorizzati: [{ utente_id: io, ruolo: 'titolare' }], firma: PNG, documento: JPEG, controlli: { persona_presente: true } })).status).toBe(201);
  const ev = (await (await c.post(`${P}/eventi`, { tipo: 'visita', data: '2026-11-02', tit: 'Visita cardiologica' })).json()) as { id: string };
  expect((await c.carica(`/api/eventi/${ev.id}/allegati?nome=referto.pdf`, PDF(1))).status).toBe(201);
  expect((await c.carica(`${P}/documenti?nome=esenzione.pdf&tipo_doc=esenzione&etichetta=Esenzione`, PDF(2))).status).toBe(201);
  const fa = (await (await c.post(`${P}/farmaci`, { nome: 'Ramipril', orari: ['08:00'] })).json()) as { id: string };
  expect((await c.post(`/api/farmaci/${fa.id}/fasi`, { dal: '2026-12-20', dose: '½ compressa' })).status).toBe(201);
  expect((await c.post(`${P}/agenda`, { tipo: 'visita', tit: 'Controllo', data: '2027-02-01' })).status).toBe(201);
  expect((await c.post(`${P}/condizioni`, { nome: 'Pressione alta', area: 'cardio', dal: '2025-01-01' })).status).toBe(201);
  expect((await c.post(`${P}/medici`, { nome: 'Dott.ssa Prova' })).status).toBe(201);
  expect((await c.patch(`${P}/profilo`, { allergie: 'nessuna', emergenza: [{ nome: 'Anna', tel: '000' }] })).status).toBe(200);
  /* un file in R2 senza riga (un caricamento interrotto): deve sparire anche lui */
  await b.env.FILES.put(`persone/${p.id}/allegati/orfano.pdf`, PDF(3));
  return p;
}

describe('eliminare una persona', () => {
  it('non resta niente: righe in tutte le tabelle (salvo consensi e registro) e file sotto persone/<id>/', async () => {
    const u = await entraConConsensi(b, 'anna@esempio.it');
    const c = client(b, u.cookie);
    const p = await piena(c, u.io.id);
    expect(Object.keys(restano(p.id)).length).toBeGreaterThan(6);
    expect(await fileSotto(`persone/${p.id}/`)).toBeGreaterThanOrEqual(5);
    /* una scheda con dati non si elimina col solo nome: serve confermare chi sei, poi 7 giorni (19 · blocco 2 bis) */
    expect((await c.del(`/api/persone/${p.id}`, { conferma: 'giulio' })).status).toBe(403);
    expect((await c.del(`/api/persone/${p.id}`, { prova: await codiceConferma(b, c) })).status).toBe(202);
    await dopoGiorni(b, 8);
    const r = restano(p.id);
    /* restano le prove: il consenso, il registro e la richiesta (chi ha chiesto e quando), senza contenuti */
    expect(Object.keys(r).sort()).toEqual(['consensi', 'registro_accessi', 'richieste_gestione']);
    expect(await fileSotto(`persone/${p.id}/`)).toBe(0);
    /* il consenso resta come prova, revocato, senza dati sanitari */
    const k = b.sqlite.prepare("SELECT revocato, prova FROM consensi WHERE persona_id = ? AND prova <> ''").get(p.id) as { revocato: string | null; prova: string };
    expect(k.prova).toBe('firma_grafica');
    expect(k.revocato).not.toBeNull();
    /* nel registro nessun contenuto: solo azioni e riferimenti */
    const testi = (b.sqlite.prepare('SELECT * FROM registro_accessi WHERE persona_id = ?').all(p.id) as Record<string, unknown>[]).map((x) => JSON.stringify(x)).join(' ');
    expect(testi).not.toMatch(/Ramipril|Pressione|cardiologica|nessuna|Giulio|Bianchi/);
  });
});

describe('cancellare l’account', () => {
  it('con il codice: si elimina dove sei l’unico responsabile, si esce dagli altri; resta solo un pseudonimo', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const ca = client(b, anna.cookie);
    const giulio = await piena(ca, anna.io.id);
    /* Anna aiuta anche nella famiglia di Marco */
    const marco = await entraConConsensi(b, 'marco@esempio.it');
    const cm = client(b, marco.cookie);
    const lucia = Persona.parse(await (await cm.post('/api/persone', { nome: 'Lucia', cognome: 'Neri', nato: '1945-01-01', senza_cf: true, base_giuridica: 'consenso_interessato',
      versione_documento: VERSIONI_DOCUMENTI.dati_salute })).json());
    b.sqlite.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto) VALUES (?, ?, 'caregiver', ?)").run(lucia.spazio_id, anna.io.id, new Date().toISOString());

    const piano = (await (await ca.get('/api/auth/cancella')).json()) as { elimina: { id: string }[]; esci: { id: string }[] };
    expect(piano.elimina.map((x) => x.id)).toEqual([giulio.spazio_id]);
    expect(piano.esci.map((x) => x.id)).toEqual([lucia.spazio_id]);
    const { codice } = await codiceConferma(b, ca);
    expect((await ca.post('/api/auth/cancella', { prova: { codice: codice === '000000' ? '111111' : '000000' } })).status).toBe(403);
    const r = await ca.post('/api/auth/cancella', { prova: { codice } });
    expect(r.status).toBe(202);
    /* 7 giorni per ripensarci: si entra ancora, e si può annullare */
    expect((await ca.get('/api/auth/io')).status).toBe(200);
    expect(((await (await ca.get('/api/auth/cancella')).json()) as { richiesta: unknown }).richiesta).not.toBeNull();
    await dopoGiorni(b, 8);

    expect(Object.keys(restano(giulio.id)).sort()).toEqual(['consensi', 'registro_accessi']);
    expect(await fileSotto(`persone/${giulio.id}/`)).toBe(0);
    expect(b.sqlite.prepare('SELECT 1 FROM spazi WHERE id = ?').get(giulio.spazio_id)).toBeUndefined();
    /* la famiglia di Marco resta, senza Anna */
    expect(b.sqlite.prepare('SELECT 1 FROM persone WHERE id = ?').get(lucia.id)).toBeDefined();
    for (const t of ['membri', 'sessioni', 'passkey', 'parentele', 'richieste_accesso']) {
      expect([t, (b.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE utente_id = ?`).get(anna.io.id) as { n: number }).n]).toEqual([t, 0]);
    }
    expect((b.sqlite.prepare('SELECT COUNT(*) AS n FROM inviti WHERE creato_da = ?').get(anna.io.id) as { n: number }).n).toBe(0);
    expect((b.sqlite.prepare("SELECT COUNT(*) AS n FROM codici_accesso WHERE email = 'anna@esempio.it'").get() as { n: number }).n).toBe(0);
    /* al posto dell'utente: un pseudonimo, nessuna email né nome */
    const u = b.sqlite.prepare('SELECT email, nome, stato FROM utenti WHERE id = ?').get(anna.io.id) as { email: string; nome: string; stato: string };
    expect(u.stato).toBe('cancellato');
    expect(u.nome).toBe('');
    expect(u.email).not.toContain('anna');
    expect(JSON.stringify(b.sqlite.prepare('SELECT * FROM consensi WHERE utente_id = ?').all(anna.io.id))).not.toContain('anna@');
    /* la vecchia sessione non entra più; la stessa email può ricominciare da zero */
    expect((await ca.get('/api/auth/io')).status).toBe(401);
    const di_nuovo = await entraConConsensi(b, 'anna@esempio.it');
    expect(di_nuovo.io.id).not.toBe(anna.io.id);
  });
});

describe('caricamenti', () => {
  it('la descrizione del file nell’indirizzo è rifiutata', async () => {
    const u = await entraConConsensi(b, 'anna@esempio.it');
    const c = client(b, u.cookie);
    const p = Persona.parse(await (await c.post('/api/persone', { nome: 'Giulio', cognome: 'Bianchi', nato: '1950-03-12', senza_cf: true, base_giuridica: 'consenso_interessato',
      versione_documento: VERSIONI_DOCUMENTI.dati_salute })).json());
    const { app } = await import('../src/index');
    const r = await app.request(`/api/persone/${p.id}/documenti?nome=referto.pdf`, { method: 'POST', headers: { Cookie: u.cookie, Origin: 'http://localhost', 'Content-Type': 'application/octet-stream' }, body: PDF(9) }, b.env);
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ errore: 'La descrizione del file va nell’intestazione, non nell’indirizzo' });
  });
});
