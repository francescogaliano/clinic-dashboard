/* Conservazione automatica e registro sigillato (doc 19, blocco 5). Il tempo si simula. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';
import { controlliPeriodici, inattivi, pulizia, SOGLIA_ACCESSI_NEGATI, sigilla, verificaRegistro } from '../src/conservazione';

let b: Banco;
beforeEach(() => { b = nuovoBanco(); });
afterEach(() => vi.unstubAllGlobals());
const GIORNO = 86_400_000;
const conta = (sql: string, ...v: string[]) => (b.sqlite.prepare(sql).get(...v) as { n: number }).n;

describe('pulizia', () => {
  it('codici, sessioni e registro vecchi se ne vanno; quelli recenti restano', async () => {
    const u = await entraConConsensi(b, 'anna@esempio.it');
    expect(conta('SELECT COUNT(*) AS n FROM codici_accesso')).toBeGreaterThan(0);
    expect(await pulizia(b.env, Date.now())).toEqual({});
    const fra = Date.now() + 31 * GIORNO;
    expect((await pulizia(b.env, fra)).codici).toBeGreaterThan(0);
    expect(conta('SELECT COUNT(*) AS n FROM codici_accesso')).toBe(0);
    /* la sessione vale 30 giorni; si toglie 30 giorni dopo la scadenza */
    expect(conta('SELECT COUNT(*) AS n FROM sessioni WHERE utente_id = ?', u.io.id)).toBe(1);
    await pulizia(b.env, Date.now() + 61 * GIORNO);
    expect(conta('SELECT COUNT(*) AS n FROM sessioni WHERE utente_id = ?', u.io.id)).toBe(0);
    /* il registro: 24 mesi */
    const righe = conta('SELECT COUNT(*) AS n FROM registro_accessi');
    await pulizia(b.env, Date.now() + 700 * GIORNO);
    expect(conta('SELECT COUNT(*) AS n FROM registro_accessi')).toBe(righe);
    await pulizia(b.env, Date.now() + 732 * GIORNO);
    expect(conta('SELECT COUNT(*) AS n FROM registro_accessi')).toBe(0);
  });
});

describe('account fermi', () => {
  it('24 mesi: avviso; 60 giorni dopo senza accesso: cancellato. Chi rientra resta', async () => {
    const a = await entraConConsensi(b, 'anna@esempio.it');
    const m = await entraConConsensi(b, 'marco@esempio.it');
    const vecchio = new Date(Date.now() - 800 * GIORNO).toISOString();
    b.sqlite.prepare('UPDATE utenti SET ultimo_accesso = ?, creato = ?').run(vecchio, vecchio);
    expect(await inattivi(b.env)).toEqual({ avvisati: 2, cancellati: 0 });
    expect(b.posta.filter((x) => x.oggetto === 'Il tuo account Quadro Clinico è fermo da due anni').map((x) => x.a).sort()).toEqual(['anna@esempio.it', 'marco@esempio.it']);
    /* Marco rientra */
    b.sqlite.prepare('UPDATE utenti SET ultimo_accesso = ? WHERE id = ?').run(new Date(Date.now() + GIORNO).toISOString(), m.io.id);
    expect((await inattivi(b.env, Date.now() + 61 * GIORNO)).cancellati).toBe(1);
    const stato = (id: string) => (b.sqlite.prepare('SELECT stato FROM utenti WHERE id = ?').get(id) as { stato: string }).stato;
    expect(stato(a.io.id)).toBe('cancellato');
    expect(stato(m.io.id)).toBe('attivo');
    expect(client).toBeTruthy();
  });
});

