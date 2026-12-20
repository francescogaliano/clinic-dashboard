/*
 * Stress test di sicurezza (19/12/2026): nessuno vede o tocca i dati di un altro.
 *
 * Anna ha una famiglia intera (la famiglia inventata, resa «vera» togliendo la marca di prova) e un allegato.
 * Bruno è un utente qualsiasi, con la sua scheda. Per OGNI rotta dell'API, Bruno prova tutti gli identificativi
 * di Anna (uno per tabella) in ogni parametro dell'indirizzo, con un corpo vuoto e con un corpo che punta ai dati
 * di Anna. Due giudici:
 *  1. nessuna risposta contiene un identificativo di Anna che Bruno non ha mandato, né il nome di una sua scheda;
 *  2. nel database e nei file nessuna riga di Anna cambia, sparisce o viene agganciata da una riga nuova.
 * Poi lo stesso con Carla, a cui Anna ha dato la sola lettura: non deve poter scrivere niente.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { app } from '../src/index';
import { VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco, type Utente } from './aiuti';

/* tabelle di servizio: cambiano a ogni richiesta (registro, sessioni, limiti) e non sono dati di Anna */
const DI_SERVIZIO = new Set(['registro_accessi', 'sessioni', 'codici_accesso', 'tentativi', 'limiti', 'errori', 'd1_migrations',
  'sigilli_registro', 'invii', 'chiamate_ai', 'pannello_aperture', 'sfide_passkey', 'notifiche_inviate', 'segnalazioni']);

const UNICO = /^[a-z]{1,6}_[A-Za-z0-9_-]{10,}$/;
let b: Banco;
let anna: Utente, bruno: Utente, carla: Utente;
let idAnna: Set<string>;
let candidati: string[];
let nomiAnna: string[];
let personaLetta: string;
let violazioni: string[] = [];

const tabelle = () => (b.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all() as { name: string }[])
  .map((t) => t.name).filter((t) => !DI_SERVIZIO.has(t));

/** Ogni riga del database, come testo, per tabella. */
function fotografia(): Map<string, Set<string>> {
  const f = new Map<string, Set<string>>();
  for (const t of tabelle()) f.set(t, new Set((b.sqlite.prepare(`SELECT * FROM "${t}"`).all() as object[]).map((r) => JSON.stringify(r))));
  return f;
}
const tocca = (riga: string, ids: Set<string>) => [...ids].some((id) => riga.includes(`"${id}"`));

function confronta(prima: Map<string, Set<string>>, dopo: Map<string, Set<string>>, ids: Set<string>, chi: string) {
  for (const [t, righe] of prima) {
    const ora = dopo.get(t) ?? new Set();
    for (const r of righe) if (!ora.has(r) && tocca(r, ids)) violazioni.push(`${chi}: riga di Anna cambiata o tolta in ${t}: ${r.slice(0, 160)}`);
    for (const r of ora) if (!righe.has(r) && tocca(r, ids)) violazioni.push(`${chi}: riga nuova agganciata ai dati di Anna in ${t}: ${r.slice(0, 160)}`);
  }
}

const rotte = [...new Set(app.routes
  .filter((r) => r.path.startsWith('/api/') && !r.path.endsWith('*') && r.method !== 'ALL')
  .map((r) => `${r.method} ${r.path}`))]
  /* uscire o cancellare il proprio account toglie l'utente che prova; queste rotte agiscono solo su di sé (hanno le loro prove) */
  .filter((r) => !/^POST \/api\/(auth\/esci|esci|auth\/cancella|sviluppo\/ricomincia)$/.test(r));

beforeAll(async () => {
  b = nuovoBanco();
  anna = await entraConConsensi(b, 'anna@esempio.it');
  bruno = await entraConConsensi(b, 'bruno@esempio.it');
  carla = await entraConConsensi(b, 'carla@esempio.it');
  const ca = client(b, anna.cookie);
  expect((await ca.post('/api/famiglia-di-prova', {})).status).toBeLessThan(300);
  b.sqlite.exec('UPDATE spazi SET prova = 0');
  const persone = b.sqlite.prepare('SELECT id, nome FROM persone ORDER BY creato').all() as { id: string; nome: string }[];
  personaLetta = persone[0]!.id;
  expect((await ca.carica(`/api/persone/${personaLetta}/documenti?nome=referto.pdf&tipo_doc=esenzione&etichetta=Esenzione&data_doc=2026-01-15`, new TextEncoder().encode('%PDF-1.7\n%%EOF\n'))).status).toBeLessThan(300);
  /* Bruno ha la sua scheda, così è un utente vero e non uno appena arrivato */
  const cb = client(b, bruno.cookie);
  const fam = await (await cb.post('/api/spazi', { nome: 'Casa di Bruno' })).json() as { id: string };
  const pb = await cb.post(`/api/spazi/${fam.id}/persone`, { nome: 'Nonno', cognome: 'Rossi', nato: '1940-01-01', senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute });
  expect(pb.status, await pb.clone().text()).toBe(201);

  /* tutti gli identificativi di Anna: ogni valore «id» o «*_id» di ogni riga che porta a lei */
  const fam0 = b.sqlite.prepare('SELECT spazio_id AS s FROM persone WHERE id = ?').get(personaLetta) as { s: string };
  const seme = new Set<string>([anna.io.id, fam0.s, ...persone.map((p) => p.id)]);
  const tutte = tabelle();
  let cambiato = true;
  const perTabella = new Map<string, string>();
  while (cambiato) {
    cambiato = false;
    for (const t of tutte) for (const r of b.sqlite.prepare(`SELECT * FROM "${t}"`).all() as Record<string, unknown>[]) {
      /* solo identificativi unici (prefisso_casuale): «cardio» o un codice del catalogo sono uguali per tutti */
      const valori = Object.entries(r).filter(([k, v]) => typeof v === 'string' && (k === 'id' || k.endsWith('_id')) && UNICO.test(v)).map(([, v]) => v as string);
      if (!valori.some((v) => seme.has(v))) continue;
      for (const v of valori) if (!seme.has(v) && v !== bruno.io.id && v !== carla.io.id) { seme.add(v); cambiato = true; }
      if (typeof r.id === 'string' && !perTabella.has(t)) perTabella.set(t, r.id);
    }
  }
  idAnna = seme;
  candidati = [...new Set([...perTabella.values(), fam0.s, ...persone.map((p) => p.id), anna.io.id])];
  nomiAnna = persone.map((p) => p.nome).filter((n) => n.length >= 4);
  /* Carla: Anna le ha dato la sola lettura sulla sua famiglia (scritto qui come lo scrive accessi.ts, senza passare dai permessi della persona) */
  b.sqlite.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, solo_emergenze, aggiunto, aggiunto_da) VALUES (?, ?, 'lettore', 0, ?, ?)").run(fam0.s, carla.io.id, new Date().toISOString(), anna.io.id);
  expect((await client(b, carla.cookie).get(`/api/persone/${personaLetta}`)).status).toBe(200);
}, 60_000);

