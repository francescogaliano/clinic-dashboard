/*
 * Testi pubblicati (doc 25): si accetta la versione in vigore, la stessa del sito; chi aveva accettato le bozze
 * riaccetta e il messaggio lo dice; una modifica futura si annuncia con almeno 15 giorni (Termini §8).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { GIORNI_PREAVVISO, INFORMATIVA_ASSISTITO, PROSSIME_VERSIONI, VERSIONI_DOCUMENTI, testoInformativa } from '@quadro/shared';
import { client, entraConConsensi, entra, nuovoBanco, type Banco } from './aiuti';
import { motivoAccountNonValido } from '../src/spazi';

let b: Banco;
beforeEach(() => { b = nuovoBanco(); });

describe('testi pubblicati', () => {
  it('le versioni sono quelle pubblicate, nessuna bozza', () => {
    expect(VERSIONI_DOCUMENTI.termini).toBe('beta-2027-01c');
    expect(VERSIONI_DOCUMENTI.privacy).toBe('beta-2027-01d');
    expect(Object.values(VERSIONI_DOCUMENTI).some((v) => v.startsWith('bozza'))).toBe(false);
    expect(INFORMATIVA_ASSISTITO.versione).toBe('assistito-beta-2027-01b');
    expect(testoInformativa()).toContain('app.quadroclinico.it/cancella-i-miei-dati: nessun familiare può fermarlo.');
    expect(testoInformativa()).toContain('Per comunicazioni formali puoi usare anche la PEC francesco.galiano@pec-mail.it.');
  });

  it('ogni modifica annunciata ha almeno 15 giorni di preavviso', () => {
    for (const f of Object.values(PROSSIME_VERSIONI)) {
      const giorni = (Date.parse(f!.dal) - Date.parse(f!.annunciata)) / 86_400_000;
      expect(giorni).toBeGreaterThanOrEqual(GIORNI_PREAVVISO);
    }
  });

  it('chi aveva accettato le bozze riaccetta: l’API lo dice chiaramente', async () => {
    const u = await entra(b, 'anna@esempio.it');
    const c = client(b, u.cookie);
    for (const tipo of ['termini', 'privacy'] as const) {
      b.sqlite.prepare("INSERT INTO consensi (id, utente_id, tipo, versione_documento, dato, metodo) VALUES (?, ?, ?, 'bozza-2026-12', ?, 'web')")
        .run('c_' + tipo, u.io.id, tipo, new Date().toISOString());
    }
    await c.post('/api/auth/maggiorenne', {});
    const no = await c.post('/api/spazi', { nome: 'Famiglia' });
    expect(no.status).toBe(403);
    expect(await no.json()).toEqual({ errore: "Termini d'uso e informativa privacy sono stati aggiornati: leggili e accettali di nuovo per continuare", riaccettare: true });
    expect((await c.post('/api/consensi', { tipo: 'termini', versione_documento: 'bozza-2026-12' })).status).toBe(409);
    for (const tipo of ['termini', 'privacy'] as const) {
      expect((await c.post('/api/consensi', { tipo, versione_documento: VERSIONI_DOCUMENTI[tipo] })).status).toBe(201);
    }
    expect((await c.post('/api/spazi', { nome: 'Famiglia' })).status).toBe(201);
  });

  it('una versione annunciata entra in vigore da sola il suo giorno e va riaccettata', async () => {
    const u = await entraConConsensi(b, 'anna@esempio.it');
    const dal = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
    const vere = { ...PROSSIME_VERSIONI };
    delete (PROSSIME_VERSIONI as Record<string, unknown>).privacy;   // qui si prova una versione sola
    (PROSSIME_VERSIONI as Record<string, unknown>).termini = { versione: 'prova-2027', annunciata: new Date().toISOString().slice(0, 10), dal, cosa: ['Prova.'] };
    try {
      expect(await motivoAccountNonValido(b.env.DB, u.io.id)).toBeNull();
      expect(await motivoAccountNonValido(b.env.DB, u.io.id, Date.parse(dal + 'T12:00:00Z'))).toMatch(/aggiornati/);
      const c = client(b, u.cookie);
      expect((await c.post('/api/consensi', { tipo: 'termini', versione_documento: 'prova-2027' })).status).toBe(201);
      expect(await motivoAccountNonValido(b.env.DB, u.io.id, Date.parse(dal + 'T12:00:00Z'))).toBeNull();
    } finally { Object.assign(PROSSIME_VERSIONI, vere); }
  });
});