describe('registro sigillato', () => {
  it('ogni giorno finito si sigilla; una riga cambiata dopo si vede', async () => {
    const ins = b.sqlite.prepare("INSERT INTO registro_accessi (id, quando, azione, risorsa) VALUES (?, ?, 'lettura', ?)");
    for (let g = 5; g >= 1; g--) for (let i = 0; i < 3; i++) ins.run(`r${g}${i}`, new Date(Date.now() - g * GIORNO).toISOString().slice(0, 10) + `T1${i}:00:00.000Z`, `eventi/e${g}${i}`);
    expect(await sigilla(b.env)).toBe(5);
    expect(await sigilla(b.env)).toBe(0);   // già fatto
    expect(await verificaRegistro(b.env)).toEqual({ giorni: 5, non_tornano: [] });
    /* qualcuno ritocca una riga di tre giorni fa */
    b.sqlite.prepare("UPDATE registro_accessi SET risorsa = 'eventi/altro' WHERE id = 'r30'").run();
    const g3 = new Date(Date.now() - 3 * GIORNO).toISOString().slice(0, 10);
    expect((await verificaRegistro(b.env)).non_tornano).toEqual([g3]);
    /* togliere una riga si vede allo stesso modo */
    b.sqlite.prepare("DELETE FROM registro_accessi WHERE id = 'r20'").run();
    expect((await verificaRegistro(b.env)).non_tornano.length).toBe(2);
  });
});

describe('controlli periodici', () => {
  it('ogni settimana la verifica (email agli amministratori se non torna), ogni mese il promemoria; non si ripetono prima', async () => {
    const ins = b.sqlite.prepare("INSERT INTO registro_accessi (id, quando, azione, risorsa) VALUES (?, ?, 'lettura', ?)");
    for (let g = 3; g >= 1; g--) ins.run(`r${g}`, new Date(Date.now() - g * GIORNO).toISOString().slice(0, 10) + 'T10:00:00.000Z', `eventi/e${g}`);
    await sigilla(b.env);
    expect(await controlliPeriodici(b.env)).toEqual({ verifica: [], promemoria: true });
    expect(b.posta.filter((x) => x.a === 'admin@esempio.it').map((x) => x.oggetto)).toEqual(['Quadro: promemoria del mese']);
    expect(await controlliPeriodici(b.env)).toEqual({});
    b.sqlite.prepare("UPDATE registro_accessi SET risorsa = 'eventi/altro' WHERE id = 'r2'").run();
    const g2 = new Date(Date.now() - 2 * GIORNO).toISOString().slice(0, 10);
    expect((await controlliPeriodici(b.env, Date.now() + 8 * GIORNO)).verifica).toEqual([g2]);
    const allarme = b.posta.find((x) => x.oggetto === 'Quadro: il registro non torna');
    expect(allarme?.a).toBe('admin@esempio.it');
    expect(allarme?.testo).toContain(g2);
  });

  it('errori di ieri: un riepilogo al giorno agli amministratori, senza dati; poi niente fino al giorno dopo', async () => {
    const ieri = new Date(Date.now() - GIORNO).toISOString().slice(0, 10);
    b.sqlite.prepare("INSERT INTO errori (giorno, origine, tipo, messaggio, dove, volte, ultima) VALUES (?, 'app', 'TypeError', 'x is undefined', '#/storia', 3, 'x')").run(ieri);
    expect((await controlliPeriodici(b.env)).errori).toBe(3);
    expect(b.posta.filter((x) => x.oggetto.includes('errori il')).map((x) => x.testo)[0]).toContain('3× [app] TypeError: x is undefined — #/storia');
    expect((await controlliPeriodici(b.env)).errori).toBeUndefined();
    expect(b.posta.filter((x) => x.oggetto.includes('errori il'))).toHaveLength(1);
  });

  it('troppi accessi rifiutati in un’ora: un avviso, poi silenzio per 6 ore', async () => {
    const ins = b.sqlite.prepare("INSERT INTO registro_accessi (id, quando, azione, esito, risorsa) VALUES (?, ?, 'accesso', 'negato', 'codici')");
    const ora = new Date().toISOString();
    for (let i = 0; i < SOGLIA_ACCESSI_NEGATI - 1; i++) ins.run(`n${i}`, ora);
    expect((await controlliPeriodici(b.env)).accessi_negati).toBeUndefined();
    ins.run('nx', ora);
    expect((await controlliPeriodici(b.env)).accessi_negati).toBe(SOGLIA_ACCESSI_NEGATI);
    expect((await controlliPeriodici(b.env)).accessi_negati).toBeUndefined();
  });
});