afterAll(() => vi.unstubAllGlobals());

async function prova(chi: Utente, nome: string, scrive: boolean) {
  let richieste = 0;
  const leggibili = nome === 'Carla' ? idAnna : new Set<string>();
  for (const r of rotte) {
    const [metodo, percorso] = r.split(' ') as [string, string];
    if (nome === 'Carla' && metodo === 'GET') continue; /* Carla può leggere la sua scheda: qui conta solo che non scriva */
    const parametri = percorso.match(/:[a-zA-Z]+/g) ?? [];
    const valori = parametri.length ? candidati : ['-'];
    for (const v of valori) {
      const url = percorso.replace(/:[a-zA-Z]+/g, (_m, i: number) => (i === percorso.indexOf(':') && percorso.startsWith('/api/persone/') && parametri.length > 1 ? (nome === 'Carla' ? personaLetta : candidati[0]!) : v));
      const corpi: unknown[] = metodo === 'GET' || metodo === 'DELETE' ? [undefined] : [{}, Object.fromEntries(
        ['id', 'persona_id', 'evento_id', 'origine_id', 'allegato_id', 'area_id', 'collegato_id', 'parametro_id', 'percorso_id', 'famiglia_id', 'spazio_id', 'utente_id', 'farmaco_id', 'visita_id', 'documento_id']
          .map((k) => [k, v === '-' ? candidati[0] : v]))];
      for (const corpo of corpi) {
        const prima = scrive || metodo !== 'GET' ? fotografia() : null;
        const res = await app.request(url, {
          method: metodo,
          headers: { 'Content-Type': 'application/json', Origin: 'http://localhost', Cookie: chi.cookie, 'CF-Connecting-IP': `198.51.100.${richieste % 250}` },
          ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
        }, b.env);
        richieste++;
        const testo = res.status < 300 ? await res.text() : '';
        const mandati = url + JSON.stringify(corpo ?? '');
        for (const id of idAnna) if (!leggibili.has(id) && testo.includes(id) && !mandati.includes(id)) { violazioni.push(`${nome}: ${metodo} ${url} restituisce l'identificativo di Anna ${id}`); break; }
        for (const n of nomiAnna) if (testo.includes(n) && nome !== 'Carla') { violazioni.push(`${nome}: ${metodo} ${url} restituisce il nome «${n}»`); break; }
        if (prima) confronta(prima, fotografia(), nome === 'Carla' ? idAnna : idAnna, `${nome} ${metodo} ${url}`);
        /* se una rotta ha tolto la sessione (non dovrebbe), si rientra per continuare la prova */
        if (res.status === 401) violazioni.push(`${nome}: ${metodo} ${url} ha chiuso la sessione`);
      }
    }
  }
  return richieste;
}

describe('stress test: nessuno vede o tocca i dati degli altri', () => {
  it('Bruno, estraneo, su ogni rotta con ogni identificativo di Anna', async () => {
    violazioni = [];
    const n = await prova(bruno, 'Bruno', true);
    console.log(`Bruno: ${n} richieste su ${rotte.length} rotte, ${candidati.length} identificativi di Anna`);
    if (process.env.CONTEGGI) (await import('node:fs')).writeFileSync(process.env.CONTEGGI, JSON.stringify({ richieste: n, rotte: rotte.length, identificativi: candidati.length, idAnna: idAnna.size }));
    expect(violazioni.slice(0, 40)).toEqual([]);
  }, 600_000);

  it('Carla, in sola lettura su una scheda, non scrive niente di Anna', async () => {
    violazioni = [];
    const n = await prova(carla, 'Carla', true);
    console.log(`Carla: ${n} richieste`);
    expect(violazioni.slice(0, 40)).toEqual([]);
  }, 600_000);
});
