/*
 * Persone seguite «per persona»: ogni persona nasce con il suo gruppo; chi aiuta con una non vede le altre.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InvitoCreato, Persona, PersonaSeguita, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, entra, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T09:00:00Z')); b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/* codici fiscali inventati ma validi (carattere di controllo giusto) */
const CF: Record<string, string> = { Giulio: 'BNCGLI40T10F205G', Maria: 'BNCNNA85M52F205W' };
const nuova = (nome: string, cognome = 'Bianchi') => ({ nome, cognome, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute, codice_fiscale: CF[nome] ?? '' });
const elenco = async (c: ReturnType<typeof client>) => PersonaSeguita.array().parse(await (await c.get('/api/persone')).json());

describe('persone seguite', () => {
  it('una persona nuova nasce con il suo gruppo, di cui sei responsabile, con consenso e aree', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const c = client(b, anna.cookie);
    const r = await c.post('/api/persone', { ...nuova('Giulio'), bozza: true });
    expect(r.status).toBe(201);
    const p = Persona.parse(await r.json());
    /* 0035: nasce in bozza, finché non c'è il consenso della persona */
    expect(p.stato).toBe('bozza');
    const gruppo = b.sqlite.prepare('SELECT s.nome, m.ruolo FROM spazi s JOIN membri m ON m.spazio_id = s.id WHERE s.id = ?').get(p.spazio_id) as { nome: string; ruolo: string };
    expect(gruppo).toEqual({ nome: 'Scheda', ruolo: 'titolare' });   // 0049: la lista di chi la vede; il nome sta sulla famiglia
    const cons = b.sqlite.prepare('SELECT tipo, persona_id FROM consensi WHERE id = (SELECT consenso_id FROM persone WHERE id = ?)').get(p.id) as { tipo: string; persona_id: string };
    expect(cons).toEqual({ tipo: 'dati_salute', persona_id: p.id });
    expect((b.sqlite.prepare('SELECT COUNT(*) AS n FROM aree WHERE persona_id = ?').get(p.id) as { n: number }).n).toBe(14);
    expect(await elenco(c)).toEqual([{ ...p, ruolo: 'titolare', aiutanti: [], sesso: 'M', relazione: '', famiglie: [{ id: expect.stringMatching(/^fam_/), nome: 'Famiglia Bianchi' }], mia: false, emergenze: false, maggiorenne_dal: null, prova: false }]);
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

  it('il codice fiscale e\' obbligatorio e valido; la data di nascita viene da li\'', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const c = client(b, anna.cookie);
    expect((await c.post('/api/persone', { ...nuova('Giulio'), codice_fiscale: '' })).status).toBe(400);
    expect((await c.post('/api/persone', { ...nuova('Giulio'), codice_fiscale: 'BNCGLI40T10F205A' })).status).toBe(400);   // controllo sbagliato
    expect((await c.post('/api/persone', { ...nuova('Giulio'), nato: '1941-01-01' })).status).toBe(400);                  // non coincide
    const r = await c.post('/api/persone', { ...nuova('Giulio'), codice_fiscale: 'bncgli 40t10 f205g' });
    expect(r.status).toBe(201);
    expect(Persona.parse(await r.json()).nato).toBe('1940-12-10');
    // senza codice fiscale: servono cognome e data di nascita
    expect((await c.post('/api/persone', { nome: 'Ahmed', cognome: '', base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute, senza_cf: true })).status).toBe(400);
    expect((await c.post('/api/persone', { nome: 'Ahmed', cognome: 'Saleh', nato: '1950-03-02', base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute, senza_cf: true })).status).toBe(201);
  });

  it('nel proprio elenco mai un doppione, anche senza codice fiscale', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const c = client(b, anna.cookie);
    expect((await c.post('/api/persone', nuova('Giulio'))).status).toBe(201);
    const r = await c.post('/api/persone', { ...nuova('Giulio'), nome: 'Giulio Maria' });
    expect(r.status).toBe(409);
    expect(((await r.json()) as { errore: string }).errore).toMatch(/Giulio Bianchi/);
    const senza = { nome: 'Ahmed', cognome: 'Saleh', nato: '1950-03-02', base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute, senza_cf: true };
    expect((await c.post('/api/persone', senza)).status).toBe(201);
    expect((await c.post('/api/persone', { ...senza, nome: ' ahmed ' })).status).toBe(409);
  });

  it('seguita da un\'altra famiglia: risposta identica, il responsabile riceve una richiesta (una sola ogni 30 giorni)', async () => {
    const marco = await entraConConsensi(b, 'marco@esempio.it');
    expect((await client(b, marco.cookie).post('/api/persone', nuova('Giulio'))).status).toBe(201);
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const c = client(b, anna.cookie);
    await c.patch('/api/auth/io', { nome: 'Anna' });
    const prima = b.posta.length;
    const r = await c.post('/api/persone', nuova('Giulio'));
    expect(r.status).toBe(201);                                         // come per una persona mai vista
    const giulioAnna = Persona.parse(await r.json());
    expect(Object.keys(giulioAnna).sort()).toEqual(['base_giuridica', 'cognome', 'consenso_da_completare', 'id', 'nato', 'nome', 'spazio_id', 'stato']);
    const nuove = b.posta.slice(prima);
    expect(nuove.map((m) => m.a)).toEqual(['marco@esempio.it']);
    expect(nuove[0]!.testo).toMatch(/^Anna vorrebbe/);
    expect(nuove[0]!.testo).not.toMatch(/anna@/);                       // l'indirizzo si vede nell'app, nella richiesta
    expect(nuove[0]!.testo).not.toMatch(/Ramipril|referto|esame/i);     // niente dati clinici
    // anna non vede il quadro di marco
    expect((await elenco(c)).map((p) => p.id)).toEqual([giulioAnna.id]);
    // rifarlo non manda un'altra email
    b.sqlite.prepare("UPDATE persone SET stato = 'bozza' WHERE id = ?").run(giulioAnna.id);   // in bozza si toglie subito col nome
    expect((await c.del(`/api/persone/${giulioAnna.id}`, { conferma: "Giulio" })).status).toBe(200);
    expect((await c.post('/api/persone', nuova('Giulio'))).status).toBe(201);
    expect(b.posta.length).toBe(prima + 1);
  });

  it('il proprio nome si imposta; l\'anteprima di un invito mostra solo nomi, a chi ha il link', async () => {
    const marco = await entraConConsensi(b, 'marco@esempio.it');
    const c = client(b, marco.cookie);
    expect((await c.patch('/api/auth/io', { nome: '  ' })).status).toBe(400);
    expect(await (await c.patch('/api/auth/io', { nome: 'Marco Bianchi' })).json()).toMatchObject({ nome: 'Marco Bianchi', email: 'marco@esempio.it' });
    const giulio = Persona.parse(await (await c.post('/api/persone', nuova('Giulio'))).json());
    const { link } = InvitoCreato.parse(await (await c.post(`/api/spazi/${giulio.spazio_id}/inviti`, { email: 'anna@esempio.it', ruolo: 'caregiver' })).json());
    const token = link.split('#')[1]!;
    const fuori = client(b);                                             // senza accesso
    const r = await fuori.post('/api/auth/invito', { token });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ da: 'Marco Bianchi', persona: 'Giulio Bianchi', ruolo: 'caregiver', tua: false, email: 'a***@esempio.it' });
    expect((await fuori.post('/api/auth/invito', { token: token.slice(0, -2) + 'xx' })).status).toBe(404);
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    await client(b, anna.cookie).post('/api/inviti/accetta', { token });
    expect((await fuori.post('/api/auth/invito', { token })).status).toBe(404);   // gia' accettato
  });
});

